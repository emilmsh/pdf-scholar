// The reader's own versions of the AI functions' instructions, and their own
// standing instructions («Under panseret», Emil 2026-12-12: once every prompt
// is shown, letting the reader change it is a short step — with an easy way
// back, since a change can make a function worse or break it).
//
// What is editable is the FUNCTION'S OWN text only. The rules the app reads
// its answers by — the citation contract, the answer language, the passage
// search's list format, the scaffolds with the reader's words in them — are
// shown but never editable (ai-assembly.ts, ai.ts).
//
// Stored per machine in the renderer (localStorage, like the custom colours),
// outside the settings so «Tilbakestill innstillinger» does not erase text
// the reader wrote; the dialog has its own reset. A stored value is untrusted
// input: anything this file does not recognise reads as «no change».

/** The functions whose own text the reader may change. The passage search
 *  is not one: the app reads its answer as a numbered list. */
export const PROMPT_IDS = [
  'chat',
  'summary',
  'explain',
  'simplify',
  'ask',
  'critique',
  'figure',
  'reference'
] as const
export type PromptId = (typeof PROMPT_IDS)[number]

/** One function's text as the reader wrote it. `lang` and `base` record the
 *  default it replaced (the interface language and a hash of the text), so
 *  the page can say when the app's own default has changed since. */
export interface PromptOverride {
  text: string
  lang: string
  base: string
}

export interface AiPrompts {
  overrides: Partial<Record<PromptId, PromptOverride>>
  /** Standing instructions sent with every AI request but the passage search */
  own: { on: boolean; text: string }
}

export const PROMPT_MAX = 12_000
export const OWN_MAX = 4_000

export const EMPTY_PROMPTS: AiPrompts = { overrides: {}, own: { on: false, text: '' } }

// C0/C1 controls but tab and newline, and the bidi overrides and isolates
// that can make a text read differently from what is sent
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩﻿]/g

/** A text as it may be stored and sent: line ends made \n, controls and
 *  direction marks removed, cut to `max` characters, trailing blank lines
 *  dropped (never leading ones — they are part of a text's layout). */
export function cleanPromptText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const text = value.replace(/\r\n?/g, '\n').replace(UNSAFE, '').slice(0, max)
  return text.replace(/\s+$/, '')
}

/** A short, stable fingerprint of a default text (FNV-1a, 32 bits) */
export function promptHash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

const isId = (v: string): v is PromptId => (PROMPT_IDS as readonly string[]).includes(v)

/** The stored value, read as untrusted input */
export function parseAiPrompts(raw: string | null | undefined): AiPrompts {
  if (!raw) return EMPTY_PROMPTS
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return EMPTY_PROMPTS
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return EMPTY_PROMPTS
  const d = data as { overrides?: unknown; own?: unknown }
  const overrides: AiPrompts['overrides'] = {}
  if (d.overrides && typeof d.overrides === 'object' && !Array.isArray(d.overrides)) {
    for (const [id, value] of Object.entries(d.overrides as Record<string, unknown>)) {
      if (!isId(id) || !value || typeof value !== 'object') continue
      const v = value as { text?: unknown; lang?: unknown; base?: unknown }
      const text = cleanPromptText(v.text, PROMPT_MAX)
      if (!text.trim()) continue
      overrides[id] = {
        text,
        lang: typeof v.lang === 'string' ? v.lang.slice(0, 16) : '',
        base: typeof v.base === 'string' ? v.base.slice(0, 16) : ''
      }
    }
  }
  const o = d.own && typeof d.own === 'object' ? (d.own as { on?: unknown; text?: unknown }) : {}
  const ownText = cleanPromptText(o.text, OWN_MAX)
  return { overrides, own: { on: o.on === true && ownText.trim() !== '', text: ownText } }
}

/** The text a function sends: the reader's, else the default */
export function resolvePrompt(prompts: AiPrompts, id: PromptId, fallback: string): string {
  return prompts.overrides[id]?.text ?? fallback
}

/** Set (or, with text blank or equal to the default, clear) one function's
 *  text. Returns a new value; the stored one is never mutated. */
export function withOverride(
  prompts: AiPrompts,
  id: PromptId,
  text: string,
  def: string,
  lang: string,
  /** The default as fingerprinted (ai.ts promptBase); the default itself
   *  when omitted */
  base: string = def
): AiPrompts {
  const clean = cleanPromptText(text, PROMPT_MAX)
  const overrides = { ...prompts.overrides }
  if (!clean.trim() || clean === cleanPromptText(def, PROMPT_MAX)) delete overrides[id]
  else overrides[id] = { text: clean, lang, base: promptHash(base) }
  return { ...prompts, overrides }
}

export function withOwn(prompts: AiPrompts, own: { on: boolean; text: string }): AiPrompts {
  const text = cleanPromptText(own.text, OWN_MAX)
  return { ...prompts, own: { on: own.on && text.trim() !== '', text } }
}

/** The own instructions as they ride on a request: empty unless switched on */
export function activeOwnText(prompts: AiPrompts): string {
  return prompts.own.on ? prompts.own.text.trim() : ''
}

/** True when the app's own default has changed since the reader wrote their
 *  version — judged only in the language it was written in, since the
 *  default reads differently in every language */
export function defaultChangedSince(o: PromptOverride, base: string, lang: string): boolean {
  return o.lang === lang && o.base !== '' && o.base !== promptHash(base)
}

/** Nothing customised and no own instructions: every request is exactly
 *  what the app sends by default */
export function isDefault(prompts: AiPrompts): boolean {
  return Object.keys(prompts.overrides).length === 0 && activeOwnText(prompts) === ''
}

export function serializeAiPrompts(prompts: AiPrompts): string | null {
  const own = prompts.own.text.trim() ? prompts.own : undefined
  if (Object.keys(prompts.overrides).length === 0 && !own) return null
  return JSON.stringify({ overrides: prompts.overrides, ...(own ? { own } : {}) })
}
