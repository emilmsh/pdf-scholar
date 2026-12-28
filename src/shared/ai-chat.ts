// Platform-neutral AI chat provider core (BYO API key, multi-provider).
//
// This module holds ALL the provider logic — request shaping, streaming,
// citation extraction, reasoning-effort tuning — with no dependency on Electron
// or the browser-extension runtime. Both platforms drive it through
// `runProviderChat`:
//   - Electron main (src/main/ai.ts) decrypts the key with safeStorage, then
//     calls this; keys never reach the renderer.
//   - The browser extension (src/renderer/src/extension-ai.ts) reads the key
//     from chrome.storage and calls this directly from the viewer page — the
//     extension's host_permissions let cross-origin fetches to the provider
//     bypass CORS, and the Anthropic SDK runs with dangerouslyAllowBrowser.
//
// Keeping it here means the grounded-citation contract and the (fiddly,
// model-specific) thinking rules have exactly ONE implementation, so the native
// app and the extension can never drift apart.
import type {
  AiChatRequest,
  AiChatResult,
  AiCitation,
  AiContentPart,
  AiDeltaKind,
  AiModelCaps,
  AiModelCatalog,
  AiProviderId,
  AiUsage,
  FileError,
  ThinkingLevel
} from './types'
import { isCatalogProvider, modelReadsImages, remoteModel } from './ai-model-catalog'
import {
  ANTHROPIC_ALWAYS_THINKS_RE,
  COMPAT_SERVICES,
  effectiveThinking,
  isLegacyHaiku,
  isCompatService,
  MISTRAL_BLIND_WHEN_REASONING_RE,
  MISTRAL_REASONING_RE,
  OPENAI_ALWAYS_REASONS_RE,
  OPENAI_REASONING_RE
} from './ai-provider-profile'
import type { MessageStreamEvent } from '@anthropic-ai/sdk/resources/messages'
import { parseQuoteContract, partsAsDeltas } from './ai-stream'
import { assembledSystem, documentTurns } from './ai-assembly'
export {
  assembledSystem,
  documentTurns,
  promptPath,
  systemPieces,
  type PromptPath,
  type PromptPiece
} from './ai-assembly'
import { DEFAULT_AZURE_API_VERSION } from './defaults'
import { AI_ERRORS } from './engine-errors'

// ---------- Reasoning-effort mapping (verified 2026-07, see docs/MODEL-UPDATE.md) ----------

type Effort = Exclude<ThinkingLevel, 'off'>

/** What request shaping needs to know about an Anthropic model. Resolved from
 *  the live capability catalog when a snapshot exists (fetched via
 *  ai-model-catalog.ts with the user's key); the regex fallback below covers
 *  first-run/offline and matches the families verified by hand in
 *  docs/MODEL-UPDATE.md. When both disagree, the API's own answer wins. */
interface AnthropicTraits {
  /** Effort levels accepted in output_config ([] = none — Haiku-style) */
  effort: string[]
  /** Accepts thinking: {type:'adaptive'} */
  adaptive: boolean
  /** Fable family, Opus 5.5/5.6 and Sonnet 5.6: thinking cannot be configured
   *  — never send the field */
  alwaysThinks: boolean
  /** 'off' needs an explicit {type:'disabled'} because omitting the field
   *  means "thinking on" for this model (Sonnet 5, Opus 5) */
  explicitOff: boolean
  /** Sonnet 5.5 only: {type:'disabled'} is itself a 400 there — the lowest
   *  off-setting is {type:'between_tools'} instead (platform.claude.com/docs/
   *  en/models/sonnet-5-5/whats-new-sonnet-5-5, verified 2026-10-05). A
   *  per-model quirk the capability tree does not expose, so it is read off
   *  the model id on both branches, same as alwaysThinks. */
  betweenToolsOff: boolean
}

function anthropicTraits(model: string, caps?: AiModelCaps): AnthropicTraits {
  // Always-on thinking is a family behavior the capability tree does not
  // expose, so this test applies on both branches: the Fable family, and Opus
  // from 5.5 on (thinking: disabled → 400, platform.claude.com, 2026-09-26).
  // Sonnet 5.6 joined them: `disabled` AND `between_tools` are both a 400 there
  // (platform.claude.com/docs/en/models/sonnet-5-6/whats-new-sonnet-5-6,
  // 2026-12-22).
  // Sonnet 5.5 is NOT in this set — its thinking is adaptive, not always-on
  // (platform.claude.com/docs/en/models/sonnet-5-5/overview, 2026-10-05).
  const alwaysThinks = ANTHROPIC_ALWAYS_THINKS_RE.test(model)
  const betweenToolsOff = /sonnet-5-5/i.test(model)
  if (caps) {
    return {
      effort: caps.effort,
      adaptive: caps.adaptiveThinking,
      alwaysThinks,
      betweenToolsOff,
      // adaptive-without-budget marks the generations where an omitted field
      // means "thinking on" and explicit disabled is accepted (Sonnet 5,
      // Opus 4.8+); budget-capable models (Haiku 4.5) treat omission as off.
      explicitOff: caps.adaptiveThinking && !caps.budgetThinking
    }
  }
  // Haiku 5.5 (platform.claude.com/docs/en/models/haiku-5-5/overview,
  // verified 2026-10-12) left the old no-effort/budget_tokens Haiku shape
  // behind: adaptive thinking + the effort parameter like the rest of the 5.x
  // lineup, manual budget_tokens now a 400, and «Av» is an explicit
  // {type:'disabled'} (not impossible like Fable/Opus 5.5, not between_tools
  // like Sonnet 5.5). Haiku 4.5 and earlier keep the old shape.
  const legacy = isLegacyHaiku(model)
  return {
    effort: legacy ? [] : ['low', 'medium', 'high'],
    adaptive: !legacy,
    alwaysThinks,
    betweenToolsOff,
    // Opus 5 thinks by default too ("thinking is on by default and
    // {type:'disabled'} is accepted", platform.claude.com, 2026-09-26);
    // Opus 5.5/5.6 and Sonnet 5.6 never reach this — alwaysThinks wins
    explicitOff: /sonnet-[5-9]|opus-[5-9]|haiku-[5-9]/i.test(model)
  }
}

/** Anthropic thinking params for a model + level. Rules that bite:
 *  budget_tokens is rejected (400) on Fable/Opus 4.8/Sonnet 5 — use adaptive
 *  thinking + output_config.effort; Haiku rejects effort entirely; Sonnet 5
 *  thinks by default so "off" must be explicit. A model the traits misjudge is
 *  caught by the degrade-on-400 retry in chatAnthropic, so the worst case is a
 *  plain answer without thinking tuning, not an error. */
function anthropicThinking(
  model: string,
  level: ThinkingLevel,
  caps?: AiModelCaps
): {
  thinking?: { type: 'adaptive' } | { type: 'disabled' } | { type: 'between_tools' }
  outputConfig?: { effort: Effort }
  maxTokens: number
} {
  const traits = anthropicTraits(model, caps)
  if (level === 'off') {
    // Fable-style: thinking cannot be turned off — lowest effort is the honest mapping
    if (traits.alwaysThinks) {
      return traits.effort.includes('low')
        ? { outputConfig: { effort: 'low' }, maxTokens: 12000 }
        : { maxTokens: 12000 }
    }
    if (traits.explicitOff) {
      return {
        thinking: { type: traits.betweenToolsOff ? 'between_tools' : 'disabled' },
        maxTokens: 4096
      }
    }
    return { maxTokens: 4096 }
  }
  const outputConfig = traits.effort.includes(level) ? { effort: level } : undefined
  if (traits.alwaysThinks) return { ...(outputConfig && { outputConfig }), maxTokens: 16000 }
  // No adaptive support (Haiku, pre-4.6 ids): send no thinking at all; effort
  // still goes through when the model accepts it (e.g. Opus 4.5).
  if (!traits.adaptive) return { ...(outputConfig && { outputConfig }), maxTokens: 4096 }
  return { thinking: { type: 'adaptive' }, ...(outputConfig && { outputConfig }), maxTokens: 12000 }
}

