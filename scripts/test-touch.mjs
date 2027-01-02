// Fingers on the pages, and the pen's eraser end, in the real app.
//
//   npm run test:touch      (needs `npm run build` first)
//
// Touch and mouse are to be equals (Emil, 2027-01-02). With real CDP touches:
// two fingers move and zoom the page whatever tool is armed and draw nothing,
// in both split columns; a swipe that begins on handwriting scrolls, and the
// mark moves once it is selected; text selected with a finger is marked by an
// armed markup tool; the eraser end erases with no drawing tool armed.
//
// What it cannot show: Chromium sends no long press for CDP touches, so the
// selection in section 4 is made by script after a touch; and a real pen's
// eraser end is a hand check.
import { existsSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, openSocket, waitForPageTargets, launchApp, evaluate, sleep } from './lib/cdp.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const PORT = 9341
const FILE = join(tmpdir(), 'pdfx-touch-test.pdf')
const SAMPLE = join(ROOT, 'src', 'renderer', 'public', 'sample.pdf')

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  (' + detail + ')' : ''}`)
  if (!cond) failures++
}

// ------------------------------------------------------- in-page UI helpers

const PRELUDE = `
const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const btn = (prefix) =>
  [...document.querySelectorAll('.tb-btn')].find((b) => (b.title || '').startsWith(prefix));
const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const ui = {
  settle,
  pages() {
    const el = document.querySelector('.pages[data-pane="a"]');
    if (!el) throw new Error('no pages container');
    return el;
  },
  layer() {
    const el = document.querySelector('.pages[data-pane="a"] .draw-layer');
    if (!el) throw new Error('no draw layer (tool not armed?)');
    return el;
  },
  /** Ink marks on the first page, as render facts we can compare */
  inkMarks() {
    return [...document.querySelectorAll('.pages[data-pane="a"] .annot-marks path')].map((p) => {
      const d = p.getAttribute('d') || '';
      return { fill: p.getAttribute('fill'), stroke: p.getAttribute('stroke'), closed: d.trim().endsWith('Z') };
    });
  },
  /** Arm the pen tool via its toolbar button */
  async armPen() {
    const pen = btn('Penn');
    if (!pen) throw new Error('no pen button');
    if (!pen.classList.contains('is-active')) { click(pen); await settle(350); }
  },
  prefs() {
    return JSON.parse(localStorage.getItem('pdfx-tool-prefs') || '{}').input ?? null;
  }
};
`

const evalIn = (send, body) => evaluate(send, body, PRELUDE)

/** A CDP call the renderer never acknowledges (a dispatch can hang when the
 *  page is mid-navigation) must FAIL the run, not hang it forever. */
const withTimeout = (promise, label, ms = 15000) =>
  Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(new Error(`CDP call timed out: ${label}`)), ms))
  ])

