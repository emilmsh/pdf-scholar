// Folders and search in the library, in the real desktop app.
//
//   npm run test:folders-desktop        (needs `npm run build` first)
//
// The rules have a pure-Node test (test:library-folders); this is what only
// exists with a window. A folder is made by TYPING its name with real key
// events into «Ny mappe»; a document goes into it through its own folder
// button, which a real pointer must reach (`elementFromPoint` — a button drawn
// but covered passes a dispatched click); the chip counts it and, chosen,
// shows that document alone; a document filed long ago that has fallen past
// the twenty-entry cap is in its folder and in the search, not in «Nylige»;
// the search filters by name and path and Esc empties it; the cross in a
// folder takes a document out of the FOLDER, not the library; a deleted
// folder comes back with its documents on «Angre»; and what the window did is
// what the state file holds.
//
// SHOT_DIR=<folder> also saves screenshots of the library with folders.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, openSocket, waitForPageTargets, launchApp, evaluate, sleep } from './lib/cdp.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const PORT = 9373

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  (' + detail + ')' : ''}`)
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
  throw new Error(`timed out waiting for ${what}: ${JSON.stringify(last)}`)
}

async function run() {
  const dir = mkdtempSync(join(tmpdir(), 'pdfx-folders-'))
  const now = Date.now()
  const day = 24 * 3600 * 1000
  // 22 documents: the two oldest are past the twenty-entry cap, and one of
  // them is already filed in «Statistikk» — kept by its folder alone
  const recents = Array.from({ length: 22 }, (_, i) => ({
    path: join(dir, i < 3 ? `Kurs/Matte/Lineær algebra ${i}.pdf` : `Artikler/paper-${i}.pdf`),
    name: i < 3 ? `Lineær algebra ${i}.pdf` : `paper-${i}.pdf`,
    lastOpened: now - i * day
  }))
  recents[21] = { ...recents[21], name: 'gammel-regresjon.pdf', path: join(dir, 'gammel-regresjon.pdf'), folders: ['stat'] }
  let profile = ''
  const app = launchApp({
    root: ROOT,
    mainJs: join(ROOT, 'out', 'main', 'index.js'),
    args: [],
    port: PORT,
    prepareProfile: (p) => {
      profile = p
      writeFileSync(
        join(p, 'pdfx-state.json'),
        JSON.stringify({
          recents,
          libraryFolders: [{ id: 'stat', name: 'Statistikk', createdAt: now - 30 * day }],
          settings: { recentsView: 'list', language: 'nb', restoreSession: false }
        })
      )
    }
  })
  const state = () => JSON.parse(readFileSync(join(profile, 'pdfx-state.json'), 'utf-8'))
  try {
    const [target] = await waitForPageTargets(PORT, 1)
    const send = cdp(await openSocket(target.webSocketDebuggerUrl))
    await send('Runtime.enable')
    const shot = async (name) => {
      if (!process.env.SHOT_DIR) return
      const s = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(process.env.SHOT_DIR, name), Buffer.from(s.data, 'base64'))
    }
    const rows = () =>
      evaluate(send, `return [...document.querySelectorAll('.recent-row .recent-name')].map((n) => n.textContent)`)
    const chips = () =>
      evaluate(
        send,
        `return [...document.querySelectorAll('.library-folders .folder-chip')].map((c) => ({
           text: c.textContent, active: c.classList.contains('is-active') }))`
      )
    const type = async (text) => {
      for (const ch of text) await send('Input.dispatchKeyEvent', { type: 'char', text: ch })
    }
    const key = (k, code) =>
      send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: k === 'Enter' ? 13 : 27 }).then(
        () => send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: k === 'Enter' ? 13 : 27 })
      )
    const realClick = async (selectorExpr, label) => {
      // The pointer goes there first: an entry's actions show on hover, as
      // they do for a reader's mouse
      const near = await evaluate(
        send,
        `const el = ${selectorExpr};
         if (!el) return null;
         el.scrollIntoView({ block: 'center' });
         const r = el.getBoundingClientRect();
         return { x: r.left + r.width / 2, y: r.top + r.height / 2 };`
      )
      if (near) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: near.x, y: near.y })
        await sleep(60)
      }
      const at = await evaluate(
        send,
        `const el = ${selectorExpr};
         if (!el) return null;
         el.scrollIntoView({ block: 'center' });
         const r = el.getBoundingClientRect();
         const x = r.left + r.width / 2, y = r.top + r.height / 2;
         const hit = document.elementFromPoint(x, y);
         return { x, y, reachable: hit === el || el.contains(hit) };`
      )
      if (!at) throw new Error(`no element for ${label}`)
      check(`${label}: reachable by a real pointer`, at.reachable)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y })
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 })
    }
    const rowSel = (name) =>
      `[...document.querySelectorAll('.recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === ${JSON.stringify(name)})`

    // ---------- 1. «Nylige» is the list it always was ----------
    console.log('\n1. the library with one stored folder')
    const first = await waitFor(rows, (r) => r.length > 0, 'the list')
    check('«Nylige» shows the twenty newest, as before folders', first.length === 20, `${first.length}`)
    check('…not the old document kept only by its folder', !first.includes('gammel-regresjon.pdf'))
    const c1 = await chips()
    check('the chip row: Nylige, the folder with its count, «Ny mappe»',
      c1.length === 3 && c1[0].text === 'Nylige' && c1[0].active && /Statistikk\s*1/.test(c1[1].text) && /Ny mappe/.test(c1[2].text), JSON.stringify(c1))

    // ---------- 2. A folder made by typing ----------
    console.log('\n2. making a folder')
    await realClick(`document.querySelector('.folder-chip-new')`, '«Ny mappe»')
    const focused = await evaluate(send, `return document.activeElement?.closest('.library-folders') !== null && document.activeElement?.tagName`)
    check('the name field has the keyboard at once', focused === 'INPUT', String(focused))
    await type('statistikk')
    const taken = await evaluate(send, `return !!document.querySelector('.folder-name-field input.is-taken')`)
    check('a name another folder has (case-folded) is marked as taken', taken)
    await key('Enter', 'Enter')
    check('…and Enter does not make it', (await chips()).filter((c) => /statistikk/i.test(c.text)).length === 1)
    await evaluate(send, `const i = document.querySelector('.folder-name-field input'); i.select()`)
    await type('Matte')
    await key('Enter', 'Enter')
    const c2 = await waitFor(chips, (c) => c.some((x) => /Matte/.test(x.text)), 'the new chip')
    check('Enter makes the folder, sorted among the others', c2.map((c) => c.text.replace(/\d+$/, '').trim()).join('|') === 'Nylige|Matte|Statistikk|Ny mappe', JSON.stringify(c2))
    check('…and the state file holds it', state().libraryFolders.some((f) => f.name === 'Matte'))
    const matteId = state().libraryFolders.find((f) => f.name === 'Matte').id

    // ---------- 3. Filing through the entry's own button ----------
    console.log('\n3. filing a document')
    await evaluate(send, `${rowSel('Lineær algebra 0.pdf')}.querySelector('.recent-row').focus()`)
    await realClick(`${rowSel('Lineær algebra 0.pdf')}.querySelector('.recent-action[aria-label="Legg i mappe"]')`, 'the folder button')
    const menu = await waitFor(
      () => evaluate(send, `return [...document.querySelectorAll('.folder-menu .folder-menu-item')].map((b) => b.textContent)`),
      (m) => m.length > 0,
      'the folder menu'
    )
    check('the menu lists every folder and «Ny mappe …»', menu.join('|') === 'Matte|Statistikk|Ny mappe …', menu.join('|'))
    await realClick(`[...document.querySelectorAll('.folder-menu .folder-menu-item')].find((b) => b.textContent.includes('Matte'))`, 'the «Matte» item')
    const ticked = await waitFor(
      () => evaluate(send, `return document.querySelector('.folder-menu .folder-menu-item.is-on')?.textContent ?? null`),
      (t) => t !== null,
      'the tick'
    )
    check('the item is ticked and the menu stays for the next', /Matte/.test(ticked))
    await realClick(`[...document.querySelectorAll('.folder-menu .folder-menu-item')].find((b) => b.textContent.includes('Statistikk'))`, 'the «Statistikk» item')
    await sleep(200)
    await key('Escape', 'Escape')
    await waitFor(() => evaluate(send, `return !document.querySelector('.folder-menu')`), (v) => v, 'Esc to close the menu')
    check('Esc closes the menu', true)
    const entry = state().recents.find((r) => r.name === 'Lineær algebra 0.pdf')
    check('the document is in both folders on disk', JSON.stringify(entry.folders?.slice().sort()) === JSON.stringify([matteId, 'stat'].sort()), JSON.stringify(entry.folders))
    // A second, by the menu's «Ny mappe …»: a folder with the document in it
    await realClick(`${rowSel('paper-5.pdf')}.querySelector('.recent-action[aria-label="Legg i mappe"]')`, 'another folder button')
    await realClick(`[...document.querySelectorAll('.folder-menu .folder-menu-item')].find((b) => b.textContent.includes('Ny mappe'))`, '«Ny mappe …» in the menu')
    const field = await evaluate(send, `return document.activeElement?.closest('.folder-menu') ? 'menu' : String(document.activeElement?.className)`)
    check('the menu’s name field has the keyboard', field === 'menu', field)
    await type('Fysikk')
    await key('Enter', 'Enter')
    await waitFor(() => Promise.resolve(state().libraryFolders.some((f) => f.name === 'Fysikk')), (v) => v, 'the folder from the menu')
    const fysikkId = state().libraryFolders.find((f) => f.name === 'Fysikk').id
    check('«Ny mappe …» makes the folder with the document in it', state().recents.find((r) => r.name === 'paper-5.pdf').folders?.includes(fysikkId))
    await key('Escape', 'Escape')

    // ---------- 4. A folder chosen ----------
    console.log('\n4. a folder chosen')
    await realClick(`[...document.querySelectorAll('.folder-chip')].find((c) => c.textContent.startsWith('Statistikk'))`, 'the «Statistikk» chip')
    const inStat = await waitFor(rows, (r) => r.length === 2, 'the folder’s documents')
    check('the folder shows its documents, the old one kept by it included', inStat.includes('gammel-regresjon.pdf') && inStat.includes('Lineær algebra 0.pdf'), inStat.join(', '))
    check('the chip counts them', (await chips()).some((c) => c.active && /Statistikk\s*2/.test(c.text)))
    check('the choice is remembered for the next visit', (await evaluate(send, `return localStorage.getItem('pdfx-library-folder')`)) === 'stat')
    await shot('library-folder.png')
    const crossLabel = await evaluate(send, `return ${rowSel('Lineær algebra 0.pdf')}.querySelector('.recent-action:last-child').getAttribute('aria-label')`)
    check('in a folder the cross says it takes the document out of the folder', crossLabel === 'Ta ut av «Statistikk»', crossLabel)
    await realClick(`${rowSel('Lineær algebra 0.pdf')}.querySelector('.recent-action:last-child')`, 'the cross in a folder')
    await waitFor(rows, (r) => r.length === 1, 'the document to leave the folder')
    const still = state().recents.find((r) => r.name === 'Lineær algebra 0.pdf')
    check('…which leaves the folder and stays in the library (and in Matte)', !!still && still.folders?.join() === matteId && !still.folders.includes('stat'))

    // ---------- 5. Search ----------
    console.log('\n5. search')
    await realClick(`document.querySelector('.folder-chip')`, 'the «Nylige» chip')
    await waitFor(rows, (r) => r.length === 20, 'Nylige again')
    await realClick(`document.querySelector('.recents-search input')`, 'the search field')
    await type('regresjon')
    const found = await waitFor(rows, (r) => r.length === 1, 'the search')
    check('a search in «Nylige» covers the whole library, a document past the cap included', found[0] === 'gammel-regresjon.pdf', found.join(', '))
    await evaluate(send, `const i = document.querySelector('.recents-search input'); i.select()`)
    await type('kurs matte')
    const byPath = await waitFor(rows, (r) => r.length === 3, 'a search by folder words in the path')
    check('words from the path find the documents there', byPath.every((n) => n.startsWith('Lineær algebra')), byPath.join(', '))
    await evaluate(send, `const i = document.querySelector('.recents-search input'); i.select()`)
    await type('ingenting-slikt')
    const none = await waitFor(() => evaluate(send, `return document.querySelector('.recents-empty')?.textContent ?? null`), (t) => t !== null, 'the empty search')
    check('no match says so, with what was typed', none === 'Ingen dokumenter passer «ingenting-slikt»', none)
    await key('Escape', 'Escape')
    const cleared = await waitFor(rows, (r) => r.length === 20, 'Esc to clear the search')
    check('Esc empties the search', cleared.length === 20 && (await evaluate(send, `return document.querySelector('.recents-search input').value`)) === '')
    await shot('library-folders.png')

    // ---------- 6. Rename, delete and undo ----------
    console.log('\n6. rename, delete, undo')
    await realClick(`[...document.querySelectorAll('.folder-chip')].find((c) => c.textContent.startsWith('Fysikk'))`, 'the «Fysikk» chip')
    await realClick(`document.querySelector('.folder-chip-more')`, 'the chosen folder’s options')
    await realClick(`[...document.querySelectorAll('.folder-menu .menu-item')].find((b) => b.textContent === 'Gi nytt navn')`, '«Gi nytt navn»')
    await evaluate(send, `document.querySelector('.folder-name-field input').select()`)
    await type('Fysikk 101')
    await key('Enter', 'Enter')
    await waitFor(() => Promise.resolve(state().libraryFolders.find((f) => f.id === fysikkId)?.name), (n) => n === 'Fysikk 101', 'the rename')
    check('a folder is renamed and keeps its documents', state().recents.find((r) => r.name === 'paper-5.pdf').folders?.includes(fysikkId))
    await realClick(`document.querySelector('.folder-chip-more')`, 'the options again')
    await realClick(`[...document.querySelectorAll('.folder-menu .menu-item')].find((b) => b.textContent === 'Slett mappen')`, '«Slett mappen»')
    await waitFor(() => Promise.resolve(!state().libraryFolders.some((f) => f.id === fysikkId)), (v) => v, 'the deletion')
    check('a deleted folder leaves the state file, its document stays', !!state().recents.find((r) => r.name === 'paper-5.pdf') && !state().recents.some((r) => r.folders?.includes(fysikkId)))
    check('the view goes back to «Nylige»', (await chips())[0].active)
    const toast = await evaluate(send, `return document.querySelector('.recents-undo')?.textContent ?? null`)
    check('a toast says the documents are still there and offers «Angre»', /Fysikk 101/.test(toast ?? '') && /fortsatt/.test(toast ?? '') && /Angre/.test(toast ?? ''), toast)
    await realClick(`document.querySelector('.recents-undo .toast-action')`, '«Angre»')
    await waitFor(() => Promise.resolve(state().libraryFolders.some((f) => f.id === fysikkId)), (v) => v, 'the undo')
    check('«Angre» brings the folder back with its document', state().recents.find((r) => r.name === 'paper-5.pdf').folders?.includes(fysikkId))

    // ---------- 7. Many folders, the lowest row, and the grid ----------
    console.log('\n7. a long menu from the lowest row, and the grid')
    for (let i = 1; i <= 8; i++) {
      await evaluate(send, `return window.api.libraryFolderOp({ kind: 'create', id: 'extra${i}', name: 'Emne ${i} med et langt navn' })`)
    }
    await evaluate(send, `localStorage.removeItem('pdfx-library-folder'); location.reload()`)
    await waitFor(rows, (r) => r.length === 20, 'the list after a reload')
    // The folders arrive a moment after the recents
    const drawn = await waitFor(chips, (c) => c.length === 13, 'the folder chips after a reload').catch(() => null)
    check('folders made elsewhere show after the library is drawn again', drawn?.length === 13, String(drawn?.length))
    // ONE row that scrolls sideways, never a second line (Emil, 2026-12-11)
    const rowGeo = () =>
      evaluate(
        send,
        `const row = document.querySelector('.folder-row');
         const tops = new Set([...row.querySelectorAll('.folder-chip')].map((c) => Math.round(c.getBoundingClientRect().top)));
         const nw = document.querySelector('.folder-chip-new').getBoundingClientRect();
         const hit = document.elementFromPoint(nw.left + nw.width / 2, nw.top + nw.height / 2);
         return { lines: tops.size, overflow: row.scrollWidth > row.clientWidth + 1, left: row.scrollLeft,
                  room: row.scrollWidth - row.clientWidth, fade: row.className,
                  newReached: !!hit?.closest('.folder-chip-new'), newRight: nw.right, newOneLine: nw.height < 34, width: innerWidth }`
      )
    const g0 = await rowGeo()
    check('thirteen folders stay on one line', g0.lines === 1, JSON.stringify(g0))
    check('…which overflows and fades at its end only', g0.overflow && /fade-end/.test(g0.fade) && !/fade-start/.test(g0.fade), g0.fade)
    check('«Ny mappe» stays in reach at the row\'s end, on one line', g0.newReached && g0.newOneLine && g0.newRight <= g0.width, JSON.stringify(g0))
    const rowMid = await evaluate(send, `const r = document.querySelector('.folder-row').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }`)
    for (let i = 0; i < 6; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: rowMid.x, y: rowMid.y, deltaX: 0, deltaY: 120 })
      await sleep(60)
    }
    const g1 = await waitFor(rowGeo, (g) => g.left > 0, 'the wheel to scroll the row')
    check('a mouse wheel over the row scrolls it sideways', g1.left > 0, JSON.stringify(g1))
    check('…and both edges fade, or the start alone at the end', /fade-start/.test(g1.fade), g1.fade)
    // The chip half under the end fade, chosen by a real press on its
    // visible part: it is scrolled clear of the fade with its options button
    const last = await evaluate(
      send,
      `const row = document.querySelector('.folder-row').getBoundingClientRect();
       const edge = row.right - 28;
       const c = [...document.querySelectorAll('.folder-row .folder-chip')].find((x) => x.getBoundingClientRect().right > edge);
       const r = c.getBoundingClientRect(); return { x: Math.min(r.left + 12, row.right - 6), y: r.top + r.height / 2 }`
    )
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: last.x, y: last.y })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: last.x, y: last.y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: last.x, y: last.y, button: 'left', clickCount: 1 })
    await sleep(400)
    const g2 = await evaluate(
      send,
      `const row = document.querySelector('.folder-row').getBoundingClientRect();
       const w = document.querySelector('.folder-row .folder-chip-wrap.is-active');
       if (!w) return null;
       const r = w.getBoundingClientRect();
       const more = w.querySelector('.folder-chip-more').getBoundingClientRect();
       const hit = document.elementFromPoint(more.left + more.width / 2, more.top + more.height / 2);
       return { inside: r.left >= row.left + 20 && r.right <= row.right - 20, moreReached: !!hit?.closest('.folder-chip-more') }`
    )
    check('the chosen last folder is in view, clear of the fades', g2?.inside, JSON.stringify(g2))
    check('…with its options button reachable', g2?.moreReached, JSON.stringify(g2))
    await shot('library-folders-row.png')
    // «Alle mapper»: every folder in one list, searchable (Emil, 2026-12-12)
    const allAt = await evaluate(
      send,
      `const b = document.querySelector('.folder-all'); if (!b) return null;
       const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
       return { x, y, reached: !!document.elementFromPoint(x, y)?.closest('.folder-all') }`
    )
    check('the row offers «Alle mapper», reachable by a real pointer', allAt?.reached, JSON.stringify(allAt))
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: allAt.x, y: allAt.y })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: allAt.x, y: allAt.y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: allAt.x, y: allAt.y, button: 'left', clickCount: 1 })
    const list = await waitFor(
      () =>
        evaluate(
          send,
          `const m = document.querySelector('.folder-all-menu'); if (!m) return null;
           const r = m.getBoundingClientRect();
           return { names: [...m.querySelectorAll('.folder-all-name')].map((n) => n.textContent),
                    focused: document.activeElement?.classList.contains('tab-all-search'),
                    inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }`
        ),
      (v) => v !== null,
      'the folder list'
    )
    check('it lists «Nylige» and every folder', list.names.length === 12 && list.names[0] === 'Nylige', JSON.stringify(list.names))
    check('…inside the window, with the caret in its search field', list.inside && list.focused, JSON.stringify(list))
    await shot('library-folders-all.png')
    await type('emne 2')
    const filtered = await evaluate(send, `return [...document.querySelectorAll('.folder-all-menu .folder-all-name')].map((n) => n.textContent)`)
    check('typing narrows the list to the folders that match', filtered.length === 1 && /^Emne 2 /.test(filtered[0]), JSON.stringify(filtered))
    await key('Enter', 'Enter')
    const chosen = await waitFor(
      () =>
        evaluate(
          send,
          `const w = document.querySelector('.folder-row .folder-chip-wrap.is-active'); if (!w) return null;
           const row = document.querySelector('.folder-row').getBoundingClientRect(), r = w.getBoundingClientRect();
           return { name: w.textContent, open: !!document.querySelector('.folder-all-menu'),
                    inside: r.left >= row.left + 20 && r.right <= row.right - 20 }`
        ),
      (v) => v !== null && /Emne 2 /.test(v.name) && v.inside,
      'Enter to choose the folder'
    )
    check('Enter chooses it, closes the list and scrolls its chip into view', !chosen.open && chosen.inside, JSON.stringify(chosen))
    await evaluate(send, `localStorage.removeItem('pdfx-library-folder'); location.reload()`)
    await waitFor(rows, (r) => r.length === 20, 'the list after a reload')
    // The lowest row whose folder button is wholly inside the box
    const lowest = await evaluate(
      send,
      `const box = document.querySelector('.recents-box').getBoundingClientRect();
       const items = [...document.querySelectorAll('.recent-item')].filter((li) => li.getBoundingClientRect().bottom <= box.bottom);
       return items[items.length - 1].querySelector('.recent-name').textContent`
    )
    const lowRow = rowSel(lowest)
    const rowAt = await evaluate(send, `const r = ${lowRow}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rowAt.x, y: rowAt.y })
    await sleep(80)
    const btn = await evaluate(send, `const r = ${lowRow}.querySelector('.recent-action[aria-label="Legg i mappe"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }`)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: btn.x, y: btn.y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: btn.x, y: btn.y, button: 'left', clickCount: 1 })
    const placed = await waitFor(
      () => evaluate(send, `const m = document.querySelector('.folder-menu'); if (!m || m.style.visibility === 'hidden') return null;
        const r = m.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight, items: m.querySelectorAll('.folder-menu-item').length }`),
      (m) => m !== null,
      'the menu from the lowest row'
    )
    check('the lowest row’s menu lies wholly inside the window', placed.top >= 0 && placed.bottom <= placed.h, JSON.stringify(placed))
    check('…with every folder in it and «Ny mappe …»', placed.items === 12, String(placed.items))
    await key('Escape', 'Escape')

    await realClick(`document.querySelector('.recents-view button[aria-label="Vis forsidene"]')`, 'the first-pages view')
    await waitFor(() => evaluate(send, `return !!document.querySelector('.recents-grid')`), (v) => v, 'the grid')
    await realClick(`document.querySelector('.recents-size button[aria-label="Mindre forsider"]')`, '«Mindre forsider»')
    const card = await evaluate(send, `const r = document.querySelector('.recents-grid .recent-card').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: card.x, y: card.y })
    await sleep(250)
    const fits = await evaluate(
      send,
      `const li = document.querySelector('.recents-grid .recent-item');
       const bs = [...li.querySelectorAll('.recent-action')].map((b) => b.getBoundingClientRect());
       const c = li.querySelector('.recent-cover').getBoundingClientRect();
       const left = Math.min(...bs.map((b) => b.left)), right = Math.max(...bs.map((b) => b.right));
       // A point on the cover's top strip beside the buttons still opens the document
       const strip = li.querySelector('.recent-actions').getBoundingClientRect();
       const beside = document.elementFromPoint(c.left + 4, strip.top + 4);
       return { inside: left >= c.left - 1 && right <= c.right + 1, left: Math.round(left), right: Math.round(right),
                cl: Math.round(c.left), cr: Math.round(c.right), beside: !!beside?.closest('.recent-card') }`
    )
    check('at the smallest size a card’s actions stay inside its cover', fits.inside, JSON.stringify(fits))
    check('…and a press beside them on the cover still reaches the card', fits.beside, JSON.stringify(fits))
    await shot('library-grid-small.png')
  } finally {
    await app.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
}

run()
  .then(() => {
    console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`)
    process.exit(failures === 0 ? 0 : 1)
  })
  .catch((err) => {
    console.error('\ntest-folders-desktop failed:', err)
    process.exit(1)
  })