/** A paused turn goes back as received — except after a server-side fallback
 *  handoff, where what the DECLINING model left before the last `fallback`
 *  block must go: its thinking, redacted_thinking and connector_text, a client
 *  tool_use, and a server_tool_use with no result. The fallback block itself
 *  stays exactly where it was — the API validates the thinking around it by
 *  its position (refusals-and-fallback, «Continuing the conversation»,
 *  verified 2026-09-27). Echoing it all unfiltered is a 400 on the resume. */
function echoPausedTurn<T extends { type: string }>(content: T[]): T[] {
  const last = content.map((b) => b.type as string).lastIndexOf('fallback')
  if (last < 0) return content
  const answered = new Set(
    content.map((b) => (b as { tool_use_id?: unknown }).tool_use_id).filter(Boolean)
  )
  return content.filter((b, i) => {
    if (i > last) return true
    const type = b.type as string
    if (type === 'thinking' || type === 'redacted_thinking' || type === 'connector_text') return false
    if (type === 'tool_use') return false
    if (type === 'server_tool_use') return answered.has((b as { id?: unknown }).id)
    return true
  })
}

/** OpenAI reasoning_effort value. 'off' maps to `none` — except on models
 *  that cannot stop reasoning (GPT-6 Astra 400s on `none`), where the lowest
 *  effort is the honest mapping, as for Anthropic's Fable family. */
function openAiEffort(level: ThinkingLevel, model: string): string {
  if (level !== 'off') return level
  return OPENAI_ALWAYS_REASONS_RE.test(model) ? 'low' : 'none'
}

// ---------- Web search (server-side provider tool) ----------

/** Cap on searches per answer so token cost stays bounded */
const WEB_SEARCH_MAX_USES = 5

/** Whether the request should have the web-search tool attached at all */
function webSearchEnabled(req: AiChatRequest): boolean {
  return req.webSearch === 'ask' || req.webSearch === 'on'
}

/** Anthropic web-search tool for a model. The dynamic-filtering variant
 *  (_20260209) needs a Claude 4.6+ model (Opus 4.6+/Sonnet 4.6+/Sonnet 5/
 *  Opus 5+/Fable); Haiku and older models only accept the basic variant.
 *  Unverified for Haiku 5.5 (platform.claude.com names no per-model support
 *  table for this tool, 2026-10-12) — left on the basic variant rather than
 *  guessing; open question in docs/agent-notes/modeller-api.md. */
function anthropicWebSearchTool(model: string): Record<string, unknown> {
  const modern = /fable|mythos|opus-4-[6-9]|opus-[5-9]|sonnet-4-[6-9]|sonnet-[5-9]/i.test(model)
  return {
    type: modern ? 'web_search_20260209' : 'web_search_20250305',
    name: 'web_search',
    max_uses: WEB_SEARCH_MAX_USES
  }
}

// ---------- Providers ----------

// Request-too-big rejections, across provider phrasings (Anthropic "prompt is
// too long: N tokens > M maximum", OpenAI "exceeds the context window" /
// "maximum context length is N tokens"). The renderer excerpts oversized
// documents before sending (ai-retrieval.ts), so reaching this means the
// token estimate or the curated context floor was wrong for this model —
// the reader still deserves a sentence instead of a raw HTTP 400.
const CONTEXT_OVERFLOW_RE =
  /prompt is too long|too many tokens|context window|context length|maximum.{0,30}(context|tokens)/i

// WHAT WE NAME, AND WHAT WE DO NOT (Emil, 2026-08-18).
//
// A failure earns a named code only when it is COMMON and its remedy differs
// from "the provider is having a problem, try later": no credit (top up), a
// rate limit (wait or ask smaller), a model that cannot see (pick another), a
// context overflow (start a new chat). Everything else travels as the
// provider's own sentence, which is more accurate than any category we could
// invent for it.
//
// This is a ceiling, not a starting point. Users expect providers to break;
// what they cannot forgive is an app that mistranslates the breakage. Each new
// rule here is a phrase-match against someone else's error text — it rots
// silently when they reword it, and the cost is paid forever. Resist adding one
// per provider phrasing; if a state is not worth a sentence of advice in the
// UI, it is not worth a code.

