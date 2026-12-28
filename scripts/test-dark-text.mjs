// Proof for the text of a page that a dark theme turns over
// (src/renderer/src/dark-text.ts): which text gets the extra passes, that every
// pass is the same glyph in the same place, and that a canvas is prepared once.
// That the result weighs what the light page's text does is judged by pixels,
// in the real app: test:themes-desktop.
// Run: node scripts/test-dark-text.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const out = join(mkdtempSync(join(tmpdir(), 'dark-text-')), 'dark-text.mjs')
await build({
  entryPoints: [fileURLToPath(new URL('../src/renderer/src/dark-text.ts', import.meta.url))],
  outfile: out, format: 'esm', bundle: true, logLevel: 'silent'
})
const { DARK_TEXT_PASSES, prepareDarkText, thickens } = await import(pathToFileURL(out).href)

let failures = 0
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!cond) failures++
}

const state = (over = {}) => ({ fillStyle: '#000000', globalAlpha: 1, globalCompositeOperation: 'source-over', ...over })
ok(thickens(state()), 'black text')
ok(thickens(state({ fillStyle: '#0000ff' })), 'a blue link')
ok(thickens(state({ fillStyle: '#cc0000' })), 'red text')
ok(!thickens(state({ fillStyle: '#ffffff' })), 'not white text on a dark box')
ok(!thickens(state({ fillStyle: '#ffff00' })), 'not yellow text')
ok(!thickens(state({ globalAlpha: 0.5 })), 'not see-through text: every pass would darken it')
ok(!thickens(state({ fillStyle: 'rgba(0, 0, 0, 0.5)' })), 'not a see-through colour')
ok(!thickens(state({ fillStyle: { pattern: true } })), 'not a pattern fill')
ok(!thickens(state({ globalCompositeOperation: 'multiply' })), 'not under a blend mode')

const calls = []
const ctx = { ...state(), fillText(...args) { calls.push([this === ctx, ...args].join()) } }
const asked = []
const canvas = { getContext: (...a) => (asked.push(a), ctx) }
prepareDarkText(canvas)
ok(asked.length === 1 && asked[0][0] === '2d' && asked[0][1]?.alpha !== false, 'the context is asked for with alpha, which is what gives grey edges')
ctx.fillText('a', 3, 4)
ok(calls.length === DARK_TEXT_PASSES + 1 && new Set(calls).size === 1 && calls[0] === 'true,a,3,4', 'every pass draws the same glyph in the same place')
calls.length = 0
prepareDarkText(canvas)
ctx.fillText('a', 3, 4)
ok(calls.length === DARK_TEXT_PASSES + 1, 'a canvas prepared twice (the slide show keeps its own) is not thickened twice')
calls.length = 0
ctx.fillStyle = '#ffffff'
ctx.fillText('b', 0, 0)
ok(calls.length === 1, 'light text is drawn once')

console.log(failures ? `\n${failures} failure(s)` : '\nAll dark-text checks passed.')
process.exit(failures ? 1 : 0)
