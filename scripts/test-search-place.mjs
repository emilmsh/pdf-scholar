// End-to-end test for WHERE a word search takes the reader, in the real app.
//
//   npm run test:search-place        (needs `npm run build` first)
//
// Ctrl+F used to jump to the first match of the document whatever the reader
// was looking at. The rule (matchFrom in search.ts, tested by test:search)
// wants the nearest, up or down, from the middle of the window.
// What only the real app shows is here, with real keys: that the place is read
// off the window, that a match in sight moves nothing, that every letter typed
// is measured from where the search began, and that a marked word is itself
// the match. And a SCAN, read a page at a time while the search is on: the
// match in the window shows at once, and «previous» pressed before the pages
// above are read waits for them instead of going round to the back.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { createCanvas } from '@napi-rs/canvas'
import { cdp, openSocket, waitForPageTargets, launchApp, evaluate, sleep } from './lib/cdp.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const PORT = 9397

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

// 30 pages of 30 lines, 24 pt apart. Words by page and line:
const WORDS = {
  salmon: [[1, 2], [4, 3], [12, 1], [20, 5], [25, 2]],
  salamander: [[14, 4]],
  trout: [[1, 5], [9, 15], [9, 25], [12, 9]],
  herring: [[3, 3], [6, 3], [25, 9]],
  cod: [[10, 2], [10, 16], [10, 27]]
}
async function makeFixture(path) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let p = 1; p <= 30; p++) {
    const page = doc.addPage([595, 842])
    for (let l = 0; l < 30; l++) {
      const word = Object.keys(WORDS).find((w) => WORDS[w].some(([wp, wl]) => wp === p && wl === l))
      page.drawText(`Page ${p} line ${l} ${word ?? 'water'} and more`, { x: 60, y: 780 - l * 24, size: 12, font })
    }
  }
  writeFileSync(path, await doc.save())
}

const SCAN_PAGES = 30
const NEEDLES = [2, 9, 15, 28]
/** Pictures of text and nothing else */
async function makeScan(path) {
  const doc = await PDFDocument.create()
  for (let p = 1; p <= SCAN_PAGES; p++) {
    const canvas = createCanvas(1240, 1754)
    const g = canvas.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 1240, 1754)
    g.fillStyle = '#000'
    g.font = '34px sans-serif'
    for (let l = 0; l < 12; l++) {
      g.fillText(l === 4 && NEEDLES.includes(p) ? 'Here the needle was found again' : 'The water of the river runs past the old town', 150, 200 + l * 110)
    }
    const image = await doc.embedPng(canvas.toBuffer('image/png'))
    doc.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 })
  }
  writeFileSync(path, await doc.save())
}

const VIEWER = `document.querySelector('.tab-view.active .pages[data-pane="a"]')`

/** The match shown: its page and line, read off the text under the mark, and
 *  the bar's count */
const shown = (send) =>
  evaluate(
    send,
    `const el = ${VIEWER};
     const active = document.querySelector('.search-result.active');
     const mark = el.querySelector('.search-hit');
     let line = null;
     if (mark) {
       const m = mark.getBoundingClientRect();
       const y = m.top + m.height / 2, x = m.left + m.width / 2;
       for (const s of mark.closest('.pdf-page').querySelectorAll('.textLayer > span')) {
         const r = s.getBoundingClientRect();
         if (y >= r.top && y < r.bottom && x >= r.left && x < r.right) line = s.textContent;
       }
     }
     return { top: el.scrollTop, line, page: mark ? Number(mark.closest('.pdf-page').dataset.page) : null, status: document.querySelector('.search-status')?.textContent ?? '' };`
  )

/** The document in the real app: the keys, the field and the scroll */
async function start(doc) {
  const app = launchApp({
    root: ROOT,
    mainJs: join(ROOT, 'out', 'main', 'index.js'),
    args: [doc],
    port: PORT,
    prepareProfile: (p) => writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ settings: { language: 'nb' } }))
  })
  try {
    const [target] = await waitForPageTargets(PORT, 1)
    const send = cdp(await openSocket(target.webSocketDebuggerUrl))
    await send('Runtime.enable')
    await waitFor(() => evaluate(send, `return ${VIEWER}?.querySelectorAll('.pdf-page canvas').length ?? 0`).catch(() => 0), (n) => n > 0, 'the document')
    // The window takes its size and the page is fitted to it
    await sleep(1000)

    const press = async (key, code, vk, modifiers = 0) => {
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers })
    }
    const open = async () => {
      await press('f', 'KeyF', 70, process.platform === 'darwin' ? 4 : 2)
      await waitFor(() => evaluate(send, `return !!document.activeElement?.closest('.search-bar')`), Boolean, 'the search bar')
    }
    const close = async () => {
      await press('Escape', 'Escape', 27)
      await waitFor(() => evaluate(send, `return !document.querySelector('.search-bar')`), Boolean, 'the bar to close')
    }
    /** Replace what is in the field */
    const type = async (text) => {
      await evaluate(send, `document.activeElement.select()`)
      await send('Input.insertText', { text })
      await sleep(900)
      return shown(send)
    }
    /** Put a page's line at the top of the window, as a reader who scrolled there */
    const readAt = async (page, line) => {
      for (let i = 0; i < 2; i++) {
        await evaluate(
          send,
          `const el = ${VIEWER};
           const p = el.querySelector('.pdf-page[data-page="${page}"]');
           const inner = el.querySelector('.pdf-page');
           const n = Number(inner.dataset.page);
           const h = inner.getBoundingClientRect().height;
           const top = p ? p.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
                         : inner.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop + (${page} - n) * h;
           el.scrollTop = top + ((842 - 780 - 14 + ${line} * 24) / 842) * h;
           el.dispatchEvent(new Event('scroll'));`
        )
        await waitFor(() => evaluate(send, `return ${VIEWER}?.querySelectorAll('.pdf-page[data-page="${page}"] .textLayer > span').length ?? 0`), (n) => n > 0, `page ${page}`, 40_000)
        await sleep(300)
      }
      return evaluate(send, `return ${VIEWER}.scrollTop`)
    }
    return { app, send, press, open, close, type, readAt }
  } catch (err) {
    await app.cleanup()
    throw err
  }
}
const isAt = (s, page, line) => s.line?.startsWith(`Page ${page} line ${line} `)