// The account has nothing to spend: OpenAI's insufficient_quota (and, seen
// 2026-11-01, "You have no credits remaining"), Anthropic's "credit balance is
// too low", xAI's "your team doesn't have any credits", OpenRouter's 402. Checked BEFORE the rate limit, because two of these arrive
// as a 429 and the advice is opposite — waiting fixes a rate limit and does
// nothing at all for an empty account. Deliberately narrow: only phrasings that
// mean "no money", never a plain "you exceeded your quota", which is a free
// tier resetting tomorrow and belongs with the rate limits.
const NO_CREDIT_RE =
  /insufficient[_ ]quota|insufficient credits|credit balance (is )?too low|(does ?n[o']t|do not) have any credits|no credits (or|left|remaining)|requires more credits|HTTP 402/i

// The model itself is saturated, provider-side: Gemini 503 "currently
// experiencing high demand", Anthropic 529 overloaded_error, a plain 503. The
// request was fine — waiting or switching model is the whole remedy.
const OVERLOADED_RE =
  /overloaded|over capacity|high demand|temporarily unavailable|service unavailable|HTTP 503|HTTP 529/i

// Account rate-limit rejections, across provider phrasings (OpenAI "Request
// too large for <model> … on tokens per min (TPM)" / "Rate limit reached",
// Anthropic "would exceed your organization's rate limit"). Checked BEFORE
// context overflow: these also talk about tokens, but the fix is different —
// wait, narrow the question, or pick a model with a higher quota.
// Quota language belongs here, not with the no-credit rules: a quota is a
// ceiling that resets, and "wait, or ask something smaller" is the right
// advice. The billing phrasings are matched earlier and win, which is what
// keeps OpenAI's insufficient_quota — a 429 that means "no money" — out.
const RATE_LIMIT_RE =
  /request too large|rate.?limit|tokens per min|quota exceeded|exceeded your current quota|resource[_ ]exhausted/i

// ONE request bigger than the whole per-minute budget, matched inside the
// rate-limit family above and split out because the advice inverts: a rejection
// that names the request as too large cannot be waited out, while «rate limit
// reached» can. OpenAI (and Azure, same text) is the only provider observed
// phrasing it this way; everything else stays a plain rate limit.
const REQUEST_TOO_LARGE_RE = /request too large/i

// The account's token ceiling for this model, from the provider's own
// rate-limit headers. Read on EVERY response, success included: the ceiling is
// what the excerpt budget needs, and learning it from a small question is what
// lets the first big one succeed rather than fail and teach us afterwards.
// Header names are the providers' published ones (OpenAI/Groq/OpenRouter share
// the x-ratelimit-* family; Anthropic prefixes its own). A rename costs us the
// pre-emption, not correctness — the excerpt budget falls back to the model's
// context window, exactly as before this existed.
const TOKEN_LIMIT_HEADERS = [
  'x-ratelimit-limit-tokens',
  'anthropic-ratelimit-input-tokens-limit',
  'x-ratelimit-limit-input-tokens'
]

/** Per-request token ceiling from a response's (or an SDK error's) headers.
 *  Absurdly small values are not filtered here — one floor, in one place:
 *  MIN_CREDIBLE_TOKENS in renderer/src/ai-token-limits.ts, which is the only
 *  consumer and the only place the number is ever acted on. */
function tokenLimitFromHeaders(headers: unknown): number | undefined {
  if (!headers || typeof headers !== 'object') return undefined
  const get = (name: string): unknown => {
    if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name)
    const bag = headers as Record<string, unknown>
    return bag[name] ?? bag[name.toLowerCase()]
  }
  for (const name of TOKEN_LIMIT_HEADERS) {
    const n = Number(String(get(name) ?? '').trim())
    if (Number.isFinite(n) && n > 0) return n
  }
  return undefined
}

/** Last resort for the same number: the «Limit 30000» a rate-limit rejection
 *  names in prose. Only ever consulted for a message already classified as a
 *  rate limit, so a stray «limit» in some other error text cannot be read as
 *  a token ceiling. */
function tokenLimitFromMessage(message: string): number | undefined {
  const m = /\blimit[:\s]+([\d_,. ]{2,})/i.exec(message)
  if (!m) return undefined
  const n = Number(m[1].replace(/[_,. ]/g, ''))
  return Number.isFinite(n) && n > 0 ? n : undefined
}

// A question with a picture in it, sent to a model with no eyes. Every provider
// says this differently and none of them says it plainly: OpenRouter answers
// «No endpoints found that support image input» with an HTTP 404 (which reads
// as a missing model), OpenAI «Invalid content type. image_url is only
// supported by certain models», Mistral «does not support image input». The
// match is only consulted when the request actually CARRIED an image, so a
// message about a corrupt or oversized image cannot be mistaken for this.
const IMAGE_UNSUPPORTED_RE =
  /support (?:image|vision|multimodal)|image input|image_url|modalit|no vision/i

/** A provider failure as a FileError. The image, rate-limit and context-overflow
 *  cases are ones WE can name, so they carry codes the renderer translates —
 *  while `error` keeps the provider's own sentence, which names the token
 *  counts and is the only part worth reading in a log. Anything else travels
 *  as its own text for the same reason: no invented translation could carry
 *  that detail. */
function providerFailure(
  message: string,
  ctx?: { model?: string | null; hadImages?: boolean; headers?: unknown }
): FileError & { tokenLimit?: number } {
  if (ctx?.hadImages && IMAGE_UNSUPPORTED_RE.test(message))
    return AI_ERRORS.modelNoImages(ctx.model || '')
  if (NO_CREDIT_RE.test(message)) return AI_ERRORS.noCredit(message)
  if (OVERLOADED_RE.test(message)) return AI_ERRORS.modelOverloaded(message)
  if (RATE_LIMIT_RE.test(message)) {
    // The ceiling the renderer needs, so the next attempt can be cut to fit:
    // the header first (authoritative), then the number the sentence names.
    const tokenLimit = tokenLimitFromHeaders(ctx?.headers) ?? tokenLimitFromMessage(message)
    const failure = REQUEST_TOO_LARGE_RE.test(message)
      ? AI_ERRORS.requestTooLarge(message)
      : AI_ERRORS.rateLimited(message)
    return tokenLimit ? { ...failure, tokenLimit } : failure
  }
  return CONTEXT_OVERFLOW_RE.test(message)
    ? AI_ERRORS.contextOverflow(message)
    : { error: message }
}

/** Does this request carry an image at all? The gate on every image-specific
 *  diagnosis below — without it, "invalid image" from a corrupt paste would be
 *  reported as "this model cannot see". */
function carriesImages(req: AiChatRequest): boolean {
  return req.messages.some((m) => (m.images?.length ?? 0) > 0)
}

const EMPTY_USAGE: AiUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0
}

/** Streaming callback. `kind` absent = answer text; 'thinking' = the model's
 *  reasoning stream. The distinction exists because a reasoning model can spend
 *  minutes producing ONLY thinking deltas — a UI that cannot tell reasoning
 *  from silence shows «Leser dokumentet …» the whole time and reads as a hang
 *  (Kimi K2.5 via OpenRouter, observed 2026-08-16). Thinking text never lands
 *  in the answer; the panel uses it as a liveness signal. 'block' and
 *  'citation' carry native citations as they stream (text empty), so the
 *  chips appear while the answer is written rather than when it ends. */
type Emit = (text: string, kind?: AiDeltaKind, citation?: AiCitation) => void

// char_location = grounded document citation; web_search_result_location =
// external source from the web-search tool. Other types are dropped.
interface AnthropicLocation {
  type: string
  start_char_index?: number
  end_char_index?: number
  cited_text?: string
  url?: string
  title?: string | null
}

function anthropicCitation(c: AnthropicLocation): AiCitation | null {
  if (c.type === 'char_location') {
    return {
      kind: 'char',
      start: c.start_char_index ?? 0,
      end: c.end_char_index ?? 0,
      citedText: c.cited_text ?? ''
    }
  }
  if (c.type === 'web_search_result_location' && c.url) {
    return { kind: 'web', url: c.url, title: c.title || c.url }
  }
  return null
}

