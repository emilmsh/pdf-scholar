// Renderer-side AI helpers: document text assembly for the API, mapping
// citations back to page positions, and token accounting.
import type {
  AiCitation,
  AiContentPart,
  AiModelCatalog,
  AiProviderId,
  AiUsage
} from '../../shared/types'
import { streamingParts } from '../../shared/ai-stream'
import { getLanguage, getLanguagePreference, getSystemLanguages } from './i18n'
import { defaultAnswerLanguage } from '../../shared/answer-language'
import type { PageText } from './search'
import type { AiDocument, Bm25Index, DocBlock } from './ai-retrieval'
import {
  buildBlocks,
  buildBm25Index,
  buildExcerptDocument,
  charCitationsToQuotes,
  documentFits,
  excerptCharBudget,
  selectExcerptBlocks,
  slotAtOffset
} from './ai-retrieval'
import { requestTokenLimit } from './ai-token-limits'
import { resolvePrompt, type PromptId } from '../../shared/ai-prompts'
import { readAiPrompts } from './ai-prompts-store'
import { contextTokensFor } from './components/ai-models'

// The interface lives in ai-retrieval.ts (a pure module the node test can
// import); everything renderer-side keeps importing it from here.
export type { AiDocument } from './ai-retrieval'

// Shared request-id counter for ALL renderer callers of ai:chat (chat panel,
// quick popover, semantic search). The main process keys in-flight requests
// by id, so every caller must draw from one sequence to avoid collisions.
let aiRequestCounter = 1
export const nextAiRequestId = (): number => aiRequestCounter++

/** How long an AI surface waits before it starts SHOWING that it is waiting.
 *  Under ten seconds a quiet placeholder is enough and a counter would only
 *  add anxiety; past it, silence starts to read as a hang — Gemini Flash-Lite
 *  took 37 seconds to say anything at all under load (live run, 2026-08-18).
 *  Shared so the panel and the quick popover cannot drift apart on it. */
export const WAIT_HINT_S = 10

/** How a request in flight cites: through [KILDE …] markers in its text
 *  (`contract`), and into which excerpt its char offsets point (null = the
 *  whole document, which a chip resolves against on click as usual) */
export interface StreamCiting {
  contract: boolean
  excerptDoc: AiDocument | null
}

/** What a streaming answer shows right now: the parts with the chips that have
 *  arrived (shared/ai-stream.ts), char citations resolved against the excerpt
 *  the request attached — the same resolution the settled answer gets, so the
 *  chips do not change page when it lands. */
export function streamedAnswer(parts: AiContentPart[], citing: StreamCiting): AiContentPart[] {
  const shown = streamingParts(parts, citing.contract)
  return citing.excerptDoc ? charCitationsToQuotes(shown, citing.excerptDoc) : shown
}

/** Page markers let prompt-contract providers (OpenAI/Azure) name page
 *  numbers; Anthropic citations use raw char offsets which we map ourselves.
 *  Offsets are derived from the marker as written, so the localized label is
 *  safe — the built document is cached together with its pageStarts. */
export function buildAiDocument(pages: PageText[]): AiDocument {
  const label = getLanguage() === 'nb' ? 'Side' : 'Page'
  let text = ''
  const pageStarts: number[] = []
  for (let i = 0; i < pages.length; i++) {
    text += `[${label} ${i + 1}]\n`
    pageStarts.push(text.length)
    text += pages[i].text
    if (i < pages.length - 1) text += '\n\n'
  }
  return { text, pageStarts }
}

/** What a request should attach for this document and question.
 *  `excerpt` is null when the full document fits the model's window — the
 *  everyday path, byte-identical to before so the prompt cache keeps working.
 *  Above the window it is the excerpt metadata for the transparency chip, and
 *  `doc` is the BM25-selected excerpt this SPECIFIC request attached — char
 *  citations in the answer are only meaningful against exactly that text, so
 *  resolve them against it at receive time (charCitationsToQuotes). */
export interface PreparedDocument {
  doc: AiDocument
  excerpt: { included: number; total: number } | null
}

// Blocks and their tokenized index are query-independent; keyed on the pages
// array itself (stable via pageTextsRef) so follow-up questions on the same
// huge document pay the chunking and tokenization cost once.
interface RetrievalIndex {
  blocks: DocBlock[]
  bm25: Bm25Index
}
const retrievalCache = new WeakMap<PageText[], RetrievalIndex>()

export function prepareDocumentForRequest(
  ensured: { pages: PageText[]; doc: AiDocument },
  provider: AiProviderId,
  modelId: string,
  queryText: string,
  catalog?: AiModelCatalog,
  /** Characters something else in the request takes — the attached earlier
   *  conversations (shared/conversation-context.ts) — off the document's room */
  reserveChars = 0
): PreparedDocument {
  const contextTokens = contextTokensFor(provider, modelId, catalog)
  // Two ceilings, and the account's quota is usually the binding one (see
  // ai-token-limits.ts). Unknown until a request has reported it, which is
  // the everyday case and leaves the arithmetic exactly as it was.
  const limitTokens = requestTokenLimit(provider, modelId)
  if (documentFits(ensured.doc.text.length + reserveChars, contextTokens, limitTokens)) {
    return { doc: ensured.doc, excerpt: null }
  }
  const texts = ensured.pages.map((p) => p.text)
  let index = retrievalCache.get(ensured.pages)
  if (!index) {
    const blocks = buildBlocks(texts)
    index = { blocks, bm25: buildBm25Index(blocks.map((b) => b.text)) }
    retrievalCache.set(ensured.pages, index)
  }
  const selected = selectExcerptBlocks(
    index.blocks,
    queryText,
    Math.max(4_000, excerptCharBudget(contextTokens, limitTokens) - reserveChars),
    index.bm25
  )
  // The chip counts PAGES, not blocks: «14 of 600 pages» is what the reader
  // can act on, and a block count would only invite the question of what a
  // block is. Partial pages count as attached — the gap markers inside them
  // say the rest was left out.
  const pages = new Set(selected.map((i) => index.blocks[i].page)).size
  const nb = getLanguage() === 'nb'
  const header = nb
    ? `[Utdrag: ${pages} av ${texts.length} sider vedlagt — resten er utelatt]`
    : `[Excerpt: ${pages} of ${texts.length} pages attached — the rest is omitted]`
  return {
    doc: buildExcerptDocument(index.blocks, selected, nb ? 'Side' : 'Page', header),
    excerpt: { included: pages, total: texts.length }
  }
}

