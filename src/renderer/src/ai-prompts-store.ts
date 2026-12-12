// Where the reader's own AI instructions are kept (rules: shared/ai-prompts.ts).
//
// localStorage, read AT CALL TIME by the prompt builders in ai.ts — never
// held in React state — so a second window or the detached assistant cannot
// send a text the reader has since changed or reset. The parse is cached on
// the raw string, so a build that reads it ten times parses once. Anywhere
// localStorage is missing (the Node tests that import ai.ts) reads as «no
// change», which is what keeps every default byte for byte as it was.
import { EMPTY_PROMPTS, parseAiPrompts, serializeAiPrompts, type AiPrompts } from '../../shared/ai-prompts'

const LS_KEY = 'pdfx.aiPrompts'

let cachedRaw: string | null = null
let cached: AiPrompts = EMPTY_PROMPTS

export function readAiPrompts(): AiPrompts {
  let raw: string | null = null
  try {
    raw = globalThis.localStorage?.getItem(LS_KEY) ?? null
  } catch {
    return EMPTY_PROMPTS
  }
  if (raw === cachedRaw) return cached
  cachedRaw = raw
  cached = parseAiPrompts(raw)
  return cached
}

const listeners = new Set<() => void>()

export function writeAiPrompts(prompts: AiPrompts): void {
  try {
    const raw = serializeAiPrompts(prompts)
    if (raw === null) localStorage.removeItem(LS_KEY)
    else localStorage.setItem(LS_KEY, raw)
  } catch {
    // Storage full or unavailable: the change is not kept, and the page
    // reads back what is
  }
  for (const cb of listeners) cb()
}

/** Called when this window or another changes the stored instructions */
export function onAiPromptsChange(cb: () => void): () => void {
  listeners.add(cb)
  const onStorage = (e: StorageEvent): void => {
    if (e.key === LS_KEY || e.key === null) cb()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(cb)
    window.removeEventListener('storage', onStorage)
  }
}
