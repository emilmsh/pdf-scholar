// End-to-end test for a READ-ONLY document with a name beyond Latin-1
// (PR #235: PDFs received through WeChat are both).
//
//   npm run test:read-only        (needs `npm run build` first)
//
//   · the marks land: the draft is a copy of a read-only file, and on Windows a
//     rename onto a read-only file fails, so nothing could be annotated
//   · Save asks before it writes over a protected original. Cancel writes
//     nothing and keeps the marks; «Save to original» writes, and asks once
//   · «Save a copy» leaves the original byte for byte and still protected, and
//     the tab goes on in the copy
//
// The native dialogs cannot be driven by CDP, so the test answers them in the
// main process, over Node's inspector, and records what was asked.
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { cdp, evaluate, launchApp, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SAMPLE = join(ROOT, 'src', 'renderer', 'public', 'sample.pdf')
const PORT = 9386
const INSPECT = 9387

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  if (!cond) failures++
}
async function until(read, ok, what, ms = 15_000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await read()
    if (ok(last)) return last
    await sleep(150)
  }
  throw new Error(`timed out waiting for ${what}: ${JSON.stringify(last)}`)
}
const protectedNow = (p) => (statSync(p).mode & 0o200) === 0
function annotCount(file) {
  const doc = mupdf.Document.openDocument(readFileSync(file), 'application/pdf')
  let n = 0
  for (let i = 0; i < doc.countPages(); i++) n += doc.loadPage(i).getAnnotations().length
  return n
}

const PRELUDE = `
const settle = (ms) => new Promise((r) => setTimeout(r, ms));
const dirty = () => { const b = document.querySelector('.tb-save'); return !!b && !b.disabled };
async function mark() {
  const pages = document.querySelector('.pages[data-pane="a"]');
  const box = pages.getBoundingClientRect();
  const span = [...pages.querySelectorAll('.pdf-page .textLayer > span')].filter((s) => {
    const r = s.getBoundingClientRect();
    return s.textContent.trim().length > 12 && r.top > box.top + 60 && r.bottom < box.bottom - 60 && r.width > 60;
  })[window.__n = (window.__n ?? -1) + 1];
  const range = document.createRange(); range.selectNodeContents(span);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
  await settle(150);
  const r = range.getBoundingClientRect();
  pages.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: r.right, clientY: r.bottom }));
  await settle(400);
  document.querySelector('.selection-menu .menu-color-group .color-dot, .selection-menu .menu-color-group .color-bar').click();
  await settle(700);
  getSelection().removeAllRanges();
}
`

/** Answers main's native dialogs: \`button\` for a message box, \`file\` for a save dialog */
async function mainDialogs() {
  const [node] = await until(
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
  await run(`globalThis.__asked = []; globalThis.__button = 2; globalThis.__file = '';
    { const { dialog } = process.mainModule.require('electron');
      dialog.showMessageBox = async (_w, o) => { globalThis.__asked.push(o.message + ' | ' + o.buttons.join(' / ')); return { response: globalThis.__button } };
      dialog.showSaveDialog = async () => ({ canceled: !globalThis.__file, filePath: globalThis.__file }); } 0`)
  return {
    answer: (button, file = '') => run(`globalThis.__asked = []; globalThis.__button = ${button}; globalThis.__file = ${JSON.stringify(file)}; 0`),
    asked: () => run('globalThis.__asked')
  }
}

const dir = mkdtempSync(join(tmpdir(), 'pdfx-readonly-'))
const DOC = join(dir, '微观经济学 – Łódź.pdf')
const COPY = join(dir, 'kopi – 副本.pdf')
copyFileSync(SAMPLE, DOC)
const original = readFileSync(DOC)
const before = annotCount(DOC)
chmodSync(DOC, 0o444)

const app = launchApp({ root: ROOT, mainJs: join(ROOT, 'out', 'main', 'index.js'), args: [DOC, `--inspect=${INSPECT}`], port: PORT })
try {
  const [target] = await waitForPageTargets(PORT, 1)
  const send = cdp(await openSocket(target.webSocketDebuggerUrl))
  await send('Runtime.enable')
  const page = (body) => evaluate(send, body, PRELUDE)
  await until(() => page(`return document.querySelectorAll('.pdf-page .textLayer > span').length`), (n) => n > 20, 'the text layer')
  const dialogs = await mainDialogs()
  const drafts = join(app.profile, 'drafts')

  console.log('1. a mark in a read-only file')
  await page('await mark()')
  await until(() => page('return dirty()'), Boolean, 'unsaved changes')
  const draft = await until(
    () => (existsSync(drafts) ? readdirSync(drafts).filter((f) => f.endsWith('.pdf')).map((f) => join(drafts, f)).find((f) => { try { return annotCount(f) === before + 1 } catch { return false } }) : undefined),
    Boolean,
    'the mark to reach the draft on disk'
  ).catch(() => null)
  check('the mark reaches the draft', !!draft)
  check('the original is untouched and still protected', readFileSync(DOC).equals(original) && protectedNow(DOC))

  const save = () => page(`document.querySelector('.tb-save').click(); await settle(1500)`)
  console.log('2. Save, then Cancel')
  await dialogs.answer(2)
  await save()
  const asked = await dialogs.asked()
  check('Save asks about the protection', asked.length === 1 && asked[0].includes('微观经济学'), asked.join(' ; '))
  check('Cancel writes nothing and keeps the marks', readFileSync(DOC).equals(original) && protectedNow(DOC) && (await page('return dirty()')))

  console.log('3. Save a copy')
  await dialogs.answer(0, COPY)
  await save()
  await until(() => page(`return document.querySelector('.tab.active')?.textContent ?? ''`), (t) => t.includes('副本'), 'the tab to go on in the copy').catch((e) => check('the tab goes on in the copy', false, e.message))
  check('the copy has the mark and can be written to', existsSync(COPY) && annotCount(COPY) === before + 1 && !protectedNow(COPY))
  check('the original is byte for byte what it was, still protected', readFileSync(DOC).equals(original) && protectedNow(DOC))

  console.log('4. Save to original')
  chmodSync(COPY, 0o444)
  await until(() => page(`return document.querySelectorAll('.pdf-page .textLayer > span').length`), (n) => n > 20, 'the copy to be drawn')
  await page('await mark()')
  await until(() => page('return dirty()'), Boolean, 'unsaved changes in the copy')
  await dialogs.answer(1)
  await save()
  check('it asked once', (await dialogs.asked()).length === 1)
  check('the mark is in the file', annotCount(COPY) === before + 2, `${annotCount(COPY)} annotations`)
  check('nothing is unsaved', !(await page('return dirty()')))
  await page('await mark()')
  await until(() => page('return dirty()'), Boolean, 'a third mark')
  await dialogs.answer(2)
  await save()
  check('the next save asks nothing', (await dialogs.asked()).length === 0 && annotCount(COPY) === before + 3)
  check('no temporary file is left behind', readdirSync(dir).length === 2, readdirSync(dir).join(', '))
} finally {
  await app.cleanup()
  for (const f of [DOC, COPY]) if (existsSync(f)) chmodSync(f, 0o666)
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall good')
process.exit(failures ? 1 : 0)
