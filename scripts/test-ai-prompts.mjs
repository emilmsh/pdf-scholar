// The reader's own AI instructions («Under panseret», Emil 2026-12-12):
// shared/ai-prompts.ts (the rules), the prompt builders in
// src/renderer/src/ai.ts (the real module) and the assembly in
// shared/ai-assembly.ts.
//
// - With nothing stored every builder returns its default byte for byte —
//   the promise that the feature costs a reader who never opens it nothing.
// - A stored value is untrusted input: junk, unknown ids, non-strings,
//   control and direction characters, CRLF, runaway length, a blank text.
// - Only a function's OWN text is replaced: the summary keeps its language
//   paragraph, the passage search's prompt and every scaffold with the
//   reader's words are untouched, and a changed text survives a change of
//   interface language (Emil: «Gjelder alle språk»).
// - The own instructions ride right after the request's own prompt, under a
//   fixed header, before the web-search hint, the citation contract and the
//   answer language — which stays LAST; blank or off, the prompt is exactly
//   what it was.
// - «The default has changed» is judged in the language the text was written
//   in, and not by the machine's language list.
// Run: node scripts/test-ai-prompts.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

let failures = 0
function ok(cond, msg) {
  if (!cond) {
    failures++
    console.error(`  ✗ ${msg}`)
  }
}
function eq(got, want, msg) {
  const g = JSON.stringify(got)
  const w = JSON.stringify(want)
  if (g !== w) {
    failures++
    console.error(`  ✗ ${msg}\n      got  ${g}\n      want ${w}`)
  }
}

// A localStorage the store can read (Node has none)
const mem = new Map()
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k)
}
Object.defineProperty(globalThis, 'navigator', {
  value: { language: 'en-US', languages: ['en-US'] },
  configurable: true,
  writable: true
})