async function chatAnthropic(
  apiKey: string,
  model: string,
  thinking: ThinkingLevel,
  caps: AiModelCaps | undefined,
  req: AiChatRequest,
  emit: Emit,
  signal: AbortSignal,
  touch: () => void
): Promise<AiChatResult> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  // dangerouslyAllowBrowser: harmless in Node (Electron main), and required for
  // the SDK to run in the extension viewer page. It also makes the SDK send the
  // anthropic-dangerous-direct-browser-access header; the extension's
  // host_permissions are what actually let the cross-origin call through.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })

  type ContentBlock =
    | { type: 'text'; text: string }
    | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
    | {
        type: 'document'
        source: { type: 'text'; media_type: 'text/plain'; data: string }
        title: string
        citations: { enabled: boolean }
        cache_control: { type: 'ephemeral' }
      }

  const messages = req.messages.map((m, index) => {
    const images: ContentBlock[] = (m.images ?? []).map((img) => ({
      type: 'image' as const,
      source: { type: 'base64' as const, media_type: img.mediaType, data: img.dataBase64 }
    }))
    if (index === 0 && m.role === 'user' && req.document) {
      const content: ContentBlock[] = [
        {
          type: 'document',
          source: { type: 'text', media_type: 'text/plain', data: req.document.text },
          title: req.document.title,
          citations: { enabled: true },
          cache_control: { type: 'ephemeral' }
        },
        ...images,
        { type: 'text', text: m.text }
      ]
      return { role: 'user' as const, content }
    }
    if (images.length > 0) {
      return { role: m.role, content: [...images, { type: 'text' as const, text: m.text }] }
    }
    return { role: m.role, content: m.text }
  })

  const tuning = anthropicThinking(model, thinking, caps)
  // The models whose classifier declines get a server-side fallback retry (a
  // decline is HTTP 200 + stop_reason 'refusal' either way): Fable 5/5.1,
  // Opus 5/5.5/5.6 and Sonnet 5.5/5.6 (not Sonnet 5), per Anthropic's
  // refusals-and-fallback page (Opus verified 2026-09-27; Sonnet 5.5 ships
  // five stop_details categories — cyber, bio, frontier_llm,
  // reasoning_extraction, general_harms — and fallback retries
  // cyber/frontier_llm declines onto Sonnet 5, platform.claude.com/docs/en/
  // models/sonnet-5-5/whats-new-sonnet-5-5, verified 2026-10-05). Mythos is
  // Fable's twin. Haiku 5.5 ALSO ships classifiers now (whats-new-haiku-5-5,
  // verified 2026-10-12) but is deliberately left out here: its own docs say
  // "Server-side fallback isn't available" for it, so a decline there still
  // ends in the plain refusal below — nothing to retry.
  const hasClassifiers = /fable|mythos|opus-5|sonnet-5-[56]/i.test(model)
  const params: Record<string, unknown> = {
    model,
    max_tokens: tuning.maxTokens,
    system: assembledSystem(req, 'anthropic'),
    messages
  }
  if (tuning.thinking) params.thinking = tuning.thinking
  if (tuning.outputConfig) params.output_config = tuning.outputConfig
  if (webSearchEnabled(req)) params.tools = [anthropicWebSearchTool(model)]
  // Classifier refusals are opt-in recoverable server-side. The 'default' mode
  // routes to Anthropic's recommended fallback per refusal category, so there
  // is no pinned fallback model id to keep current here. A category with no
  // recommended fallback still ends in the refusal below. Opus joined Fable
  // here 2026-09-27 (Emil's call): a declined question about a biology paper
  // is worse than an answer from the model Anthropic routes it to — and the
  // answer says which model that was (fallbackModel on the result).
  if (hasClassifiers) {
    params.betas = ['server-side-fallback-2026-07-01']
    params.fallbacks = 'default'
  }

  // Degrade-on-400 net: when the API rejects a request over a parameter WE
  // added (a model the traits misjudged — new family, retired heuristic), strip
  // exactly the mentioned parameter group and let the caller retry once. This
  // is the layer that keeps unknown future models answering — without thinking
  // tuning or with the basic search tool — instead of surfacing a raw 400.
  const degrade = (message: string): boolean => {
    let changed = false
    if (
      ('thinking' in params || 'output_config' in params) &&
      /thinking|output_config|effort|budget_tokens/i.test(message)
    ) {
      delete params.thinking
      delete params.output_config
      changed = true
    }
    if (Array.isArray(params.tools) && /web_search/i.test(message)) {
      const tools = params.tools as { type?: string }[]
      if (tools.some((t) => t.type !== 'web_search_20250305')) {
        params.tools = [
          { type: 'web_search_20250305', name: 'web_search', max_uses: WEB_SEARCH_MAX_USES }
        ]
        changed = true
      }
    }
    if ('fallbacks' in params && /fallback|betas/i.test(message)) {
      delete params.fallbacks
      delete params.betas
      changed = true
    }
    return changed
  }

  const api = hasClassifiers ? client.beta.messages : client.messages
  type AnthropicStream = ReturnType<typeof client.messages.stream>
  // Bind to `api`: the SDK's stream() reads this._client internally, so calling it
  // detached from client.messages throws "Cannot read properties of undefined
  // (reading '_client')". The cast is only to bridge the beta/non-beta type gap.
  const streamFn = api.stream.bind(api) as unknown as (p: unknown, o: unknown) => AnthropicStream

  // Server-side tools run in a server sampling loop that may pause after ~10
  // iterations (stop_reason 'pause_turn'). Append the assistant turn and
  // re-send; the server resumes where it left off. Each round returns only
  // that round's new content, so blocks accumulate across rounds.
  type FinalMessage = Awaited<ReturnType<AnthropicStream['finalMessage']>>
  const usage: AiUsage = { ...EMPTY_USAGE }
  const blocks: FinalMessage['content'] = []
  let final: FinalMessage
  // Parameter 400s are validated before any output, so a degraded retry is only
  // safe (no duplicated text in the panel) while nothing has streamed yet.
  let emitted = false
  for (let round = 0, retries = 0; ; ) {
    try {
      const stream = streamFn(params, { signal })
      stream.on('text', (delta: string) => {
        emitted = true
        emit(delta)
      })
      // Extended thinking streams before any text — surface it as liveness so
      // the panel can say «Tenker …» instead of sitting on the read-placeholder.
      // Deliberately does NOT set `emitted`: thinking never reaches the answer,
      // so a degraded retry after it cannot duplicate anything on screen.
      stream.on('thinking', (delta: string) => {
        emit(delta, 'thinking')
      })
      // Native citations as they stream: each text block opens, names its
      // citations, then streams its words — the same blocks the parts below
      // are built from, so the panel can place every chip where it will stay.
      stream.on('streamEvent', (event: MessageStreamEvent) => {
        touch()
        if (event.type === 'content_block_start' && event.content_block.type === 'text') {
          emit('', 'block')
        } else if (event.type === 'content_block_delta' && event.delta.type === 'citations_delta') {
          const citation = anthropicCitation(event.delta.citation as AnthropicLocation)
          if (citation) {
            emitted = true
            emit('', 'citation', citation)
          }
        }
      })
      final = await stream.finalMessage()
    } catch (err) {
      const status = (err as { status?: unknown } | null)?.status
      const message = err instanceof Error ? err.message : String(err)
      if (status === 400 && !emitted && retries < 2 && degrade(message)) {
        retries++
        continue
      }
      throw err
    }
    blocks.push(...final.content)
    usage.inputTokens += final.usage.input_tokens
    usage.outputTokens += final.usage.output_tokens
    usage.cacheReadTokens += final.usage.cache_read_input_tokens ?? 0
    usage.cacheWriteTokens += final.usage.cache_creation_input_tokens ?? 0
    if (final.stop_reason !== 'pause_turn' || round >= 5) break
    round++
    ;(params.messages as unknown[]).push({ role: 'assistant', content: echoPausedTurn(final.content) })
  }

  // Safety classifiers decline with HTTP 200 + stop_reason 'refusal' (content
  // empty, or partial after a mid-stream stop). With no text at all there is
  // nothing to render — say what happened instead of showing a blank answer.
  if (
    final.stop_reason === 'refusal' &&
    !blocks.some((b: (typeof blocks)[number]) => b.type === 'text' && b.text)
  ) {
    return AI_ERRORS.refusal
  }

  // Server-side fallback marks each handoff with a `fallback` content block
  // ({from:{model}, to:{model}}); the last one names who finished the answer.
  // Read it from the block, not final.model: on a mid-stream decline the
  // stream's message_start already named the requested model.
  let fallbackModel: string | undefined
  for (const block of blocks as unknown as { type: string; to?: { model?: string } }[]) {
    if (block.type === 'fallback' && block.to?.model) fallbackModel = block.to.model
  }

  const parts: AiContentPart[] = []
  for (const block of blocks) {
    if (block.type !== 'text') continue
    const citations = (block.citations ?? []) as AnthropicLocation[]
    parts.push({
      text: block.text,
      citations: citations.flatMap((c) => anthropicCitation(c) ?? [])
    })
  }
  return { ok: true, parts, usage, model: final.model, ...(fallbackModel && { fallbackModel }) }
}

interface OpenAiAnnotation {
  type: string
  url?: string
  title?: string | null
  end_index?: number
}

/** Split an OpenAI output_text on url_citation annotations (web-search
 *  sources), then run the quote contract on each slice so document citations
 *  survive alongside. Each web citation attaches to the slice ending at its
 *  end_index — the sentence it supports, mirroring Anthropic's block model. */
function partsFromAnnotatedText(text: string, annotations: OpenAiAnnotation[]): AiContentPart[] {
  const anns = annotations
    .filter((a) => a.type === 'url_citation' && typeof a.url === 'string')
    .sort((a, b) => (a.end_index ?? 0) - (b.end_index ?? 0))
  const parts: AiContentPart[] = []
  let last = 0
  for (const a of anns) {
    const end = Math.min(Math.max(a.end_index ?? 0, last), text.length)
    const sub = parseQuoteContract(text.slice(last, end))
    sub[sub.length - 1].citations.push({ kind: 'web', url: a.url!, title: a.title || a.url! })
    parts.push(...sub)
    last = end
  }
  const tail = text.slice(last)
  if (tail.trim() || parts.length === 0) parts.push(...parseQuoteContract(tail))
  return parts
}

