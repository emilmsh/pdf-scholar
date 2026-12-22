// End-to-end test for the UNPINNED toolbar's peek in the real app (issue #224).
//
//   npm run test:toolbar-peek        (needs `npm run build` first)
//
// Unpinned, the toolbar tucks itself away and peeks out when the pointer goes
// to the top of the window. It used to tuck the instant the pointer left it: a
// slip of a few pixels past its lower edge lost it, and the pointer could be
// back on a toolbar that kept on sliding away under it. Now
//   · leaving it arms a short wait, and coming back within the wait keeps it,
//   · the wait is for a pointer at REST (Emil, 2026-12-22; Edge's PDF viewer
//     does the same): every move starts it over, except the pixel or two of a
//     resting hand and a drag with the button down, which is work on the page,
//   · the top 20 px of the page bring it out at once, as in Edge, and the empty
//     part of the tab strip once the pointer has rested there — not while it
//     passes, not over the window's own buttons, not while the window is dragged,
//   · the tabs themselves ask for the same rest, and a press on one calls it
//     off: whoever goes there to switch tabs gets no toolbar on the way — and
//     the document they leave does not keep its toolbar out,
//   · it slides out from behind the tab strip: a tab stays under the pointer
//     all the way (its buttons used to pass over the tabs, and took the click),
//   · staying away tucks it — also when the pointer was never ON it: brought
//     out from the tab strip above and left without crossing it, the toolbar
//     used to stay out for good (nothing had entered it, so nothing left it),
//   · while it slides away, the strip it is leaving still calls it back — and
//     only while it slides: a pointer at that height over the page a moment
//     later is reading, and reveals nothing,
//   · it stays for a pointer resting anywhere between the top of the window
//     and its own lower edge — the empty part of the tab strip included, where
//     the page gets no mouse events at all (it is the window's title bar to the
//     system: WM_NCHITTEST answers HTCAPTION there, measured 2026-12-22),
//   · a pinned toolbar never tucks.
// Every move here is CDP's mouseMoved — the browser's own pointer path, which
// is what mouseenter, mouseleave and :hover answer to. It never reaches the
// system's pointer, though, so CDP alone cannot show the title bar: a CDP move
// up there arrives in the page, a real one does not. Section 6 therefore says
// the pointer left the page and stands in for the one system call main makes
// (screen.getCursorScreenPoint, over Node's inspector) — which also keeps the
// developer's own mouse out of every other section.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, copyFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, openSocket, waitForPageTargets, launchApp, electronBinary, evaluate, sleep } from './lib/cdp.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const PORT = 9383
const INSPECT = 9384
const SAMPLE = join(ROOT, 'src', 'renderer', 'public', 'sample.pdf')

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
    await sleep(50)
  }
  throw new Error(`timed out waiting for ${what}: ${JSON.stringify(last)}`)
}

const state = (send) =>
  evaluate(
    send,
    `const viewer = document.querySelector('.tab-view.active .viewer');
     const wrap = viewer?.querySelector('.toolbar-wrap');
     if (!viewer || !wrap) return null;
     const r = viewer.getBoundingClientRect();
     return { unpinned: viewer.classList.contains('toolbar-unpinned'), tucked: wrap.classList.contains('tucked'),
              top: r.top, height: wrap.offsetHeight, x: r.left + r.width / 2 };`
  )
const shown = async (send) => !(await state(send)).tucked
const move = (send, x, y, held = false) =>
  send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: Math.round(x),
    y: Math.round(y),
    ...(held ? { button: 'left', buttons: 1 } : {})
  })

