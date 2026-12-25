// «Nytt i PDF Scholar» in the real app: the notice after a larger update, once
// and in one window; none after a small one or on a new install; the dialog
// from the notice, the gear menu and the library, Esc putting it away.
//
//   npm run test:news-desktop        (needs `npm run build` first)
//   … -- <folder> <en|nb> <light|dark>   also photographs the notice and the dialog
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, evaluate, launchApp, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [shots, lang = 'en', theme = 'light'] = process.argv.slice(2)
let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  if (!cond) failures++
}
const dir = mkdtempSync(join(tmpdir(), 'pdfx-news-'))
const DOC = join(dir, 'news.pdf')
copyFileSync(join(ROOT, 'src', 'renderer', 'public', 'sample.pdf'), DOC)

async function run(port, { args = [DOC], state }, body) {
  const app = launchApp({
    root: ROOT,
    mainJs: join(ROOT, 'out', 'main', 'index.js'),
    args,
    port,
    prepareProfile: state && ((p) => writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ settings: { language: lang, themeMode: theme }, ...state })))
  })
  try {
    const [target] = await waitForPageTargets(port, 1)
    const send = cdp(await openSocket(target.webSocketDebuggerUrl))
    await send('Runtime.enable')
    const js = (code) => evaluate(send, code)
    const until = async (code) => {
      for (let i = 0; i < 80; i++) {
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
    const esc = async () => {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await sleep(200)
    }
    const shot = async (name) => {
      if (!shots) return
      await sleep(400)
      writeFileSync(join(shots, `${name}-${lang}-${theme}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
    }
    const stored = () => JSON.parse(readFileSync(join(app.profile, 'pdfx-state.json'), 'utf8')).newsSeen
    // Unpackaged, app.getVersion() is Electron's own — newer than any of ours
    await until('window.api')
    const version = await js(`return window.api.getVersion()`)
    await body({ version, js, until, click, esc, shot, stored, port })
  } finally {
    await app.cleanup()
  }
}
const TOAST = `document.querySelector('.news-toast')`
const DIALOG = `document.querySelector('.news-dialog')`
const READY = `document.querySelector('.pdf-page .textLayer > span')`

// One launch each, side by side: separate profiles and ports
try {
  await Promise.all([
    run(9393, { state: { newsSeen: null } }, async ({ version, js, until, click, esc, shot, stored, port }) => {
      await until(READY)
      check('a profile from before the count gets the notice', await until(TOAST))
      check('it names this version and what to do', await js(`const x = ${TOAST}.textContent; return x.includes('${version}') && x.includes('ChatGPT') && !/[{}]/.test(x)`))
      check('it fits the window and leaves the page alone', await js(`const r = ${TOAST}.getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight && r.width < 440 && r.height < 220`))
      check('the version is remembered as it shows', stored() === version, String(stored()))
      await shot('notice')
      await js(`window.api.newWindow(); return true`)
      const two = await waitForPageTargets(port, 2, 8000).catch(() => [])
      if (two.length === 2) {
        const others = await Promise.all(two.map(async (t) => evaluate(cdp(await openSocket(t.webSocketDebuggerUrl)), `await new Promise((r) => setTimeout(r, 1500)); return !!${TOAST}`)))
        check('a second window does not say it again', others.filter(Boolean).length === 1)
      } else check('a second window opened', false)
      check('«See what’s new» opens the dialog and the notice goes', (await click(`${TOAST}.querySelector('.btn-primary')`)) && (await until(DIALOG)) && (await js(`return !${TOAST}`)))
      check('every version is listed, newest first', await js(`const v = [...document.querySelectorAll('.news-entry')].map((e) => e.dataset.version); return v.length >= 10 && v[0] > v[v.length - 1] && v.includes('0.96.0')`))
      check('no {token} is shown raw', await js(`return !/[{}]/.test(${DIALOG}.textContent)`))
      check('it fits its window', await js(`const d = ${DIALOG}.getBoundingClientRect(); return d.top >= 0 && d.bottom <= innerHeight && d.right <= innerWidth`))
      await shot('dialog')
      await esc()
      check('Esc puts it away, and the notice stays gone', await js(`return !${DIALOG} && !${TOAST}`))
      const gear = `[...document.querySelectorAll('.toolbar .tb-btn')].find((b) => /^(Innstillinger|Settings)/.test(b.title || b.getAttribute('aria-label') || b.dataset.tip || ''))`
      await click(gear)
      await until(`document.querySelector('.theme-menu .menu-action')`)
      await shot('menu')
      check('the gear menu opens it', (await click(`[...document.querySelectorAll('.menu-action')].find((b) => /^(What’s new in|Nytt i) PDF Scholar$/.test(b.textContent.trim()))`)) && (await until(DIALOG)))
    }),
    run(9394, { state: { newsSeen: '0.96.0' } }, async ({ js, until }) => {
      await until(READY)
      await sleep(2000)
      check('smaller updates since 0.96.0 say nothing', await js(`return !${TOAST}`))
    }),
    run(9395, { args: [] }, async ({ version, js, until, click, shot, stored }) => {
      check('the library offers it', await until(`document.querySelector('.welcome-updates')`))
      await sleep(2000)
      check('a new install gets no notice', await js(`return !${TOAST}`))
      check('…and starts its count at its own version', stored() === version, String(stored()))
      await js(`document.querySelector('.welcome-updates').scrollIntoView({ block: 'center' }); return true`)
      await sleep(200)
      await shot('library')
      check('the library’s button opens it', (await click(`[...document.querySelectorAll('.welcome-updates-btn')].find((b) => /PDF Scholar$/.test(b.textContent.trim()))`)) && (await until(DIALOG)))
    })
  ])
} finally {
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall good')
process.exit(failures ? 1 : 0)