/** Where a Responses request goes and how it is authorised. `plan` marks a
 *  request that runs on the reader's ChatGPT plan: the same public endpoint,
 *  with the sign-in's access token as the bearer (src/main/chatgpt-oauth.ts),
 *  `store: false` required, and failures of its own
 *  (developers.openai.com/siwc/token-sharing-open-source, read 2026-12-23). */
interface ResponsesTarget {
  url: string
  headers: Record<string, string>
  plan: boolean
}

export const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses'

/** What a refused plan request said: the API's error object, or the bare
 *  `{"detail": "…"}` a request gets when it is turned away before that */
function planError(body: string): { code: string; param: string; message: string } {
  try {
    const parsed = JSON.parse(body) as {
      detail?: unknown
      error?: { code?: unknown; param?: unknown; message?: unknown } | null
    }
    const text = (v: unknown): string => (typeof v === 'string' ? v : '')
    return {
      code: text(parsed.error?.code),
      param: text(parsed.error?.param),
      message: text(parsed.error?.message) || text(parsed.detail) || body.slice(0, 300)
    }
  } catch {
    return { code: '', param: '', message: body.slice(0, 300) }
  }
}

/** A plan failure by OpenAI's own code, or by the status where it gave none
 *  (0 = it came inside a stream). Null = nothing of the plan's: the ordinary
 *  provider rules name it. */
function planFailure(status: number, e: { code: string; param: string; message: string }): FileError | null {
  const message = e.message || e.code
  switch (e.code) {
    case 'subscription_sharing_usage_limit_exceeded':
      return AI_ERRORS.subscriptionLimit(message)
    case 'subscription_sharing_user_not_eligible':
      return AI_ERRORS.chatgptNotEligible(message)
    case 'subscription_sharing_usage_unavailable':
    case 'subscription_sharing_user_unavailable':
      return AI_ERRORS.chatgptUnavailable(message)
    case 'subscription_sharing_invalid_user':
      return AI_ERRORS.chatgptSessionExpired
    case 'model_not_found':
      return AI_ERRORS.chatgptNoModel(message)
    case 'subscription_sharing_unsupported_capability':
      return e.param === 'model' ? AI_ERRORS.chatgptNoModel(message) : null
  }
  if (status === 401) return AI_ERRORS.chatgptSessionExpired
  if (status === 403) return AI_ERRORS.chatgptRefused(message)
  if (status === 503) return AI_ERRORS.chatgptUnavailable(message)
  return null
}

/** Was the access token itself turned away? Then the caller renews it and asks
 *  once more (withChatgptTokens in src/main/chatgpt-renew.ts). */
export const chatgptTurnedAway = (result: AiChatResult): boolean =>
  'code' in result && result.code === 'ai-chatgpt-session-expired'

/** OpenAI Responses API (streaming SSE). The 'openai' provider lives here —
 *  Chat Completions has no server-side web_search tool; Azure deployments
 *  stay on chatOpenAiCompatible below. 'chatgpt' rides the same path with a
 *  different bearer and `plan` set. */
async function chatOpenAiResponses(
  target: ResponsesTarget,
  model: string,
  thinking: ThinkingLevel,
  req: AiChatRequest,
  emit: Emit,
  signal: AbortSignal,
  touch: () => void
): Promise<AiChatResult> {
  type InputPart =
    | { type: 'input_text'; text: string }
    | { type: 'input_image'; image_url: string }
  const input: { role: string; content: string | InputPart[] }[] = []
  const docTurns = documentTurns(req, 'responses')
  if (docTurns) {
    input.push({ role: 'user', content: docTurns.user })
    input.push({ role: 'assistant', content: docTurns.assistant })
  }
  for (const m of req.messages) {
    const images = m.images ?? []
    input.push({
      role: m.role,
      content:
        images.length > 0
          ? [
              ...images.map((img) => ({
                type: 'input_image' as const,
                image_url: `data:${img.mediaType};base64,${img.dataBase64}`
              })),
              { type: 'input_text' as const, text: m.text }
            ]
          : m.text
    })
  }

  const body: Record<string, unknown> = {
    model,
    instructions: assembledSystem(req, 'responses'),
    input,
    stream: true
  }
  if (target.plan) body.store = false
  if (webSearchEnabled(req)) body.tools = [{ type: 'web_search' }]
  if (OPENAI_REASONING_RE.test(model)) body.reasoning = { effort: openAiEffort(thinking, model) }

  // Same degrade-on-400 idea as the Anthropic path: when the model rejects a
  // parameter we added on a heuristic (reasoning effort, the web-search tool),
  // strip that parameter and retry rather than failing the whole question.
  let response: Response
  let tokenLimit: number | undefined
  for (let attempt = 0; ; attempt++) {
    response = await fetch(target.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...target.headers },
      body: JSON.stringify(body),
      signal
    })
    touch()
    tokenLimit = tokenLimitFromHeaders(response.headers) ?? tokenLimit
    if (response.ok && response.body) break
    const detail = await response.text().catch(() => '')
    if (target.plan) {
      const named = planFailure(response.status, planError(detail))
      if (named) return named
    }
    if (response.status === 400 && attempt < 2) {
      if ('reasoning' in body && /reasoning/i.test(detail)) {
        delete body.reasoning
        continue
      }
      if ('tools' in body && /web_search|tools?\b/i.test(detail)) {
        delete body.tools
        continue
      }
    }
    return providerFailure(`HTTP ${response.status}: ${detail.slice(0, 300)}`, {
      model,
      hadImages: carriesImages(req),
      headers: response.headers
    })
  }

  // Typed SSE events; each data payload carries its own `type`, so the
  // `event:` lines can be ignored. Text arrives as output_text.delta; the
  // completed event carries the full response (output items, usage, model).
  // One OpenAI backend sent it with `output: []` (the one behind the ChatGPT
  // plan until 2026-12, recorded in scripts/fixtures/streams/chatgpt-*.json):
  // the finished message was then only in its response.output_item.done event,
  // so every such item is kept as it lands.
  interface OutputPiece {
    type: string
    text?: string
    annotations?: OpenAiAnnotation[]
  }
  interface OutputItem {
    type: string
    content?: OutputPiece[]
  }
  interface FinalResponse {
    output?: OutputItem[]
    usage?: {
      input_tokens?: number
      output_tokens?: number
      input_tokens_details?: { cached_tokens?: number }
    }
    model?: string
    error?: { code?: string | null; message?: string } | null
    incomplete_details?: { reason?: string } | null
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finalResp: FinalResponse | null = null
  let failure: FileError | null = null
  const doneItems: OutputItem[] = []
  let streamedText = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    touch()
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (payload === '[DONE]') continue
      try {
        const parsed = JSON.parse(payload)
        switch (parsed.type) {
          case 'response.output_text.delta':
            if (typeof parsed.delta === 'string') {
              streamedText += parsed.delta
              emit(parsed.delta)
            }
            break
          case 'response.output_item.done':
            if (parsed.item && typeof parsed.item.type === 'string') doneItems.push(parsed.item)
            break
          case 'response.incomplete':
            // On the plan only `response.completed` is an answer (OpenAI's
            // docs); we set no output cap, so this is a filter or a fault
            if (target.plan) {
              failure =
                parsed.response?.incomplete_details?.reason === 'content_filter'
                  ? AI_ERRORS.refusal
                  : AI_ERRORS.streamAborted
              break
            }
            finalResp = parsed.response
            break
          case 'response.completed':
            finalResp = parsed.response
            break
          // The plan's limit can be reached after the answer has begun
          case 'response.failed':
          case 'error': {
            const err = parsed.type === 'error' ? parsed : parsed.response?.error
            const message = err?.message ?? AI_ERRORS.providerUnknown.error
            failure =
              (target.plan && planFailure(0, { code: err?.code ?? '', param: err?.param ?? '', message })) ||
              providerFailure(message, { model, hadImages: carriesImages(req) })
            break
          }
        }
      } catch {
        /* ignore malformed keep-alives */
      }
    }
  }
  if (failure) return failure
  if (!finalResp) return AI_ERRORS.streamAborted

  const parts: AiContentPart[] = []
  const items = finalResp.output?.length ? finalResp.output : doneItems
  for (const item of items) {
    if (item.type !== 'message') continue
    for (const piece of item.content ?? []) {
      if (piece.type !== 'output_text' || typeof piece.text !== 'string') continue
      parts.push(...partsFromAnnotatedText(piece.text, piece.annotations ?? []))
    }
  }
  // Last resort: text the user already watched stream in must not vanish
  // because no event carried the finished message — the answer as streamed,
  // quote contract parsed, without web annotations (those only ride items)
  if (parts.length === 0 && streamedText.trim()) parts.push(...parseQuoteContract(streamedText))
  if (parts.length === 0) parts.push({ text: '', citations: [] })
  return {
    ok: true,
    parts,
    usage: {
      inputTokens: finalResp.usage?.input_tokens ?? 0,
      outputTokens: finalResp.usage?.output_tokens ?? 0,
      cacheReadTokens: finalResp.usage?.input_tokens_details?.cached_tokens ?? 0,
      cacheWriteTokens: 0
    },
    model: finalResp.model ?? model,
    ...(tokenLimit ? { tokenLimit } : {})
  }
}

