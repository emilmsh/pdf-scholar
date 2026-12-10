// The reader's standing personalization for the assistant (AiPersonalization
// in shared/types.ts): the one place its stored shape is cleaned and its
// model-facing clause is rendered, so the settings UI, the three config
// stores (desktop state file, extension chrome.storage, web localStorage) and
// every provider path in shared/ai-chat.ts agree on the same text.
//
// The clause is subordinate by construction, twice over: shared/ai-chat.ts
// appends it right after the request's own system text — before the
// web-search hint, the quote contract and the languageRule that closes every
// prompt — and the heading below says the task, citation, language and
// grounding instructions win. A stored text can therefore steer tone and
// approach but never outrank the rules the app itself stands behind.
import type { AiPersonalization } from './types'

/** Field caps, enforced on load and in the settings fields (maxLength). The
 *  identity is a role in a sentence or two; the response instructions may run
 *  to a short paragraph of preferences. Together they stay well inside the
 *  fixed reserve the document budget already keeps next to the document. */
export const AI_PERSONALIZATION_IDENTITY_MAX = 2000
export const AI_PERSONALIZATION_INSTRUCTIONS_MAX = 4000

export const DEFAULT_AI_PERSONALIZATION: AiPersonalization = {
  enabled: false,
  identity: '',
  instructions: ''
}

const cappedText = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.slice(0, max) : ''

/** A stored personalization is untrusted input like every other stored
 *  string: anything that is not exactly the expected shape (old config with
 *  the field missing, a hand-edited state file, a patch from an older build)
 *  normalizes to the default or to capped text, field by field, and never
 *  throws. Whitespace-only texts are kept as stored — the clause builder
 *  below treats them as absent. */
export function normalizeAiPersonalization(value: unknown): AiPersonalization {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_AI_PERSONALIZATION }
  }
  const p = value as Partial<AiPersonalization>
  return {
    enabled: p.enabled === true,
    identity: cappedText(p.identity, AI_PERSONALIZATION_IDENTITY_MAX),
    instructions: cappedText(p.instructions, AI_PERSONALIZATION_INSTRUCTIONS_MAX)
  }
}

/** Patch semantics like azure/compat in mergeAiConfig: fields the patch does
 *  not name keep the base values; a patch that is not an object changes
 *  nothing. */
export function mergeAiPersonalization(base: unknown, patch: unknown): AiPersonalization {
  const current = normalizeAiPersonalization(base)
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return current
  return normalizeAiPersonalization({ ...current, ...patch })
}

/** The clause shared/ai-chat.ts appends after the request's system text, or
 *  '' when there is nothing to say: personalization off, or both texts blank
 *  (whitespace counts as blank). One rendering for every provider, built
 *  here so the settings screen and the wire never drift apart. English on
 *  purpose, like the web-search hints and the quote contract beside it:
 *  model-facing instructions stay English for every UI language, and the
 *  reader's own texts ride along verbatim inside their headings. */
export function buildPersonalizationClause(value: unknown): string {
  const p = normalizeAiPersonalization(value)
  if (!p.enabled) return ''
  const identity = p.identity.trim()
  const instructions = p.instructions.trim()
  if (!identity && !instructions) return ''
  const parts = [
    '',
    '',
    'USER PREFERENCES (standing instructions from the user about who you are to them and how to answer):',
    '- Apply these preferences only where they do not conflict with the task, citation, language, document-grounding or safety instructions in this prompt — those always win.'
  ]
  if (identity) parts.push(`- Assistant identity:\n${identity}`)
  if (instructions) parts.push(`- Response instructions:\n${instructions}`)
  return parts.join('\n')
}