const dir = mkdtempSync(join(tmpdir(), 'ai-prompts-'))
const ROOT = fileURLToPath(new URL('..', import.meta.url))
await build({
  stdin: {
    contents: [
      `export * from './src/renderer/src/ai'`,
      `export * as P from './src/shared/ai-prompts'`,
      `export * as S from './src/renderer/src/ai-prompts-store'`,
      `export * as As from './src/shared/ai-assembly'`,
      `export { setLanguage, setSystemLanguages } from './src/renderer/src/i18n'`
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts'
  },
  outfile: join(dir, 'ai.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  logLevel: 'silent'
})
const A = await import(pathToFileURL(join(dir, 'ai.mjs')).href)
const { P, S, As } = A
const KEY = 'pdfx.aiPrompts'

// ---------- untrusted input ----------

const empty = { overrides: {}, own: { on: false, text: '' } }
for (const [raw, what] of [
  [null, 'nothing stored'],
  ['', 'an empty string'],
  ['not json', 'junk'],
  ['[1,2]', 'a list'],
  ['"text"', 'a bare string'],
  ['{"overrides":[1]}', 'overrides as a list'],
  ['{"overrides":{"search":{"text":"x"}}}', 'the passage search (not editable)'],
  ['{"overrides":{"chat":{"text":42}}}', 'a text that is not a string'],
  ['{"overrides":{"chat":{"text":"   \\n  "}}}', 'a blank text'],
  ['{"overrides":{"__proto__":{"text":"x"}}}', 'a prototype key'],
  ['{"own":{"on":"true","text":"x"}}', 'own switched on by anything but true'],
  ['{"own":{"on":true,"text":"  "}}', 'own switched on with nothing in it']
]) {
  const got = P.parseAiPrompts(raw)
  eq({ overrides: got.overrides, own: { on: got.own.on } }, { overrides: {}, own: { on: false } }, `${what} reads as no change`)
}
{
  const got = P.parseAiPrompts(
    JSON.stringify({
      overrides: {
        chat: { text: 'Line one\r\nline\u0000 two‮⁦ end\u0007\t ok\n\n\n', lang: 'en', base: 'abc' },
        figure: { text: 'x'.repeat(P.PROMPT_MAX + 500) },
        ask: 'not an object'
      },
      own: { on: true, text: 'Me.' + 'y'.repeat(P.OWN_MAX) }
    })
  )
  eq(got.overrides.chat.text, 'Line one\nline two end\t ok', 'CRLF made \\n, controls and direction marks gone, tab kept, trailing blank lines dropped')
  eq(got.overrides.figure.text.length, P.PROMPT_MAX, 'a runaway text is cut at the cap')
  ok(!('ask' in got.overrides), 'an entry that is not an object is dropped')
  eq(got.own.text.length, P.OWN_MAX, 'own instructions are cut at their cap')
  ok(got.own.on === true, 'own instructions switched on with text stay on')
  eq(got.overrides.chat.lang, 'en', 'the language is kept')
}

// ---------- the builders: nothing stored = the default, byte for byte ----------

const builders = () => ({
  chat: A.chatSystem(),
  explain: A.explainSystem('explain'),
  simplify: A.explainSystem('simplify'),
  ask: A.askSystem(),
  critique: A.critiqueSystem(),
  figure: A.figureSystem(),
  reference: A.referenceSystem(),
  summary: A.summaryPrompt(),
  search: A.semanticSearchPrompt('topic')
})
const defaults = () => ({
  chat: A.defaultChatSystem(),
  explain: A.defaultExplainSystem('explain'),
  simplify: A.defaultExplainSystem('simplify'),
  ask: A.defaultAskSystem(),
  critique: A.defaultCritiqueSystem(),
  figure: A.defaultFigureSystem(),
  reference: A.defaultReferenceSystem(),
  summary: A.defaultSummaryBody() + A.summaryLanguageLine(),
  search: A.semanticSearchPrompt('topic')
})
for (const lang of ['nb', 'en', 'zh']) {
  A.setLanguage(lang)
  mem.clear()
  eq(builders(), defaults(), `${lang}: nothing stored — every builder is its default`)
  mem.set(KEY, 'junk{')
  eq(builders(), defaults(), `${lang}: junk stored — every builder is its default`)
}
A.setLanguage('en')
mem.clear()
ok(A.summaryPrompt().includes('briefly say so.\n\nLanguage: if the user'), 'the summary is its body, a blank line and its language paragraph')
A.setLanguage('nb')
ok(A.summaryPrompt().includes('si kort fra om det.\n\nSpråk: har brukeren'), 'the Norwegian summary splits at the same place')
for (const id of P.PROMPT_IDS) ok(A.defaultPrompt(id).trim().length > 40, `defaultPrompt('${id}') is a text`)

// ---------- a changed text ----------

A.setLanguage('nb')
let state = P.withOverride(P.EMPTY_PROMPTS, 'chat', 'Mine egne chat-instruksjoner.', A.defaultPrompt('chat'), 'nb', A.promptBase('chat'))
state = P.withOverride(state, 'summary', 'Bare tre punkter.', A.defaultPrompt('summary'), 'nb', A.promptBase('summary'))
S.writeAiPrompts(state)
eq(A.chatSystem(), 'Mine egne chat-instruksjoner.', 'the chat sends the reader\'s text')
eq(A.defaultChatSystem().slice(0, 20), 'Du er forskningsassi', 'the default is still there to show and to go back to')
eq(A.summaryPrompt(), 'Bare tre punkter.' + A.summaryLanguageLine(), 'the summary keeps its fixed language paragraph after the reader\'s text')
eq(A.critiqueSystem(), A.defaultCritiqueSystem(), 'a function the reader did not change sends its default')
eq(A.semanticSearchPrompt('x'), (() => { mem.delete(KEY); const v = A.semanticSearchPrompt('x'); S.writeAiPrompts(state); return v })(), 'the passage search prompt is never the reader\'s')
A.setLanguage('en')
eq(A.chatSystem(), 'Mine egne chat-instruksjoner.', 'a changed text applies in every interface language')
ok(A.summaryPrompt().endsWith(A.summaryLanguageLine()) && A.summaryLanguageLine().includes('Language:'), 'the language paragraph follows the interface language')

// Equal to the default, or blank: nothing is stored
A.setLanguage('en')
eq(P.withOverride(P.EMPTY_PROMPTS, 'ask', A.defaultAskSystem(), A.defaultAskSystem(), 'en').overrides, {}, 'saving the default unchanged stores nothing')
eq(P.withOverride(state, 'chat', '  ', A.defaultChatSystem(), 'en').overrides.chat, undefined, 'saving a blank text goes back to the default')
eq(P.serializeAiPrompts(P.EMPTY_PROMPTS), null, 'nothing to keep writes nothing')
S.writeAiPrompts(P.EMPTY_PROMPTS)
ok(!mem.has(KEY), 'resetting everything removes the stored value')
eq(builders(), defaults(), 'after a reset every builder is its default again')

// ---------- «the default has changed» ----------

{
  A.setLanguage('en')
  A.setSystemLanguages(['es-ES'])
  const onSpanish = A.promptBase('critique')
  A.setSystemLanguages(['de-DE'])
  const onGerman = A.promptBase('critique')
  eq(onSpanish, onGerman, 'the fingerprint does not follow the machine\'s language list')
  ok(onSpanish.includes('‹language›') && !A.defaultCritiqueSystem().includes('‹language›'), 'the fingerprinted text names a stand-in where the sent one names the answer language')
  A.setSystemLanguages(['en-US'])
  const o = P.withOverride(P.EMPTY_PROMPTS, 'critique', 'Mine.', A.defaultCritiqueSystem(), 'en', A.promptBase('critique')).overrides.critique
  ok(!P.defaultChangedSince(o, A.promptBase('critique'), 'en'), 'the same default: no note')
  ok(P.defaultChangedSince(o, A.promptBase('critique') + ' A newer line.', 'en'), 'a newer default in the same language: the note')
  ok(!P.defaultChangedSince(o, 'anything', 'nb'), 'another interface language: no verdict, no note')
  ok(!P.defaultChangedSince({ ...o, base: '' }, 'anything', 'en'), 'no fingerprint stored: no note')
}

// ---------- the own instructions on the wire ----------

{
  const base = { requestId: 1, system: 'SYSTEM', messages: [], document: { title: 't', text: 'x' }, webSearch: 'ask', languageRule: '\n\nLANG' }
  for (const path of ['anthropic', 'responses', 'completions', 'mock']) {
    eq(As.assembledSystem({ ...base, ownInstructions: '   ' }, path), As.assembledSystem(base, path), `${path}: blank own instructions change nothing`)
    const pieces = As.systemPieces({ ...base, ownInstructions: 'Be brief.' }, path).map((p) => p.kind)
    eq(pieces[0], 'request', `${path}: the request's own prompt comes first`)
    eq(pieces[1], 'own', `${path}: the own instructions right after it`)
    eq(pieces.at(-1), 'languageRule', `${path}: the answer language stays last`)
    const sent = As.assembledSystem({ ...base, ownInstructions: 'Be brief.' }, path)
    ok(sent.includes(`${As.OWN_HEADER}Be brief.\n---`), `${path}: they travel under the fixed header`)
    if (path !== 'anthropic') ok(sent.indexOf('Be brief.') < sent.indexOf('CITATION RULES'), `${path}: before the citation contract`)
  }
  eq(P.activeOwnText({ overrides: {}, own: { on: false, text: 'x' } }), '', 'own instructions switched off are not sent')
  eq(P.activeOwnText(P.withOwn(P.EMPTY_PROMPTS, { on: true, text: '  Me.  ' })), 'Me.', 'switched on, they are sent trimmed')
  eq(P.withOwn(P.EMPTY_PROMPTS, { on: true, text: ' ' }).own.on, false, 'nothing to send cannot be switched on')
  ok(!P.isDefault(P.withOwn(P.EMPTY_PROMPTS, { on: true, text: 'Me.' })), 'own instructions on is not the default')
  ok(P.isDefault(P.withOwn(P.EMPTY_PROMPTS, { on: false, text: 'Me.' })), 'kept but off is the default on the wire')
}

if (failures) {
  console.error(`test-ai-prompts: ${failures} check(s) FAILED`)
  process.exit(1)
}
console.log('test-ai-prompts: all checks passed')
