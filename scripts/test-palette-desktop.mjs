// The command palette in the real app, driven by real keys and a real pointer:
// both chords open it (Ctrl+P does not — that prints), a command and a setting
// found by typing take effect, a setting says what it stands at, a choice
// opens its options, what was run last stands on top after a restart of the
// palette, the keyboard goes back where it was, no shortcut runs behind it,
// it stays shut over a dialog, and every command it offers has someone to run it.
//
//   npm run test:palette-desktop        (needs `npm run build` first)
//   … -- <picture.png>                  also photographs a search
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, evaluate, launchApp, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 9397
let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  if (!cond) failures++
}
const dir = mkdtempSync(join(tmpdir(), 'pdfx-palette-'))
const DOC = join(dir, 'palette.pdf')
copyFileSync(join(ROOT, 'src', 'renderer', 'public', 'sample.pdf'), DOC)
const app = launchApp({
  root: ROOT,
  mainJs: join(ROOT, 'out', 'main', 'index.js'),
  args: [DOC],
  port: PORT,
  prepareProfile: (p) => writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ settings: { language: 'nb', themeMode: 'light' } }))
})
const MOD = process.platform === 'darwin' ? 4 : 2
const SHIFT = 8
try {
  const [target] = await waitForPageTargets(PORT, 1)
  const send = cdp(await openSocket(target.webSocketDebuggerUrl))
  await send('Runtime.enable')
  const js = (code) => evaluate(send, code)
  const until = async (code) => {
    for (let i = 0; i < 50; i++) {
      if (await js(`return !!(${code})`)) return true
      await sleep(80)
    }
    return false
  }
  const VK = { Enter: 13, Escape: 27, Backspace: 8, ArrowDown: 40, ArrowUp: 38, F1: 112 }
  const key = async (k, modifiers = 0) => {
    const base = { key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, modifiers, windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0) }
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
    await sleep(120)
  }
  const type = async (text) => {
    await send('Input.insertText', { text })
    await sleep(120)
  }
  const click = async (find) => {
    const at = await js(`const e = ${find}; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; return e.contains(document.elementFromPoint(x, y)) ? { x, y } : null`)
    if (!at) return false
    for (const t of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type: t, ...at, button: 'left', clickCount: 1 })
    await sleep(150)
    return true
  }
  const isOpen = () => js(`return !!document.querySelector('.palette')`)
  const openIt = async () => {
    await key('P', MOD | SHIFT)
    return until(`document.activeElement?.matches('.palette input')`)
  }
  const rows = () => js(`return [...document.querySelectorAll('.palette-row')].map((r) => ({ id: r.dataset.id, label: r.querySelector('.palette-label').textContent, value: r.querySelector('.palette-value')?.textContent ?? null }))`)
  const first = async (text) => {
    await openIt()
    await type(text)
    return (await rows())[0]
  }

  await until(`document.querySelector('.pdf-page .textLayer > span')`)

  check('Ctrl+Shift+P opens it, the field ready', await openIt())
  const all = await rows()
  check('it lists the commands and the settings', all.length > 60 && all.some((r) => r.id === 'settings.keepAwake'), `${all.length} rows`)
  check('only what can be done: nothing to undo, no search to step', !all.some((r) => ['edit.undo', 'search.next', 'view.swapPanes', 'annot.delete'].includes(r.id)))
  check('the page field, the shell and the viewer all answer', ['nav.gotoPage', 'file.open', 'zoom.fitWidth', 'tool.highlight', 'open.guide'].every((id) => all.some((r) => r.id === id)))
  check('it fits its window', await js(`const d = document.querySelector('.palette').getBoundingClientRect(); return d.top >= 0 && d.bottom <= innerHeight && d.left >= 0 && d.right <= innerWidth`))
  // The system's own bar is a white column with arrows in every theme
  if (process.platform !== 'darwin') check('its scrollbar is the app\'s', await js(`const l = document.querySelector('.palette-list'); return l.scrollHeight > l.clientHeight && l.offsetWidth - l.clientWidth === 12`))
  await key('P', MOD | SHIFT)
  check('the same chord shuts it', !(await isOpen()))
  await key('F1')
  check('F1 opens it too', await isOpen())
  await key('Escape')
  check('Esc shuts it', !(await isOpen()))

  // A command by its name, its shortcut beside it
  check('«marg» finds the margin view', (await first('marg'))?.id === 'view.marginNotes')
  if (process.argv[2]) writeFileSync(process.argv[2], Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  check('with its key', await js(`return document.querySelector('.palette-row.is-at kbd')?.textContent === 'M'`))
  await key('Enter')
  check('Enter runs it and shuts the palette', !(await isOpen()))
  await openIt()
  const again = await rows()
  check('run last, it stands on top and says it is on', again[0]?.id === 'view.marginNotes' && again[0]?.value === 'På', JSON.stringify(again[0]))
  check('its side can be chosen now', again.some((r) => r.id === 'margin.side'))
  await key('Enter')
  check('Enter on the top row takes it back', (await first('marg'))?.value === 'Av')
  await key('Escape')

  // A letter typed is a letter, never a shortcut behind the palette
  const panel = `document.querySelectorAll('.sidebar.open').length`
  const panelBefore = await js(`return ${panel}`)
  await openIt()
  await key('t')
  await key('Escape')
  check('no shortcut runs behind it', (await js(`return ${panel}`)) === panelBefore)

  // A choice: straight to an option, and by way of its list
  const dark = await first('svart')
  await key('Escape')
  check('black is not a theme for the light half', !dark || !/Tema: Svart/.test(dark.label))
  await first('lys eller mørk')
  await key('Enter')
  const modes = await rows()
  check('a choice opens its options', modes.length === 3 && (await isOpen()), modes.map((m) => m.label).join(', '))
  check('the one in force is where the list stands', await js(`return document.querySelector('.palette-row.is-at')?.dataset.id === 'settings.mode.light'`))
  await key('Backspace')
  check('Backspace goes back to everything', (await rows()).length > 60)
  await key('Escape')
  await first('system')
  const sys = await rows()
  check('«system» finds the theme that follows the system', sys.some((r) => r.id === 'settings.mode.auto'), sys.map((r) => r.label).join(', '))
  await key('Escape')
  await first('lys eller mørk mørk')
  await click(`document.querySelector('[data-id="settings.mode.dark"]')`)
  check('a click chooses, and the window turns dark', !(await isOpen()) && (await until(`['night', 'nightHc'].includes(document.documentElement.dataset.theme)`)))
  check('its new value is said', await js(`return !!document.querySelector('.palette-said')`))
  check('now black is offered, by name', (await first('svart'))?.label === 'Tema: Svart')
  await key('Enter')
  check('and it is black', await until(`document.documentElement.dataset.theme === 'nightHc'`))

  // Commands that take the keyboard themselves
  await first('gå til side')
  await key('Enter')
  check('«Gå til side» puts the caret in the page field', await until(`document.activeElement?.closest('.toolbar') && document.activeElement.tagName === 'INPUT'`))
  await openIt()
  await key('Escape')
  check('the keyboard goes back where it was', await js(`return !!document.activeElement?.closest('.toolbar') && document.activeElement.tagName === 'INPUT'`))
  await js(`document.activeElement.blur()`)
  await first('søk i dokumentet')
  await key('Enter')
  check('«Søk i dokumentet» opens the search with the caret in it', await until(`document.activeElement?.closest('.search-bar')`))
  await key('Escape')

  // Selected text is still selected afterwards
  await js(`const s = [...document.querySelectorAll('.pdf-page .textLayer > span')].find((x) => x.textContent.length > 8); const r = document.createRange(); r.selectNodeContents(s); getSelection().removeAllRanges(); getSelection().addRange(r)`)
  const picked = await js(`return getSelection().toString()`)
  await openIt()
  await key('Escape')
  check('selected text is selected afterwards', picked.length > 8 && (await js(`return getSelection().toString()`)) === picked)
  await js(`getSelection().removeAllRanges()`)

  // The gear menu's row, and a dialog in the way
  await click(`[...document.querySelectorAll('.toolbar .tb-btn')].find((b) => /^Innstillinger/.test(b.title || b.dataset.tip || b.getAttribute('aria-label') || ''))`)
  check('the gear menu has a row for it, with its key', await js(`return /Finn en kommando.*P$/.test(document.querySelector('.palette-entry')?.textContent ?? '')`))
  await click(`document.querySelector('.palette-entry')`)
  check('that opens it', await isOpen())
  await type('hjelp')
  check('«hjelp» finds the guide', (await rows())[0]?.id === 'open.guide')
  await key('Enter')
  check('which opens', await until(`document.querySelector('.guide-dialog')`))
  await key('P', MOD | SHIFT)
  check('over a dialog the palette stays shut', !(await isOpen()))
  await key('Escape')
  check('Esc shuts the guide', await until(`!document.querySelector('.guide-dialog')`))
  check('the shortcuts work again afterwards', (await key('t'), await until(`${panel} !== ${panelBefore}`)))
  check('nothing typed gives a plain answer', await (async () => { await openIt(); await type('qqqq'); return js(`return !!document.querySelector('.palette-empty')`) })())
  await key('Escape')

  // The library: fewer commands, the settings still there
  await click(`document.querySelector('.toolbar .tb-btn')`)
  await until(`document.querySelector('.welcome')`)
  await openIt()
  const lib = await rows()
  check('in the library: opening a file and the settings, no page commands', lib.some((r) => r.id === 'file.open') && lib.some((r) => r.id === 'settings.language') && !lib.some((r) => r.id === 'zoom.in' || r.id === 'tab.close'), `${lib.length} rows`)
} finally {
  await app.cleanup()
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall good')
process.exit(failures ? 1 : 0)
