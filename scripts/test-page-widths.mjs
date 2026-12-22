// End-to-end test for a document of MIXED page widths in the real app
// (issue #225).
//
//   npm run test:page-widths        (needs `npm run build` first)
//
// One landscape sheet among portrait pages used to make the pages column as
// wide as the sheet for the whole document: a portrait page that fitted the
// window twice over sat off-centre and could be scrolled out of view
// sideways. The rule now (rotation.ts § the column's sideways reach,
// hooks/useColumnInView.ts): the column reaches as far sideways as the widest
// page IN VIEW needs, and no further. The arithmetic has a pure-Node test
// (test:rotation §10); what only the real app can show is here —
//   · a page that fits is centred and a sideways wheel moves nothing,
//   · the wide page coming into view moves nothing that was on screen, the
//     wheel notch that brings it in travels as far as any other, and the swap
//     to the wide column WAITS for the column to come to rest (it writes
//     scrollLeft, and Chromium ends a wheel or touch scroll in flight on any
//     write from script — CDP's wheel is not animated, so the wait is checked
//     outright rather than by a notch that would have stopped short),
//   · with it in view the column scrolls sideways, and once it is gone the
//     pages that fit are back in the middle with nothing to scroll,
//   · a zoom across the line where the page stops fitting keeps the point it
//     was anchored on, and past it the page reaches its own width, never the
//     wide page's: it cannot be dragged out of the window (v0.95.1 gave a page
//     a hair too wide the whole column — the case the reporter came back with),
//   · the split's second column does the same.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { cdp, openSocket, waitForPageTargets, launchApp, evaluate, sleep } from './lib/cdp.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const PORT = 9381

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  (' + detail + ')' : ''}`)
  if (!cond) failures++
}

async function waitFor(fn, ready, what, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = await fn()
    if (ready(last)) return last
    await sleep(150)
  }
  throw new Error(`timed out waiting for ${what}: ${JSON.stringify(last)}`)
}

/** Portrait A4, portrait A4, landscape A3, portrait A4, portrait A4 */
async function makeFixture(path) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const sizes = [[595, 842], [595, 842], [1684, 1191], [595, 842], [595, 842]]
  sizes.forEach(([w, h], i) => {
    const page = doc.addPage([w, h])
    for (let y = h - 60; y > 40; y -= 24) {
      page.drawText(`Page ${i + 1}, ${w} by ${h} points: a line of body text`, { x: 50, y, size: 12, font })
    }
  })
  writeFileSync(path, await doc.save())
}

/** A column's state: its reach, and where each page in view sits on screen
 *  relative to the column's own left edge */
const view = (send, pane = 'a') =>
  evaluate(
    send,
    `const el = document.querySelector('.tab-view.active .pages[data-pane="${pane}"]');
     if (!el) return null;
     const r = el.getBoundingClientRect();
     const pages = [...el.querySelectorAll('.pdf-page')].map((p, i) => {
       const b = p.getBoundingClientRect();
       return { n: i + 1, left: b.left - r.left, right: b.right - r.left, top: b.top - r.top, bottom: b.bottom - r.top };
     });
     return { top: el.scrollTop, left: el.scrollLeft, cw: el.clientWidth, sw: el.scrollWidth, ch: el.clientHeight,
              x: r.left + r.width / 2, y: r.top + r.height / 2,
              pages, inView: pages.filter((p) => p.bottom > 0 && p.top < r.height) };`
  )

/** Wait until the column has stopped moving, either way */
async function settled(send, pane = 'a') {
  let prev = ''
  for (let i = 0; i < 40; i++) {
    const v = await view(send, pane)
    const now = `${v.top}:${v.left}`
    if (now === prev) return v
    prev = now
    await sleep(120)
  }
  return view(send, pane)
}

async function wheel(send, at, deltaY, deltaX = 0, pane = 'a') {
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX, deltaY })
  return settled(send, pane)
}

async function key(send, keyName, code, keyCode) {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: keyName, code, windowsVirtualKeyCode: keyCode })
  await send('Input.dispatchKeyEvent', { type: 'char', key: keyName, code, text: keyName })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: keyCode })
}

const centreOff = (v, n) => {
  const p = v.pages[n - 1]
  return (p.left + p.right) / 2 - v.cw / 2
}
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol

