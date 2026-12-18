// Locked scrolling between the split columns in the real app (issue #221),
// driven by REAL wheel input through CDP — only trusted input proves that the
// lock tells the reader's scroll from its own write to the other column.
//
//   npm run test:scroll-lock     (needs `npm run build` first)
//
// On the same-file split of sample.pdf (two columns of one width, so one
// layout and the lock's distance readable as a scrollTop difference):
//   1. The button shows only while split, and is off.
//   2. Off: a wheel in one column moves that column alone.
//   3. Turning it on moves nothing.
//   4. On: a wheel in either column moves the other by the same distance, and
//      once the wheel stops, nothing keeps moving (no echo between the two).
//   5. A scroll the app makes in one column (no input there — a link, a search
//      hit) does not drag the other; the lock keeps the new distance.
//   6. Off again: the columns are independent.
//   7. Closing the split and opening it again leaves the lock off.
import { copyFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, openSocket, waitForPageTargets, launchApp, evaluate, sleep } from './lib/cdp.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const PORT = 9347
const FILE = join(tmpdir(), 'pdfx-scroll-lock.pdf')
copyFileSync(join(ROOT, 'src', 'renderer', 'public', 'sample.pdf'), FILE)

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  (' + detail + ')' : ''}`)
  if (!cond) failures++
}

const PRELUDE = `
const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const view = () => document.querySelector('.tab-view.active');
const col = (p) => view().querySelector('.pages[data-pane="' + p + '"]');
const ui = {
  settle,
  key(k) { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); },
  tops() { return { a: Math.round(col('a').scrollTop), b: col('b') ? Math.round(col('b').scrollTop) : null }; },
  lock() {
    const b = view().querySelector('.tb-scroll-lock');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { pressed: b.getAttribute('aria-pressed') === 'true', x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  },
  centre(p) {
    const r = col(p).getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  },
  pageGap() {
    const pages = [...col('a').querySelectorAll('.pdf-page')];
    return pages.length > 1 ? Math.round(pages[1].offsetTop - pages[0].offsetTop) : 0;
  }
};
`
const evalIn = (send, body) => evaluate(send, body, PRELUDE)

async function clickAt(send, x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}
async function wheel(send, at, deltaY, notches = 3) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y })
  for (let i = 0; i < notches; i++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY })
    await sleep(60)
  }
  await sleep(900)
}

