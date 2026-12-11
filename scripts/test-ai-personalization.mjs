// The reader's standing personalization (src/shared/ai-personalization.ts):
// what a stored value may look like after cleaning, and the exact clause the
// shared provider core appends to the latest USER turn — below the app's
// system/instructions rules, never inside them. The clause's PLACEMENT on
// every provider path (user role only, once; never on internal requests;
// byte-identical request when off or blank) is proven in test-ai-chat.mjs —
// this file owns the shape and the rendering.
// Run: node scripts/test-ai-personalization.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'ai-personalization-'))
const out = join(dir, 'ai-personalization.mjs')
await build({
  entryPoints: [fileURLToPath(new URL('../src/shared/ai-personalization.ts', import.meta.url))],
  outfile: out,
  format: 'esm',
  platform: 'node',
  bundle: true,
  logLevel: 'silent'
})
const P = await import(pathToFileURL(out).href)

let failures = 0
function eq(got, want, msg) {
  const g = JSON.stringify(got)
  const w = JSON.stringify(want)
  if (g !== w) {
    failures++
    console.error(`  ✗ ${msg}\n      got  ${g}\n      want ${w}`)
  }
}
function ok(cond, msg) {
  if (!cond) {
    failures++
    console.error(`  ✗ ${msg}`)
  }
}

const OFF = { enabled: false, identity: '', instructions: '' }

// --- normalize: a stored value is untrusted -----------------------------------
eq(P.normalizeAiPersonalization(undefined), OFF, 'missing field (an old config) is the off default')
eq(P.normalizeAiPersonalization(null), OFF, 'null is the off default')
eq(P.normalizeAiPersonalization('text'), OFF, 'a bare string is not a personalization')
eq(P.normalizeAiPersonalization(42), OFF, 'a number is the off default')
eq(P.normalizeAiPersonalization({}), OFF, 'an empty object is the off default, never enabled')
eq(
  P.normalizeAiPersonalization({ enabled: true, identity: 'Id', instructions: 'Do X' }),
  { enabled: true, identity: 'Id', instructions: 'Do X' },
  'a well-shaped value passes through'
)
eq(
  P.normalizeAiPersonalization({ enabled: 'yes', identity: 7, instructions: null }),
  OFF,
  'wrong-typed fields fall back field by field; only literal true enables'
)
eq(
  P.normalizeAiPersonalization({ enabled: 1, identity: 'Id' }).enabled,
  false,
  'truthy-but-not-true does not enable'
)
eq(
  P.normalizeAiPersonalization({ enabled: true, identity: 'x'.repeat(9999), instructions: 'y'.repeat(9999) })
    .identity.length,
  P.AI_PERSONALIZATION_IDENTITY_MAX,
  'identity is capped at the settings field cap'
)
eq(
  P.normalizeAiPersonalization({ enabled: true, identity: 'x'.repeat(9999), instructions: 'y'.repeat(9999) })
    .instructions.length,
  P.AI_PERSONALIZATION_INSTRUCTIONS_MAX,
  'instructions are capped at the settings field cap'
)
{
  // U+1F600 is two UTF-16 units. A naive slice at the cap would keep only its
  // high surrogate; the stored text must never end in half a character.
  const emojiAtCap = P.normalizeAiPersonalization({
    enabled: true,
    identity: 'a'.repeat(P.AI_PERSONALIZATION_IDENTITY_MAX - 1) + '😀',
    instructions: ''
  }).identity
  ok(
    emojiAtCap.length <= P.AI_PERSONALIZATION_IDENTITY_MAX &&
      !/[\uD800-\uDBFF]$/.test(emojiAtCap),
    'a cap that lands inside an emoji drops the whole character, never half of it'
  )
  const lonesome = P.normalizeAiPersonalization({
    enabled: true,
    identity: 'a'.repeat(P.AI_PERSONALIZATION_IDENTITY_MAX - 1) + '😀',
    instructions: ''
  })
  ok(
    !P.buildPersonalizationClause(lonesome).includes('\uFFFD'),
    'and the rendered clause carries no replacement character'
  )
}

// --- merge: patch semantics like azure/compat ---------------------------------
const base = { enabled: true, identity: 'Base id', instructions: 'Base rules' }
eq(P.mergeAiPersonalization(base, undefined), base, 'an absent patch keeps the stored value (provider switch)')
eq(P.mergeAiPersonalization(base, null), base, 'a null patch keeps the stored value')
eq(P.mergeAiPersonalization(base, 'junk'), base, 'a non-object patch keeps the stored value')
eq(
  P.mergeAiPersonalization(base, { identity: 'New id' }),
  { enabled: true, identity: 'New id', instructions: 'Base rules' },
  'a partial patch keeps the fields it does not name'
)
eq(
  P.mergeAiPersonalization(base, { enabled: false }),
  { enabled: false, identity: 'Base id', instructions: 'Base rules' },
  'switching off keeps both texts — they are only unsent, not erased'
)
eq(
  P.mergeAiPersonalization(base, { instructions: 'z'.repeat(99999) }).instructions.length,
  P.AI_PERSONALIZATION_INSTRUCTIONS_MAX,
  'a patch is capped too, not only a load'
)
eq(
  P.mergeAiPersonalization(base, { identity: undefined, enabled: undefined }),
  base,
  'an explicitly undefined field counts as unnamed and keeps the stored value'
)
eq(
  P.mergeAiPersonalization(undefined, { enabled: true, identity: 'Id', instructions: '' }),
  { enabled: true, identity: 'Id', instructions: '' },
  'a full patch on an absent base (the load merge of an old config) is that patch'
)

// --- the clause: rendered once, absent when off/blank ------------------------
eq(P.buildPersonalizationClause(undefined), '', 'no value, no clause')
eq(P.buildPersonalizationClause(OFF), '', 'off, no clause')
eq(
  P.buildPersonalizationClause({ enabled: true, identity: '', instructions: '' }),
  '',
  'enabled but both texts empty, no clause'
)
eq(
  P.buildPersonalizationClause({ enabled: true, identity: '   ', instructions: '\n\t ' }),
  '',
  'whitespace-only texts count as blank'
)
eq(
  P.buildPersonalizationClause({ enabled: false, identity: 'Id', instructions: 'Rules' }),
  '',
  'off with texts stored still sends nothing'
)

const both = P.buildPersonalizationClause({
  enabled: true,
  identity: 'You are an academic assistant specializing in medical education.',
  instructions: 'Explain concepts through cause-and-effect relationships.'
})
ok(both.startsWith('\n\nUSER PREFERENCES'), 'the clause opens with its heading, on its own lines')
ok(both.includes('Assistant identity:\nYou are an academic assistant specializing in medical education.'), 'identity rides verbatim under its heading')
ok(both.includes('Response instructions:\nExplain concepts through cause-and-effect relationships.'), 'instructions ride verbatim under their heading')
ok(both.includes('those always win'), 'the heading states the app’s task/citation/language rules outrank the preferences')

const onlyId = P.buildPersonalizationClause({ enabled: true, identity: 'Be a clinician.', instructions: '' })
ok(onlyId.includes('Assistant identity:') && !onlyId.includes('Response instructions:'), 'identity alone renders without an instructions heading')
const onlyRules = P.buildPersonalizationClause({ enabled: true, identity: '  ', instructions: 'Be terse.' })
ok(!onlyRules.includes('Assistant identity:') && onlyRules.includes('Response instructions:\nBe terse.'), 'instructions alone render without an identity heading')

if (failures) {
  console.error(`\nai-personalization: ${failures} failure(s)`)
  process.exit(1)
}
console.log('ai-personalization: all good')