/** Main's own console: lets the test say where the system's pointer is */
async function mainPointer() {
  const [node] = await waitFor(
    () => fetch(`http://127.0.0.1:${INSPECT}/json`).then((r) => r.json()).catch(() => []),
    (l) => l.length > 0,
    'the inspector of the main process'
  )
  const send = cdp(await openSocket(node.webSocketDebuggerUrl))
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, includeCommandLineAPI: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(`main: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
    return r.result?.value
  }
  await run(`globalThis.__at = null; globalThis.__asked = 0;
    { const { screen, BrowserWindow } = process.mainModule.require('electron');
      screen.getCursorScreenPoint = () => {
        globalThis.__asked++;
        const b = BrowserWindow.getAllWindows()[0].getContentBounds();
        return globalThis.__at ? { x: b.x + globalThis.__at.x, y: b.y + globalThis.__at.y } : { x: b.x - 500, y: b.y - 500 };
      }; } 0`)
  return {
    /** In the window's own pixels; null = outside the window */
    set: (at) => run(`globalThis.__at = ${JSON.stringify(at)}; 0`),
    asked: () => run('globalThis.__asked')
  }
}

async function key(send, keyName, code, keyCode) {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: keyName, code, windowsVirtualKeyCode: keyCode })
  if (keyName.length === 1) await send('Input.dispatchKeyEvent', { type: 'char', key: keyName, code, text: keyName })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: keyCode })
}

async function run() {
  if (!existsSync(SAMPLE)) throw new Error(`missing ${SAMPLE} — run npm run sample`)
  const dir = mkdtempSync(join(tmpdir(), 'pdfx-peek-'))
  const DOC = join(dir, 'peek.pdf')
  copyFileSync(SAMPLE, DOC)
  const OTHER = join(dir, 'other.pdf')
  copyFileSync(SAMPLE, OTHER)
  const app = launchApp({
    root: ROOT,
    mainJs: join(ROOT, 'out', 'main', 'index.js'),
    args: [DOC, `--inspect=${INSPECT}`],
    port: PORT,
    prepareProfile: (p) => writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ settings: { language: 'nb' } }))
  })
  try {
    const [target] = await waitForPageTargets(PORT, 1)
    const send = cdp(await openSocket(target.webSocketDebuggerUrl))
    await send('Runtime.enable')
    const pointer = await mainPointer()
    let s = await waitFor(() => state(send).catch(() => null), (x) => x && x.height > 0, 'the toolbar')
    await waitFor(
      () => evaluate(send, `return document.querySelectorAll('.tab-view.active .pdf-page').length`).catch(() => 0),
      (n) => n > 0,
      'the pages'
    )
    const x = s.x
    // Heights down the window: the top of the page, which reveals it,
    // the toolbar itself, a slip just past its lower edge, and the page
    const strip = s.top + 5
    const onBar = s.top + s.height / 2
    const slip = s.top + s.height + 8
    const page = s.top + s.height + 260
    if (s.height / 2 <= 16) throw new Error(`the toolbar is too low for this test: ${s.height} px`)

    // ---------- 1. Pinned ----------
    console.log('\n1. a pinned toolbar')
    check('is shown', !s.unpinned && !s.tucked)
    await move(send, x, onBar)
    await move(send, x, page)
    await sleep(700)
    check('stays when the pointer leaves it', await shown(send))

    // ---------- 2. Unpinned: tucked, and peeking ----------
    console.log('\n2. unpinned')
    await evaluate(send, `document.querySelector('.tab-view.active .pages').focus()`)
    await key(send, 'v', 'KeyV', 86)
    s = await waitFor(() => state(send), (v) => v.unpinned && v.tucked, 'the toolbar to tuck')
    check('V unpins it, and it tucks', s.unpinned && s.tucked)
    await move(send, x, page - 40)
    await move(send, x, strip)
    await waitFor(() => state(send), (v) => !v.tucked, 'the peek')
    check('the pointer at the top of the window brings it out', true)
    await move(send, x, onBar)
    await sleep(400)
    check('…and it stays while the pointer is on it', await shown(send))

    // ---------- 3. A slip past the edge ----------
    console.log('\n3. a slip past its lower edge')
    await move(send, x, slip)
    await sleep(150)
    check('does not lose it at once', await shown(send))
    await move(send, x, onBar)
    await sleep(700)
    check('…and coming back keeps it for good', await shown(send))
    // Again, twice in a row: every return calls the wait off
    await move(send, x, slip)
    await sleep(200)
    await move(send, x, onBar)
    await sleep(200)
    await move(send, x, slip)
    await sleep(200)
    check('a second slip is counted from its own start', await shown(send))
    await move(send, x, onBar)
    await sleep(500)
    check('…and forgiven like the first', await shown(send))

    // ---------- 4. Leaving for good ----------
    console.log('\n4. leaving it')
    await move(send, x, page)
    const left = Date.now()
    await sleep(120)
    check('the toolbar waits a beat', await shown(send))
    await waitFor(() => state(send), (v) => v.tucked, 'the toolbar to tuck', 3000)
    const took = Date.now() - left
    check('then tucks', took >= 450 && took < 1300, `after ${took} ms`)

    // A pointer still on the move is not a decision yet
    const bringOut = async () => {
      await move(send, x, strip)
      await waitFor(() => state(send), (v) => !v.tucked, 'the peek')
      await move(send, x, onBar)
      await sleep(300)
    }
    await bringOut()
    for (let i = 0; i < 10; i++) {
      await move(send, x + i * 12, page + (i % 2) * 20)
      await sleep(150)
    }
    check('a pointer that keeps moving over the page keeps it out', await shown(send), '1.5 s')
    const still = Date.now()
    await waitFor(() => state(send), (v) => v.tucked, 'the toolbar to tuck', 3000)
    check('…until it comes to rest', Date.now() - still >= 300, `${Date.now() - still} ms after the last move`)

    await bringOut()
    await move(send, x, page)
    for (let i = 0; i < 6; i++) {
      await sleep(150)
      await move(send, x + (i % 2), page)
    }
    check('a hand that only trembles is at rest', !(await shown(send)))

    await bringOut()
    await move(send, x, page)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x), y: Math.round(page), button: 'left', buttons: 1, clickCount: 1 })
    for (let i = 0; i < 7; i++) {
      await sleep(130)
      await move(send, x + i * 10, page + i * 4, true)
    }
    check('dragging over the text does not hold it out', !(await shown(send)))
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x + 60), y: Math.round(page + 24), button: 'left', clickCount: 1 })
    await evaluate(send, `getSelection().removeAllRanges(); return 0`)
    await sleep(100)
    await key(send, 'Escape', 'Escape', 27)

    // Brought out from the tab strip above it, and left in one move that never
    // touches the toolbar itself
    const tabStrip = Math.max(2, s.top - 12)
    await move(send, x, tabStrip)
    await waitFor(() => state(send), (v) => !v.tucked, 'the peek')
    await sleep(700)
    check('the pointer resting in the tab strip keeps it out', await shown(send))
    await move(send, x, page)
    await sleep(120)
    check('leaving from there waits the same beat', await shown(send))
    await waitFor(() => state(send), (v) => v.tucked, 'the toolbar to tuck', 3000)
    check('…and tucks it, though the pointer never crossed the toolbar', true)

    // ---------- 5. Called back while it slides ----------
    console.log('\n5. on its way out')
    await move(send, x, strip)
    await waitFor(() => state(send), (v) => !v.tucked, 'the peek')
    await move(send, x, onBar)
    await sleep(350)
    await move(send, x, slip)
    // The moment it starts to go, the pointer is back where the toolbar still
    // is on screen — below the 20 px strip that reveals a tucked one
    await evaluate(
      send,
      `const wrap = document.querySelector('.tab-view.active .toolbar-wrap');
       await new Promise((done) => {
         const tick = () => (wrap.classList.contains('tucked') ? done() : setTimeout(tick, 4));
         tick();
       });`
    )
    await move(send, x, onBar)
    await sleep(60)
    check('the strip it is sliding out of calls it back', await shown(send))
    await sleep(700)
    check('…and it stays, the pointer being on it', await shown(send))

    // …but only while it slides
    await move(send, x, page)
    await waitFor(() => state(send), (v) => v.tucked, 'the toolbar to tuck', 3000)
    await sleep(600)
    await move(send, x, s.top + 24)
    await sleep(250)
    check('once it is gone, a pointer at that height is over the page and reveals nothing', !(await shown(send)))
    await move(send, x, s.top + 18)
    await waitFor(() => state(send), (v) => !v.tucked, 'the peek')
    check('the top 20 px still do', true)

    // ---------- 6. In the window's title bar ----------
    // The pointer goes from the toolbar up into the empty part of the tab
    // strip: the page is told that it left, and nothing after that
    console.log('\n6. in the empty part of the tab strip')
    const leavePage = () => evaluate(send, `document.documentElement.dispatchEvent(new MouseEvent('mouseleave')); return 0`)
    await move(send, x, onBar)
    await pointer.set({ x: Math.round(x), y: Math.round(s.top / 2) })
    const before = await pointer.asked()
    await leavePage()
    await sleep(1500)
    check('the toolbar stays for as long as the pointer rests there', await shown(send))
    check('…because main was asked where it is', (await pointer.asked()) - before >= 2, `${(await pointer.asked()) - before} times`)
    await pointer.set({ x: Math.round(x), y: Math.round(s.top + s.height - 2) })
    await sleep(700)
    check('…and just inside its lower edge', await shown(send))
    await pointer.set({ x: Math.round(x), y: Math.round(s.top + s.height + 6) })
    await waitFor(() => state(send), (v) => v.tucked, 'the toolbar to tuck', 3000)
    check('below that edge it tucks', true)
    const idle = await pointer.asked()
    await sleep(900)
    check('…and main is not asked again', (await pointer.asked()) === idle)

    await move(send, x, page)
    await move(send, x, strip)
    await waitFor(() => state(send), (v) => !v.tucked, 'the peek')
    await pointer.set({ x: Math.round(x), y: 4 })
    await leavePage()
    await sleep(700)
    await pointer.set(null)
    await waitFor(() => state(send), (v) => v.tucked, 'the toolbar to tuck', 3000)
    check('out through the top of the window it tucks', true)

    // And brought OUT from there: the pointer leaves the page straight into
    // the empty strip, past the 20 px that would have caught it
    const midStrip = Math.round(s.top / 2)
    await move(send, x, page)
    await pointer.set({ x: Math.round(x), y: midStrip })
    await leavePage()
    for (let i = 1; i <= 8; i++) {
      await sleep(90)
      await pointer.set({ x: Math.round(x) + i * 14, y: midStrip })
    }
    check('a pointer passing through the strip does not bring it out', !(await shown(send)))
    const rested = Date.now()
    await waitFor(() => state(send), (v) => !v.tucked, 'the peek from the strip', 3000)
    check('…one that comes to rest there does', Date.now() - rested >= 200, `after ${Date.now() - rested} ms`)
    await sleep(900)
    check('…and it stays while the pointer does', await shown(send))
    await pointer.set(null)
    await waitFor(() => state(send), (v) => v.tucked, 'the toolbar to tuck', 3000)

    const buttons = await evaluate(send, `const o = navigator.windowControlsOverlay; if (!o?.visible) return null; const r = o.getTitlebarAreaRect(); return r.right < innerWidth - 20 ? (r.right + innerWidth) / 2 : null`)
    if (buttons !== null) {
      await move(send, x, page)
      await pointer.set({ x: Math.round(buttons), y: midStrip })
      await leavePage()
      await sleep(900)
      check("resting on the window's own buttons does not", !(await shown(send)))
      await pointer.set(null)
      await sleep(200)
    }
    await move(send, x, page)
    await pointer.set({ x: Math.round(x), y: midStrip })
    await leavePage()
    await sleep(120)
    await move(send, x, page - 30)
    const asks = await pointer.asked()
    await sleep(700)
    check('back on the page before it has rested: nothing comes, and main is left alone', !(await shown(send)) && (await pointer.asked()) === asks)
    await pointer.set(null)
    await move(send, x, page)
    await move(send, x, strip)
    await waitFor(() => state(send), (v) => !v.tucked, 'the peek')

    // ---------- 7. A menu open ----------
    console.log('\n7. inside one of its menus')
    await move(send, x, onBar)
    const menu = await evaluate(
      send,
      `const b = document.querySelector('.tab-view.active .toolbar-wrap button[title^="Zoom og sidevisning"]');
       if (!b) return null;
       b.click();
       await new Promise((r) => setTimeout(r, 250));
       const m = document.querySelector('.tab-view.active .toolbar-wrap .theme-menu');
       if (!m) return null;
       const r = m.getBoundingClientRect();
       return { x: r.left + r.width / 2, y: r.bottom - 12 };`
    )
    if (!menu) {
      check('the zoom menu opened', false)
    } else {
      // Well below the toolbar's own row, but inside the menu it owns
      await move(send, menu.x, menu.y)
      await sleep(800)
      check('the pointer deep in an open menu keeps the toolbar', (await shown(send)) && menu.y > s.top + s.height + 30, `menu point at y=${Math.round(menu.y)}`)
    }

    // ---------- 8. The tabs ----------
    console.log('\n8. going to a tab')
    // The menu hangs over the middle of the page: put it away first
    await evaluate(
      send,
      `if (document.querySelector('.tab-view.active .toolbar-wrap .theme-menu'))
         document.querySelector('.tab-view.active .toolbar-wrap button[title^="Zoom og sidevisning"]').click();
       return 0`
    )
    await move(send, x, page)
    await waitFor(() => state(send), (v) => v.tucked, 'the toolbar to tuck', 3000)
    await evaluate(send, `document.querySelector('.tab-view.active .pages').focus(); return 0`)
    // The single-instance route: the running app takes the file as a new tab
    spawn(electronBinary(ROOT), [join(ROOT, 'out', 'main', 'index.js'), OTHER, `--user-data-dir=${app.profile}`], { stdio: 'ignore' })
    const tabs = await waitFor(
      () =>
        evaluate(
          send,
          `return [...document.querySelectorAll('[data-tab-id]')].map((e) => {
             const r = e.getBoundingClientRect();
             return { name: e.textContent, x: r.left + 40, y: r.top + r.height / 2 };
           });`
        ),
      (l) => l.length === 2,
      'the second tab'
    )
    await waitFor(() => state(send), (v) => v && v.height > 0 && v.tucked, 'its toolbar tucked')
    await sleep(500)
    const [first, last] = tabs
    const press = async (at) => {
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, x: Math.round(at.x), y: Math.round(at.y), button: 'left', clickCount: 1 })
    }
    const inFront = () => evaluate(send, `return document.querySelector('.tab.active')?.textContent ?? ''`)
    await move(send, x, page)
    await move(send, first.x + 30, first.y)
    await sleep(60)
    await move(send, first.x, first.y)
    await sleep(100)
    check('a pointer on its way to a tab brings nothing out', !(await shown(send)))
    await press(first)
    await waitFor(inFront, (n) => n.includes('peek'), 'the first tab in front')
    await sleep(700)
    check('…nor after the press, resting on the tab', !(await shown(send)))
    await move(send, first.x + 20, first.y)
    await waitFor(() => state(send), (v) => !v.tucked, 'the peek')
    check('a rest over a tab without a press does', true)
    // Still sliding: what is under the pointer is the tab, every frame of it
    const covered = await evaluate(
      send,
      `const seen = new Set();
       const until = performance.now() + 350;
       while (performance.now() < until) {
         for (const t of document.querySelectorAll('[data-tab-id]')) {
           const r = t.getBoundingClientRect();
           for (const y of [r.top + 6, r.top + r.height / 2, r.bottom - 2]) {
             const e = document.elementFromPoint(r.left + 40, y);
             if (!t.contains(e)) seen.add(e?.closest('.toolbar-wrap') ? 'toolbar' : String(e?.className));
           }
         }
         await new Promise((r) => requestAnimationFrame(r));
       }
       return [...seen];`
    )
    check('it slides out behind the tabs, not over them', covered.length === 0, covered.join(', '))
    // Switched away from with the toolbar out, and back by the keyboard with
    // the pointer in the page: it used to be out still, for good
    await move(send, last.x, last.y)
    await press(last)
    await waitFor(inFront, (n) => n.includes('other'), 'the second tab in front')
    await move(send, x, page)
    await sleep(100)
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 2 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 2 })
    await waitFor(inFront, (n) => n.includes('peek'), 'the first tab in front again')
    await sleep(400)
    check('the document left behind has put its toolbar away', !(await shown(send)))

    // ---------- 9. Pinned again ----------
    console.log('\n9. pinned again')
    await key(send, 'Escape', 'Escape', 27)
    await evaluate(send, `document.querySelector('.tab-view.active .pages').focus()`)
    await key(send, 'v', 'KeyV', 86)
    s = await waitFor(() => state(send), (v) => !v.unpinned, 'the pin')
    await move(send, x, onBar)
    await move(send, x, page)
    await sleep(800)
    check('it stays where it is', await shown(send))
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
    console.error('\ntest-toolbar-peek failed:', err)
    process.exit(1)
  })
