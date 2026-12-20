// Citations in a paper that links none of them (issue #215), in the real app.
// The rules are test-text-citations.mjs's; here is what only the app shows:
// that the link lies ON the words, a real pointer reaches it, the hover card
// shows the reference, a click and «Gå til» go to the list, Ctrl+click opens
// the other column, the file's own link is left as it was, text can still be
// selected through a link, and the links come back after a mark is made (every
// write swaps the pdf.js document under the pages).
// Needs `npm run build` first. Run: node scripts/test-citations-desktop.mjs
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, evaluate, launchApp, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'
import { authorYearPaper, landscapePaper, numberedPaper } from './lib/citation-pdf.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MAIN = join(ROOT, 'out', 'main', 'index.js')
const PORT = 9379
let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && detail ? '  (' + detail + ')' : ''}`)
  if (!cond) failures++
}
async function waitFor(fn, ready, what, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = await fn()
    if (ready(last)) return last
    await sleep(150)
  }
  console.log(`  timed out waiting for ${what}: ${JSON.stringify(last)}`)
  return last
}

// In the page: every in-document link of page 1 with the words under it
const LINKS = `
  const linksOf = (n) => {
    const page = document.querySelector('.pdf-page[data-page="' + n + '"]')
    if (!page) return []
    const spans = [...page.querySelectorAll('.textLayer > span')]
    return [...page.querySelectorAll('a.pdf-link.internal')].map((a) => {
      const r = a.getBoundingClientRect()
      let text = ''
      for (const s of spans) {
        const node = s.firstChild
        if (!node) continue
        for (let i = 0; i < node.length; i++) {
          const g = document.createRange(); g.setStart(node, i); g.setEnd(node, i + 1)
          const q = g.getBoundingClientRect()
          const x = (q.left + q.right) / 2, y = (q.top + q.bottom) / 2
          if (x > r.left && x < r.right && y > r.top && y < r.bottom) text += node.data[i]
        }
      }
      const x = r.left + r.width / 2, y = r.top + r.height / 2
      return { text, x, y, w: r.width, reached: document.elementFromPoint(x, y) === a }
    })
  }