/** One element of a Chat Completions `content` list (Mistral's shape when
 *  reasoning is on; everyone else sends a string) */
type ContentChunk = { type?: unknown; text?: unknown; thinking?: unknown }

/** The text of a Chat Completions `content` value: the string itself, or the
 *  text chunks of a chunk list joined (a ThinkChunk's own `thinking` is such
 *  a list too). Anything else is "no text". */
function chunkText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return (content as ContentChunk[])
    .map((c) => (c?.type === 'text' && typeof c.text === 'string' ? c.text : ''))
    .join('')
}

/** Chat Completions path — Azure deployments and the compat provider (any
 *  OpenAI-compatible server: OpenRouter, Mistral, Groq, local Ollama/LM
 *  Studio); OpenAI proper goes through chatOpenAiResponses. No server-side
 *  web search here. Transport failures and non-SSE answers are handled in
 *  full because arbitrary endpoints fail in ways the hosted providers never
 *  do: nothing listening, a web page instead of an API, a server that
 *  ignores `stream: true` and answers with one JSON body. */
async function chatOpenAiCompatible(
  url: string,
  headers: Record<string, string>,
  model: string | null,
  thinking: ThinkingLevel,
  req: AiChatRequest,
  emit: Emit,
  signal: AbortSignal,
  touch: () => void
): Promise<AiChatResult> {
  type OpenAiPart =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
  const messages: { role: string; content: string | OpenAiPart[] }[] = [
    {
      role: 'system',
      content: assembledSystem(req, 'completions')
    }
  ]
  const docTurns = documentTurns(req, 'completions')
  if (docTurns) {
    messages.push({ role: 'user', content: docTurns.user })
    messages.push({ role: 'assistant', content: docTurns.assistant })
  }
  for (const m of req.messages) {
    const images = m.images ?? []
    messages.push({
      role: m.role,
      content:
        images.length > 0
          ? [
              ...images.map((img) => ({
                type: 'image_url' as const,
                image_url: { url: `data:${img.mediaType};base64,${img.dataBase64}` }
              })),
              { type: 'text' as const, text: m.text }
            ]
          : m.text
    })
  }

  const body: Record<string, unknown> = { messages, stream: true }
  if (model) body.model = model
  // gpt-5.6/gpt-6 reasoning control (harmless on models that ignore it)
  if (OPENAI_REASONING_RE.test(model ?? '')) body.reasoning_effort = openAiEffort(thinking, model ?? '')
  // Mistral's two-value domain: high or none (see MISTRAL_REASONING_RE) —
  // and none, whatever the level, for the model that cannot see an image
  // while it reasons (MISTRAL_BLIND_WHEN_REASONING_RE)
  else if (MISTRAL_REASONING_RE.test(model ?? ''))
    body.reasoning_effort =
      thinking === 'off' || (carriesImages(req) && MISTRAL_BLIND_WHEN_REASONING_RE.test(model ?? ''))
        ? 'none'
        : 'high'

  // Deployments name models we cannot inspect, so the reasoning heuristic can
  // misfire — a 400 blaming it gets one retry without, same net as the other paths.
  let response: Response
  let tokenLimit: number | undefined
  for (let attempt = 0; ; attempt++) {
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal
      })
    } catch (err) {
      // Aborts belong to the dispatcher's net (→ AI_ERRORS.aborted); anything
      // else here is transport-level — nothing listening, DNS, CORS — and
      // deserves its own name instead of a bare "fetch failed".
      if (signal.aborted) throw err
      let host = url
      try {
        host = new URL(url).host
      } catch {
        /* keep the raw url */
      }
      return AI_ERRORS.endpointUnreachable(host, err instanceof Error ? err.message : String(err))
    }
    touch()
    tokenLimit = tokenLimitFromHeaders(response.headers) ?? tokenLimit
    if (response.ok && response.body) break
    const detail = await response.text().catch(() => '')
    if (
      response.status === 400 &&
      attempt < 1 &&
      'reasoning_effort' in body &&
      /reasoning/i.test(detail)
    ) {
      delete body.reasoning_effort
      continue
    }
    return providerFailure(`HTTP ${response.status}: ${detail.slice(0, 300)}`, {
      model,
      hadImages: carriesImages(req),
      headers: response.headers
    })
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let fullText = ''
  let raw = ''
  let sawChunk = false
  let midStreamFailure: FileError | null = null
  const usage: AiUsage = { ...EMPTY_USAGE }
  const readUsage = (u: {
    prompt_tokens?: number
    completion_tokens?: number
    prompt_tokens_details?: { cached_tokens?: number }
  }): void => {
    usage.inputTokens = u.prompt_tokens ?? 0
    usage.outputTokens = u.completion_tokens ?? 0
    usage.cacheReadTokens = u.prompt_tokens_details?.cached_tokens ?? 0
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    touch()
    const text = decoder.decode(value, { stream: true })
    buffer += text
    // Only kept while the answer might turn out to be one non-SSE JSON body;
    // once real chunks flow there is no reason to hold the stream twice.
    if (!sawChunk) raw += text
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      sawChunk = true
      const payload = trimmed.slice(5).trim()
      if (payload === '[DONE]') continue
      try {
        const parsed = JSON.parse(payload)
        const delta: unknown = parsed.choices?.[0]?.delta?.content
        if (typeof delta === 'string' && delta) {
          fullText += delta
          emit(delta)
        } else if (Array.isArray(delta)) {
          // Mistral with reasoning on streams `content` as chunks — a
          // ThinkChunk ({type:'thinking', thinking:[{type:'text', text}]}) while
          // it reasons, then a TextChunk ({type:'text', text}) — and drops back
          // to plain strings for the rest of the answer (docs.mistral.ai/
          // capabilities/reasoning, 2026-10-05). Thinking is liveness, never
          // answer text; concatenating the array (what this did before) would
          // have printed «[object Object]» into the panel.
          for (const chunk of delta as ContentChunk[]) {
            if (chunk?.type === 'text' && typeof chunk.text === 'string' && chunk.text) {
              fullText += chunk.text
              emit(chunk.text)
            } else if (chunk?.type === 'thinking') {
              const thought = chunkText(chunk.thinking)
              if (thought) emit(thought, 'thinking')
            }
          }
        }
        // Reasoning models stream their thinking in a separate field —
        // OpenRouter normalizes it to `reasoning`, Moonshot/DeepSeek natively
        // say `reasoning_content`. Never answer text; forwarded as liveness
        // so the panel can say the model is working (Kimi K2.5 spends minutes
        // here before the first content delta).
        const reasoning: unknown =
          parsed.choices?.[0]?.delta?.reasoning ?? parsed.choices?.[0]?.delta?.reasoning_content
        if (typeof reasoning === 'string' && reasoning) emit(reasoning, 'thinking')
        // OpenRouter reports upstream-provider failures as an SSE event with
        // an error object — HTTP was long since 200 by then. Ignoring it (as
        // this parser once did) turns the failure into an empty "successful"
        // answer. Remembered rather than returned: a provider that recovers
        // and streams an answer anyway has not failed.
        const errMsg: unknown = parsed.error?.message ?? parsed.choices?.[0]?.error?.message
        if (typeof errMsg === 'string' && errMsg)
          midStreamFailure = providerFailure(errMsg, { model, hadImages: carriesImages(req) })
        if (parsed.usage) readUsage(parsed.usage)
      } catch {
        /* ignore malformed keep-alives */
      }
    }
  }
  if (!sawChunk) {
    // No SSE at all. Some minimal servers ignore `stream: true` and answer
    // with one complete Chat Completions JSON — accept that quietly. Anything
    // else (a web page, an unrecognisable body) gets the named code.
    try {
      const parsed = JSON.parse(raw)
      // A string, or Mistral's chunk list when reasoning was on (text chunks
      // only — the thinking is not the answer)
      const text = chunkText(parsed.choices?.[0]?.message?.content)
      if (text) {
        emit(text)
        if (parsed.usage) readUsage(parsed.usage)
        return {
          ok: true,
          parts: parseQuoteContract(text),
          usage,
          model: parsed.model ?? model ?? 'azure',
          ...(tokenLimit ? { tokenLimit } : {})
        }
      }
      if (typeof parsed?.error?.message === 'string')
        return providerFailure(parsed.error.message, { model, hadImages: carriesImages(req) })
    } catch {
      /* not JSON either */
    }
    return AI_ERRORS.endpointIncompatible
  }
  // A stream that carried no answer is not an empty answer. In order of what
  // we know: a mid-stream error event names the reason; otherwise the stream
  // ended without content (reasoning that consumed the whole budget, a cut
  // connection) — say that, never render a blank assistant turn as success.
  if (!fullText) return midStreamFailure ?? AI_ERRORS.streamAborted
  return {
    ok: true,
    parts: parseQuoteContract(fullText),
    usage,
    model: model ?? 'azure',
    ...(tokenLimit ? { tokenLimit } : {})
  }
}

