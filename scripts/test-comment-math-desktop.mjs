// LaTeX in a comment, in the real app (issue #248): typed as text, drawn where
// it is read, and still the text as typed in the saved file.
//
//   npm run build && npm run test:comment-math-desktop [-- --shots <folder>]
//
// Desktop-session test (CDP against the built app); throwaway profile, no network.
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { cdp, openSocket, waitForPageTargets, launchApp, evaluate, sleep } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 9394
const at = process.argv.indexOf('--shots')
const shots = at > 0 ? resolve(process.argv[at + 1]) : null

let failures = 0
const ok = (cond, msg, detail = '') => {
  console.log(`  ${cond ? '✓' : '✗'} ${msg}${cond ? '' : `  (${JSON.stringify(detail)})`}`)
  if (!cond) failures++
}

const dir = mkdtempSync(join(tmpdir(), 'pdfx-comment-math-'))
const FILE = join(dir, 'math.pdf')
const FIRST = 'The estimator $\\hat{\\beta}$ costs $5 and $10:\n$$\\hat{\\beta} = (X^\\top X)^{-1} X^\\top y$$\nas in H$_2$O.'
const TYPED = 'Here $\\alpha_i$ is fixed'
{
  const doc = mupdf.Document.openDocument(
    readFileSync(join(ROOT, 'src', 'renderer', 'public', 'sample.pdf')), 'application/pdf')
  const page = doc.loadPage(0)
  const note = page.createAnnotation('Text')
  note.setRect([80, 420, 100, 440])
  note.setContents(FIRST)
  note.update()
  writeFileSync(FILE, doc.saveToBuffer('compress').asUint8Array())
}

const app = launchApp({
  root: ROOT,
  mainJs: join(ROOT, 'out', 'main', 'index.js'),
  args: [FILE],
  port: PORT,
  prepareProfile: (profile) =>
    writeFileSync(join(profile, 'pdfx-state.json'), JSON.stringify({ settings: { language: 'en' } }))
})

try {
  const targets = await waitForPageTargets(PORT, 1)
  const send = cdp(await openSocket(targets[0].webSocketDebuggerUrl))
  await send('Runtime.enable')
  const PRELUDE = `
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const until = async (f) => { for (let i = 0; i < 100; i++) { const v = f(); if (v) return v; await sleep(100) } return null }
    const cards = (root) => [...document.querySelectorAll(root + ' .margin-note-card')]
    const mathCard = (root) => cards(root).find((c) => c.querySelector('.katex'))
  `
  const run = (body) => evaluate(send, body, PRELUDE)
  const key = async (k, code, vk, modifiers = 0, text) => {
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers, text })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers })
  }
  const clickAt = async (p) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p })
    for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 })
  }
  const shot = async (name) => {
    if (!shots) return
    mkdirSync(shots, { recursive: true })
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(shots, `${name}.png`), Buffer.from(data, 'base64'))
  }

  await run(`await until(() => document.querySelector('.textLayer span')); await sleep(800)`)
  await key('m', 'KeyM', 77, 0, 'm')

  console.log('read in the margin')
  const card = await run(`
    const c = await until(() => mathCard('.pages'))
    if (!c) return { cards: document.querySelectorAll('.margin-note-card').length }
    await document.fonts.ready
    c.scrollIntoView({ block: 'center' })
    await sleep(400)
    const text = c.querySelector('.margin-card-text')
    const r = c.getBoundingClientRect()
    const inner = [...text.querySelectorAll('.katex-html')].map((e) => e.getBoundingClientRect())
    return {
      formulas: text.querySelectorAll('.katex').length,
      block: text.querySelectorAll('.ai-math-block').length,
      money: text.textContent.includes('costs $5 and $10:'),
      inside: inner.every((b) => b.left >= r.left - 1),
      font: document.fonts.check('12px KaTeX_Main'),
      overflow: text.scrollWidth - text.clientWidth
    }`)
  ok(card.formulas === 3 && card.block === 1, 'the comment is drawn with its three formulas, one on its own line', card)
  ok(card.money, 'the amounts between them are still amounts', card)
  ok(card.inside && card.font && card.overflow <= 0, 'set in the math face, inside the card', card)
  await shot('margin')

  console.log('written as text')
  const spot = await run(`
    const r = mathCard('.pages').querySelector('.margin-card-text').getBoundingClientRect()
    return { x: r.left + 12, y: r.top + 8 }`)
  await clickAt(spot)
  const field = await run(`const f = await until(() => document.activeElement?.matches('.margin-note-card textarea') && document.activeElement); return f?.value ?? null`)
  ok(field?.replace(/\r\n?/g, '\n') === FIRST, 'a press gives the source as it was typed', field)
  await shot('editing')
  await key('a', 'KeyA', 65, 2)
  await send('Input.insertText', { text: TYPED })
  await key('Escape', 'Escape', 27)
  const redrawn = await run(`
    const c = await until(() => { const m = mathCard('.pages'); return m && m.textContent.includes('fixed') && m })
    return c ? c.querySelectorAll('.katex').length : null`)
  ok(redrawn === 1, 'what was typed is drawn when the field is left', redrawn)

  console.log('the Annotations tab')
  const tab = await run(`
    const find = () => [...document.querySelectorAll('.sidebar-tabs button')].find((b) => b.textContent.trim() === 'Annotations')
    const shown = (e) => { const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e.contains(top) }
    if (!find() || !shown(find())) { document.querySelectorAll('.toolbar .tb-btn')[1].click(); await sleep(600) }
    if (!find() || !shown(find())) return 'the side panel did not open'
    find().click()
    const c = await until(() => [...document.querySelectorAll('.margin-note-card')].find((e) => !e.closest('.pages') && e.querySelector('.katex') && shown(e)))
    return c ? c.querySelectorAll('.katex').length : null`)
  ok(tab === 1, 'draws it too', tab)
  await shot('tab')

  console.log('the hover card')
  await key('m', 'KeyM', 77, 0, 'm') // the margin shows the same comment already
  await sleep(600)
  // The note was placed at 80–100 × 420–440 pt on a page 595 pt wide
  const spotOnPage = await run(`
    const r = document.querySelector('.pdf-page').getBoundingClientRect()
    const k = r.width / 595.28
    return { x: r.left + 90 * k, y: r.top + 430 * k }`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spotOnPage.x + 200, y: spotOnPage.y + 100 })
  await sleep(100)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...spotOnPage })
  const seen = await run(`const h = await until(() => document.querySelector('.annot-hover-tip')); return h?.querySelectorAll('.katex').length ?? null`)
  ok(seen === 1, 'draws it too', seen)
  await shot('hover')

  console.log('the file')
  await key('s', 'KeyS', 83, 2)
  let saved = []
  for (let i = 0; i < 40 && !saved.includes(TYPED); i++) {
    await sleep(250)
    try {
      const doc = mupdf.Document.openDocument(readFileSync(FILE), 'application/pdf')
      saved = doc.loadPage(0).getAnnotations().map((a) => a.getContents())
    } catch {
      /* mid-write */
    }
  }
  ok(saved.includes(TYPED), 'holds the comment as it was typed', saved)
} finally {
  await app.cleanup()
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} failed` : '\nall passed')
process.exit(failures ? 1 : 0)