`

async function withApp(file, body) {
  const app = launchApp({ root: ROOT, mainJs: MAIN, args: [file], port: PORT, prepareProfile: (p) => writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ settings: { language: 'nb' } })) })
  try {
    const [target] = await waitForPageTargets(PORT, 1)
    const send = cdp(await openSocket(target.webSocketDebuggerUrl))
    await send('Runtime.enable')
    const page = (js) => evaluate(send, js, LINKS)
    const mouse = (type, at, extra = {}) => send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, ...extra })
    const click = async (at, modifiers = 0) => {
      await mouse('mouseMoved', at)
      await mouse('mousePressed', at, { button: 'left', clickCount: 1, modifiers })
      await mouse('mouseReleased', at, { button: 'left', clickCount: 1, modifiers })
    }
    await body({ send, page, mouse, click })
  } finally {
    await app.cleanup()
  }
}
const pageNo = `(() => { const f = [...document.querySelectorAll('input')].find((i) => i.closest('.toolbar, header') && /^\\d+$/.test(i.value)); return f ? Number(f.value) : null })()`
const CARD = `const c = document.querySelector('.link-preview.is-card'); return c ? { rows: [...c.querySelectorAll('.lp-ref-text')].map((p) => p.textContent), foot: c.querySelector('.link-preview-foot').textContent } : null`
const CARD_GOTO = `const b = [...document.querySelectorAll('.link-preview.is-card .lp-ref')].at(ROW)?.querySelectorAll('.lp-ref-act'); const r = b && [...b].at(-1).getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null`

// The first hover in a window comes while the page is still settling (the links are drawn once the list is
// read, and a layer redrawn under a pointer that lies still gets no new mouseenter): move as a hand does,
// onto the link and a pixel on, until the card is there. One move alone failed about every other run.
async function hoverCard(page, mouse, at) {
  let card = null
  for (let i = 0; i < 5 && !card; i++) {
    await mouse('mouseMoved', { x: at.x - 60, y: at.y + 80 })
    await mouse('mouseMoved', at)
    await mouse('mouseMoved', { x: at.x + 1, y: at.y })
    card = await waitFor(() => page(CARD), Boolean, 'the card', 3000)
  }
  return card
}

async function run() {
  if (!existsSync(MAIN)) throw new Error('out/main/index.js missing — run npm run build first')
  const dir = mkdtempSync(join(tmpdir(), 'pdfx-cite-'))
  const ay = join(dir, 'author-year.pdf')
  const num = join(dir, 'numbered.pdf')
  writeFileSync(ay, authorYearPaper())
  writeFileSync(num, numberedPaper())
  const of = (links, t) => links.find((l) => l.text.startsWith(t))

  await withApp(ay, async ({ page, mouse, click }) => {
    const WANT = ['Baker et al. (2002', 'Berry, Levinsohn and', 'Bresnahan (1991', 'Nevo (2001)', 'Pakes (1995', 'Stigler, 1961', 'Varian 1980']
    const links = await waitFor(() => page('return linksOf(1)'), (l) => l?.length >= 7, 'the links')
    check('each link lies on its citation\'s words, one per line of it; the tie and the unlisted name have none',
      JSON.stringify(links.map((l) => l.text.trim()).sort()) === JSON.stringify(WANT), JSON.stringify(links.map((l) => l.text)))
    check('a real pointer reaches every one', links.every((l) => l.reached))

    let card = await hoverCard(page, mouse, of(links, 'Pakes'))
    check('hovering the second half of a citation over two lines shows the whole reference', card?.rows.length === 1 && card.rows[0] === 'Berry, S., Levinsohn, J. and Pakes, A. (1995). Automobile prices in market equilibrium. Econometrica 63, 841–890.', JSON.stringify(card))
    const go = await page(CARD_GOTO.replace('ROW', '0'))
    await click(go)
    check('«Gå til» on the card goes to the list', (await waitFor(() => page(`return ${pageNo}`), (n) => n === 3, 'page 3')) === 3)
    check('… and the list itself carries no links', (await page('return linksOf(3)')).length === 0)
    await page(`const s = document.querySelector('.pdf-page').closest('.pages-inner').parentElement; s.scrollTop = 0; return 1`)
    const again = await waitFor(() => page('return linksOf(1)'), (l) => l?.length >= 7 && l.every((k) => k.reached), 'the links again')

    await click(of(again, 'Nevo'))
    check('the file\'s own link still goes where the file says (page 2)', (await waitFor(() => page(`return ${pageNo}`), (n) => n === 2, 'page 2')) === 2)
    await page(`const s = document.querySelector('.pdf-page').closest('.pages-inner').parentElement; s.scrollTop = 0; return 1`)
    const third = await waitFor(() => page('return linksOf(1)'), (l) => l?.length >= 7 && l.every((k) => k.reached), 'the links')

    // A drag that starts on a link selects text, and does not follow it
    const b = of(third, 'Bresnahan')
    await mouse('mouseMoved', { x: b.x - 20, y: b.y })
    await mouse('mousePressed', { x: b.x - 20, y: b.y }, { button: 'left', clickCount: 1 })
    for (const dx of [0, 30, 80, 120]) await mouse('mouseMoved', { x: b.x + dx, y: b.y }, { button: 'left', buttons: 1 })
    await mouse('mouseReleased', { x: b.x + 120, y: b.y }, { button: 'left', clickCount: 1 })
    await sleep(300)
    const sel = await page(`return { text: String(getSelection()), page: ${pageNo} }`)
    check('a drag from a link selects text and stays on the page', sel.text.length > 5 && sel.page === 1, JSON.stringify(sel))

    // Mark it: the write re-reads the document, and the links must be there
    await page(`const first = document.querySelector('.pdf-page[data-page="1"] .link-host a.internal'); first.dataset.old = '1'; return 1`)
    await waitFor(() => page(`const b = document.querySelector('.selection-menu .menu-color-group .color-dot, .selection-menu .menu-color-group .color-bar'); if (b) b.click(); return !!b`), Boolean, 'the selection menu')
    const marks = await waitFor(() => page(`return document.querySelectorAll('.annot-highlights > *').length`), (n) => n > 0, 'the mark')
    check('a mark is made over a citation', marks > 0)
    await sleep(2500)
    const after = await waitFor(() => page('return linksOf(1)'), (l) => l?.length === 7, 'the links after the write')
    check('after the write every link is back, once', after?.length === 7, JSON.stringify(after?.map((l) => l.text)))

    await page(`getSelection().removeAllRanges(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1`)
    await sleep(300)
    const s = of(await page('return linksOf(1)'), 'Stigler')
    await click(s, 2)
    const cols = await waitFor(() => page(`return document.querySelectorAll('.pages-inner').length`), (n) => n === 2, 'two columns')
    check('Ctrl+click opens the reference in the other column', cols === 2)
    const there = await waitFor(() => page(`return [...document.querySelectorAll('.pdf-page[data-page="3"]')].some((p) => { const r = p.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0 })`), Boolean, 'page 3 beside')
    check('… with the list in view and page 1 still there', there && (await page('return linksOf(1)')).length > 0)
  })

  await withApp(num, async ({ send, page, mouse }) => {
    const links = await waitFor(() => page('return linksOf(1)'), (l) => l?.length >= 3, 'the numbered links')
    check('numbered: «[3]», and each member of «[1, 4–5]» — not the interval, not «[17]»', JSON.stringify(links.map((l) => l.text.trim())) === JSON.stringify(['[3]', '1', '4–5']), JSON.stringify(links.map((l) => l.text)))
    const card = await hoverCard(page, mouse, links[2])
    check('numbered: the group\'s card has all three works and names the bracket', card?.rows.length === 3 && /\[1, 4–5\]/.test(card.foot), JSON.stringify(card))

    // A page turned on its side: the words run down the screen, the links with them
    await mouse('mouseMoved', { x: 5, y: 500 })
    const keys = { key: 'R', code: 'KeyR', windowsVirtualKeyCode: 82, modifiers: 8 }
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...keys })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...keys })
    const turned = await waitFor(() => page(`const p = document.querySelector('.pdf-page[data-page="1"]').getBoundingClientRect(); return { wide: p.width > p.height, links: linksOf(1).map((l) => l.text.trim()) }`), (v) => v?.wide && v.links.length === 3 && v.links.every(Boolean), 'the turned page')
    check('turned a quarter, every link lies on its words still', turned?.wide && JSON.stringify(turned.links) === JSON.stringify(['[3]', '1', '4–5']), JSON.stringify(turned))
  })
  // Landscape (/Rotate 90, text drawn turned), as it is and turned by the
  // reader: the links, and a mark over three lines of very different length
  const land = join(dir, 'landscape.pdf')
  writeFileSync(land, landscapePaper())
  await withApp(land, async ({ send, page }) => {
    const MARK = `
      const pageEl = document.querySelector('.pdf-page[data-page="1"]')
      const spans = [...pageEl.querySelectorAll('.textLayer > span')].filter((s) => s.textContent.trim())
      const before = document.querySelectorAll('.annot-highlights > *').length
      const range = document.createRange(); range.setStart(spans[0].firstChild, 0); range.setEnd(spans.at(-1).firstChild, spans.at(-1).firstChild.length)
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range)
      const q = spans[1].getBoundingClientRect()
      const wait = (ms) => new Promise((r) => setTimeout(r, ms))
      await wait(150)
      pageEl.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: q.right, clientY: q.bottom }))
      await wait(400)
      document.querySelector('.selection-menu .menu-color-group .color-dot, .selection-menu .menu-color-group .color-bar')?.click()
      await wait(700)
      sel.removeAllRanges()
      const box = (e) => e.getBoundingClientRect()
      const lines = spans.map(box)
      const marks = [...document.querySelectorAll('.annot-highlights > *')].slice(before).flatMap((m) => m.children.length ? [...m.children].map(box) : [box(m)])
      const area = (r) => r.width * r.height
      const shared = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
      return { covered: lines.map((l) => Math.round(100 * Math.max(0, ...marks.map((m) => shared(l, m))) / area(l))), excess: Math.round(100 * marks.reduce((n, m) => n + area(m), 0) / lines.reduce((n, l) => n + area(l), 0)) }`
    const WANT = JSON.stringify(['Hart (1995', 'Nevo (2001'])
    const found = (l) => JSON.stringify((l ?? []).map((k) => k.text.trim()).sort())
    const good = (m) => m && m.covered.length === 3 && m.covered.every((c) => c > 80) && m.excess < 140
    for (const way of ['landscape', 'landscape turned a quarter', 'landscape turned a half']) {
      const links = await waitFor(() => page('return linksOf(1)'), (l) => found(l) === WANT, 'the links, ' + way)
      check(`${way}: the links lie on their words`, found(links) === WANT, found(links))
      const m = await page(MARK)
      check(`${way}: a mark over three lines covers each line and no more`, good(m), JSON.stringify(m))
      // A search hit is painted from the same text layer
      const ctrlF = { key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70, modifiers: 2 }
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...ctrlF })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...ctrlF })
      await waitFor(() => page(`const i = document.querySelector('.search-bar textarea, .search-bar input'); i?.focus(); i?.select(); return !!i`), Boolean, 'the search bar')
      await send('Input.insertText', { text: 'nearly' })
      const hit = await waitFor(() => page(`
        const h = document.querySelector('.pdf-page[data-page="1"] .search-hit')?.getBoundingClientRect()
        const node = [...document.querySelectorAll('.pdf-page[data-page="1"] .textLayer > span')].find((x) => x.textContent.includes('nearly'))?.firstChild
        if (!h || !node) return null
        const g = document.createRange(); g.setStart(node, node.data.indexOf('nearly')); g.setEnd(node, node.data.indexOf('nearly') + 6)
        const w = g.getBoundingClientRect()
        return { off: Math.max(...['left', 'top', 'right', 'bottom'].map((k) => Math.abs(h[k] - w[k]))), ink: (() => {
          const c = document.querySelector('.pdf-page[data-page="1"] canvas'), b = c.getBoundingClientRect(), k = c.width / b.width
          const d = c.getContext('2d').getImageData((h.left - b.left) * k, (h.top - b.top) * k, h.width * k, h.height * k).data
          let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 100 && d[i] < 150) n++
          return n / (d.length / 4) })() }`), (v) => v && v.off < 3 && v.ink > 0.05, 'the search hit')
      check(`${way}: a search hit lies on its word, on the ink`, hit && hit.off < 3 && hit.ink > 0.05, JSON.stringify(hit))
      const esc = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...esc })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...esc })
      const keys = { key: 'R', code: 'KeyR', windowsVirtualKeyCode: 82, modifiers: 8 }
      await page('document.activeElement?.blur?.(); return 1')
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...keys })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...keys })
      await sleep(2000)
    }
  })
  rmSync(dir, { recursive: true, force: true })
}
run()
  .then(() => console.log(failures ? `\n${failures} failed` : '\nall passed'))
  .catch((e) => { console.error(e); failures++ })
  .finally(() => process.exit(failures ? 1 : 0))
