// End-to-end test for the UNPINNED toolbar's peek in the real app (issue #224).
//
//   npm run test:toolbar-peek        (needs `npm run build` first)
//
// Unpinned, the toolbar tucks itself away and peeks out when the pointer goes
// to the top of the window. It used to tuck the instant the pointer left it: a
// slip of a few pixels past its lower edge lost it, and the pointer could be
// back on a toolbar that kept on sliding away under it. Now
//   · leaving it arms a short wait, and coming back within the wait keeps it,
//   · staying away tucks it — also when the pointer was never ON it: brought
//     out from the tab strip above and left without crossing it, the toolbar
//     used to stay out for good (nothing had entered it, so nothing left it),
//   · while it slides away, the strip it is leaving still calls it back — and
//     only while it slides: a pointer at that height over the page a moment
//     later is reading, and reveals nothing,
//   · a pinned toolbar never tucks.
// Every move here is CDP's mouseMoved — the browser's own pointer path, which
// is what mouseenter, mouseleave and :hover answer to.
import { existsSync, mkdtempSync, copyFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, openSocket, waitForPageTargets, launchApp, evaluate, sleep } from './lib/cdp.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const PORT = 9383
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
const move = (send, x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y) })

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
  const app = launchApp({
    root: ROOT,
    mainJs: join(ROOT, 'out', 'main', 'index.js'),
    args: [DOC],
    port: PORT,
    prepareProfile: (p) => writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ settings: { language: 'nb' } }))
  })
  try {
    const [target] = await waitForPageTargets(PORT, 1)
    const send = cdp(await openSocket(target.webSocketDebuggerUrl))
    await send('Runtime.enable')
    let s = await waitFor(() => state(send).catch(() => null), (x) => x && x.height > 0, 'the toolbar')
    await waitFor(
      () => evaluate(send, `return document.querySelectorAll('.tab-view.active .pdf-page').length`).catch(() => 0),
      (n) => n > 0,
      'the pages'
    )
    const x = s.x
    // Heights down the window: the strip above the toolbar that reveals it,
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
    check('then tucks', took >= 250 && took < 1200, `after ${took} ms`)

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
    // is on screen — below the 14 px strip that reveals a tucked one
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
    await move(send, x, onBar + 2)
    await sleep(250)
    check('once it is gone, a pointer at that height is over the page and reveals nothing', !(await shown(send)))
    await move(send, x, strip)
    await waitFor(() => state(send), (v) => !v.tucked, 'the peek')
    check('the top of the window still does', true)

    // ---------- 6. A menu open ----------
    console.log('\n6. inside one of its menus')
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

    // ---------- 7. Pinned again ----------
    console.log('\n7. pinned again')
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