/** CDP touch drag: start → moves → end, straight line, ~real spacing */
async function touchDrag(A, from, to, steps = 8) {
  const pt = (x, y) => [{ x: Math.round(x), y: Math.round(y), radiusX: 4, radiusY: 4, force: 0.5 }]
  await A('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) })
  for (let i = 1; i <= steps; i++) {
    await A('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: pt(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps)
    })
    await sleep(16)
  }
  await A('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

// ---------------------------------------------------------------------- main

const mainJs = join(ROOT, 'out', 'main', 'index.js')
if (!existsSync(mainJs)) {
  console.error('out/main/index.js is missing — run `npm run build` first.')
  process.exit(1)
}
copyFileSync(SAMPLE, FILE)

const app = launchApp({ root: ROOT, mainJs, args: [FILE], port: PORT })
const sockets = []

try {
  const [target] = await waitForPageTargets(PORT, 1)
  const ws = await openSocket(target.webSocketDebuggerUrl)
  sockets.push(ws)
  const send = cdp(ws)
  const A = (method, params) => withTimeout(send(method, params), method)
  await A('Runtime.enable')
  await A('Page.enable')
  // Make the page touch-capable for the whole run: CDP touch events need it,
  // and after the reload below the tool menus must show their touch rows
  // (module-level navigator.maxTouchPoints is read once per page load).
  await A('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await A('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })"
  })

  let ready = false
  for (let i = 0; i < 80; i++) {
    const r = await A('Runtime.evaluate', {
      expression: `!!document.querySelector('.pdf-page .text-host .textLayer span')`,
      returnByValue: true
    })
    if (r.result?.value) { ready = true; break }
    await sleep(500)
  }
  check('the document opened with a text layer', ready)
  if (!ready) throw new Error('no text layer')


  const esc = () => evalIn(A, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(300)`)
  /** Where the first page is, and how large */
  const where = (pane = 'a') => evalIn(A, `
    const el = document.querySelector('.pages[data-pane="${pane}"]');
    const r = el.getBoundingClientRect();
    return { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), top: Math.round(el.scrollTop),
      left: Math.round(el.scrollLeft), w: el.querySelector('.pdf-page').offsetWidth, marks: ui.inkMarks().length };
  `)
  /** Two fingers from (a, b) to (c, d), the first landing a moment before */
  async function twoFingers(a, b, c, d) {
    const at = (f) => [0, 1].map((id) => {
      const [p, q] = id === 0 ? [a, c] : [b, d]
      return { id, x: Math.round(p[0] + (q[0] - p[0]) * f), y: Math.round(p[1] + (q[1] - p[1]) * f) }
    })
    await A('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0)[0]] })
    await sleep(30)
    await A('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
    for (let i = 1; i <= 12; i++) {
      await A('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 12) })
      await sleep(16)
    }
    await A('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(900)
  }
  const swipe = (w, dy) => twoFingers([w.cx - 50, w.cy], [w.cx + 50, w.cy], [w.cx - 50, w.cy + dy], [w.cx + 50, w.cy + dy])
  const apart = (w, k, dy = 0) => twoFingers([w.cx - 60, w.cy], [w.cx + 60, w.cy], [w.cx - 60 * k, w.cy + dy], [w.cx + 60 * k, w.cy + dy])

  /** Finger-sized buttons fold some of the toolbar away; a mouse has them all */
  const armMarkup = () => evalIn(A, `
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
    await settle(500);
    click(btn('Marker tekst'));
    await settle(300);
  `)

  // ---- 1. two fingers, no tool ----
  let a = await where()
  await swipe(a, -150)
  let b = await where()
  check('two fingers scroll the page as far as they move', Math.abs(b.top - a.top - 150) <= 3 && b.w === a.w, JSON.stringify([a, b]))

  /** The page point under a client point, as page number + fractions of it */
  const under = (x, y) => evalIn(A, `
    const el = [...document.querySelectorAll('.pages[data-pane="a"] .pdf-page')].find((p) => { const r = p.getBoundingClientRect(); return ${y} >= r.top && ${y} < r.bottom });
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { page: el.dataset.page, x: (${x} - r.left) / r.width, y: (${y} - r.top) / r.height };
  `)
  const before = await under(b.cx, b.cy)
  await apart(b, 1.6, -60)
  const c = await where()
  const after = await under(b.cx, b.cy - 60)
  check('two fingers zoom', c.w > b.w * 1.25 && c.w < b.w * 1.75, `${b.w} -> ${c.w}`)
  check('…and the point between them follows', !!before && !!after && before.page === after.page &&
    Math.abs(after.y - before.y) * c.w * 1.41 < 12, JSON.stringify([before, after]))
  await apart(c, 2.2) // wider than the window
  const wide = await where()
  await twoFingers([c.cx - 40, c.cy], [c.cx + 60, c.cy], [c.cx - 120, c.cy], [c.cx - 20, c.cy])
  const side = await where()
  check('a zoomed page moves sideways too', Math.abs(side.left - wide.left - 80) <= 3 && side.w === wide.w, JSON.stringify([wide, side]))

  // ---- 2. the same with a tool a finger draws with ----
  await A('Page.reload')
  for (let i = 0; i < 40; i++) {
    await sleep(400)
    const r = await A('Runtime.evaluate', { expression: `!!document.querySelector('.recent-row')`, returnByValue: true })
    if (r.result?.value) break
  }
  await evalIn(A, `click(document.querySelector('.recent-row')); await settle(3500); await ui.armPen()`)
  check('a finger draws before any pen is seen', await evalIn(A, `return document.documentElement.classList.contains('finger-draw')`))
  a = await where()
  await swipe(a, -120)
  b = await where()
  check('two fingers scroll with the pen tool armed', Math.abs(b.top - a.top - 120) <= 3, `${a.top} -> ${b.top}`)
  await apart(b, 0.6)
  const small = await where()
  check('…and zoom', small.w < b.w * 0.85, `${b.w} -> ${small.w}`)
  check('…and draw nothing', small.marks === 0, `${small.marks} mark(s)`)
  await touchDrag(A, { x: small.cx - 60, y: small.cy }, { x: small.cx + 60, y: small.cy + 6 })
  await sleep(900)
  check('one finger draws right after', (await where()).marks === 1)

  // ---- 3. a swipe over the handwriting ----
  await esc()
  const mark = () => evalIn(A, `
    const el = [...document.querySelectorAll('.pages[data-pane="a"] .annot-marks path')].pop();
    const r = el.getBoundingClientRect(), p = el.closest('.pdf-page').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), onPage: Math.round(r.top - p.top), top: Math.round(ui.pages().scrollTop),
      selected: document.querySelectorAll('.annot-selection').length };
  `)
  let m0 = await mark()
  await touchDrag(A, m0, { x: m0.x, y: m0.y - 120 })
  await sleep(900)
  let m1 = await mark()
  check('a swipe that begins on handwriting scrolls', m1.top > m0.top + 40 && m1.onPage === m0.onPage, JSON.stringify([m0, m1]))
  const tap = async (p) => {
    await A('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] })
    await sleep(40)
    await A('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(700)
  }
  await tap(m1)
  const picked = await mark()
  check('a tap selects it', picked.selected === 1 && picked.onPage === m1.onPage, JSON.stringify(picked))
  await A('Input.dispatchMouseEvent', { type: 'mouseMoved', x: m1.x + 80, y: m1.y + 80 })
  await sleep(300)
  check('…and it does not hang on to the pointer', (await mark()).onPage === m1.onPage)
  await touchDrag(A, picked, { x: picked.x, y: picked.y - 60 })
  await sleep(900)
  m1 = await mark()
  check('selected, it moves with the finger', Math.abs(m1.onPage - picked.onPage + 60) <= 4 && m1.top === picked.top, JSON.stringify([picked, m1]))

  // ---- 4. text selected with a finger ----
  const pick = () => evalIn(A, `
    const span = [...document.querySelectorAll('.pages[data-pane="a"] .textLayer span')].filter((s) => s.firstChild && s.textContent.trim().length > 12)
      .find((s) => { const r = s.getBoundingClientRect(); return r.top > 150 && r.bottom < innerHeight - 250 });
    span.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 91 }));
    span.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 91 }));
    getSelection().setBaseAndExtent(span.firstChild, 0, span.firstChild, 6);
    await settle(200);
    getSelection().extend(span.firstChild, 10);
    const early = document.querySelectorAll('.annot-highlights *').length;
    await settle(2200);
    return { early, marks: document.querySelectorAll('.annot-highlights *').length, menu: !!document.querySelector('.selection-menu'), left: String(getSelection()) };
  `)
  await esc()
  const menu = await pick()
  check('without a tool the menu opens under it', menu.menu && menu.marks === 0, JSON.stringify(menu))
  await esc()
  await evalIn(A, `getSelection().removeAllRanges()`)
  await armMarkup()
  const marked = await pick()
  check('an armed markup tool marks it once it rests', marked.early === 0 && marked.marks > 0 && !marked.menu, JSON.stringify(marked))

  // ---- 5. the eraser end, no drawing tool ----
  for (const armed of ['a markup tool', 'nothing']) {
    await esc()
    if (armed !== 'nothing') await armMarkup()
    const left = await evalIn(A, `
      const r = [...document.querySelectorAll('.pages[data-pane="a"] .annot-marks path')].pop()?.getBoundingClientRect();
      if (!r) throw new Error('no ink to erase');
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (document.querySelector('.draw-layer')) throw new Error('a drawing tool is armed');
      const o = { bubbles: true, cancelable: true, pointerId: 63, pointerType: 'pen', clientX: x, clientY: y };
      const el = document.elementFromPoint(x, y);
      el.dispatchEvent(new PointerEvent('pointerdown', { ...o, button: 5, buttons: 32 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 5, buttons: 0 }));
      await settle(800);
      return ui.inkMarks().length;
    `)
    check(`the eraser end erases with ${armed} armed`, left === 0, `${left} left`)
    await evalIn(A, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })); await settle(900)`)
  }

  // ---- 6. the split's other column ----
  await esc()
  await evalIn(A, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })); await settle(1500); await ui.armPen()`)
  const s0 = await where('b')
  await swipe(s0, -100)
  const s1 = await where('b')
  await apart(s1, 1.5)
  const s2 = await where('b')
  check('two fingers scroll and zoom the other column, tool armed',
    Math.abs(s1.top - s0.top - 100) <= 3 && s2.w > s1.w * 1.2 && s2.marks === s0.marks, JSON.stringify([s0, s1, s2]))

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`)
} catch (err) {
  console.error('FATAL:', err.message)
  console.error(app.log().slice(-2000))
  failures++
} finally {
  for (const ws of sockets) try { ws.close() } catch { /* closing */ }
  await app.cleanup()
}
process.exit(failures === 0 ? 0 : 1)