async function chatMock(req: AiChatRequest, emit: Emit, signal: AbortSignal): Promise<AiChatResult> {
  const doc = req.document
  const imageCount = req.messages.reduce((n, m) => n + (m.images?.length ?? 0), 0)
  const answerA = imageCount
    ? `Dette er et testsvar fra mock-leverandøren. Jeg mottok ${imageCount} bilde${imageCount > 1 ? 'r' : ''} og ser innholdet`
    : 'Dette er et testsvar fra mock-leverandøren. Dokumentets innledning slår an tonen for resten av teksten'
  const answerB = doc
    ? ' og lenger ut i dokumentet utdypes dette med et konkret resonnement du kan hoppe rett til.'
    : '.'
  // Fake an external source so the chip UI is testable: always in 'on' mode,
  // in 'ask' mode only when the last user message looks like a search request
  const lastUser = [...req.messages].reverse().find((m) => m.role === 'user')
  const askedForWeb = /søk|search|nett|web/i.test(lastUser?.text ?? '')
  const searching = req.webSearch === 'on' || (req.webSearch === 'ask' && askedForWeb)
  const answerC = searching ? ' Et nettsøk bekrefter dette i en ekstern kilde.' : ''
  const full = answerA + answerB + answerC
  const parts: AiContentPart[] = doc
    ? [
        {
          text: answerA,
          citations: [
            { kind: 'char', start: 0, end: Math.min(90, doc.text.length), citedText: doc.text.slice(0, 90) }
          ]
        },
        {
          text: answerB,
          citations: [
            {
              kind: 'char',
              start: Math.floor(doc.text.length * 0.4),
              end: Math.min(Math.floor(doc.text.length * 0.4) + 120, doc.text.length),
              citedText: doc.text.slice(Math.floor(doc.text.length * 0.4), Math.floor(doc.text.length * 0.4) + 120)
            }
          ]
        }
      ]
    : [{ text: answerA + answerB, citations: [] }]
  if (answerC) {
    parts.push({
      text: answerC,
      citations: [{ kind: 'web', url: 'https://example.org/kilde', title: 'Eksempelkilde (mock)' }]
    })
  }
  // Streamed the way Anthropic streams it — block, citations, words — so the
  // chips appear while the mock answer is being written, as they do for real
  for (const delta of partsAsDeltas(parts, (text) => text.split(/(?<= )/))) {
    if (signal.aborted) return AI_ERRORS.aborted
    emit(delta.text, delta.kind, delta.citation)
    if (!delta.kind) await new Promise((resolve) => setTimeout(resolve, 12))
  }
  return {
    ok: true,
    parts,
    usage: {
      inputTokens: doc ? Math.ceil(doc.text.length / 4) : 50,
      outputTokens: Math.ceil(full.length / 4),
      cacheReadTokens: 0,
      cacheWriteTokens: 0
    },
    model: 'mock-1'
  }
}

// ---------- OpenCode (issue #154) ----------

/** What identifies us to a service that asks its clients to say who they are */
export const DEFAULT_USER_AGENT = 'PDF-Scholar'

const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/

/** The two headers OpenCode asks of a client using a subscription key
 *  (opencode.ai/docs/console/go § «Where can I use it?», read 2026-11-26): a
 *  stable id per conversation in `x-opencode-session`, which they route and
 *  cache prompts by, and a User-Agent naming the client rather than an HTTP
 *  library. Sent ONLY when the custom endpoint is theirs — any other server
 *  gets the request it always got. The session id comes from the renderer and
 *  is untrusted input: anything but a short plain token is replaced by a fresh
 *  one, which costs the cache and nothing else. A browser may ignore the
 *  User-Agent (the extension); it is not an error there. */
export function opencodeHeaders(
  baseUrl: string,
  sessionId: unknown,
  userAgent?: string
): Record<string, string> {
  let host: string
  try {
    host = new URL(baseUrl).hostname.toLowerCase()
  } catch {
    return {}
  }
  if (host !== 'opencode.ai' && !host.endsWith('.opencode.ai')) return {}
  return {
    'x-opencode-session':
      typeof sessionId === 'string' && SESSION_ID_RE.test(sessionId)
        ? sessionId
        : globalThis.crypto.randomUUID(),
    'user-agent': userAgent?.trim() || DEFAULT_USER_AGENT
  }
}

// ---------- Dispatcher ----------

/** How long a provider may stay completely silent — no response headers, no
 *  stream chunk, no delta — before the request is given up as stalled. This
 *  is an IDLE window, reset by every sign of life (see `touch` in
 *  runProviderChat), so a long answer that keeps streaming is never cut; it
 *  only fires when nothing at all has arrived. 90 s is well past the slowest
 *  first word observed live (Gemini Flash-Lite, 37 s under load, 2026-08-18)
 *  and short enough that a half-open connection — a region-blocked endpoint
 *  behind a VPN, where the fetch neither answers nor fails — ends in a named
 *  error instead of a panel that spins until the app is closed. */
