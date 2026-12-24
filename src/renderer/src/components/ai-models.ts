// The provider/model catalogue: which providers exist, which models each one
// offers, what a model is called in the UI, and where its spending cap lives.
// Pure data plus formatting/merge helpers — no JSX, no state.
//
// Its own file because three separate surfaces read it (the key manager, the
// header chip's quick menu, and the panel header's model name) and because it
// is the part of the AI code with an external maintenance cadence: model ids
// churn with the providers. The curated list below is the shipped baseline;
// at runtime it is merged with the live catalog fetched from the providers
// (modelOptions below), so new models appear without an app update and retired
// ones get flagged. Refresh workflow for the curated data: docs/MODEL-UPDATE.md
// (`npm run check:models` reports the drift).
import type { AiModelCatalog, AiProviderId, ThinkingLevel } from '../../../shared/types'
import { curateRemoteModels, isLocalEndpoint, modelReadsImages, remoteModel } from '../../../shared/ai-model-catalog'
import type { CatalogProviderId } from '../../../shared/ai-model-catalog'
import { isCompatService } from '../../../shared/ai-provider-profile'
import { t } from '../i18n'
import type { MsgKey } from '../i18n'

/** The catalog id for a provider, or null for those that have no live list
 *  (Azure is per-account, mock is fake). Everything else live-fetches; the
 *  ChatGPT plan's list is per account, and only the desktop can ask for it. */
const catalogId = (p: AiProviderId): CatalogProviderId | null =>
  p === 'azure' || p === 'mock' ? null : p

// Display order is RANKED by likelihood of preferred use (general global
// usage patterns — Emil's call 2026-08-03), NOT alphabetical and NOT the
// order the providers were added. The app's default provider is a separate
// product decision and does not move with this list.
export const providerLabels = (): { id: AiProviderId; label: string }[] => [
  { id: 'openai', label: 'OpenAI' },
  { id: 'chatgpt', label: t('ai.providerChatgpt') },
  { id: 'anthropic', label: 'Claude (Anthropic)' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'azure', label: 'Azure OpenAI' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'xai', label: 'xAI (Grok)' },
  { id: 'mistral', label: 'Mistral' },
  { id: 'groq', label: 'Groq' },
  { id: 'compat', label: t('ai.providerCompat') },
  { id: 'mock', label: t('ai.providerMock') }
]

/** Base-URL presets for the compat provider — since the hosted services
 *  became first-class key slots (fase 10.3) only the LOCAL servers live
 *  here, plus whatever URL the user types. `modelHint` is only a placeholder
 *  example for the model-id field, never sent anywhere. Verified monthly
 *  (docs/MAINTENANCE.md row 4). */
export const compatPresets = (): { label: string; url: string; modelHint: string }[] => [
  { label: `Ollama (${t('ai.localTag')})`, url: 'http://localhost:11434/v1', modelHint: 'llama3.1' },
  { label: `LM Studio (${t('ai.localTag')})`, url: 'http://localhost:1234/v1', modelHint: 'qwen2.5-7b-instruct' }
]

// Curated, verified model lists (see docs/agent-notes/modeller-api.md),
// ordered by capability (heaviest first) with clean names only — the
// descriptor lives in `hint`, shown as the option's hover tooltip so the
// list stays clean without leaving new users guessing. `label` is the
// dropdown text; `short` is for the compact header chip (never the raw
// hyphenated id).
//
// These lists are the WHOLE menu for their provider (modelOptions below):
// a model is offered because we verified it against our request parameters,
// never because the provider happens to list it — offering fewer models that
// work beats offering everything (Emil, 2026-08-12). Kept current by the
// scheduled review in docs/MODEL-UPDATE.md; deliberately short — current
// generation only, no retired or dated-snapshot ids.
//
// Before adding an entry, read "Curation rules" at the top of
// docs/MODEL-UPDATE.md: ~7 models per provider, image-in/text-out models only,
// and a `short` that fits ~85px of header chip.
export const MODELS: Record<
  AiProviderId,
  { id: string; label: string; short: string; hint?: MsgKey }[]