async function run() {
  const dir = mkdtempSync(join(tmpdir(), 'pdfx-widths-'))
  const DOC = join(dir, 'mixed.pdf')
  await makeFixture(DOC)
  const app = launchApp({
    root: ROOT,
    mainJs: join(ROOT, 'out', 'main', 'index.js'),
    args: [DOC],
    port: PORT,
    prepareProfile: (p) => writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ settings: { language: 'nb' } }))
  })
  try {
    const [target] = await waitForPageTargets(PORT, 1)
    const send = cdp(await openSocket(target.webSocketDebuggerUrl))
    await send('Runtime.enable')
    let v = await waitFor(() => view(send).catch(() => null), (x) => x && x.pages.length === 5, 'the five pages')
    await evaluate(send, `document.querySelector('.tab-view.active .pages').focus()`)
    const at = { x: v.x, y: v.y }
    const portrait = v.pages[0].right - v.pages[0].left
    const sheet = v.pages[2].right - v.pages[2].left
    if (!(portrait + 8 <= v.cw && sheet + 8 > v.cw)) {
      throw new Error(`the fixture needs a window the portrait page fits and the sheet does not: ${portrait} / ${sheet} in ${v.cw}`)
    }

    // ---------- 1. A page that fits ----------
    console.log('\n1. a page that fits the window')
    check('is centred in the column', near(centreOff(v, 1), 0), `off by ${centreOff(v, 1).toFixed(2)} px`)
    check('…with nothing to scroll sideways', v.sw === v.cw && v.left === 0, `scrollWidth ${v.sw}, clientWidth ${v.cw}`)
    const before = v.pages[0].left
    v = await wheel(send, at, 0, 240)
    check('a sideways wheel moves nothing', v.left === 0 && near(v.pages[0].left, before, 0.01), `scrollLeft ${v.left}`)
    v = await wheel(send, at, 0, -240)
    check('…in either direction', v.left === 0 && near(v.pages[0].left, before, 0.01), `scrollLeft ${v.left}`)

    // ---------- 2. The wide page comes into view ----------
    console.log('\n2. scrolling down to the wide page')
    v = await wheel(send, at, 100)
    const notch = v.top
    check('a wheel notch moves the column', notch > 0, `${notch} px`)
    let held = true
    let even = true
    let entered = null
    const steps = []
    for (let i = 0; i < 60 && !entered; i++) {
      const was = v
      v = await wheel(send, at, 100)
      steps.push(Math.round(v.top - was.top))
      if (!near(v.top - was.top, notch, 2)) even = false
      for (const p of v.inView) {
        if (p.n !== 3 && !near((p.left + p.right) / 2, v.cw / 2)) held = false
      }
      if (v.inView.some((p) => p.n === 3)) entered = { was, now: v }
    }
    check('the wide page came into view', !!entered)
    check('every notch on the way travelled as far as the first — the one that brought it in too', even, steps.join(' '))
    check('the pages that fit stayed in the middle all the way', held)
    check('the wide page is on the same axis', near(centreOff(v, 3), 0), `off by ${centreOff(v, 3).toFixed(2)} px`)
    check('…and now the column reaches sideways', v.sw > v.cw + 100, `scrollWidth ${v.sw}, clientWidth ${v.cw}`)
    check('the page above did not move as it came in', near(centreOff(v, 2), 0), `off by ${centreOff(v, 2).toFixed(2)} px`)

    // A FINGER dragging the page across the same line: a scroll that is in
    // flight from the first move to the lift. The column keeps the form it
    // has for all of it and swaps once the scroll is over.
    await evaluate(
      send,
      `const el = document.querySelector('.tab-view.active .pages[data-pane="a"]');
       el.scrollTop = el.querySelectorAll('.pdf-page')[2].offsetTop - el.clientHeight - 60;`
    )
    v = await settled(send)
    check('just above the wide page the column is cut to the window', v.sw === v.cw && v.left === 0 && !v.inView.some((p) => p.n === 3), `scrollWidth ${v.sw}`)
    await evaluate(
      send,
      `const el = document.querySelector('.tab-view.active .pages[data-pane="a"]');
       window.__trace = [];
       window.__tracer = setInterval(() => {
         const row = [Math.round(el.scrollTop), Math.round(el.scrollLeft), el.scrollWidth];
         const last = window.__trace[window.__trace.length - 1];
         if (!last || last.join() !== row.join()) window.__trace.push(row);
       }, 4);`
    )
    const from = { x: Math.round(at.x), y: Math.round(at.y + v.ch * 0.35) }
    const drag = Math.round(v.ch * 0.6)
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
    for (let i = 1; i <= 40; i++) {
      await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: Math.round(from.y - (drag * i) / 40) }] })
      await sleep(25)
    }
    // The finger rests on the glass: the scroll is still the finger's
    await sleep(500)
    const resting = await view(send)
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    v = await settled(send)
    await sleep(300)
    v = await settled(send)
    const trace = await evaluate(send, `clearInterval(window.__tracer); return window.__trace`)
    const startTop = trace[0][0]
    const dragged = trace.filter((row) => row[0] !== startTop && row[0] < resting.top - 1)
    check('the drag brought the wide page into view', resting.inView.some((p) => p.n === 3) && resting.top - startTop > drag * 0.6, `scrolled ${Math.round(resting.top - startTop)} px`)
    check('while the finger dragged, the column kept the form it had', dragged.length > 5 && dragged.every((row) => row[1] === 0 && row[2] === v.cw), `${dragged.length} steps traced`)
    check('…and still with the finger resting on the glass', resting.sw === resting.cw && resting.left === 0, `scrollWidth ${resting.sw}`)
    check('once the finger lifted, it reaches sideways', v.sw > v.cw + 100 && near(centreOff(v, 3), 0), `scrollWidth ${v.sw}, off ${centreOff(v, 3).toFixed(2)}`)
    check('…and nothing on screen moved for it', near(centreOff(v, 2), 0), `page 2 off by ${centreOff(v, 2).toFixed(2)} px`)

    // ---------- 3. With it in view ----------
    console.log('\n3. the wide page in view')
    // Onto the sheet itself
    await evaluate(
      send,
      `const el = document.querySelector('.tab-view.active .pages[data-pane="a"]');
       el.scrollTop = el.querySelectorAll('.pdf-page')[2].offsetTop;`
    )
    v = await settled(send)
    const mid = v.left
    v = await wheel(send, at, 0, 200)
    check('a sideways wheel moves it', v.left > mid + 100, `scrollLeft ${mid} → ${v.left}`)
    for (let i = 0; i < 12; i++) v = await wheel(send, at, 0, 400)
    check('to its right edge and no further', near(v.left, v.sw - v.cw, 1) && v.pages[2].right <= v.cw && v.pages[2].right > v.cw - 12, `right edge at ${v.pages[2].right.toFixed(1)} of ${v.cw}`)
    for (let i = 0; i < 12; i++) v = await wheel(send, at, 0, -400)
    check('and to its left edge', v.left === 0 && v.pages[2].left >= 0 && v.pages[2].left < 12, `left edge at ${v.pages[2].left.toFixed(1)}`)

    // ---------- 4. Past it ----------
    console.log('\n4. past the wide page')
    // Left where it was scrolled to (the left edge): the pages that fit come
    // back to the middle on their own once the sheet is out of view
    for (let i = 0; i < 40 && v.inView.some((p) => p.n === 3); i++) v = await wheel(send, at, 300)
    check('the wide page is out of view', !v.inView.some((p) => p.n === 3) && v.inView.some((p) => p.n === 4))
    check('a page that fits is in the middle again', near(centreOff(v, 4), 0), `off by ${centreOff(v, 4).toFixed(2)} px`)
    check('…with nothing to scroll sideways', v.sw === v.cw && v.left === 0, `scrollWidth ${v.sw}`)
    v = await wheel(send, at, 0, 240)
    check('a sideways wheel moves nothing there either', v.left === 0)

    // ---------- 5. Zoom across the line ----------
    console.log('\n5. zooming a page past the width of the window and back')
    await evaluate(send, `document.querySelector('.tab-view.active .pages[data-pane="a"]').scrollTop = 0`)
    v = await settled(send)
    const zoomBy = (title) =>
      evaluate(
        send,
        `const b = [...document.querySelectorAll('.tab-view.active .toolbar-wrap button')].find((x) => (x.title || '').startsWith(${JSON.stringify(title)}));
         if (!b) return false; b.click(); return true;`
      )
    let grew = 0
    for (let i = 0; i < 12 && v.pages[0].right - v.pages[0].left + 8 <= v.cw; i++) {
      if (!(await zoomBy('Zoom inn'))) throw new Error('no zoom-in button')
      await sleep(350)
      v = await settled(send)
      grew++
      if (v.pages[0].right - v.pages[0].left + 8 <= v.cw) {
        check(`zoom step ${grew}: still fits, still centred, nothing to scroll`, near(centreOff(v, 1), 0) && v.sw === v.cw, `off ${centreOff(v, 1).toFixed(2)}, scrollWidth ${v.sw}`)
      }
    }
    check('the page no longer fits', v.pages[0].right - v.pages[0].left + 8 > v.cw, `${(v.pages[0].right - v.pages[0].left).toFixed(0)} in ${v.cw}`)
    // The toolbar's zoom anchors on the middle of the column: the page's own
    // middle was there before the step and must be there after it
    check('…and its middle is still in the middle of the column', near(centreOff(v, 1), 0, 1.5), `off by ${centreOff(v, 1).toFixed(2)} px`)
    // Its own width and the padding, not the sheet's
    const wide = v.pages[0].right - v.pages[0].left
    check('…with the column reaching sideways as far as this page needs', near(v.sw, wide + 8, 1.5), `scrollWidth ${v.sw}, the page is ${wide.toFixed(1)}`)
    const start = v.left
    for (let i = 0; i < 8; i++) v = await wheel(send, at, 0, 400)
    check('scrolled all the way right, the page still fills the window', v.pages[0].right > v.cw - 12 && v.pages[0].right <= v.cw && v.pages[0].left <= 8, `page from ${v.pages[0].left.toFixed(1)} to ${v.pages[0].right.toFixed(1)} of ${v.cw}`)
    for (let i = 0; i < 8; i++) v = await wheel(send, at, 0, -400)
    check('…and all the way left', v.left === 0 && v.pages[0].left >= 0 && v.pages[0].left < 12 && v.pages[0].right >= v.cw - 8, `page from ${v.pages[0].left.toFixed(1)} to ${v.pages[0].right.toFixed(1)}`)
    // Over the sheet and past it at this zoom: both columns are wider than the
    // window, and each swap keeps what is on screen where it is
    const jump = async (n) => {
      await evaluate(send, `const el = document.querySelector('.tab-view.active .pages[data-pane="a"]'); el.scrollTop = el.querySelectorAll('.pdf-page')[${n - 1}].offsetTop + 40;`)
      await settled(send)
      await sleep(250)
      return settled(send)
    }
    await evaluate(send, `document.querySelector('.tab-view.active .pages[data-pane="a"]').scrollLeft = ${start}`)
    await settled(send)
    v = await jump(3)
    const big = v.pages[2].right - v.pages[2].left
    check('on the sheet the column reaches as far as the sheet', near(v.sw, big + 8, 1.5) && near(centreOff(v, 3), 0, 1.5), `scrollWidth ${v.sw}, the sheet is ${big.toFixed(1)}, off by ${centreOff(v, 3).toFixed(2)}`)
    for (let i = 0; i < 12; i++) v = await wheel(send, at, 0, 400)
    v = await jump(4)
    check('from the sheet’s far right to the page after it: that page fills the window', near(v.sw, wide + 8, 1.5) && v.pages[3].right > v.cw - 12 && v.pages[3].left <= 8, `scrollWidth ${v.sw}, page from ${v.pages[3].left.toFixed(1)} to ${v.pages[3].right.toFixed(1)}`)
    await evaluate(send, `const el = document.querySelector('.tab-view.active .pages[data-pane="a"]'); el.scrollTop = 0; el.scrollLeft = ${start};`)
    v = await settled(send)
    for (let i = 0; i < grew; i++) {
      await zoomBy('Zoom ut')
      await sleep(350)
    }
    v = await settled(send)
    check('zoomed back, it is centred with nothing to scroll', near(centreOff(v, 1), 0) && v.sw === v.cw && v.left === 0, `off ${centreOff(v, 1).toFixed(2)}, scrollWidth ${v.sw}`)

    // ---------- 6. The second column ----------
    console.log('\n6. the split’s second column')
    await key(send, 's', 'KeyS', 83)
    let b = await waitFor(() => view(send, 'b'), (x) => x && x.pages.length === 5, 'the second column')
    b = await settled(send, 'b')
    // A split column opens fitted to its width: the page in view fits by
    // construction, the sheet is nearly three times as wide
    check('its page fits and is centred', near(centreOff(b, 1), 0), `off by ${centreOff(b, 1).toFixed(2)} px`)
    check('…with nothing to scroll sideways', b.sw === b.cw && b.left === 0, `scrollWidth ${b.sw}, clientWidth ${b.cw}`)
    const atB = { x: b.x, y: b.y }
    b = await wheel(send, atB, 0, 240, 'b')
    check('a sideways wheel over it moves nothing', b.left === 0)
    await evaluate(
      send,
      `const el = document.querySelector('.tab-view.active .pages[data-pane="b"]');
       el.scrollTop = el.querySelectorAll('.pdf-page')[2].offsetTop;`
    )
    b = await settled(send, 'b')
    check('on the wide page it reaches sideways, the page on the axis', b.sw > b.cw + 50 && near(centreOff(b, 3), 0, 1.5), `scrollWidth ${b.sw}, off ${centreOff(b, 3).toFixed(2)}`)
    const a = await settled(send, 'a')
    check('the first column is unmoved by it', a.sw === a.cw && near(centreOff(a, 1), 0), `scrollWidth ${a.sw} of ${a.cw}, top ${a.top}, left ${a.left}, in view ${a.inView.map((p) => p.n)}, off ${centreOff(a, 1).toFixed(2)}`)
  } finally {
    await app.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
}

run()
  .then(() => {
    console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`)
    process.exit(failures === 0 ? 0 : 1)
  })
  .catch((err) => {
    console.error('\ntest-page-widths failed:', err)
    process.exit(1)
  })
