// Ctrl + mouse wheel, in the real app (issue #237).
//
//   npm run test:wheel-zoom        (needs `npm run build` first)
//
// A notch used to jump 22 % in one frame. It is a smaller step now and the page
// glides there. What is held: every notch counts, also in a fast spin that
// re-renders on the way; nothing overshoots or steps back; the point the zoom
// is made around stays put; a turn the other way takes over at once; and a
// trackpad pinch (small deltas) still follows the fingers without a glide.
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, evaluate, launchApp, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 9390
const STEP = 1.15
let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  if (!cond) failures++
}

const dir = mkdtempSync(join(tmpdir(), 'pdfx-wheel-'))
const DOC = join(dir, 'wheel.pdf')
copyFileSync(join(ROOT, 'src', 'renderer', 'public', 'sample.pdf'), DOC)
const app = launchApp({ root: ROOT, mainJs: join(ROOT, 'out', 'main', 'index.js'), args: [DOC], port: PORT })
try {
  const [target] = await waitForPageTargets(PORT, 1)
  const send = cdp(await openSocket(target.webSocketDebuggerUrl))
  await send('Runtime.enable')
  for (let i = 0; i < 80 && (await evaluate(send, `return document.querySelectorAll('.pdf-page .textLayer > span').length`)) < 20; i++) await sleep(150)
  await sleep(500)

  /** Page 1's width every frame while \`deltas\` arrive \`gap\` ms apart, and
   *  where the text under the pointer went */
  const spin = (deltas, gap = 30, wait = 900) => evaluate(send, `
    const el = document.querySelector('.pages[data-pane="a"]'), box = el.getBoundingClientRect();
    const x = box.left + el.clientWidth / 2, y = box.top + 260;
    const page = () => el.querySelector('.pdf-page').getBoundingClientRect();
    const p0 = page(), at = (y - p0.top) / p0.height;
    const w = [], dy = [], t0 = performance.now(); let on = true;
    (function tick() { const p = page(); w.push(p.width); dy.push(p.top + at * p.height - y); if (on) requestAnimationFrame(tick) })();
    for (const d of ${JSON.stringify(deltas)}) {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: d, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      if (${gap}) await new Promise((r) => setTimeout(r, ${gap}));
    }
    await new Promise((r) => setTimeout(r, ${wait})); on = false;
    return { w, dy: Math.max(...dy.map(Math.abs)), transform: el.querySelector('.pages-inner').style.transform }`)
  const steps = (w) => new Set(w.map((v) => v.toFixed(1))).size
  const biggest = (w) => Math.max(...w.slice(1).map((v, i) => Math.abs(v / w[i] - 1)))
  const near = (a, b, tol = 0.006) => Math.abs(a / b - 1) < tol

  let r = await spin([-120])
  check('one notch in: the step', near(r.w.at(-1) / r.w[0], STEP), `×${(r.w.at(-1) / r.w[0]).toFixed(3)}`)
  check('… glided over several frames', steps(r.w) >= 5 && biggest(r.w) < 0.1, `${steps(r.w)} sizes, largest jump ${(biggest(r.w) * 100).toFixed(1)} %`)
  check('… never back, never past', r.w.every((v, i) => i === 0 || v >= r.w[i - 1] - 0.8))
  check('… the point zoomed around stays put', r.dy < 1.5, `${r.dy.toFixed(2)} px`)
  check('… and it settles into a real render', r.transform === '')

  r = await spin([120])
  check('one notch out: the same step back', near(r.w[0] / r.w.at(-1), STEP), `×${(r.w.at(-1) / r.w[0]).toFixed(3)}`)

  r = await spin([-120, -120, -120, -120, -120], 40, 1300)
  check('five notches in a row all count', near(r.w.at(-1) / r.w[0], STEP ** 5), `×${(r.w.at(-1) / r.w[0]).toFixed(3)}, want ×${(STEP ** 5).toFixed(3)}`)
  check('… with no step back where it re-renders on the way', r.w.every((v, i) => i === 0 || v >= r.w[i - 1] - 0.8))
  check('… and the point stays put', r.dy < 2.5, `${r.dy.toFixed(2)} px`)

  r = await spin([120, 120, 120, 120, 120], 40, 1300)
  check('five back out', near(r.w[0] / r.w.at(-1), STEP ** 5), `×${(r.w.at(-1) / r.w[0]).toFixed(3)}`)

  r = await spin([-120, -120, 120, 120], 40)
  check('turned the other way at once: back where it was', near(r.w.at(-1), r.w[0]), `×${(r.w.at(-1) / r.w[0]).toFixed(3)}`)

  const pinch = await evaluate(send, `
    const el = document.querySelector('.pages[data-pane="a"]'), w = () => el.querySelector('.pdf-page').getBoundingClientRect().width;
    const a = w(); el.dispatchEvent(new WheelEvent('wheel', { deltaY: -10, ctrlKey: true, clientX: 400, clientY: 300, bubbles: true, cancelable: true }));
    return w() / a`)
  check('a pinch follows the fingers in the same instant', near(pinch, Math.exp(0.06), 0.001), `×${pinch.toFixed(4)}`)
} finally {
  await app.cleanup()
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall good')
process.exit(failures ? 1 : 0)