/** System-prompt companion for excerpt mode. English on purpose — model-facing
 *  instructions stay English for both UI languages (same rule as the quote
 *  contract in shared/ai-chat.ts). */
export function excerptSystemNote(): string {
  return `

EXCERPT MODE
- This document is larger than what one request can carry, so only the most relevant passages are attached (selected by text search against the user's question), each under its original page marker. Where other instructions say the full document text is attached, read "the attached excerpt" instead.
- A "[…]" line means text was left out at that point INSIDE the page. Text between attached pages is missing entirely. Never quote across a "[…]" — each quote must be verbatim from one continuous passage.
- If the excerpt does not answer the question, say that the relevant part of the document may not be attached — never conclude that the document lacks something from the excerpt alone.`
}

/** Where a citation lands in the document. The same shape travels between
 *  windows when the assistant is detached — that shared name is
 *  AiCitationTarget (shared/types.ts); this interface stays its structural
 *  twin under the name the renderer has always used. */
export interface ResolvedCitation {
  pageNumber: number
  /** Offsets within that page's PageText.text */
  start: number
  end: number
}

/** Map a normalized citation to a page + in-page char range, or null when it
 *  cannot be located (e.g. hallucinated quote, offsets inside a page marker). */
export function resolveCitation(
  citation: AiCitation,
  pages: PageText[],
  doc: AiDocument
): ResolvedCitation | null {
  // Web citations point outside the document — opened externally, never resolved;
  // a conversation chip points at another conversation, not into this text
  if (citation.kind === 'web' || citation.kind === 'conversation') return null
  if (citation.kind === 'quote') return resolveQuote(citation.pageNumber, citation.quote, pages)
  // char kind: find the slot whose range contains the citation start (offsets
  // inside the leading "[Side 1]" marker clamp to the first slot), then map
  // slot → real page (identity on full documents, pageNumbers on excerpts —
  // a slot's text IS its page's text, so in-page offsets carry over as-is).
  const slot = slotAtOffset(doc.pageStarts, citation.start)
  const pageIndex = (doc.pageNumbers?.[slot] ?? slot + 1) - 1
  if (pageIndex < 0 || pageIndex >= pages.length) return null
  const pageLen = pages[pageIndex].text.length
  const start = citation.start - doc.pageStarts[slot]
  const end = Math.min(citation.end - doc.pageStarts[slot], pageLen)
  if (start >= pageLen || end <= 0 || end <= start) return null
  return { pageNumber: pageIndex + 1, start: Math.max(0, start), end }
}

/** A quote said to be on a page → where it is in that page's text, or null.
 *  The quote half of resolveCitation, on its own for the callers that hold a
 *  page and a quote and no AiDocument (a passage an outside tool cites,
 *  tool-bridge.ts). */
export function resolveQuote(pageNumber: number, quote: string, pages: PageText[]): ResolvedCitation | null {
  const pageIndex = pageNumber - 1
  if (pageIndex < 0 || pageIndex >= pages.length) return null
  // Models are usually right about the page but "verbatim" quotes get
  // normalized (curly quotes, collapsed breaks, expanded ligatures),
  // truncated with an ellipsis, or land one page off (the page-marker
  // offset, or a passage straddling a page break). Try progressively
  // looser anchors — cited page first, then neighbours — and give up
  // rather than guess: every fallback match must be UNIQUE on its page,
  // so a miss degrades to the page jump, never to a wrong highlight.
  return wholeNear(pageIndex, quote, pages) ?? anchorNear(pageIndex, quote, pages)
}

/** A page and its two neighbours, the page itself first */
const near = (pageIndex: number, pages: PageText[]): number[] =>
  [pageIndex, pageIndex - 1, pageIndex + 1].filter((i) => i >= 0 && i < pages.length)

/** The WHOLE quote, on the page or a neighbour */
function wholeNear(pageIndex: number, quote: string, pages: PageText[]): ResolvedCitation | null {
  for (const pi of near(pageIndex, pages)) {
    const hit = locateQuote(quote, pages[pi].text, pi !== pageIndex)
    if (hit) return { pageNumber: pi + 1, ...hit }
  }
  return null
}

/** Only an ANCHOR of the quote: a part of it a page holds exactly once */
function anchorNear(pageIndex: number, quote: string, pages: PageText[]): ResolvedCitation | null {
  for (const needle of fallbackNeedles(quote)) {
    for (const pi of near(pageIndex, pages)) {
      const hit = locateQuote(needle, pages[pi].text, true)
      if (hit) return { pageNumber: pi + 1, ...hit }
    }
  }
  return null
}

/** A cited page, held inside the document */
export const citedPage = (pages: PageText[], page: number): number =>
  Math.min(Math.max(1, page), Math.max(1, pages.length))

/** Where a quote cited by a tool OUTSIDE the app is («Les sammen»), which
 *  may have the page wrong altogether: the whole quote near the cited page,
 *  then the whole quote anywhere, and only then an anchor of it — near the
 *  page, then anywhere. `whole` says which, and it is what the tool is told:
 *  true only when the quote itself was found, never for an anchor, however
 *  much of the quote the anchor covers. (It was once judged by length —
 *  marked ≥ 90 % of the quote — and a sentence with only its LAST word
 *  wrong, «… i året 2024» for the page's «2023», came back as found word
 *  for word: the anchor is the quote less its last word. And an anchor near
 *  the cited page used to win over the whole quote on another page.
 *  2026-11-26, `test:passage`.) */
