// The theme menu in the real app, judged by PIXELS.
//
//   npm run test:themes-desktop        (needs `npm run build` first)
//
// test:theme-tune proves the colour arithmetic. What only the real Chromium can
// show is that a theme reaches the PAGE: the dark tones before 2026-12-16 set
// every variable right, coloured the menus, and left the paper neutral #1c1c1c
// because the blend that carried them had ended up inside the page's filter
// group. So every check here is a screenshot's colour at a known place: a page
// with a black block, a red one and white paper.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, openSocket, waitForPageTargets, launchApp, evaluate, sleep } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 9352

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  (' + detail + ')' : ''}`)
  if (!cond) failures++
}

/** 400 × 500 pt: black block top left, red block top right, five lines of body
 *  text at the foot with a mid-grey block under them, the rest paper */
function blockPdf() {
  const ops = '0 g 40 380 100 80 re f 0.75 0 0 rg 260 380 100 80 re f'
    + ' 0 g BT /F1 10 Tf 13 TL 40 200 Td' + ' (Dynamic languages such as this one are difficult to compile well) Tj T*'.repeat(5) + ' ET'
    + ' 0.5 g 40 40 100 60 re f'
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Contents 4 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >> >> >> >>',
    `<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`
  ]
  let out = '%PDF-1.4\n'
  const at = objs.map((o, i) => {
    const pos = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
    return pos
  })
  const xref = out.length
  out += `xref\n0 5\n0000000000 65535 f \n${at.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}`
  return out + `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
}

const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('')
const close = (a, b) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 2)

async function main() {
  const mainJs = join(ROOT, 'out', 'main', 'index.js')
  if (!existsSync(mainJs)) throw new Error('out/ is missing — run `npm run build` first')
  const dir = mkdtempSync(join(tmpdir(), 'pdfx-themes-'))
  const file = join(dir, 'blocks.pdf')
  writeFileSync(file, blockPdf(), 'latin1')
  // A profile from before the change: Sepia by day, Blue at night
  const app = launchApp({
    root: ROOT,
    mainJs,
    // The monitor's own profile moves a colour by a few steps on its way to
    // the screenshot
    args: [file, '--force-color-profile=srgb'],
    port: PORT,
    prepareProfile: (p) =>
      writeFileSync(
        join(p, 'pdfx-state.json'),
        JSON.stringify({ settings: { language: 'nb', theme: 'custom', customTone: 'sepia', nightTone: 'blue' } })
      )
  })
  const stored = () => JSON.parse(readFileSync(join(app.profile, 'pdfx-state.json'), 'utf8')).settings
  try {
    const [target] = await waitForPageTargets(PORT, 1)
    const send = cdp(await openSocket(target.webSocketDebuggerUrl))
    await send('Runtime.enable')
    await send('Page.enable')
    for (let i = 0; i < 60 && !(await evaluate(send, `return !!document.querySelector('.page-raster canvas')`)); i++) await sleep(250)
    await sleep(1500)

    /** The page's three colours as the screen shows them */
    const page = async () => {
      await sleep(450)
      const box = await evaluate(
        send,
        `const r = document.querySelector('.tab-view.active .pdf-page').getBoundingClientRect();
         return { x: r.left, y: r.top, w: r.width, h: r.height, dpr: devicePixelRatio }`
      )
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      const k = (box.w / 400) * box.dpr
      // x 30 and 90 are left of the open menu; it can cover the red block
      const places = [[30, 25], [90, 80], [300, 80]].map(([x, y]) => [box.x * box.dpr + x * k, box.y * box.dpr + y * k])
      const [paper, ink, red] = await evaluate(
        send,
        `const img = new Image(); img.src = 'data:image/png;base64,${data}'; await img.decode();
         const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
         const g = c.getContext('2d'); g.drawImage(img, 0, 0);
         return ${JSON.stringify(places)}.map(([x, y]) => [...g.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3))`
      )
      return { paper: hex(paper), ink: hex(ink), red: hex(red) }
    }
    const press = async (selector) => {
      const p = await evaluate(
        send,
        `const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
         el.scrollIntoView({ block: 'nearest' });
         const r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
         return { x, y, hit: el.contains(document.elementFromPoint(x, y)) }`
      )
      if (!p?.hit) throw new Error(`no pointer reaches ${selector}`)
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 })
      await sleep(150)
    }
    const openMenu = () => press('.theme-menu-anchor:has(.tb-btn[title^="Lesemodus"]) > .tb-btn')
    const is = (what, got, want) => check(what, close(got, want), `${got}, want ${want}`)

    console.log('\n1. settings from before the change')
    let c = await page()
    is('Sepia by day is still the cream it was', c.paper, '#f7f1e3')
    await openMenu()
    check('the tile is marked', await evaluate(send, `return document.querySelector('.theme-option.selected').classList.contains('theme-sepia')`))
    await press('.theme-mode-dark')
    c = await page()
    is('Blue at night reaches the page', c.paper, '#1f2b42')
    is('…and its text', c.ink, '#d8e0ec')

    /** The body text as the screen shows it: how much ink the eye gets (light
     *  adds up linearly), whether its edges are grey, and the grey block */
    const body = async () => {
      await sleep(900) // a page is drawn again when it turns over
      const box = await evaluate(
        send,
        `const r = document.querySelector('.tab-view.active .pdf-page').getBoundingClientRect();
         return { x: r.left, y: r.top, w: r.width, dpr: devicePixelRatio }`
      )
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      const k = (box.w / 400) * box.dpr
      const at = (x, y) => [Math.round(box.x * box.dpr + x * k), Math.round(box.y * box.dpr + y * k)]
      return evaluate(
        send,
        `const img = new Image(); img.src = 'data:image/png;base64,${data}'; await img.decode();
         const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
         const g = c.getContext('2d'); g.drawImage(img, 0, 0);
         const px = ([x, y], w = 1, h = 1) => g.getImageData(x, y, w, h).data;
         const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 };
         const lum = (d, i) => 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
         const paper = lum(px(${JSON.stringify(at(30, 25))}), 0), ink = lum(px(${JSON.stringify(at(90, 80))}), 0);
         const d = px(${JSON.stringify(at(40, 290))}, ${Math.round(200 * k)}, ${Math.round(66 * k)});
         let sum = 0, colour = 0;
         for (let i = 0; i < d.length; i += 4) {
           sum += (lum(d, i) - paper) / (ink - paper);
           colour = Math.max(colour, Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]));
         }
         return { weight: sum / (d.length / 4), colour, grey: [...px(${JSON.stringify(at(90, 430))})].slice(0, 3) }`
      )
    }

    console.log('\n2. every named theme, on the page')
    const WANT = {
      light: { gruvbox: ['#fbf1c7', '#3c3836'], nord: ['#eceff4', '#2e3440'], solarized: ['#fdf6e3', '#073642'], green: ['#e7efe4', '#000000'], standard: ['#ffffff', '#000000'] },
      dark: { gruvbox: ['#282828', '#ebdbb2'], nord: ['#2e3440', '#d8dee9'], solarized: ['#002b36', '#eee8d5'], sepia: ['#2b2620', '#e8dcc4'], standard: ['#1c1c1c', '#f4f4f4'], black: ['#000000', '#ffffff'] }
    }
    for (const half of ['light', 'dark']) {
      await press('.theme-mode-' + half)
      check(`${half}: Black is ${half === 'dark' ? '' : 'not '}offered`, (await evaluate(send, `return !!document.querySelector('.theme-option.theme-black')`)) === (half === 'dark'))
      for (const [name, [paper, ink]] of Object.entries(WANT[half])) {
        await press('.theme-option.theme-' + name)
        c = await page()
        if (name === 'standard' && half === 'dark') check('dark standard: near-black paper, near-white text', close(c.paper, paper) && parseInt(c.ink.slice(1, 3), 16) > 220, `${c.paper} ${c.ink}`)
        else {
          is(`${half} ${name}: paper`, c.paper, paper)
          is(`${half} ${name}: ink`, c.ink, ink)
        }
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.red.slice(i, i + 2), 16))
        // the red block may lie under the menu; judged only when it shows
        if (half === 'light' || r > g) check(`${half} ${name}: red is still red`, r > g && r > b, c.red)
      }
    }

    console.log('\n2b. text is as heavy in the dark as in the light (dark-text.ts)')
    await press('.theme-mode-light')
    await press('.theme-option.theme-standard')
    const day = await body()
    check('there is text to judge', day.weight > 0.05, day.weight.toFixed(3))
    await press('.theme-mode-dark')
    for (const name of ['standard', 'black', 'gruvbox', 'nord']) {
      await press('.theme-option.theme-' + name)
      const b = await body()
      const ratio = b.weight / day.weight
      check(`${name}: the light page's stroke weight`, ratio > 0.75 && ratio < 1.15, ratio.toFixed(2))
      if (name === 'black') {
        check('black: no colour at the edges of the letters', b.colour <= 3, b.colour)
        is('black: a grey area is only turned over, not lifted', hex(b.grey), '#7f7f7f')
      }
    }
    await press('.theme-mode-light')
    check('light again: the text is drawn as it was', Math.abs((await body()).weight - day.weight) < 1e-6)
    await press('.theme-mode-dark')

    console.log('\n3. under the canvas, and the switches')
    await press('.theme-option.theme-gruvbox')
    await evaluate(send, `document.querySelector('.page-raster canvas').style.visibility = 'hidden'`)
    is('a page not drawn yet is already the paper', (await page()).paper, '#282828')
    await evaluate(send, `document.querySelector('.page-raster canvas').style.visibility = ''`)
    const keepImages = `return [...document.querySelectorAll('.theme-menu-toggle')].some((l) => l.textContent.includes('Behold bildefarger'))`
    check('«Behold bildefarger» is offered', await evaluate(send, keepImages))
    await press('.theme-picker .theme-menu-toggle input')
    c = await page()
    is('«Hvit side»: white paper', c.paper, '#ffffff')
    is('…black text', c.ink, '#000000')
    check('…in Gruvbox’s chrome', (await evaluate(send, `return getComputedStyle(document.documentElement).getPropertyValue('--text').trim()`)) === '#ebdbb2')
    check('…with no brightness and no image switch', await evaluate(send, `return !document.querySelector('.theme-tune') && !(() => { ${keepImages} })()`))
    await press('.theme-picker .theme-menu-toggle input')

    console.log('\n4. the halves under Auto')
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
    await press('.theme-mode-auto')
    const halves = () => evaluate(send, `return [...document.querySelectorAll('.theme-half')].map((b) => b.textContent)`)
    check('Auto says both themes', (await halves()).join() === 'Lys: Standard,Mørk: Gruvbox', (await halves()).join())
    await press('.theme-half:first-child')
    await press('.theme-option.theme-nord')
    check('the other half can be chosen now', (await halves()).join() === 'Lys: Nord,Mørk: Gruvbox', (await halves()).join())
    is('…and the page stays in the half on screen', (await page()).paper, '#282828')
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
    is('the system goes light: Nord', (await page()).paper, '#eceff4')

    console.log('\n5. the D key, and what is stored')
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await evaluate(send, `document.activeElement?.blur(); document.querySelector('.tab-view.active .pages').focus()`)
    const key = async () => {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'd', code: 'KeyD', text: type === 'keyDown' ? 'd' : undefined, windowsVirtualKeyCode: 68 })
      await sleep(250)
      return stored().themeMode
    }
    const presses = [await key(), await key(), await key()]
    check('D leaves Auto for the other half and comes home', presses.join() === 'dark,auto,dark', presses.join())
    const s = stored()
    check('each half is stored', s.lightTheme === 'nord' && s.darkTheme === 'gruvbox', `${s.lightTheme} ${s.darkTheme}`)
    check('the old keys are gone', !('theme' in s) && !('nightTone' in s))
  } finally {
    await app.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
  console.log(failures ? `\n${failures} failure(s)` : '\nAll theme checks passed.')
  process.exit(failures ? 1 : 0)
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
