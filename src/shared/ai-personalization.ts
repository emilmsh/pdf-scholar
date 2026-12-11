// The reader's standing personalization for the assistant (AiPersonalization
// in shared/types.ts): the one place its stored shape is cleaned and its
// model-facing clause is rendered, so the settings UI, the three config
// stores (desktop state file, extension chrome.storage, web localStorage) and
// every provider path in shared/ai-chat.ts agree on the same text.
//
// The clause is subordinate by construction: shared/ai-chat.ts appends it to
// the reader's own USER turn, never to the system/instructions slot where the
// app's task, citation, language and grounding rules live. Providers weight
// system/developer instructions above user text, so that role boundary — not
// the wording below — is what keeps a stored text from outranking the rules
// the app itself stands behind. The heading states the same intent for the
// model's benefit; treat it as a hint, never as the safety mechanism.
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

const cappedText = (value: unknown, max: number): string => {
  if (typeof value !== 'string') return ''
  if (value.length <= max) return value
  const cut = value.slice(0, max)
  // A UTF-16 slice can land between an emoji's two code units. Drop the lone
  // high surrogate rather than store/send half a character; one unit under
  // the cap is cheaper than an invalid string on the wire.
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut
}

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
  const p = patch as Partial<AiPersonalization>
  // An explicitly undefined field counts as "not named", not as "clear it":
  // optional fields on an IPC/extension patch can arrive that way, and a
  // provider switch must never erase the reader's texts.
  return normalizeAiPersonalization({
    enabled: p.enabled === undefined ? current.enabled : p.enabled,
    identity: p.identity === undefined ? current.identity : p.identity,
    instructions: p.instructions === undefined ? current.instructions : p.instructions
  })
}

/** The clause shared/ai-chat.ts appends to the reader's latest user turn, or
 *  '' when there is nothing to say: personalization off, or both texts blank
 *  (whitespace counts as blank). One rendering for every provider, built
 *  here so the settings screen and the wire never drift apart. English on
 *  purpose, like the web-search hints and the quote contract: model-facing
 *  instructions stay English for every UI language, and the reader's own
 *  texts ride along verbatim inside their headings. */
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