async function run() {
  const dir = mkdtempSync(join(tmpdir(), 'pdfx-search-place-'))
  const DOC = join(dir, 'book.pdf')
  await makeFixture(DOC)
  const { app, send, press, open, close, type, readAt } = await start(DOC)
  try {

    console.log('\n1. no match in the window')
    await readAt(10, 5)
    await open()
    let s = await type('sal')
    check('the search goes to the nearest match, not to the first page', isAt(s, 12, 1), JSON.stringify(s))
    s = await type('salam')
    check('a longer word is still measured from where the search began', isAt(s, 14, 4), JSON.stringify(s))
    s = await type('salmon')
    check('…and so is another one', isAt(s, 12, 1), JSON.stringify(s))
    check('the count is the whole document', /3\D+5/.test(s.status), s.status)
    await press('Enter', 'Enter', 13, 8)
    await sleep(900)
    s = await shown(send)
    check('Shift+Enter is the match above', isAt(s, 4, 3), JSON.stringify(s))
    s = await type('salmon ')
    check('a changed query stays on the match stepped to', isAt(s, 4, 3), JSON.stringify(s))
    await close()

    console.log('\n2. the edges')
    await readAt(10, 5)
    await open()
    s = await type('trout')
    check('the nearest may lie just above the window', isAt(s, 9, 25), JSON.stringify(s))
    await close()
    await readAt(10, 5)
    await open()
    s = await type('herring')
    check('…or pages up', isAt(s, 6, 3), JSON.stringify(s))
    await close()

    console.log('\n3. a match in the window')
    const before = await readAt(10, 5)
    await open()
    s = await type('cod')
    check('is taken', isAt(s, 10, 16), JSON.stringify(s))
    check('…and the page does not move', Math.abs(s.top - before) < 1, `${before} → ${s.top}`)
    await press('Enter', 'Enter', 13)
    await sleep(700)
    s = await shown(send)
    check('Enter goes on to the next', isAt(s, 10, 27), JSON.stringify(s))
    await close()
    await open()
    s = await type('cod')
    check('opened again where it closed, the search is still there', isAt(s, 10, 27), JSON.stringify(s))
    await close()

    console.log('\n4. a marked word')
    await readAt(10, 5)
    await evaluate(
      send,
      `const span = [...${VIEWER}.querySelectorAll('.pdf-page[data-page="10"] .textLayer > span')].find((e) => e.textContent.startsWith('Page 10 line 27 '));
       const at = span.textContent.indexOf('cod');
       const r = document.createRange();
       r.setStart(span.firstChild, at); r.setEnd(span.firstChild, at + 3);
       const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);`
    )
    await open()
    await sleep(900)
    s = await shown(send)
    check('Ctrl+F on it starts on that word, not a nearer one', isAt(s, 10, 27), JSON.stringify(s))
  } finally {
    await app.cleanup()
  }

  console.log('\n5. a scan still being read')
  const SCAN = join(dir, 'scan.pdf')
  await makeScan(SCAN)
  const scan = await start(SCAN)
  try {
    const { send, press, open, type, readAt } = scan
    await readAt(15, 0)
    await open()
    await type('needle')
    let s = await waitFor(() => shown(send), (x) => x.page !== null, 'the match in the window', 40_000)
    check('the match in the window shows while the rest is read', s.page === 15, JSON.stringify(s))
    await press('Enter', 'Enter', 13, 8)
    const seen = new Set()
    let first = null
    s = await waitFor(async () => {
      const now = await shown(send)
      first ??= now
      if (now.page) seen.add(now.page)
      return now
    }, (x) => x.page === 9 || x.page === 28 || x.page === 2, 'the step back', 60_000)
    check('«previous» pressed at once has to wait (or the test shows nothing)', first.page === 15, JSON.stringify(first))
    check('…and goes to the one above, never round to the back', s.page === 9 && !seen.has(28), [...seen].join(' '))
    await press('Enter', 'Enter', 13, 8)
    await press('Enter', 'Enter', 13, 8)
    s = await waitFor(() => shown(send), (x) => x.page === 28, 'two steps more', 90_000)
    check('two more, pressed together: past page 2 and round to the last, once all is read', s.page === 28 && /4\D+4/.test(s.status), JSON.stringify(s))
  } finally {
    await scan.app.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
}

run()
  .then(() => {
    console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`)
    process.exit(failures === 0 ? 0 : 1)
  })
  .catch((err) => {
    console.error('\ntest-search-place failed:', err)
    process.exit(1)
  })