const mainJs = join(ROOT, 'out', 'main', 'index.js')
const app = launchApp({ root: ROOT, mainJs, args: [FILE], port: PORT })
let ws
try {
  const [target] = await waitForPageTargets(PORT, 1)
  ws = await openSocket(target.webSocketDebuggerUrl)
  const W = cdp(ws)
  await W('Runtime.enable')
  for (let i = 0; i < 60; i++) {
    const r = await W('Runtime.evaluate', { expression: `!!document.querySelector('.pdf-page canvas')`, returnByValue: true })
    if (r.result?.value) break
    await sleep(500)
  }

  // ---- 1. only while split, off
  check('no lock button without a split', (await evalIn(W, `return ui.lock()`)) === null)
  await evalIn(W, `ui.key('s'); await ui.settle(1200); return null`)
  let lock = await evalIn(W, `return ui.lock()`)
  check('the split shows the lock button, off', lock && !lock.pressed, JSON.stringify(lock))

  // ---- 2. off: independent
  const gap = await evalIn(W, `return ui.pageGap()`)
  check('fixture: pages have a measurable pitch', gap > 100, String(gap))
  const cA = await evalIn(W, `return ui.centre('a')`)
  const cB = await evalIn(W, `return ui.centre('b')`)
  let t0 = await evalIn(W, `return ui.tops()`)
  await wheel(W, cB, 400, 5)
  let t1 = await evalIn(W, `return ui.tops()`)
  check('off: a wheel in the right column moves it', t1.b > t0.b + 200, JSON.stringify({ t0, t1 }))
  check('off: …and not the left one', t1.a === t0.a, JSON.stringify({ t0, t1 }))

  // ---- 3. turning it on moves nothing
  // Off page 1 first: its band runs from the very top (the top of one column
  // is the top of the other), so the distance in PIXELS is constant only
  // between two columns that are both past it — the place in pages always is
  t1 = await evalIn(W, `col('a').scrollTop = ${gap} + 150; await ui.settle(500); return ui.tops()`)
  await clickAt(W, lock.x, lock.y)
  await sleep(500)
  lock = await evalIn(W, `return ui.lock()`)
  const t2 = await evalIn(W, `return ui.tops()`)
  check('the button turns the lock on', lock?.pressed === true)
  check('turning it on moves neither column', t2.a === t1.a && t2.b === t1.b, JSON.stringify({ t1, t2 }))
  const dist = t2.b - t2.a

  // ---- 4. on: either column drives the other, and it settles
  await wheel(W, cA, 300, 4)
  let t3 = await evalIn(W, `return ui.tops()`)
  check('on: a wheel in the left column moves it', t3.a > t2.a + 200, JSON.stringify({ t2, t3 }))
  check('on: …and the right one the same distance', Math.abs(t3.b - t3.a - dist) <= 2, JSON.stringify({ dist, t3 }))
  await sleep(700)
  const t3b = await evalIn(W, `return ui.tops()`)
  check('nothing moves once the wheel stops (no echo)', t3b.a === t3.a && t3b.b === t3.b, JSON.stringify({ t3, t3b }))
  await wheel(W, cB, -300, 3)
  const t4 = await evalIn(W, `return ui.tops()`)
  check('on: a wheel in the right column drives the left', t4.b < t3.b - 200 && Math.abs(t4.b - t4.a - dist) <= 2, JSON.stringify({ dist, t3, t4 }))

  // ---- 5. the app's own scroll in one column does not drag the other
  await sleep(1500) // past the wheel's driving window
  const t5 = await evalIn(W, `col('a').scrollTop += ${gap}; await ui.settle(600); return ui.tops()`)
  check('a scroll the app makes in the left column leaves the right alone', t5.b === t4.b && t5.a > t4.a, JSON.stringify({ t4, t5 }))
  await wheel(W, cA, 200, 3)
  const t6 = await evalIn(W, `return ui.tops()`)
  check('…and the lock goes on from the new distance', Math.abs(t6.b - t6.a - (t5.b - t5.a)) <= 2 && t6.b > t5.b, JSON.stringify({ t5, t6 }))

  // ---- 6. off again: independent
  lock = await evalIn(W, `return ui.lock()`)
  await clickAt(W, lock.x, lock.y)
  await sleep(400)
  await wheel(W, cA, 300, 3)
  const t7 = await evalIn(W, `return ui.tops()`)
  check('off again: the right column stays put', t7.b === t6.b && t7.a !== t6.a, JSON.stringify({ t6, t7 }))

  // ---- 7. a fresh split starts unlocked
  lock = await evalIn(W, `return ui.lock()`)
  await clickAt(W, lock.x, lock.y)
  await sleep(300)
  await evalIn(W, `ui.key('s'); await ui.settle(600); ui.key('s'); await ui.settle(1200); return null`)
  lock = await evalIn(W, `return ui.lock()`)
  check('closing and reopening the split leaves the lock off', lock && !lock.pressed, JSON.stringify(lock))
} catch (err) {
  failures++
  console.error('FAIL  unexpected error:', err)
  console.error('\n--- app log tail ---\n' + app.log().slice(-4000))
} finally {
  try {
    ws?.close()
  } catch {
    /* closing */
  }
  await app.cleanup()
  try {
    unlinkSync(FILE)
  } catch {
    /* temp file */
  }
}

if (failures > 0) {
  console.error(`\n${failures} failure(s)`)
  process.exit(1)
}
console.log('\nAll scroll-lock checks passed.')
