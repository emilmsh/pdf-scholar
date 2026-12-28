// The colour a comment on selected text starts in, in the real app: yellow
// until a highlight colour has been chosen, then the last one chosen — and
// never the toolbar highlighter's stored colour, which only the toolbar moves
// (a grey picked there once came back on every comment; Emil, 2026-12-28).
// Run: npm run build && node scripts/test-comment-color.mjs
import { writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, openSocket, waitForPageTargets, launchApp, evaluate, sleep } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 9363
const YELLOW = 'rgba(255, 213, 74'
const GREEN = 'rgba(126, 211, 126'
const BLUE = 'rgba(111, 182, 255'

let failures = 0
const ok = (cond, msg) => {
  console.log(`  ${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) failures++
}

const app = launchApp({
  root: ROOT,
  mainJs: join(ROOT, 'out', 'main', 'index.js'),
  args: [join(ROOT, 'src', 'renderer', 'public', 'sample.pdf')],
  port: PORT,
  prepareProfile: (p) => writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ settings: { language: 'nb' } }))
})

try {
  const [target] = await waitForPageTargets(PORT, 1)
  const send = cdp(await openSocket(target.webSocketDebuggerUrl))
  await send('Runtime.enable')
  await send('Page.enable')
  const PRELUDE = `
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const until = async (f) => { for (let i = 0; i < 80; i++) { const v = f(); if (v) return v; await sleep(100) } return null }
    const lines = () => [...document.querySelectorAll('.textLayer span')].filter((s) => s.textContent.trim().length > 12 && s.getBoundingClientRect().bottom < innerHeight - 40)
    const marks = () => [...document.querySelectorAll('.annot-highlight')].map((e) => e.style.background)
    const mid = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }
  `
  const run = (body) => evaluate(send, body, PRELUDE)
  const mouse = (type, x, y) =>
    send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
  const press = async (at) => {
    await mouse('mousePressed', at.x, at.y)
    await mouse('mouseReleased', at.x, at.y)
  }
  /** Select line `n` with the mouse and press what `find` returns in the menu */
  const onLine = async (n, find) => {
    const r = await run(`const e = await until(() => lines()[${n}]); await sleep(300); const r = e.getBoundingClientRect(); return { x: r.left + 2, x2: r.right - 2, y: r.top + r.height / 2 }`)
    await mouse('mousePressed', r.x, r.y)
    for (let i = 1; i <= 6; i++) await mouse('mouseMoved', r.x + ((r.x2 - r.x) * i) / 6, r.y)
    await mouse('mouseReleased', r.x2, r.y)
    const at = await run(`const e = await until(() => { const m = document.querySelector('.selection-menu'); return m && (${find}) }); await sleep(200); return e && mid(e)`)
    if (!at) throw new Error(`nothing to press in the selection menu on line ${n}`)
    await press(at)
    await sleep(400)
  }
  const COMMENT = `[...m.querySelectorAll('button')].find((b) => /^Kommenter/.test(b.textContent.trim() || b.title))`
  const closeBubble = async () => {
    await press({ x: 380, y: 200 })
    await sleep(300)
  }

  // A grey left in the toolbar's highlighter, from before
  await run(`
    await until(() => lines().length)
    const p = JSON.parse(localStorage.getItem('pdfx-tool-prefs') || '{}')
    p.markup = { ...p.markup, highlight: { color: [0.6, 0.6, 0.6], opacity: 0.5 } }
    localStorage.setItem('pdfx-tool-prefs', JSON.stringify(p))
  `)
  await send('Page.reload')
  await sleep(1500)
  // A reload lands in the library: open the document again from there
  await run(`(await until(() => [...document.querySelectorAll("button, [role=button], a")].find((b) => /sample/.test(b.textContent + b.title)))).click(); await until(() => lines().length); await sleep(1000)`)

  await onLine(0, COMMENT)
  let m = await run('return { marks: marks(), typing: document.activeElement?.className, pref: JSON.parse(localStorage.getItem("pdfx-tool-prefs")).markup.highlight.color }')
  ok(m.pref[0] === 0.6, 'the toolbar highlighter is grey')
  ok(m.marks.length === 1 && m.marks[0].startsWith(YELLOW), `the first comment starts in yellow (${m.marks})`)
  ok(m.typing === 'annot-popover-text', 'with the comment field ready')

  await press(await run(`return mid(document.querySelectorAll('.annot-popover .color-dot')[1] ?? document.querySelectorAll('.annot-popover button[title]')[1])`))
  await sleep(300)
  await closeBubble()
  await onLine(1, COMMENT)
  m = await run('return marks()')
  ok(m.length === 2 && m.every((c) => c.startsWith(GREEN)), `recoloured green in its bubble, the next one starts in green (${m})`)
  await closeBubble()

  await onLine(2, `m.querySelectorAll('.menu-color-group')[0].querySelectorAll('.color-dot')[2]`)
  await onLine(3, COMMENT)
  m = await run('return marks()')
  ok(m.length === 4 && m.filter((c) => c.startsWith(BLUE)).length === 2, `after a blue highlight from the menu, in blue (${m})`)
} catch (err) {
  ok(false, err instanceof Error ? err.message : String(err))
} finally {
  await app.cleanup()
}
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} FAILURE(S)`)
process.exit(failures === 0 ? 0 : 1)
