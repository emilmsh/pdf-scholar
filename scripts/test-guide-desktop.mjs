// The user guide in the real app: reached from the gear menu by a real click,
// every topic opens, a search finds a task, no {token} is shown raw, a rebound
// key is the key it names, and Esc puts it away.
//
//   npm run test:guide-desktop        (needs `npm run build` first)
//   … -- <picture.png> <topic number> <en|nb>   also photographs that topic
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, evaluate, launchApp, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 9391
let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  if (!cond) failures++
}
const dir = mkdtempSync(join(tmpdir(), 'pdfx-guide-'))
const DOC = join(dir, 'guide.pdf')
copyFileSync(join(ROOT, 'src', 'renderer', 'public', 'sample.pdf'), DOC)
const app = launchApp({
  root: ROOT,
  mainJs: join(ROOT, 'out', 'main', 'index.js'),
  args: [DOC],
  port: PORT,
  prepareProfile: (p) => writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ settings: { language: process.argv[4] ?? 'en', keymap: { 'view.split': ['k'] } } }))
})
try {
  const [target] = await waitForPageTargets(PORT, 1)
  const send = cdp(await openSocket(target.webSocketDebuggerUrl))
  await send('Runtime.enable')
  const js = (code) => evaluate(send, code)
  const until = async (code) => {
    for (let i = 0; i < 60; i++) {
      if (await js(`return !!(${code})`)) return true
      await sleep(100)
    }
    return false
  }
  // A real press where the element is, once a real pointer would reach it
  const click = async (find) => {
    const at = await js(`const e = ${find}; if (!e) return null; const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; return e.contains(document.elementFromPoint(x, y)) ? { x, y } : null`)
    if (!at) return false
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
    return true
  }
  await until(`document.querySelector('.pdf-page .textLayer > span')`)
  const gear = `[...document.querySelectorAll('.toolbar .tb-btn')].find((b) => /^(Innstillinger|Settings)/.test(b.title || b.getAttribute('aria-label') || b.dataset.tip || ''))`
  check('the gear opens its menu', (await click(gear)) && (await until(`document.querySelector('.theme-menu .menu-action')`)))
  check('«User guide» opens the guide', (await click(`[...document.querySelectorAll('.menu-action')].find((b) => /^(User guide|Brukerveiledning)$/.test(b.textContent.trim()))`)) && (await until(`document.querySelector('.guide-dialog')`)))
  const topics = await js(`return document.querySelectorAll('.guide-dialog .hood-nav-item').length`)
  let text = ''
  for (let i = 0; i < topics; i++) {
    const ok = await click(`document.querySelectorAll('.guide-dialog .hood-nav-item')[${i}]`)
    await sleep(60)
    const shown = await js(`return document.querySelector('.guide-dialog .hood-detail').textContent`)
    if (!ok || shown.length < 60) check(`topic ${i + 1} opens`, false)
    text += shown
  }
  check('every topic opens', topics >= 10, `${topics} topics`)
  check('no {token} is shown raw', !/[{}]/.test(text))
  check('desktop tasks only', /Work with many tabs|mange faner/.test(text) && !/Allow access to file URLs|URL-adresser for fil/.test(text))
  check('a rebound key is the key it names', await js(`document.querySelectorAll('.guide-dialog .hood-nav-item')[3].click(); await new Promise((r) => setTimeout(r, 80)); return document.querySelector('[data-item="split-open"] kbd')?.textContent === 'K'`))
  await click(`document.querySelector('.guide-dialog .shortcuts-filter')`)
  await send('Input.insertText', { text: (process.argv[4] ?? 'en') === 'nb' ? 'skannet merke' : 'scanned select' })
  await sleep(150)
  check('a search finds the task that says it', await js(`return !!document.querySelector('.guide-dialog [data-item="scans"]') && document.querySelectorAll('.guide-dialog .guide-item').length < 5`))
  check('it fits its window', await js(`const d = document.querySelector('.guide-dialog').getBoundingClientRect(); return d.top >= 0 && d.bottom <= innerHeight && d.left >= 0 && d.right <= innerWidth`))
  if (process.argv[2]) {
    await js(`document.querySelectorAll('.guide-dialog .hood-nav-item')[Number(${JSON.stringify(process.argv[3] ?? '0')})].click()`)
    await sleep(200)
    writeFileSync(process.argv[2], Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  }
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(150)
  check('Esc puts it away', await js(`return !document.querySelector('.guide-dialog')`))
} finally {
  await app.cleanup()
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall good')
process.exit(failures ? 1 : 0)