export const AI_IDLE_TIMEOUT_MS = 90_000

export interface ProviderChatParams {
  provider: AiProviderId
  /** Decrypted/plaintext key for the chosen provider (empty for mock, and
   *  allowed empty for compat — local servers have no keys). For 'chatgpt' the
   *  sign-in's ACCESS token, fresh: renewing it is the caller's job. */
  key: string
  models: Record<AiProviderId, string>
  azure: { endpoint: string; deployment: string; apiVersion: string }
  compat: { baseUrl: string }
  /** How we name ourselves where a service asks (`opencodeHeaders`); the
   *  platform adds its version. Absent = DEFAULT_USER_AGENT. */
  userAgent?: string | undefined
  thinking: ThinkingLevel
  /** Live model catalog (capability data for request shaping); absent or empty
   *  falls back to the per-family heuristics */
  catalog?: AiModelCatalog
  req: AiChatRequest
  emit: Emit
  signal: AbortSignal
  /** Idle window override (tests); absent = AI_IDLE_TIMEOUT_MS */
  idleTimeoutMs?: number
}

/** Route a chat request to the configured provider. The caller is responsible
 *  for having a key when the provider is not mock (each platform reports the
 *  missing-key case in its own words); this only validates provider-specific
 *  extras (Azure endpoint/deployment). Aborts surface as AI_ERRORS.aborted. */
export async function runProviderChat(params: ProviderChatParams): Promise<AiChatResult> {
  const { provider, key, models, azure, compat, catalog, req, emit: rawEmit, signal: outerSignal } = params
  // The level this model takes (thinkingLevels): a preference saved on another
  // model is brought to the nearest one. «Off» goes through as it is - each
  // path already says it the way its model takes it, or as its lowest effort.
  const thinking =
    params.thinking === 'off'
      ? 'off'
      : effectiveThinking(
          provider,
          models[provider],
          params.thinking,
          provider === 'anthropic' ? remoteModel(catalog, 'anthropic', models.anthropic)?.caps : undefined
        )
  const openAiTarget: ResponsesTarget = {
    url: OPENAI_RESPONSES_URL,
    headers: { authorization: `Bearer ${key}` },
    plan: provider === 'chatgpt'
  }

  // The watchdog. The provider paths get an INTERNAL signal: the caller's
  // abort (Stop) and the idle timeout both fire it, and the race below
  // settles this call even when the underlying fetch/stream never does —
  // a stalled connection used to leave the panel busy forever, because Stop
  // only sent a signal the hung transport never acted on and nothing timed
  // out. Every sign of life (response headers, a stream chunk, a delta)
  // re-arms the idle timer via `touch`/the wrapped emit, so steady streaming
  // is never cut. Deltas after the race has settled are dropped: the panel
  // has already moved on.
  const controller = new AbortController()
  const signal = controller.signal
  let settled = false
  let timedOut = false
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let rejectWatchdog: (err: Error) => void = () => {}
  const watchdog = new Promise<never>((_resolve, reject) => {
    rejectWatchdog = reject
  })
  // The race subscribes to this promise; the extra catch only covers the
  // window before the race starts, so an early abort is never "unhandled".
  watchdog.catch(() => {})
  const armIdleTimer = (): void => {
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      timedOut = true
      controller.abort()
      rejectWatchdog(new Error('ai idle timeout'))
    }, params.idleTimeoutMs ?? AI_IDLE_TIMEOUT_MS)
  }
  const touch = (): void => {
    if (!settled) armIdleTimer()
  }
  const emit: Emit = (text, kind, citation) => {
    if (settled) return
    armIdleTimer()
    rawEmit(text, kind, citation)
  }
  const onOuterAbort = (): void => {
    controller.abort()
    rejectWatchdog(new Error('ai aborted'))
  }
  if (outerSignal.aborted) onOuterAbort()
  else outerSignal.addEventListener('abort', onOuterAbort, { once: true })
  armIdleTimer()

  const dispatch = async (): Promise<AiChatResult> => {
    // A picture in the question, and a model known to be text-only (from
    // OpenRouter's modalities, Ollama's capabilities, or by name): say so here
    // rather than sending the images off to be refused. An unknown model still
    // gets to try and be told no by the provider.
    if (carriesImages(req) && isCatalogProvider(provider)) {
      const id = models[provider]?.trim() ?? ''
      if (id && !modelReadsImages(provider, id, catalog))
        return AI_ERRORS.modelNoImages(id)
    }
    // The first-class hosted services (OpenRouter, Gemini, xAI, Mistral,
    // Groq): fixed base URL, Bearer key, shared Chat Completions path. Their
    // model lists are live-fetched, so an empty model means "not picked yet"
    // — a named, one-click-fixable state, not a config failure.
    if (isCompatService(provider)) {
      const model = models[provider].trim()
      if (!model) return AI_ERRORS.modelUnchosen
      return await chatOpenAiCompatible(
        `${COMPAT_SERVICES[provider].baseUrl}/chat/completions`,
        { authorization: `Bearer ${key}` },
        model,
        thinking,
        req,
        emit,
        signal,
        touch
      )
    }
    switch (provider) {
      case 'anthropic': {
        const caps = remoteModel(catalog, 'anthropic', models.anthropic)?.caps
        return await chatAnthropic(key, models.anthropic, thinking, caps, req, emit, signal, touch)
      }
      case 'openai':
      case 'chatgpt':
        return await chatOpenAiResponses(openAiTarget, models[provider], thinking, req, emit, signal, touch)
      case 'azure': {
        const endpoint = azure.endpoint.replace(/\/+$/, '')
        if (!endpoint || !azure.deployment) {
          return AI_ERRORS.azureUnconfigured
        }
        const apiVersion = azure.apiVersion.trim() || DEFAULT_AZURE_API_VERSION
        return await chatOpenAiCompatible(
          `${endpoint}/openai/deployments/${azure.deployment}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`,
          { 'api-key': key },
          null,
          thinking,
          req,
          emit,
          signal,
          touch
        )
      }
      case 'compat': {
        // Any OpenAI-compatible server. Key optional (local servers have
        // none); base URL + model id are the readiness bar, mirrored by the
        // hasKey views on both platforms.
        const baseUrl = compat.baseUrl.trim().replace(/\/+$/, '')
        const model = models.compat.trim()
        if (!baseUrl || !model) return AI_ERRORS.compatUnconfigured
        return await chatOpenAiCompatible(
          `${baseUrl}/chat/completions`,
          {
            ...(key ? { authorization: `Bearer ${key}` } : {}),
            ...opencodeHeaders(baseUrl, req.sessionId, params.userAgent)
          },
          model,
          thinking,
          req,
          emit,
          signal,
          touch
        )
      }
      case 'mock':
        return await chatMock(req, emit, signal)
    }
    return AI_ERRORS.providerUnknown
  }
  try {
    return await Promise.race([dispatch(), watchdog])
  } catch (err) {
    if (timedOut) return AI_ERRORS.timedOut
    if (outerSignal.aborted) return AI_ERRORS.aborted
    return providerFailure(err instanceof Error ? err.message : String(err), {
      model: models[provider],
      hadImages: carriesImages(req),
      // The Anthropic path throws (SDK) rather than returning — its APIError
      // carries the response headers, which is where that provider's
      // per-minute token ceiling is published.
      headers: (err as { headers?: unknown } | null)?.headers
    })
  } finally {
    settled = true
    clearTimeout(idleTimer)
    outerSignal.removeEventListener('abort', onOuterAbort)
  }
}
