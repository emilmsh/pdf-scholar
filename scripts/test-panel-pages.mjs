// The side panel's «Innhold» and «Sider» in the real app, with real input:
// the table of contents (the mark follows the reading and no row moves by
// itself, an entry clicked is the marked one, one button opens and folds every
// chapter), and the page overview (opened from «Sider» and by
// its key, every page there, six sizes that keep the place, the keyboard, a
// page chosen, Esc) with the viewer's keys and the toolbar shut off behind it.
//
//   npm run test:panel-pages        (needs `npm run build` first)
//   … -- <folder>                   also photographs the states
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, evaluate, launchApp, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 9418
const SHOTS = process.argv[2]
let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail !== '' ? `  (${detail})` : ''}`)
  if (!cond) failures++
}

// ---- a report: 40 pages, four chapters of ten, a section every other page and
// two on the chapter's fourth, every heading a line of text at its place
const PAGES = 40
const outline = [0, 1, 2, 3].map((c) => ({
  title: `Chapter ${c + 1}`,
  page: c * 10,
  y: 720,
  items: [
    { title: `Section ${c + 1}.1`, page: c * 10 + 1, y: 720, items: [] },
    {
      title: `Section ${c + 1}.2`,
      page: c * 10 + 3,
      y: 720,
      items: [{ title: `Part ${c + 1}.2.1`, page: c * 10 + 3, y: 560, items: [] }]
    },
    { title: `Section ${c + 1}.3`, page: c * 10 + 6, y: 720, items: [] }
  ]
}))
function reportPdf() {
  const objs = ['<< /Type /Catalog /Pages 2 0 R /Outlines 4 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '']
  const add = (body) => objs.push(body)
  const heads = Array.from({ length: PAGES }, () => [])
  const walk = (items) => items.forEach((n) => (heads[n.page].push(n), walk(n.items)))
  walk(outline)
  const pageIds = heads.map((own, i) => {
    const lines = own.map((n) => `BT /F1 20 Tf 72 ${n.y - 20} Td (${n.title}) Tj ET`)
    for (let y = 520; y > 90; y -= 16) lines.push(`BT /F1 11 Tf 72 ${y} Td (Page ${i + 1}: the running text of the report goes on here.) Tj ET`)
    const text = lines.join('\n')
    const content = add(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`)
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`)
  })
  objs[1] = `<< /Type /Pages /Count ${PAGES} /Kids [${pageIds.map((n) => `${n} 0 R`).join(' ')}] >>`
  const level = (items, parent) => {
    const ids = items.map(() => add(''))
    items.forEach((n, i) => {
      const kids = n.items.length ? level(n.items, ids[i]) : null
      objs[ids[i] - 1] = `<< /Title (${n.title}) /Parent ${parent} 0 R /Dest [${pageIds[n.page]} 0 R /XYZ 72 ${n.y} null]${i ? ` /Prev ${ids[i - 1]} 0 R` : ''}${i < ids.length - 1 ? ` /Next ${ids[i + 1]} 0 R` : ''}${kids ? ` /First ${kids[0]} 0 R /Last ${kids.at(-1)} 0 R /Count -${kids.length}` : ''} >>`
    })
    return ids
  }
  const top = level(outline, 4)
  objs[3] = `<< /Type /Outlines /First ${top[0]} 0 R /Last ${top.at(-1)} 0 R /Count ${top.length} >>`
  let out = '%PDF-1.7\n'
  const at = objs.map((body, i) => {
    const start = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return start
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

const dir = mkdtempSync(join(tmpdir(), 'pdfx-panel-'))
const DOC = join(dir, 'report.pdf')
writeFileSync(DOC, reportPdf())
const app = launchApp({
  root: ROOT,
  mainJs: join(ROOT, 'out', 'main', 'index.js'),
  args: [DOC],
  port: PORT,
  prepareProfile: (p) => writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ settings: { language: 'nb', themeMode: 'light' } }))
})
try {
  const [target] = await waitForPageTargets(PORT, 1)
  const send = cdp(await openSocket(target.webSocketDebuggerUrl))
  await send('Runtime.enable')
  const js = (code) => evaluate(send, code)
  const until = async (code) => {
    for (let i = 0; i < 60; i++) {
      if (await js(`return !!(${code})`)) return true
      await sleep(80)
    }
    return false
  }
  const VK = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35, '+': 187, '-': 189 }
  const key = async (k, modifiers = 0) => {
    const base = { key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, modifiers, windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0) }
    await send('Input.dispatchKeyEvent', { type: k === 'Enter' ? 'keyDown' : 'rawKeyDown', ...(k === 'Enter' ? { text: '\r' } : {}), ...base })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
    await sleep(150)
  }
  const move = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  const spot = (find) =>
    js(`const e = ${find}; if (!e) return null; const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; return e.contains(document.elementFromPoint(x, y)) ? { x, y } : null`)
  const click = async (find) => {
    const at = await spot(find)
    if (!at) return false
    await move(at.x, at.y)
    for (const t of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type: t, ...at, button: 'left', clickCount: 1 })
    await sleep(250)
    return true
  }
  const shot = async (name) => {
    if (!SHOTS) return
    await sleep(700)
    const clip = { ...(await js(`return { x: 0, y: 0, width: innerWidth, height: innerHeight }`)), scale: 2 }
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png', clip })).data, 'base64'))
  }
  const row = (title) => `[...document.querySelectorAll('.outline-title')].find((e) => e.textContent === '${title}')`
  const rows = () => js(`return [...document.querySelectorAll('.outline-title')].map((e) => e.textContent)`)
  const marked = () => js(`return [...document.querySelectorAll('.outline-title[aria-current]')].map((e) => e.textContent).join('|')`)
  const goTo = async (page, into = 0) => {
    await js(`const c = document.querySelector('.pages[data-pane=a]'); const step = c.querySelector('.pages-inner').scrollHeight / ${PAGES}; c.scrollTop = Math.round(step * (${page} - 1 + ${into})); return 0`)
    await sleep(250)
  }
  const pageNow = () => js(`return document.querySelector('[data-place="nav.gotoPage"]')?.value ?? document.querySelector('.page-indicator input')?.value`)

  await until(`document.querySelector('.pdf-page .textLayer > span')`)

  // ---------- «Innhold» ----------
  await js(`document.querySelector('[data-place="panel.toc"]').click(); return 0`)
  await until(row('Chapter 4'))
  await move(700, 500)
  const CHAPTERS = 'Chapter 1|Chapter 2|Chapter 3|Chapter 4'
  const shownRows = async () => (await rows()).join('|')
  const all = `document.querySelector('.sidebar-bar button')`
  const allLabel = () => js(`return ${all}?.textContent`)
  check('opened on the first page: its chapter marked', await until(`document.querySelector('.outline-title[aria-current]')?.textContent === 'Chapter 1'`), await marked())
  check('every chapter folded', (await shownRows()) === CHAPTERS, await shownRows())
  await goTo(13)
  check('scrolled into chapter 2: it carries the mark, and no row moved', (await marked()) === 'Chapter 2' && (await shownRows()) === CHAPTERS, await shownRows())

  check('«Åpne alle» is reached by a real pointer', (await allLabel()) === 'Åpne alle' && (await click(all)), await allLabel())
  check('every chapter is open, down to the last level', (await rows()).length === 20, (await rows()).length)
  check('the mark is on the section itself', (await marked()) === 'Section 2.1', await marked())
  await move(700, 500)
  await goTo(14, 0.3)
  check('a heading further down the page counts where it stands', (await marked()) === 'Part 2.2.1', await marked())
  await shot('innhold-alle')
  // A short list, so that the mark leaves it: the list must not run after it
  await js(`document.querySelector('.outline-list').style.maxHeight = '150px'; return 0`)
  await goTo(33)
  check('reading on moves only the mark: nothing folds, the list does not scroll', (await rows()).length === 20 && (await marked()) === 'Section 4.1' && (await js(`return document.querySelector('.outline-list').scrollTop`)) === 0, await marked())
  await js(`document.querySelector('.outline-list').style.maxHeight = ''; return 0`)
  check('the button says «Lukk alle»', (await allLabel()) === 'Lukk alle', await allLabel())
  await click(all)
  check('it folds every chapter', (await shownRows()) === CHAPTERS && (await allLabel()) === 'Åpne alle', await shownRows())

  // One at a time
  await click(`${row('Chapter 2')}.previousElementSibling`)
  check('a chevron opens its own chapter', (await shownRows()) === 'Chapter 1|Chapter 2|Section 2.1|Section 2.2|Section 2.3|Chapter 3|Chapter 4', await shownRows())
  await click(row('Section 2.2'))
  check('an entry clicked is the marked one, the next heading close below it', (await marked()) === 'Section 2.2', await marked())
  await click(row('Chapter 4'))
  check('a chapter clicked: gone to and open, the other still open', (await marked()) === 'Chapter 4' && (await rows()).includes('Section 4.1') && (await rows()).includes('Section 2.1'), await marked())
  await move(700, 500)
  await js(`const c = document.querySelector('.pages[data-pane=a]'); c.scrollTop = c.scrollHeight; return 0`)
  await sleep(250)
  await click(row('Section 4.3'))
  check('a heading near the end is marked when clicked', (await marked()) === 'Section 4.3', await marked())
  await js(`[...document.querySelectorAll('.sidebar-tabs button')].find((b) => b.textContent === 'Bokmerker').click(); return 0`)
  await js(`[...document.querySelectorAll('.sidebar-tabs button')].find((b) => b.textContent === 'Innhold').click(); return 0`)
  check('another tab and back: the same chapters open', (await rows()).includes('Section 2.1') && (await rows()).includes('Section 4.1') && !(await rows()).includes('Section 1.1'))

  // ---------- «Sider» and the overview ----------
  await goTo(17)
  await js(`[...document.querySelectorAll('.sidebar-tabs button')].find((b) => b.textContent === 'Sider').click(); return 0`)
  await until(`document.querySelector('.thumb-list .thumb-canvas canvas')`)
  await shot('sider')
  check('«Sideoversikt» in «Sider» is in reach on page 17, the list scrolled', (await js(`return document.querySelector('.thumb-list').scrollTop > 500 && ${all}.textContent === 'Sideoversikt'`)) && (await click(all)))
  check('it opens', await until(`document.querySelector('.page-overview')`))
  const shown = () =>
    js(`const l = document.querySelector('.page-overview-list').getBoundingClientRect(); return [...document.querySelectorAll('.page-overview [data-thumb]')].filter((e) => { const r = e.getBoundingClientRect(); return r.top < l.bottom && r.bottom > l.top }).map((e) => +e.dataset.thumb)`)
  check('every page is there', (await js(`return document.querySelectorAll('.page-overview [data-thumb]').length`)) === PAGES)
  check('it covers the toolbar and the panel, not the tab strip', await js(`const o = document.querySelector('.page-overview').getBoundingClientRect(), v = document.querySelector('.viewer').getBoundingClientRect(); return o.top === v.top && o.height === v.height && o.width === innerWidth`))
  check('it opens on the page being read, the keyboard on it', (await js(`return document.activeElement.dataset.thumb`)) === '17' && (await shown()).includes(17))
  const drawn = `[...document.querySelectorAll('.page-overview .thumb-canvas')].filter((e) => { const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 80 }).every((e) => e.firstChild)`
  check('every page in sight is drawn', await until(drawn))
  await shot('sideoversikt')

  // Sizes
  const widthNow = () => js(`return document.querySelector('.page-overview .thumb-canvas').offsetWidth`)
  const centre = (p) => js(`const r = document.querySelector('.page-overview [data-thumb="${p}"]').getBoundingClientRect(); return r.top + r.height / 2`)
  const w0 = await widthNow()
  const y0 = await centre(17)
  await click(`document.querySelectorAll('.page-overview-size .tb-btn')[1]`)
  const w1 = await widthNow()
  check('+ shows larger pages', w1 > w0, `${w0} → ${w1}`)
  check('the page being read stays where it was', Math.abs((await centre(17)) - y0) < 3, `${y0} → ${await centre(17)}`)
  await key('+')
  await key('+')
  await key('+')
  const wMax = await widthNow()
  check('up to nearly readable, and then the button is out', wMax >= 450 && (await js(`return document.querySelectorAll('.page-overview-size .tb-btn')[1].disabled`)), wMax)
  check('redrawn at the new size', await until(`(() => { const c = document.querySelector('.page-overview [data-thumb="17"] canvas'); return c && c.width >= ${wMax} })()`))
  await shot('sideoversikt-stor')
  const at = await spot(`document.querySelector('.page-overview-list')`)
  for (let i = 0; i < 8; i++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at, deltaX: 0, deltaY: 120, modifiers: 2 })
    await sleep(80)
  }
  const wMin = await widthNow()
  check('Ctrl + wheel goes down to the smallest', wMin < 100, wMin)
  check('…where all forty pages are in sight', (await shown()).length === PAGES, (await shown()).length)
  await until(drawn)
  await shot('sideoversikt-liten')

  // The keyboard, and what is behind
  await js(`document.querySelector('.page-overview [data-thumb="17"]').focus(); return 0`)
  const perRow = await js(`const all = [...document.querySelectorAll('.page-overview [data-thumb]')]; return all.filter((e) => e.offsetTop === all[0].offsetTop).length`)
  await key('ArrowRight')
  await key('ArrowDown')
  check('the arrows move among the pages', (await js(`return +document.activeElement.dataset.thumb`)) === 18 + perRow, perRow)
  await key('s')
  await key('g', process.platform === 'darwin' ? 4 : 2)
  check('the viewer\'s keys do nothing behind it', await js(`return !document.querySelector('.pages[data-pane=b]') && !!document.activeElement.closest('.page-overview') && !!document.querySelector('.page-overview')`))
  await key('Home')
  check('Home: the first page', (await js(`return document.activeElement.dataset.thumb`)) === '1')
  await key('Escape')
  check('Esc closes it, the page unmoved', !(await js(`return !!document.querySelector('.page-overview')`)) && (await pageNow()) === '17', await pageNow())
  await key('o')
  check('its key opens it, the size remembered', (await until(`document.querySelector('.page-overview')`)) && (await widthNow()) === wMin)
  await click(`document.querySelector('.page-overview [data-thumb="31"]')`)
  check('a page chosen: there, and the overview is gone', !(await js(`return !!document.querySelector('.page-overview')`)) && (await pageNow()) === '31', await pageNow())
  await key('ArrowRight')
  check('the keyboard is back with the pages', (await pageNow()) === '32', await pageNow())
  await key('ArrowLeft', 1)
  check('back goes to where one was', (await pageNow()) === '17', await pageNow())
  await key('o')
  await key('End')
  await key('Enter')
  check('Enter chooses the page', (await pageNow()) === '40', await pageNow())
} finally {
  await app.cleanup()
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} failed` : '\nall passed')
process.exit(failures ? 1 : 0)