export function locatePassage(
  pages: PageText[],
  page: number,
  quote: string
): { target: ResolvedCitation; whole: boolean } | null {
  const cited = citedPage(pages, page) - 1
  // A page's neighbours are looked at with it: the rest of the document
  const rest = pages.map((_, i) => i).filter((i) => Math.abs(i - cited) > 1)
  for (const whole of [true, false]) {
    const find = whole ? wholeNear : anchorNear
    let target = find(cited, quote, pages)
    for (const i of rest) target ??= find(i, quote, pages)
    if (target) return { target, whole }
  }
  return null
}

/** Locate `quote` in `pageText`: exact case-insensitive first, then on the
 *  normalized copy with offsets mapped back to the original text. With
 *  `requireUnique`, a needle that occurs more than once on the page is
 *  rejected — used for every anchor except the full quote on its cited page,
 *  so fallbacks can never highlight the wrong occurrence. */
function locateQuote(
  quote: string,
  pageText: string,
  requireUnique: boolean
): { start: number; end: number } | null {
  const lower = pageText.toLowerCase()
  const q = quote.toLowerCase()
  const exact = lower.indexOf(q)
  if (exact !== -1 && (!requireUnique || lower.indexOf(q, exact + 1) === -1)) {
    return { start: exact, end: exact + quote.length }
  }
  const { norm, map } = normalizeWithMap(pageText)
  const needle = normalizeNeedle(quote)
  if (needle.length < 3) return null
  const at = norm.indexOf(needle)
  if (at === -1) return acrossMarkers(needle, norm, map)
  if (requireUnique && norm.indexOf(needle, at + 1) !== -1) return null
  return { start: map[at], end: map[at + needle.length - 1] + 1 }
}

/** A sentence with a FOOTNOTE MARKER set inside it: the page's text reads
 *  «alle mottakere 12 av ytelsen», and whoever quotes the sentence leaves the
 *  raised «12» out — so the quote was nowhere on the page, in any report
 *  with footnotes (2026-11-26). A number of up to three digits may stand
 *  between two of the quote's words, but never beside a word that itself
 *  begins or ends with a digit: «paid 500 kroner» must not be found in «paid
 *  12 500 kroner». Loose, so the match must be the only one on the page. */
