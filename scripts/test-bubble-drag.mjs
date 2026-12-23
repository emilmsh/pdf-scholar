// The floating bubbles and the title bar, in the real app (PR #236).
//
//   npm run test:bubble-drag        (needs `npm run build` first)
//
// The tab strip is the window's title bar to the system: a press there moves
// the WINDOW, whatever is drawn on top. A bubble dragged up over it could not
// be taken hold of again. So a bubble stops under the strip, and its own
// surface is excluded from the draggable region.
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, evaluate, launchApp, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 9388
let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  if (!cond) failures++
}

const dir = mkdtempSync(join(tmpdir(), 'pdfx-bubble-'))
const DOC = join(dir, 'bubble.pdf')
copyFileSync(join(ROOT, 'src', 'renderer', 'public', 'sample.pdf'), DOC)
const app = launchApp({ root: ROOT, mainJs: join(ROOT, 'out', 'main', 'index.js'), args: [DOC], port: PORT })
try {
  const [target] = await waitForPageTargets(PORT, 1)
  const send = cdp(await openSocket(target.webSocketDebuggerUrl))
  await send('Runtime.enable')
  for (let i = 0; i < 80 && (await evaluate(send, `return document.querySelectorAll('.pdf-page .textLayer > span').length`)) < 20; i++) await sleep(150)

  await evaluate(send, `
    const pages = document.querySelector('.pages[data-pane="a"]'), box = pages.getBoundingClientRect();
    const span = [...pages.querySelectorAll('.textLayer > span')].find((s) => { const r = s.getBoundingClientRect(); return s.textContent.trim().length > 12 && r.top > box.top + 60 && r.width > 60 });
    const range = document.createRange(); range.selectNodeContents(span);
    getSelection().removeAllRanges(); getSelection().addRange(range);
    const r = range.getBoundingClientRect();
    await new Promise((f) => setTimeout(f, 150));
    pages.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: r.right, clientY: r.bottom }));
    await new Promise((f) => setTimeout(f, 500))`)

  const read = (sel) => evaluate(send, `
    const el = document.querySelector('${sel}'); if (!el) return null;
    const g = (el.querySelector('.menu-grip, .ai-quick-head') ?? el).getBoundingClientRect(), b = el.getBoundingClientRect();
    const x = g.left + Math.min(g.width / 2, 40), y = g.top + g.height / 2;
    return { top: b.top, x, y, bar: document.querySelector('.tab-bar').getBoundingClientRect().bottom, region: getComputedStyle(el).webkitAppRegion, hit: el.contains(document.elementFromPoint(x, y)) }`)
  const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
  async function drag(from, x, y) {
    await mouse('mousePressed', from.x, from.y)
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', from.x + ((x - from.x) * i) / 8, from.y + ((y - from.y) * i) / 8)
    await mouse('mouseReleased', x, y)
    await sleep(120)
  }
  async function bubble(name, sel) {
    const a = await read(sel)
    if (!a) return check(`${name}: it opens`, false)
    check(`${name}: its surface is not part of the title bar`, a.region === 'no-drag', a.region)
    await drag(a, a.x, 2)
    const up = await read(sel)
    check(`${name}: dragged to the top of the window, it stops under the tab strip`, up.top >= up.bar && up.top < up.bar + 12, `top ${up.top}, strip ends ${up.bar}`)
    check(`${name}: its handle is still reachable there`, up.hit)
    await drag(up, up.x, up.y + 150)
    const down = await read(sel)
    check(`${name}: it can be dragged down again`, Math.abs(down.top - up.top - 150) < 3, `moved ${(down.top - up.top).toFixed(0)} px`)
  }
  await bubble('selection menu', '.selection-menu')
} finally {
  await app.cleanup()
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall good')
process.exit(failures ? 1 : 0)