> = {
  anthropic: [
    // Fable 5.2 replaced Fable 5.1 in the same slot 2026-11-09 (launched
    // 2026-11-09; Fable 5.1 moved to Anthropic's "Legacy models" list, still
    // served — a stored Fable 5.1 selection stays pickable). Cheaper than 5.1
    // ($8/$40 vs $10/$50), same 1M context, same always-on adaptive thinking
    // and default effort `high` — the family regexes match on the bare
    // "fable" substring, so no code change was needed for the swap itself.
    { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', short: 'Fable 5.2', hint: 'ai.modelHintHeaviest' },
    // Opus 5.5 replaced Opus 5 in the same slot 2026-09-26 (launched
    // 2026-09-22; Opus 5 moved to "Legacy models", still served) and became
    // the default 2026-09-27 (Emil) — the «Anbefalt» hint follows the default.
    // Opus 5.6 replaced it in both (menu and default) 2026-12-22 (Emil; launched
    // 2026-12-21, same $4/$20 and 1M). A stored 5.5 selection stays pickable.
    { id: 'claude-opus-5-6', label: 'Claude Opus 5.6', short: 'Opus 5.6', hint: 'ai.modelHintRecommended' },
    // Sonnet 5.5 replaced Sonnet 5 in the same slot 2026-10-05 (launched
    // 2026-09-28; Sonnet 5 moved to "Legacy models", still served — a stored
    // Sonnet 5 selection stays pickable). Same price and context as Sonnet 5.
    // Sonnet 5.6 took the slot 2026-12-22 (launched 2026-12-21, same $2/$10 and
    // 1M). Unlike 5.5 it cannot turn thinking off at all.
    { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', short: 'Sonnet 5.6', hint: 'ai.modelHintValue' },
    // Haiku 5.5 replaced Haiku 4.5 in the same slot 2026-10-12 (launched
    // 2026-10-07; Haiku 4.5 moved to Anthropic's "Legacy models" list, still
    // served — a stored Haiku 4.5 selection stays pickable). Unlike Haiku 4.5
    // it has adaptive thinking + the effort parameter, like the rest of the
    // 5.x lineup, and a 1M (not 200K) context window — see ai-chat.ts.
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', short: 'Haiku 5.5', hint: 'ai.modelHintFast' }
  ],
  openai: [
    // GPT-6 Astra (launched 2026-09-03) is a new top tier. GPT-6 Sol and Luna
    // (launched 2026-09-22) replaced their 5.6 namesakes 2026-09-26, and Sol
    // became the default 2026-09-27 (Emil). There is no GPT-6 Terra; 5.6 Terra
    // left the menu with the default, being both older and pricier than 6 Sol
    // ($2/$12 against $2/$10) — a stored Terra selection stays pickable
    // GPT-6.2 Astra and GPT-6.2 Sol (launched 2026-11-17) replaced GPT-6
    // Astra and GPT-6.1 Sol 2026-11-19. Each is dominated outright: 6.2 Astra
    // is the stronger model at $8/$40 against 6 Astra's $10/$50, and 6.2 Sol
    // costs exactly what 6.1 Sol did ($2/$10). Text+image in, text out, 922K
    // input; both 400 on `reasoning.effort: "none"` (OPENAI_ALWAYS_REASONS_RE).
    // 6.2 Sol dominates GPT-6 Sol at the same price too, and became the
    // default the same day (Emil), so 6 Sol left the menu with it.
    // Stored 6 Astra / 6.1 Sol / 6 Sol selections stay pickable.
    //
    // GPT-6.3 Astra (launched 2026-12-11 — openai.com/index/introducing-
    // gpt-6-3-astra, techcrunch/venturebeat coverage same day; verified
    // against developers.openai.com/api/docs/models/gpt-6.3-astra,
    // 2026-12-15) replaced GPT-6.2 Astra in the same slot: same price
    // ($8/$40), same context (1.05M total / 922K input / 128K output → same
    // 900_000 floor), same modalities (text+image+audio in, text out —
    // curated rule #2 met), same `reasoning.effort` low/medium/high/xhigh/max
    // with NO `none` (OPENAI_ALWAYS_REASONS_RE and OPENAI_XHIGH_MAX_RE in
    // ai-provider-profile.ts both updated). A stronger model at the same
    // price dominates outright, same pattern as every earlier same-slot
    // flagship swap (GPT-6 Astra → 6.1 Sol → 6.2 Astra, etc.). GPT-6.2 Astra
    // itself shows no deprecation notice — still served, so a stored
    // selection stays pickable (kept in the context-floor table below).
    //
    // On the `chatgpt` list below too: 9/9 live on Emil's signed-in plan
    // 2026-12-16, over the route the plan had then. The API account had no
    // credit for a live run of its own.
    { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', short: 'GPT-6.3 Astra', hint: 'ai.modelHintHeaviest' },
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', short: 'GPT-6.2 Sol', hint: 'ai.modelHintRecommended' },
    // GPT-6.1 Terra added 2026-11-02: between Sol and Luna ($1/$5 against
    // $2/$10 and $0.10/$0.50, developers.openai.com/api/docs/models/
    // gpt-6.1-terra), text+image in, text out, `reasoning.effort` none..max.
    // Not dominated by either neighbour, so it earns the seat. Verified 9/9
    // through the ChatGPT plan's former backend (the same Responses request
    // shaping); the API account had no credit for a live run of its own.
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', short: 'GPT-6.1 Terra', hint: 'ai.modelHintValue' },
    { id: 'gpt-6-luna', label: 'GPT-6 Luna', short: 'GPT-6 Luna', hint: 'ai.modelHintFast' }
  ],
  // What a ChatGPT plan serves is the account's own list, narrower than the
  // API's; an id missing from it gets the menu's warning (fetchPlanModels).
  // Since 2026-12-23 the plan is reached through OpenAI's own sign-in and the
  // public Responses endpoint. EVERY check below was made on the Codex backend
  // used before that: run `npm run test:live -- --provider=chatgpt` on a new
  // sign-in before trusting them again.
  // The first three verified live against a signed-in Pro plan 2026-09-27
  // (7/7 each). gpt-5.4-mini was
  // refused there: «The 'gpt-5.4-mini' model is not supported when using
  // Codex with a ChatGPT account.» gpt-5.5 answers too but is last
  // generation — out of the menu by the current-generation-only rule, and a
  // stored 5.5 selection stays pickable (the menu keeps stored ids).
  // GPT-6.1 Sol and GPT-6.1 Terra added 2026-11-01, each 9/9 live against
  // Emil's signed-in plan (one early report had Sol refused on a ChatGPT
  // account right after launch, hence the live check before listing). Terra
  // is not in the API list above: the API account had no credit to verify it.
  // GPT-6.2 Astra and Sol replaced 6 Astra, 6.1 Sol and 6 Sol 2026-11-19, as
  // in the API list above — each 9/9 live on Emil's signed-in plan AND on the
  // API — and 6.2 Sol became the default (Emil), so «Anbefalt» moved with it.
  chatgpt: [
    { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', short: 'GPT-6.3 Astra', hint: 'ai.modelHintHeaviest' },
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', short: 'GPT-6.2 Sol', hint: 'ai.modelHintRecommended' },
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', short: 'GPT-6.1 Terra', hint: 'ai.modelHintValue' },
    { id: 'gpt-6-luna', label: 'GPT-6 Luna', short: 'GPT-6 Luna', hint: 'ai.modelHintFast' }
  ],
  azure: [],
  // Hosted-service lineups verified against provider docs 2026-08-12/13
  // (docs/agent-notes/modeller-api.md has the sources and open questions)
  gemini: [
    // Gemini 4 Carbon added 2026-11-16 ("most capable reasoning model",
    // aistudio.google.com/docs/models/gemini-4-carbon) above Argon — Argon's
    // own page now calls itself faster/cheaper "compared to Gemini 4 Carbon"
    // with no deprecation notice, so this is a new top tier, not a
    // replacement (same pattern as GPT-6 Astra above the Sol/Terra/Luna
    // trio). Same unified 1,048,576 input+output budget as Argon — same
    // 900_000 context floor further down this file. Text+image/video/audio/
    // PDF in, text out (curated rule #2 met). `reasoning_effort` is NOT
    // verified for this id — the OpenAI-compat mapping table
    // (aistudio.google.com/docs/openai) still has no Carbon column, so no
    // reasoning parameter is sent for it (see ai-provider-profile.ts); open
    // question in modeller-api.md.
    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', short: 'Gemini 4 Carbon', hint: 'ai.modelHintHeaviest' },
    // Gemini 4 Neon added 2026-11-23, alongside Carbon/Hydrogen — Google's own
    // page calls it "frontier-level intelligence with fast end-to-end task
    // completion" (no "most capable" superlative, unlike Carbon's own page) and
    // prices it between the two ($3/$15 flat vs Carbon's $2/$10 through
    // 2026-11-30 then $4/$20, and Hydrogen's $1.50/$7.50 flat) — not dominated
    // by either neighbour on price alone, same pattern as GPT-6.1 Terra earning
    // its OpenAI seat. Same shared 1,048,576 input+output budget as
    // Carbon/Argon/Hydrogen → same 900K floor. Text+image/video/audio/PDF in,
    // text out (curated rule #2 met). `reasoning_effort` VERIFIED the same way
    // Hydrogen was: aistudio.google.com/docs/openai's generic "Gemini 4" column
    // names `gemini-4-neon` by id in its `xhigh` cell (alongside Hydrogen), so
    // treated as covered by the whole low/medium/high/xhigh column — added to
    // OPENAI_REASONING_RE/OPENAI_ALWAYS_REASONS_RE (ai-provider-profile.ts) as
    // a literal id, no `none` (page: reasoning "cannot be turned off for ...
    // Gemini 4 models"). See docs/agent-notes/modeller-api.md for the full note.
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon', short: 'Gemini 4 Neon', hint: 'ai.modelHintCapable' },
    // Gemini 4 Argon (curated 2026-10-19) left the menu 2026-11-17 (Emil):
    // it costs exactly what Carbon costs ($2/$10, $4/$20 from 2026-12-01) and
    // Carbon is the more capable of the two, so no axis is left on which
    // Argon earns a seat — the state-of-the-art rule. Still served, not
    // deprecated: a stored selection stays pickable, and its context floor
    // and reasoning rules stay in place further down / in
    // ai-provider-profile.ts.
    //
    // Gemini Helium replaced Gemini 4 Hydrogen in the same slot 2026-12-21.
    // Google's own migration guide says it outright: "Gemini Helium succeeds
    // Gemini Hydrogen for high-volume workloads, parallel subagents, computer
    // use, coding" (aistudio.google.com/docs/whats-new-gemini-helium) — same
    // price ($1.50/$7.50, same free tier, aistudio.google.com/docs/pricing),
    // same shared 1,048,576 input+output budget as Carbon/Argon/Neon → same
    // 900K floor further down this file. Text+image/video/audio/PDF in, text
    // out (curated rule #2 met). `reasoning_effort` VERIFIED: the OpenAI-compat
    // mapping table (aistudio.google.com/docs/openai) names `gemini-helium` in
    // BOTH the `minimal` cell (the only Gemini 4 model where it doesn't 400)
    // and the `xhigh` cell (with Neon and Hydrogen) — added to
    // OPENAI_REASONING_RE/OPENAI_ALWAYS_REASONS_RE and XHIGH_AT
    // (ai-provider-profile.ts) as a literal id, no `none` (same "cannot be
    // turned off" wording as the rest of the Gemini 4 family). Hydrogen itself
    // carries no deprecation notice — still served, so a stored selection
    // stays pickable (kept in the context-floor table and both regexes
    // below). See docs/agent-notes/modeller-api.md for the full note.
    { id: 'gemini-helium', label: 'Gemini Helium', short: 'Gemini Helium', hint: 'ai.modelHintRecommended' },
    { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro', short: 'Gemini 3.1 Pro', hint: 'ai.modelHintCapable' },
    // Gemini 3.8 Flash left the menu 2026-12-22 (Emil): Helium is newer, takes
    // more reasoning levels and costs the same from 2027-01-01. Still served: a
    // stored selection stays pickable, and its context floor below stays.
    // `short` drops "Flash-" — the full name is the widest label in the whole
    // catalogue and the only one the header chip still cannot fit at the
    // default panel width. The menu keeps the provider's own name.
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', short: 'Gemini 3.5 Lite', hint: 'ai.modelHintFast' }
  ],
  xai: [
    // Grok 4.7 replaced 4.6 in the same slot 2026-09-26 (launched 2026-09-21)
    { id: 'grok-4.7', label: 'Grok 4.7', short: 'Grok 4.7', hint: 'ai.modelHintCapable' },
    { id: 'grok-4.3', label: 'Grok 4.3', short: 'Grok 4.3', hint: 'ai.modelHintRecommended' }
  ],
  // Mistral's API ids are the model name plus a YYMM date (`mistral-medium-2604`),
  // with a `-latest` alias beside each. Until 2026-10-05 this list carried the
  // documentation's URL slugs (`mistral-medium-3-5-26-04`) instead — ids the
  // API never served, so every Mistral question failed with «model not found».
  // Verified against the live /v1/models listing fetched with Emil's key the
  // same day (docs/agent-notes/modeller-api.md, review 2026-10-05), then one
  // real question each through `test:live`. Medium 3.5 is Mistral's frontier
  // model (7/7). Ministral 3 14B is the fast seat (7/7, image read, no
  // reasoning parameter). Two of Mistral's own were tried and left out:
  // Mistral Large 3 (`mistral-large-2512`) is paid-tier only on the API (HTTP
  // 403 «not available in your subscription tier» on the owner's account, and
  // absent from that tier's listing), and Mistral Small 4 (`mistral-small-2603`)
  // goes blind to images while it reasons and called a red square «a blank
  // document» under the assistant's prompt even with reasoning off — 6/7 twice.
  // Mistral Large 4 added 2026-11-02 (Public Preview since 2026-10-06, model
  // card docs.mistral.ai/models/mistral-large-4-0.md: text+image in, reasoning
  // and text out, $0.70/$2.10). The id the live /v1/models lists and that
  // answered is `mistral-large-4` (`mistral-large-4-0` is listed too). 9/9 in
  // test:live with Emil's key — the image read «Rød», which is exactly where
  // Large 3 fell. No reasoning_effort is sent (undocumented for it; Large 3
  // rejected the parameter with a 400), it reasons on its own before answering.
  // Mistral Medium 3.5 (`mistral-medium-2604`) removed from the curated list
  // 2026-11-02: docs.mistral.ai/models/mistral-medium-3-5-26-04 now carries
  // «This model is deprecated. Use Mistral Large 4 for new integrations.»
  // (deprecation date 10/31/2026 — already past — retirement 4/30/2027; the
  // lifecycle page, docs.mistral.ai/inference/model-lifecycle, confirms a
  // deprecated model keeps answering until retirement). Kept in the
  // context-floor table further down, and in MISTRAL_REASONING_RE/
  // MISTRAL_BLIND_WHEN_REASONING_RE, for a stored selection — same pattern as
  // every other same-slot replacement in this file.
  // Mistral 5 Flash and Nano added 2026-12-22 (public preview; text+image in),
  // 9/9 each in test:live with Emil's key. $0.21/$0.60 and $0.105/$0.30 per
  // MTok (docs.mistral.ai/inference/pricing). Nano took Ministral 3 14B's fast
  // seat: newer generation, half the input price. No reasoning_effort is sent —
  // none is documented for either.
  mistral: [
    { id: 'mistral-large-4', label: 'Mistral Large 4', short: 'Mistral Large 4', hint: 'ai.modelHintCapable' },
    { id: 'mistral-5-flash', label: 'Mistral 5 Flash', short: 'Mistral 5 Flash', hint: 'ai.modelHintValue' },
    { id: 'mistral-5-nano', label: 'Mistral 5 Nano', short: 'Mistral 5 Nano', hint: 'ai.modelHintFast' }
  ],
  // Groq's PRODUCTION tier only (their own designation) — the Llama pair was
  // deprecated 2026-06-17 with gpt-oss as the named replacement. Both take
  // text only; the menu says so and the image tools are off (2026-12-22, Emil)
  groq: [
    { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', short: 'GPT-OSS 120B', hint: 'ai.modelHintRecommended' },
    { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', short: 'GPT-OSS 20B', hint: 'ai.modelHintFast' }
  ],
  // No curated list where the endpoint IS the catalogue: OpenRouter is an
  // aggregator (hundreds of models is the product) and compat is whatever
  // server the user pointed us at — the live /models fetch fills those menus
  openrouter: [],
  compat: [],
  mock: [{ id: 'mock-1', label: 'Testmodell (mock)', short: 'Testmodell' }]
}

/** Fallback default per provider when no model is stored yet. Mirrors main's
 *  storage defaults — MODELS is display-ordered by capability, so [0] is the
 *  heaviest model, NOT the default. */
export const DEFAULT_MODELS: Partial<Record<AiProviderId, string>> = {
  anthropic: 'claude-opus-5-6',
  openai: 'gpt-6.2-sol',
  chatgpt: 'gpt-6.2-sol'
}

/** One entry in a model dropdown: the curated list merged with the live
 *  catalog. `missing` = curated/selected id no longer listed by the provider
 *  (probably retired — the UI marks it); `curated` = shipped entry with a
 *  hand-written label and hint, as opposed to a live-discovered id. */
export interface ModelOption {
  id: string
  label: string
  short: string
  hint?: MsgKey
  curated: boolean
  missing: boolean
}

/** The dropdown list for a provider. A provider with a curated list shows
 *  EXACTLY that list — live-discovered models are not appended, because a new
 *  id is a model whose parameters nobody has verified yet (the scheduled
 *  review in docs/MODEL-UPDATE.md adds it once someone has). The live catalog
 *  still speaks here in one way: a curated id the provider no longer lists is
 *  flagged (probably retired — the UI marks it ⚠).
 *
 *  Providers with no curated list (OpenRouter, compat) are the opposite by
 *  design: the endpoint IS the catalogue, so the live fetch fills the menu —
 *  but a catalogue of 409 is not a menu, so a long self-describing list is put
 *  through `curateRemoteModels` first (docs/MODEL-UPDATE.md § Curation rules).
 *  `all` skips that selection: the menu passes it while the user is typing in
 *  the filter field, which is what keeps every model REACHABLE by name even
 *  though only the selection is offered.
 *  For compat, pass the configured base URL: the snapshot remembers which
 *  endpoint it came from, and a list fetched from another server must not
 *  show against this one. */
export function modelOptions(
  provider: AiProviderId,
  catalog?: AiModelCatalog,
  compatBaseUrl?: string,
  opts?: { all?: boolean }
): ModelOption[] {
  const curated = MODELS[provider] ?? []
  const remote =
    provider === 'compat'
      ? catalog?.compat &&
        catalog.compat.baseUrl === (compatBaseUrl ?? '').trim().replace(/\/+$/, '')
        ? catalog.compat
        : undefined
      : provider === 'anthropic' || provider === 'openai' || provider === 'chatgpt' || isCompatService(provider)
        ? catalog?.[provider]
        : undefined
  if (curated.length > 0) {
    if (!remote) return curated.map((m) => ({ ...m, curated: true, missing: false }))
    // Gemini's compat listing prefixes ids with "models/" while chat accepts
    // the bare id — normalize so the retirement flag never fires on a prefix
    const remoteIds = new Set(remote.models.map((m) => m.id.replace(/^models\//, '')))
    return curated.map((m) => ({ ...m, curated: true, missing: !remoteIds.has(m.id) }))
  }
  if (!remote) return []
  const local = Boolean(
    provider === 'compat' && catalog?.compat && isLocalEndpoint(catalog.compat.baseUrl)
  )
  // «lokal»-merke: models served from a loopback endpoint say so in the list
  // (the short chip name stays clean)
  const localSuffix = local ? ` · ${t('ai.localTag')}` : ''
  // A local server is the one endpoint that really does get to decide: the
  // models on it are there because the user pulled them, one at a time. The
  // selection rule is for a hosted catalogue nobody curated.
  const listed = opts?.all || local ? remote.models : curateRemoteModels(remote.models)
  return listed.map((m) => ({
    id: m.id,
    label: (m.displayName ?? prettyModelName(provider, m.id)) + localSuffix,
    short: prettyModelName(provider, m.id),
    curated: false,
    missing: false
  }))
}

/** Clean display name for the header chip. Uses the curated `short` name when the
 *  model is one we know; for custom ids the user typed themselves we title-case
 *  the segments so the chip never shows a raw lowercase-with-hyphens id. */
export function prettyModelName(provider: AiProviderId, id: string): string {
  const found = MODELS[provider]?.find((m) => m.id === id)
  if (found) return found.short
  if (!id) return ''
  // Aggregator ids carry a vendor prefix (anthropic/claude-sonnet-5) — the
  // vendor belongs in the menu's group label, never in the header chip
  if (id.includes('/')) id = id.slice(id.lastIndexOf('/') + 1)
  // Anthropic writes versions with a dash and dates some ids
  // (claude-opus-4-8, claude-haiku-4-5-20251001): «Claude Opus 4.8», never
  // «Claude Opus 4 8» — the fallback chip names models nobody curated
  if (/^claude-/i.test(id)) id = id.replace(/-\d{8}$/, '').replace(/-(\d+)-(\d+)$/, '-$1.$2')
  return (
    id
      .replace(/^claude-/i, 'Claude ')
      .replace(/^gpt-/i, 'GPT-')
      .replace(/[-_]+/g, ' ')
      .replace(/\b([a-z])/g, (_, c: string) => c.toUpperCase())
      // The curated names keep OpenAI's own dash («GPT-6.1 Sol»); a typed
      // gpt-6.2-sol should read the same, not «GPT 6.2 Sol»
      .replace(/^GPT (\d)/, 'GPT-$1')
      .trim()
  )
}

// Context-window floors (tokens): what decides when a document is too large
// to attach whole and must be excerpted instead (ai-retrieval.ts). Floors, not
// specs — deliberately conservative, because the two failure modes are not
// symmetric: a low guess costs an unnecessary excerpt, a high guess costs a
// hard provider error in the middle of a question. Live-discovered and custom
// ids get the provider floor (Azure lowest: deployments routinely cap below
// the base model). Maintained with the curated MODELS list (docs/MODEL-UPDATE.md).
const MODEL_CONTEXT_TOKENS: Record<string, number> = {
  // Anthropic's own model table (platform.claude.com, verified 2026-08-13,
  // Fable 5.1 added 2026-09-05, Fable 5.2 added 2026-11-16) states 1M tokens
  // for Fable 5.1/5.2, Opus 5 and Sonnet 5 — matches docs/agent-notes/
  // modeller-api.md, which had recorded the same number since July; the two
  // were out of sync here until the first pass.
  'claude-fable-5-2': 1_000_000,
  // claude-fable-5-1 and claude-fable-5 kept here though no longer curated
  // (see MODELS.anthropic) — a stored selection from before 5.2 must not
  // regress to the 200k floor
  'claude-fable-5-1': 1_000_000,
  'claude-fable-5': 1_000_000,
  // Opus 5.5 added 2026-09-26 (same 1M window); claude-opus-5 stays for
  // stored selections, like claude-fable-5 above
  // Opus 5.6 and Sonnet 5.6 added 2026-12-22 (same 1M window); the 5.5 pair
  // stays for stored selections
  'claude-opus-5-6': 1_000_000,
  'claude-sonnet-5-6': 1_000_000,
  'claude-opus-5-5': 1_000_000,
  'claude-opus-5': 1_000_000,
  // Sonnet 5.5 added 2026-10-05 (same 1M window, platform.claude.com/docs/en/
  // models/sonnet-5-5/overview); claude-sonnet-5 stays for stored selections
  'claude-sonnet-5-5': 1_000_000,
  'claude-sonnet-5': 1_000_000,
  // Haiku 5.5 added 2026-10-12 (1M window, up from Haiku 4.5's 200K —
  // platform.claude.com/docs/en/models/haiku-5-5/overview); claude-haiku-4-5
  // stays for stored selections, like the other legacy ids above
  'claude-haiku-5-5': 1_000_000,
  'claude-haiku-4-5': 200_000,
  // 922K is the documented INPUT capacity (1.05M total minus the 128K output
  // ceiling); 900K keeps the floor conservative without throwing the window
  // away, as the old 250_000 did. Verified 2026-08-13 (Astra 2026-09-05, GPT-6
  // Sol/Luna 2026-09-26, GPT-6.1 Sol 2026-10-05 — same numbers on their model
  // pages), see modeller-api.md. The 5.6 Sol/Luna entries stay for stored
  // selections.
  // GPT-6.2 Astra and Sol 2026-11-19: same 1.05M total / 922K input / 128K
  // output on their model pages. 6 Astra and 6.1 Sol stay for stored
  // selections.
  // GPT-6.3 Astra 2026-12-11: same 1.05M total / 922K input / 128K output
  // as 6.2 Astra, which it replaced (see MODELS.openai); 6.2 Astra stays
  // here for stored selections.
  'gpt-6.3-astra': 900_000,
  'gpt-6.2-astra': 900_000,
  'gpt-6.2-sol': 900_000,
  'gpt-6-astra': 900_000,
  'gpt-6.1-sol': 900_000,
  // GPT-6.1 Terra 2026-11-02: same 1.05M total / 922K input / 128K output
  'gpt-6.1-terra': 900_000,
  'gpt-6-sol': 900_000,
  'gpt-6-luna': 900_000,
  'gpt-5.6-sol': 900_000,
  'gpt-5.6-terra': 900_000,
  'gpt-5.6-luna': 900_000,
  // Gemini 4 Argon's context is a SHARED input+output budget (1,048,576
  // total, synchronous output capped at 65,536 by default, extendable up to
  // the full budget with "long decode" — ai.google.dev/gemini-api/docs/
  // models/gemini-4-argon, verified 2026-10-19), unlike the rest of the
  // Gemini lineup where the documented number is pure input capacity. Floored
  // to 900K, same margin as the GPT-6 family's analogous total-minus-output
  // situation, rather than the full 1,048,576 — using the whole figure here
  // would risk the dangerous direction (a code value OVER the real input
  // ceiling) that MODEL-UPDATE.md warns against. No longer curated since
  // 2026-11-17 (see MODELS.gemini) — kept for stored selections.
  'gemini-4-argon': 900_000,
  // Gemini 4 Carbon and Gemini 4 Hydrogen (added 2026-11-16): same shared
  // 1,048,576 input+output budget as Argon, same 900K floor for the same
  // reason (aistudio.google.com/docs/models/gemini-4-carbon,
  // /gemini-4-hydrogen, verified 2026-11-16)
  'gemini-4-carbon': 900_000,
  // Gemini 4 Neon (added 2026-11-23): same shared 1,048,576 input+output
  // budget as Carbon/Argon/Hydrogen, same 900K floor for the same reason
  // (aistudio.google.com/docs/models/gemini-4-neon, verified 2026-11-23)
  'gemini-4-neon': 900_000,
  // Gemini Helium (added 2026-12-21, replaced Gemini 4 Hydrogen in the
  // curated list — see MODELS.gemini): same shared budget, same 900K floor
  // (aistudio.google.com/docs/models/gemini-helium, verified 2026-12-21)
  'gemini-helium': 900_000,
  // gemini-4-hydrogen kept here though no longer curated — a stored
  // selection from before the swap must not regress to the 200k provider floor
  'gemini-4-hydrogen': 900_000,
  // Verified against provider docs 2026-08-12/13; entries missing here on
  // purpose (Gemini Flash-Lite) fall back to the provider floor because no
  // context number was documented — excerpting early is the cheap failure,
  // erroring mid-question is not
  'gemini-3.1-pro-preview': 1_000_000,
  'gemini-3.8-flash': 1_000_000,
  // gemini-3.7-flash and gemini-3.6-flash kept here though no longer curated
  // (see MODELS.gemini) — a stored selection from before either swap must not
  // regress to the 200k provider floor
  'gemini-3.7-flash': 1_000_000,
  'gemini-3.6-flash': 1_000_000,
  'grok-4.7': 500_000,
  // grok-4.6 and grok-4.5 kept here though no longer curated (see
  // MODELS.xai) — a stored selection from before either swap must not
  // regress to the 128k floor
  'grok-4.6': 500_000,
  'grok-4.5': 500_000,
  'grok-4.3': 1_000_000,
  'openai/gpt-oss-120b': 131_072,
  'openai/gpt-oss-20b': 131_072,
  // Mistral model cards (docs.mistral.ai; Medium verified 2026-08-13, id
  // corrected 2026-10-05; Ministral 3 14B read 2026-10-05): 256k each. The old
  // slug ids are NOT kept here — they never reached the API, so no stored
  // selection ever worked under them.
  // mistral-medium-2604 kept here though no longer curated (deprecated
  // 2026-11-02, see MODELS.mistral) — a stored selection from before the swap
  // must not regress to the 32k provider floor
  'mistral-medium-2604': 256_000,
  'ministral-14b-2512': 256_000,
  // Mistral Large 4 (2026-11-02): the model card says 1M, OpenRouter's listing
  // 524 288, and neither is /v1/models or a changelog — floored to 500K, the
  // cheap direction (an early excerpt) rather than a mid-question refusal
  'mistral-large-4': 500_000,
  // Mistral 5 (2026-12-22): the model cards say 1M; same cautious floor as
  // Large 4 until a second source says so
  'mistral-5-flash': 500_000,
  'mistral-5-nano': 500_000
}

const PROVIDER_CONTEXT_FLOOR: Record<AiProviderId, number> = {
  anthropic: 200_000,
  openai: 200_000,
  // Set under the 272k the plan's former backend took. OpenAI documents no
  // input ceiling for plan requests on the public endpoint, so the cautious
  // number stays until one is known; it is the ONLY one for this provider
  chatgpt: 250_000,
  azure: 120_000,
  // Conservative floors for the hosted services — the live catalog's
  // per-model context_length (OpenRouter reports it) overrides these, so the
  // floor only decides for models the listing did not describe.
  openrouter: 32_000,
  gemini: 200_000,
  xai: 128_000,
  mistral: 32_000,
  groq: 32_000,
  // Deliberately the lowest floor: an unknown compat endpoint may be a hosted
  // frontier model (≥128k) or a local model configured with a few thousand
  // tokens of context. 32k excerpts early rather than erroring mid-question;
  // the Ollama enrichment (/api/show) replaces the guess with the real number.
  compat: 32_000,
  mock: 200_000
}

/** Context-window floor for a model (tokens). For compat models the live
 *  catalog may know the REAL served context (Ollama /api/show) — that number
 *  replaces the provider floor in both directions: an 8k local model stops
 *  being silently truncated at 32k, and an explicitly configured 128k one
 *  stops being excerpted early. */
export function contextTokensFor(
  provider: AiProviderId,
  modelId: string,
  catalog?: AiModelCatalog
): number {
  const cat = catalogId(provider)
  if (cat) {
    const live = remoteModel(catalog, cat, modelId)?.contextTokens
    if (live) return live
  }
  // Not the API's windows for the same ids: see the floor
  if (provider === 'chatgpt') return PROVIDER_CONTEXT_FLOOR.chatgpt
  return MODEL_CONTEXT_TOKENS[modelId] ?? PROVIDER_CONTEXT_FLOOR[provider] ?? 120_000
}

/** Whether the selected model can read images, as far as we know
 *  (modelReadsImages); unknown stays permissive. */
export function modelSupportsImages(
  provider: AiProviderId,
  modelId: string,
  catalog?: AiModelCatalog
): boolean {
  return modelReadsImages(catalogId(provider) ?? provider, modelId, catalog)
}

// Where each provider lets you create an API key — linked from the key field
// so "get a key" is one click, not a search. Azure is deliberately absent: it
// has no single create page (keys live on the resource's Keys-and-Endpoint
// blade), so its field gets an explanatory hint instead. 'compat' is absent
// for the same kind of reason — a local Ollama or LM Studio needs no key at
// all, and a custom endpoint's key comes from whoever runs it.
export const KEY_CREATE_URLS: Partial<Record<AiProviderId, string>> = {
  anthropic: 'https://platform.claude.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  openrouter: 'https://openrouter.ai/keys',
  gemini: 'https://aistudio.google.com/apikey',
  xai: 'https://console.x.ai/',
  mistral: 'https://console.mistral.ai/api-keys/',
  groq: 'https://console.groq.com/keys'
}

/** Where a ChatGPT plan's usage is seen and its limits are set, this app's
 *  own among them */
export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage'

/** What the app sends and to whom, linked where a sign-in starts: OpenAI's
 *  terms ask for the notice before anything is processed */
export const PRIVACY_URL = 'https://github.com/emilmsh/pdf-scholar/blob/master/docs/PRIVACY.md'

// Where each provider lets you set a spending cap — linked from the key field
// so the reminder to cap a key is one click from acting on it.
export const SPEND_CAP_URLS: Partial<Record<AiProviderId, string>> = {
  anthropic: 'https://platform.claude.com/settings/limits',
  openai: 'https://platform.openai.com/settings/organization/limits',
  azure: 'https://portal.azure.com/#view/Microsoft_Azure_CostManagement/Menu/~/overview',
  openrouter: 'https://openrouter.ai/settings/credits',
  gemini: 'https://aistudio.google.com/usage',
  xai: 'https://console.x.ai/',
  mistral: 'https://console.mistral.ai/billing/',
  groq: 'https://console.groq.com/settings/billing'
}

/** Short names for the spend-cap link row (the full keyProviders names are
 *  too long to sit inline in one sentence) */
export const SPEND_CAP_LABELS: Partial<Record<AiProviderId, string>> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  azure: 'Azure',
  openrouter: 'OpenRouter',
  gemini: 'Google',
  xai: 'xAI',
  mistral: 'Mistral',
  groq: 'Groq'
}

export const THINKING_LABELS: Record<ThinkingLevel, MsgKey> = {
  off: 'ai.thinkOff',
  low: 'ai.thinkLow',
  medium: 'ai.thinkMedium',
  high: 'ai.thinkHigh',
  xhigh: 'ai.thinkExtraHigh',
  max: 'ai.thinkMax'
}

/** Configurable providers for the key manager and the model menu (mock is
 *  not listed — it needs no setup). Same RANKED order as providerLabels; a
 *  function, not a constant, because the compat label is translated. */
export const keyProviders = (): { id: AiProviderId; name: string }[] => [
  { id: 'openai', name: 'OpenAI' },
  { id: 'chatgpt', name: t('ai.providerChatgpt') },
  { id: 'anthropic', name: 'Claude (Anthropic)' },
  { id: 'gemini', name: 'Google Gemini' },
  { id: 'azure', name: 'Azure OpenAI' },
  { id: 'openrouter', name: 'OpenRouter' },
  { id: 'xai', name: 'xAI (Grok)' },
  { id: 'mistral', name: 'Mistral' },
  { id: 'groq', name: 'Groq' },
  { id: 'compat', name: t('ai.providerCompat') }
]