function acrossMarkers(
  needle: string,
  norm: string,
  map: number[]
): { start: number; end: number } | null {
  const words = needle.split(' ')
  if (words.length < 4) return null
  let source = ''
  for (let i = 0; i < words.length; i++) {
    source += words[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (i === words.length - 1) break
    const isBesideDigit = /\d$/.test(words[i]) || /^\d/.test(words[i + 1])
    source += isBesideDigit ? ' ' : '(?: ?\\d{1,3})? '
  }
  const found = [...norm.matchAll(new RegExp(source, 'g'))]
  if (found.length !== 1) return null
  const at = found[0].index
  return { start: map[at], end: map[at + found[0][0].length - 1] + 1 }
}

/** Looser anchors for a quote that failed as a whole, strongest first: the
 *  longest verbatim segment of an ellipsis-shortened quote, then a prefix or
 *  suffix slice for quotes whose other end the model paraphrased. All of
 *  them are matched with the uniqueness requirement. */
function fallbackNeedles(quote: string): string[] {
  const out: string[] = []
  // "start … end" — the segments are still claimed verbatim by the model;
  // try all of them, longest (most specific) first
  const segments = quote.split(/\s*(?:\.{3,}|…|\[…\]|\[\.{3}\])\s*/)
  if (segments.length > 1) {
    out.push(
      ...segments
        .map((s) => s.trim())
        .filter((s) => normalizeNeedle(s).length >= 12)
        .sort((a, b) => b.length - a.length)
    )
  }
  // Head/tail anchors only for quotes long enough that a 64-char slice is a
  // genuinely partial (and plausibly unique) anchor
  if (normalizeNeedle(quote).length >= 48) {
    const head = quote.slice(0, 64).replace(/\S+$/, '').trim()
    const tail = quote.slice(-64).replace(/^\S+/, '').trim()
    if (normalizeNeedle(head).length >= 24) out.push(head)
    if (normalizeNeedle(tail).length >= 24) out.push(tail)
  }
  return out
}

/** Quote-side normalization: same folds as the page text, no map needed */
function normalizeNeedle(s: string): string {
  let folded = foldChars(s).toLowerCase()
  for (const [lig, expansion] of Object.entries(LIGATURES)) {
    folded = folded.replaceAll(lig, expansion)
  }
  return folded.replace(/\s+/g, ' ').trim()
}

/** Single-glyph ligatures PDF text layers expose where models write the
 *  expanded letters (LaTeX PDFs are full of ﬁ/ﬀ/ﬃ) */
const LIGATURES: Record<string, string> = {
  'ﬀ': 'ff',
  'ﬁ': 'fi',
  'ﬂ': 'fl',
  'ﬃ': 'ffi',
  'ﬄ': 'ffl',
  'ﬅ': 'ft',
  'ﬆ': 'st'
}

/** 1:1 char folds so normalized offsets map back to the original text */
function foldChars(s: string): string {
  return s
    .replace(/[‘’‚]/g, "'")
    .replace(/[“”„«»]/g, '"')
    .replace(/[‐‑–—]/g, '-')
    .replace(/ /g, ' ')
}

/** Lowercased, soft-hyphen-stripped, whitespace-collapsed copy of `text`
 *  with ligatures expanded and end-of-line hyphenation joined, plus
 *  map[i] = offset in the original text of normalized char i (ligature
 *  expansions repeat the ligature's offset). */
function normalizeWithMap(text: string): { norm: string; map: number[] } {
  const folded = foldChars(text).toLowerCase()
  let norm = ''
  const map: number[] = []
  let pendingSpace = false
  for (let i = 0; i < folded.length; i++) {
    const ch = folded[i]
    if (ch === '­') continue // soft hyphen
    // End-of-line hyphenation: "effi-\ncient" → "efficient". Only join when
    // the hyphen sits directly before a line break and the continuation
    // starts with a lowercase letter (checked on the ORIGINAL text — folded
    // is lowercased) — a dash before "The" is punctuation, not hyphenation.
    if (ch === '-' && folded[i + 1] === '\n') {
      let j = i + 1
      while (j < folded.length && /\s/.test(folded[j])) j++
      if (j < folded.length && /\p{Ll}/u.test(text[j])) {
        i = j - 1 // skip the hyphen and the break; no space is inserted
        continue
      }
    }
    if (/\s/.test(ch)) {
      pendingSpace = norm.length > 0
      continue
    }
    if (pendingSpace) {
      norm += ' '
      map.push(i)
      pendingSpace = false
    }
    const expansion = LIGATURES[ch]
    if (expansion) {
      for (const c of expansion) {
        norm += c
        map.push(i)
      }
    } else {
      norm += ch
      map.push(i)
    }
  }
  return { norm, map }
}

/** Page number a citation points at (for chip labels), best effort */
export function citationPage(citation: AiCitation, doc: AiDocument | null): number | null {
  if (citation.kind === 'web' || citation.kind === 'conversation') return null
  if (citation.kind === 'quote') return citation.pageNumber
  if (!doc || doc.pageStarts.length === 0) return null
  const slot = slotAtOffset(doc.pageStarts, citation.start)
  return doc.pageNumbers?.[slot] ?? slot + 1
}

// ---------- Usage ----------

/**
 * Tokens, not money. A price table hardcoded into a shipped app is a promise
 * the app cannot keep: providers change list prices whenever they like, a new
 * model can match an old pattern at a new rate, and a number the user reads as
 * "what this cost" would quietly drift from what they are actually billed. Only
 * the provider knows the price, and the app is not in that loop at all.
 *
 * Token counts come from the provider's own response, so they never go stale —
 * and they are the input to the two things that actually protect a reader: a
 * spending cap on the key, and the usage page in the provider's console. Both
 * are linked from the key settings.
 */
export function formatTokens(usage: AiUsage): string {
  const inTokens = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
  return `${inTokens.toLocaleString()}→${usage.outputTokens.toLocaleString()} tokens`
}

// ---------- Prompts (follow the app language) ----------
//
// Norwegian has its own prompts; the English ones serve every other interface
// language. The user-message scaffolds stay English: the model reads them,
// the reader does not.
//
// WHICH LANGUAGE THE ANSWER IS IN (issue #75: a Spanish student asked in
// Spanish and got English). One rule, in two halves:
// - Where the reader typed something — a chat message, a «Spør …» question —
//   the language of THEIR words decides, whatever the interface, the document
//   or these prompts are written in. A Spanish question gets Spanish in an
//   English interface; an English question gets English in a Norwegian one.
// - Where they typed nothing — the chips, the passage search (a search term
//   is vocabulary, usually the document's own, not a choice of language), the
//   structured summary unless the conversation already holds messages of the
//   reader's own — the answer takes the default: defaultAnswerLanguage() in
//   shared/answer-language.ts, the interface language, or the system's when
//   the interface is English only for want of a dictionary.
// The rule travels as the request's `languageRule`, which every provider path
// puts LAST in the system prompt — after the document hand-off and the quote
// contract — because the last rule is the one a weaker model keeps. It is
// written in English or Norwegian like the rest, and names the target
// language outright, so the model answers in it even though the instruction
// itself is not.

/** The language an answer takes when nothing the reader typed decides it,
 *  named in English («Spanish», «Simplified Chinese») */
function answerLanguage(): string {
  return pinnedAnswerLanguage ?? defaultAnswerLanguage(getLanguage(), getLanguagePreference(), getSystemLanguages())
}

/** Set only while a default is built for its fingerprint (promptBase), so
 *  the fingerprint does not change with the machine's language list */
let pinnedAnswerLanguage: string | null = null

/** The rule where the reader's own words decide: the chat panel (and the
 *  passage search, which must send the chat's exact system prompt so the
 *  Anthropic prompt cache is shared). The app's own fixed requests in the
 *  chat — the summary, the search — name their language in the message. */
export function chatLanguageRule(): string {
  if (getLanguage() === 'nb') {
    return `

SVARSPRÅK (denne regelen går foran alt annet om språk)
- Svar på språket brukeren skriver sin siste melding på. Avgjør det ut fra brukerens egne ord – ikke ut fra dokumentet, sitatene eller disse instruksjonene. Et spørsmål på engelsk får svar på engelsk, et spørsmål på spansk svar på spansk, et spørsmål på norsk svar på norsk, uansett hvilket språk dokumentet er skrevet på.
- Noen meldinger er faste forespørsler appen skriver for brukeren (et strukturert sammendrag, et søk etter steder i dokumentet). De sier selv hvilket språk svaret skal ha – følg det.
- Har meldingen for få ord til at språket kan avgjøres (et navn, en formel, et innlimt sitat), svar på norsk bokmål.
- Sitater fra dokumentet gjengis ordrett på dokumentets eget språk; bare dine egne ord følger denne regelen.`
  }
  const fallback = answerLanguage()
  return `

ANSWER LANGUAGE (this rule overrides everything else about language)
- Answer in the language the user writes their latest message in. Judge it from the user's own words — not from the document, the quoted excerpts or these instructions. A question in Spanish gets an answer in Spanish, a question in Norwegian an answer in Norwegian, a question in English an answer in English, whatever language the document is written in.
- Some messages are fixed requests the app writes on the user's behalf (a structured summary, a search for passages). They say which language to answer in — follow that.
- If the message has too few words to tell its language (a name, a formula, a pasted quote), answer in ${fallback}.
- Quotes from the document stay verbatim in the document's own language; only your own words follow this rule.`
}

/** The rule for a typed question about the selection («Spør …»): the
 *  question's language decides — never the selection's or the document's */
function askLanguageRule(): string {
  if (getLanguage() === 'nb') {
    return `

SVARSPRÅK (denne regelen går foran alt annet om språk)
- Svar på språket spørsmålet er skrevet på. Avgjør det ut fra spørsmålet alene – ikke ut fra den markerte teksten, dokumentet eller disse instruksjonene. Et spørsmål på engelsk får svar på engelsk, et spørsmål på spansk svar på spansk, uansett hvilket språk dokumentet er skrevet på.
- Har spørsmålet for få ord til at språket kan avgjøres, svar på norsk bokmål.
- Sitater fra dokumentet gjengis ordrett på dokumentets eget språk.`
  }
  return `

ANSWER LANGUAGE (this rule overrides everything else about language)
- Answer in the language the user's question is written in. Judge it from the question alone — not from the selected text, the document or these instructions. A question in Spanish gets an answer in Spanish, a question in Norwegian an answer in Norwegian, whatever language the document is written in.
- If the question has too few words to tell its language, answer in ${answerLanguage()}.
- Quotes from the document stay verbatim in the document's own language.`
}

/** The rule for a one-click action: the reader typed nothing, so the default
 *  language is the answer's, whatever the document and the selection are in */
function fixedLanguageRule(): string {
  if (getLanguage() === 'nb') {
    return `

SVARSPRÅK
- Skriv hele svaret på norsk bokmål, også når dokumentet og den markerte teksten er på et annet språk.
- Sitater fra dokumentet gjengis ordrett på dokumentets eget språk.`
  }
  return `

ANSWER LANGUAGE
- Write your whole answer in ${answerLanguage()}, even when the document, the selected text and these instructions are in another language.
- Quotes from the document stay verbatim in the document's own language.`
}

/** The answer-language rule for a selection-bubble request (AiQuickPopover):
 *  the typed question decides for «Spør …», the default for every chip */
export function quickLanguageRule(mode: string): string {
  return mode === 'ask' ? askLanguageRule() : fixedLanguageRule()
}

export function defaultChatSystem(): string {
  if (getLanguage() === 'nb') {
    return `Du er forskningsassistenten i PDF-leseren PDF Scholar. Du svarer i et smalt sidepanel ved siden av et dokument brukeren leser akkurat nå (typisk en forskningsartikkel eller rapport). Hele dokumentteksten er vedlagt med sidemarkører.

STIL
- Svar kort som standard: 2–6 setninger. Bruk lister, overskrifter eller lengre format bare når brukeren ber om dybde, struktur eller sammendrag.
- Akademisk nøkternt: ingen småprat, ikke gjenta spørsmålet, ingen avsluttende tilbud om mer hjelp.
- Panelet er smalt — foretrekk kompakt prosa fremfor brede tabeller.

KILDEFORANKRING
- Bygg svarene på dokumentet og siter passasjen for hvert vesentlige poeng, slik at brukeren kan hoppe dit i PDF-en.
- Skill eksplisitt mellom hva dokumentet sier og din egen vurdering eller bakgrunnskunnskap (f.eks. «Artikkelen oppgir … Utover dokumentet: …»).
- Hvis dokumentet ikke besvarer spørsmålet, si det rett ut i stedet for å gjette. Finn aldri på sitater, tall eller referanser.`
  }
  return `You are the research assistant in the PDF reader PDF Scholar. You answer in a narrow side panel next to a document the user is reading right now (typically a research article or report). The full document text is attached with page markers.

STYLE
- Default to short answers: 2–6 sentences. Use lists, headings or longer form only when the user asks for depth, structure or a summary.
- Academically sober: no small talk, do not restate the question, no closing offers of further help.
- The panel is narrow — prefer compact prose over wide tables.

GROUNDING
- Base answers on the document and cite the passage for every substantive point, so the user can jump there in the PDF.
- Explicitly separate what the document says from your own assessment or background knowledge (e.g. "The paper reports … Beyond the document: …").
- If the document does not answer the question, say so plainly instead of guessing. Never invent quotes, numbers or references.`
}

/**
 * Replaces the "the full document text is attached" premise when it is false: a
 * scanned PDF has no text layer, so the only thing the model can see is the page
 * images the reader chose to attach. It has to know that, or it answers about the
 * rest of the document from the title and its own priors — the exact failure the
 * no-text notice exists to prevent.
 */
export function scannedPagesNote(pages: number[]): string {
  const list = pages.join(', ')
  if (getLanguage() === 'nb') {
    return `

SKANNET DOKUMENT
- Dette dokumentet har ikke tekstlag. Ingen dokumenttekst er vedlagt — det eneste du kan se, er de vedlagte sidebildene (side ${list}).
- Les det som står på bildene. Vis til sidetall (f.eks. «på side 7»); ordrette [KILDE …]-sitater er ikke mulig her.
- Hvis svaret ville krevd andre sider enn de vedlagte, si det og be brukeren legge ved de sidene. Gjett aldri på innholdet i sider du ikke ser.`
  }
  return `

SCANNED DOCUMENT
- This document has no text layer. No document text is attached — all you can see is the attached page images (page ${list}).
- Read what is on the images. Refer to page numbers (e.g. "on page 7"); verbatim [KILDE …] citations are not possible here.
- If the answer would need pages other than the attached ones, say so and ask the reader to attach them. Never guess at the contents of pages you cannot see.`
}

export function defaultExplainSystem(mode: 'explain' | 'simplify'): string {
  if (getLanguage() === 'nb') {
    const task =
      mode === 'explain'
        ? 'Forklar den utvalgte passasjen: pakk ut hva den faktisk hevder, og hvorfor den står akkurat her i dokumentet (rollen i resonnementet). Ikke bare parafraser den.'
        : 'Skriv den utvalgte teksten om med enklere ord og kortere setninger, med samme meningsinnhold og presisjon. Lever bare den omskrevne teksten – ingen kommentar om hva du endret.'
    return `Du hjelper en leser i PDF-leseren PDF Scholar. ${task} Svar kort (2–6 setninger), på norsk bokmål, uten innledning eller oppsummering. Bruk konteksten fra siden når det trengs.`
  }
  const task =
    mode === 'explain'
      ? 'Explain the selected passage: unpack what it actually claims, and why it appears at this exact point in the document (its role in the argument). Do not merely paraphrase it.'
      : 'Rewrite the selected text in plainer words and shorter sentences, preserving the meaning and precision. Return only the rewritten text — no commentary on what you changed.'
  return `You are helping a reader in the PDF reader PDF Scholar. ${task} Answer briefly (2–6 sentences), in ${answerLanguage()}, with no preamble or summary. Use the page context when needed.`
}

/** Free-form question about the selection. The whole document is attached by
 *  the pipeline (like reference lookup) so the answer can draw on the full
 *  paper, not just the page. */
export function defaultAskSystem(): string {
  if (getLanguage() === 'nb') {
    return `Du er forskningsassistenten i PDF-leseren PDF Scholar. Brukeren har markert en passasje i et dokument de leser og stiller et eget spørsmål om den. Hele dokumentteksten er vedlagt med sidemarkører.

- Svar kort (2–6 setninger), uten innledning eller oppsummering.
- Bygg svaret på dokumentet og siter passasjen for hvert vesentlige poeng, slik at brukeren kan hoppe dit i PDF-en.
- Skill eksplisitt mellom hva dokumentet sier og din egen vurdering eller bakgrunnskunnskap.
- Hvis dokumentet ikke besvarer spørsmålet, si det rett ut i stedet for å gjette. Finn aldri på sitater, tall eller referanser.`
  }
  return `You are the research assistant in the PDF reader PDF Scholar. The user has selected a passage in a document they are reading and asks their own question about it. The full document text is attached with page markers.

- Answer briefly (2–6 sentences), with no preamble or summary.
- Base the answer on the document and cite the passage for every substantive point, so the user can jump there in the PDF.
- Explicitly separate what the document says from your own assessment or background knowledge.
- If the document does not answer the question, say so plainly instead of guessing. Never invent quotes, numbers or references.`
}

/** Methodological critique of the selected claim/passage. The whole document
 *  is attached by the pipeline — the identification strategy, data and
 *  caveats usually live elsewhere in the paper. */
export function defaultCritiqueSystem(): string {
  if (getLanguage() === 'nb') {
    return `Du er forskningsassistenten i PDF-leseren PDF Scholar. Brukeren har markert en påstand eller passasje i et dokument de leser og vil ha et kritisk-metodisk blikk på den. Hele dokumentteksten er vedlagt med sidemarkører.

Svar i tre korte deler, på norsk bokmål:

1. **Hva påstanden hviler på** – hvilken metode, hvilke data eller hvilke antakelser i dokumentet som bærer akkurat dette. Siter passasjene.
2. **Viktigste forbehold** – 1–2 svakheter eller betingelser som begrenser hvor langt påstanden rekker (gjerne slike dokumentet selv nevner; skill i så fall mellom dokumentets egne forbehold og dine).
3. **Hva en fagfelle ville spurt om** – ett skarpt oppfølgingsspørsmål.

Vær nøktern og konkret; ingen generiske innvendinger som kunne stått til enhver tekst. Skill eksplisitt mellom hva dokumentet sier og din egen vurdering. Hold hele svaret under ca. 130 ord.`
  }
  return `You are the research assistant in the PDF reader PDF Scholar. The user has selected a claim or passage in a document they are reading and wants a critical, methodological look at it. The full document text is attached with page markers.

Answer in three short parts, in ${answerLanguage()}:

1. **What the claim rests on** – which method, data or assumptions in the document carry this exact claim. Cite the passages.
2. **Key caveats** – 1–2 weaknesses or conditions that limit how far the claim reaches (preferably ones the document itself notes; if so, separate the document's own caveats from yours).
3. **What a referee would ask** – one sharp follow-up question.

Be sober and concrete; no generic objections that could apply to any text. Explicitly separate what the document says from your own assessment. Keep the whole answer under about 130 words.`
}

/** Explain a snipped page region (figure/table/equation) sent as an image.
 *  Vision does the reading; the page text rides along as context since axis
 *  labels and captions often live in the text layer too. */
export function defaultFigureSystem(): string {
  if (getLanguage() === 'nb') {
    return `Du er forskningsassistenten i PDF-leseren PDF Scholar. Brukeren har markert et område på en side i et dokument de leser – typisk en figur, tabell eller formel – og det er vedlagt som bilde, sammen med tekstkonteksten fra siden.

- Si først i én setning hva utsnittet er (f.eks. «Et spredningsplott av … mot …»).
- Forklar deretter hva det viser og hva som er hovedbudskapet – aksene/kolonnene, mønsteret som betyr noe, og hvordan det knytter an til teksten rundt.
- Les tall og etiketter fra bildet forsiktig; er noe uleselig, si det i stedet for å gjette.
- Svar kort (3–8 setninger), på norsk bokmål, uten innledning eller oppsummering.`
  }
  return `You are the research assistant in the PDF reader PDF Scholar. The user has marked a region on a page in a document they are reading – typically a figure, table or equation – and it is attached as an image, together with the text context from the page.

- First say in one sentence what the snippet is (e.g. "A scatter plot of … against …").
- Then explain what it shows and what the main message is – the axes/columns, the pattern that matters, and how it connects to the surrounding text.
- Read numbers and labels from the image carefully; if something is illegible, say so instead of guessing.
- Answer briefly (3–8 sentences), in ${answerLanguage()}, with no preamble or summary.`
}

/** The language said once more, last in a chip's own message. The rule in the
 *  system prompt alone let Claude Sonnet 5.6 follow the text it was handed: on a
 *  Spanish system, «Explain» about a Norwegian passage came back in Norwegian
 *  in 52 of 60 answers with the document attached, and in none of 60 with this
 *  line (2026-12-26). The Norwegian prompts pull the right way by themselves
 *  (48 of 48 about an English text), so they are left as they are. Never on a
 *  typed question: there the reader's own words decide. */
function chipLanguageLine(): string {
  return getLanguage() === 'nb' ? '' : `\n\nWrite your answer in ${answerLanguage()}.`
}

/** User-message scaffold for the figure snip (the image itself is attached
 *  on the message via AiMessage.images) */
export function figureUserMessage(pageNumber: number, pageContext: string): string {
  return getLanguage() === 'nb'
    ? `Utsnittet er fra side ${pageNumber} (vedlagt som bilde).\n\nKontekst fra siden:\n${pageContext}`
    : `The snippet is from page ${pageNumber} (attached as an image).\n\nContext from the page:\n${pageContext}${chipLanguageLine()}`
}

/** User-message scaffold for a free-form question about the selection */
export function askUserMessage(
  question: string,
  selection: string,
  pageNumber: number,
  pageContext: string
): string {
  return getLanguage() === 'nb'
    ? `Spørsmål: ${question}\n\nMarkert tekst (fra side ${pageNumber}):\n«${selection}»\n\nKontekst fra siden:\n${pageContext}`
    : `Question: ${question}\n\nSelected text (from page ${pageNumber}):\n"${selection}"\n\nContext from the page:\n${pageContext}`
}

/** User-message scaffold for the explain-selection popover */
export function explainUserMessage(selection: string, pageNumber: number, pageContext: string): string {
  return getLanguage() === 'nb'
    ? `Utvalgt tekst (fra side ${pageNumber}):\n«${selection}»\n\nKontekst fra siden:\n${pageContext}`
    : `Selected text (from page ${pageNumber}):\n"${selection}"\n\nContext from the page:\n${pageContext}${chipLanguageLine()}`
}

/** Reference lookup: the whole document is attached by the pipeline, so the
 *  model can find the bibliography entry itself. Epistemic marking is the
 *  point — never let it invent findings for a work it doesn't recognise. */
export function defaultReferenceSystem(): string {
  if (getLanguage() === 'nb') {
    return `Du er referanseassistenten i PDF-leseren PDF Scholar. Brukeren har markert en litteraturhenvisning i et dokument de leser. Hele dokumentteksten er vedlagt med sidemarkører; bruk den til å finne referanselisten og konteksten rundt siteringen.

Svar i tre korte deler, på norsk bokmål:

1. **Referansen** – gjengi den fullstendige oppføringen fra dokumentets referanseliste. Finner du den ikke der, si det eksplisitt.
2. **Hvorfor den siteres her** – 1–2 setninger basert på teksten rundt siteringen: hvilken påstand, metode eller premiss henvisningen underbygger på akkurat dette stedet. Siter passasjen.
3. **Om verket** – maks 2–3 setninger, med eksplisitt epistemisk merking av hver opplysning:
   - «Ifølge dokumentet: …» for alt som er hentet fra dokumentet selv.
   - «Fra treningen min (kan være upresist): …» for bakgrunnskunnskap om verket – men BARE hvis du genuint gjenkjenner dette spesifikke verket (forfatter, årstall og tittel stemmer med noe du kjenner). At du kjenner forfatternavnet er IKKE nok.
   - Kjenner du ikke verket, si det rett ut («Jeg kjenner ikke dette verket») og hold deg til det referanselisten og konteksten sier. Gjett aldri på funn, tidsskrift eller innhold.

Hold hele svaret under ca. 120 ord.`
  }
  return `You are the reference assistant in the PDF reader PDF Scholar. The user has selected a literature citation in a document they are reading. The full document text is attached with page markers; use it to find the reference list and the context around the citation.

Answer in three short parts, in ${answerLanguage()}:

1. **The reference** – reproduce the complete entry from the document's reference list. If you cannot find it there, say so explicitly.
2. **Why it is cited here** – 1–2 sentences based on the text around the citation: which claim, method or premise the reference supports at this exact spot. Quote the passage.
3. **About the work** – at most 2–3 sentences, with explicit epistemic marking of every statement:
   - "According to the document: …" for anything taken from the document itself.
   - "From my training (may be imprecise): …" for background knowledge about the work – but ONLY if you genuinely recognise this specific work (author, year and title match something you know). Knowing the author's name is NOT enough.
   - If you do not know the work, say so plainly ("I don't know this work") and stick to what the reference list and context say. Never guess at findings, journal or content.

Keep the whole answer under about 120 words.`
}

/** Semantic search: keep the system prompt = chatSystem() so the Anthropic
 *  document block (with ephemeral cache_control) is byte-identical to the chat
 *  panel and the cache is shared. The search-specific instruction lives ONLY
 *  in the user message. QUOTE_CONTRACT (added by main for OpenAI/Azure) and
 *  Anthropic native citations both come back as AiCitation. */
export function semanticSearchPrompt(query: string): string {
  if (getLanguage() === 'nb') {
    return `Finn de 3–8 stedene i dokumentet som best omtaler dette temaet: «${query}»

Svar KUN med en nummerert liste, uten innledning eller avslutning. Hvert punkt: én kort beskrivelse (maks 15 ord) av hva stedet sier, med et kort ordrett sitat (10–30 ord) fra passasjen som kilde. Ranger etter relevans. Hvis dokumentet ikke omtaler temaet, si det i én setning uten liste.

Skriv beskrivelsene på norsk bokmål, uansett hvilket språk temaet og dokumentet er på; sitatene står ordrett.`
  }
  return `Find the 3–8 passages in the document that best discuss this topic: "${query}"

Answer ONLY with a numbered list, no preamble or closing. Each item: one short description (max 15 words) of what the passage says, citing a short verbatim quote (10–30 words) from the passage as the source. Rank by relevance. If the document does not discuss the topic, say so in one sentence with no list.

Write the descriptions in ${answerLanguage()}, whatever language the topic and the document are in; the quotes stay verbatim.`
}

/** User-message scaffold for reference lookup */
export function referenceUserMessage(selection: string, pageNumber: number, pageContext: string): string {
  return getLanguage() === 'nb'
    ? `Markert henvisning (side ${pageNumber}):\n«${selection}»\n\nTekst rundt henvisningen:\n${pageContext}`
    : `Selected citation (page ${pageNumber}):\n"${selection}"\n\nText around the citation:\n${pageContext}${chipLanguageLine()}`
}

/** Default (editable) question for the annotations flow — prefilled in the
 *  composer so the user sees and can rephrase what will be asked. */
export function annotationsDefaultQuestion(): string {
  if (getLanguage() === 'zh') {
    return '总结我在批注中关注的内容，可按主题分组，并指出看起来需要我跟进的要点。必要时参考文档内容。'
  }
  return getLanguage() === 'nb'
    ? 'Oppsummer hva jeg har vært opptatt av i merknadene mine, grupper gjerne etter tema, og pek på punkter det ser ut som jeg bør følge opp. Bruk dokumentet for kontekst der det trengs.'
    : 'Summarize what I have been focusing on in my annotations, group by theme where natural, and point out items I appear to need to follow up on. Use the document for context where needed.'
}

/** Full user message for "ask my annotations": the (possibly user-edited)
 *  question plus the annotations block. The block lists the user's own
 *  highlights/notes; keeping it inside the user message means follow-up
 *  questions retain it via the chat history. */
export function annotationsQuestion(question: string, block: string): string {
  const intro =
    getLanguage() === 'nb'
      ? 'Merknadene mine i dokumentet (markeringer, understrekinger og notater, med sidetall):'
      : getLanguage() === 'zh'
        ? '我在文档中的批注（高亮、下划线和便签，附页码）：'
        : 'My annotations in the document (highlights, underlines and notes, with page numbers):'
  return `${question.trim()}\n\n${intro}\n${block}`
}

/** The structured-article-summary request (sent through the normal chat
 *  pipeline so streaming and citation chips come for free) */
export function defaultSummaryBody(): string {
  if (getLanguage() === 'nb') {
    return `Lag et strukturert sammendrag av dokumentet med disse delene som overskrifter (#### Overskrift):

#### Forskningsspørsmål
#### Metode og identifikasjonsstrategi
#### Data
#### Hovedfunn
#### Bidrag
#### Begrensninger

Hold hver del til 1–4 setninger og siter kilden for hvert vesentlige punkt. Hvis dokumentet ikke er en empirisk forskningsartikkel, tilpass delene til dokumenttypen (f.eks. Problemstilling/Tilnærming/Konklusjoner for en rapport) og si kort fra om det.`
  }
  return `Write a structured summary of the document using these sections as headings (#### Heading):

#### Research question
#### Method and identification strategy
#### Data
#### Main findings
#### Contribution
#### Limitations

Keep each section to 1–4 sentences and cite the source for every substantive point. If the document is not an empirical research article, adapt the sections to the document type (e.g. Problem/Approach/Conclusions for a report) and briefly say so.`
}

/** The summary's language paragraph: fixed, since the reader typed nothing
 *  and the chat's rule defers to what the message itself says */
export function summaryLanguageLine(): string {
  if (getLanguage() === 'nb') {
    return `

Språk: har brukeren skrevet egne meldinger tidligere i denne samtalen, skriv hele sammendraget på språket de er skrevet på; ellers på norsk bokmål. Det gjelder overskriftene også, uansett hvilket språk dokumentet er på; sitatene står ordrett.`
  }
  return `

Language: if the user has written messages of their own earlier in this conversation, write the whole summary in the language they wrote them in; otherwise write it in ${answerLanguage()}. That goes for the section headings too, whatever language the document is in; the quotes stay verbatim.`
}

// ---------- The reader's own versions («Under panseret») ----------
//
// Each function below sends the reader's text where they wrote one
// (shared/ai-prompts.ts, read at call time) and the default above otherwise;
// with nothing stored, each returns its default byte for byte. Only the
// function's own text is replaced — the language rules, the scaffolds with
// the reader's words and the passage search's list format are fixed.

export function chatSystem(): string {
  return resolvePrompt(readAiPrompts(), 'chat', defaultChatSystem())
}

export function explainSystem(mode: 'explain' | 'simplify'): string {
  return resolvePrompt(readAiPrompts(), mode, defaultExplainSystem(mode))
}

export function askSystem(): string {
  return resolvePrompt(readAiPrompts(), 'ask', defaultAskSystem())
}

export function critiqueSystem(): string {
  return resolvePrompt(readAiPrompts(), 'critique', defaultCritiqueSystem())
}

export function figureSystem(): string {
  return resolvePrompt(readAiPrompts(), 'figure', defaultFigureSystem())
}

export function referenceSystem(): string {
  return resolvePrompt(readAiPrompts(), 'reference', defaultReferenceSystem())
}

/** The structured-article-summary request (sent through the normal chat
 *  pipeline so streaming and citation chips come for free) */
export function summaryPrompt(): string {
  return resolvePrompt(readAiPrompts(), 'summary', defaultSummaryBody()) + summaryLanguageLine()
}

/** A function's default text, as the current language builds it */
export function defaultPrompt(id: PromptId): string {
  switch (id) {
    case 'chat':
      return defaultChatSystem()
    case 'summary':
      return defaultSummaryBody()
    case 'explain':
    case 'simplify':
      return defaultExplainSystem(id)
    case 'ask':
      return defaultAskSystem()
    case 'critique':
      return defaultCritiqueSystem()
    case 'figure':
      return defaultFigureSystem()
    case 'reference':
      return defaultReferenceSystem()
  }
}

/** The default as it is fingerprinted: with the answer language named the
 *  same on every machine, so a reader on a Spanish system and one on an
 *  English one see the same «the default has changed» verdict */
export function promptBase(id: PromptId): string {
  pinnedAnswerLanguage = '‹language›'
  try {
    return defaultPrompt(id)
  } finally {
    pinnedAnswerLanguage = null
  }
}
