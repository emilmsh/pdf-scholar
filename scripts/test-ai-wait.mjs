// Proof, in the REAL desktop app, of what the reader sees and can do while an
// answer does not come (src/shared/ai-liveness.ts, useAiWait.ts,
// AiWaitNote.tsx): a model at work told from a connection gone quiet, Stop
// answered at once whatever the question is waiting for, what was written
// kept, and the question asked once more only when the reader asks for it.
//
// The provider is a local server whose behaviour the test sets per question.
// The minute of silence is not waited for: the page's clock is put forward
// (`later`), which is what the note reads. The ten-minute limit for a hosted
// service is main's, and test:ai-chat holds it. For a hosted provider the
// request is sent to the same local server from inside main, over Node's
// inspector; nothing leaves the machine.
//
// Run: npm run build && npm run test:ai-wait [-- --shots <folder>]
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, evaluate, launchApp, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'
import { scanPdf } from './lib/scan-pdf.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PDF = join(ROOT, 'src', 'renderer', 'public', 'sample.pdf')
const shotsAt = process.argv.indexOf('--shots')
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

let failures = 0
const ok = (cond, msg) => {
  console.log(`  ${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) failures++
}
async function until(read, good, what, ms = 15_000) {
  let v
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    v = await read()
    if (good(v)) return v
  }
  throw new Error(`gave up waiting for ${what}: ${JSON.stringify(v)}`)
}

const word = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`
/** How the server treats the next questions: 'quiet' never answers at all,
 *  'alive' sends keep-alives and no words, 'half' writes a little and stops,
 *  'answer' answers */
let mode = 'quiet'
const asked = []
let closed = 0
const server = createServer(async (req, res) => {
  let raw = ''
  for await (const c of req) raw += c
  if (!req.url.endsWith('/chat/completions')) {
    res.end('{"data":[]}')
    return
  }
  asked.push(JSON.parse(raw))
  res.on('close', () => {
    if (!res.writableEnded) closed++
  })
  if (mode === 'quiet') return
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  if (mode === 'alive') {
    const id = setInterval(() => res.write(': still here\n\n'), 300)
    res.on('close', () => clearInterval(id))
  } else if (mode === 'half') res.write(word('Dokumentet handler om **annotering** og'))
  else res.end(word('Her er hele svaret.') + 'data: [DONE]\n\n')
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${server.address().port}/v1`

const PRELUDE = `
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  if (!window.__now) { window.__now = Date.now.bind(Date); window.__ahead = 0; Date.now = () => window.__now() + window.__ahead }
  const later = (s) => { window.__ahead += s * 1000 }
  const panel = () => document.querySelector('.ai-messages')
  const button = (root, label) => [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim() === label || b.title === label)
  const reachable = (b) => {
    if (!b) return null
    b.scrollIntoView({ block: 'nearest' })
    const r = b.getBoundingClientRect()
    const at = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    return b.contains(document.elementFromPoint(at.x, at.y)) ? at : null
  }
  const ask = async (q) => {
    const ta = document.querySelector('.ai-composer textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, q)
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    await sleep(100)
    document.querySelector('.ai-composer .ai-send').click()
    await sleep(100)
  }
  const look = (root) => ({
    note: root?.querySelector('.ai-wait-note')?.textContent ?? '',
    buttons: [...(root?.querySelectorAll('.ai-wait-actions button') ?? [])].map((b) => b.textContent.trim()),
    error: root?.querySelector('.ai-msg:last-child .ai-error, .ai-quick-body .ai-error')?.textContent ?? '',
    text: root?.innerText ?? '',
    questions: root?.querySelectorAll('.ai-user').length ?? 0
  });`

async function start(pdf, port, inspect) {
  const app = launchApp({
    root: ROOT,
    mainJs: join(ROOT, 'out', 'main', 'index.js'),
    args: [pdf, `--inspect=${inspect}`],
    port,
    prepareProfile: (p) =>
      writeFileSync(
        join(p, 'pdfx-state.json'),
        JSON.stringify({
          settings: { language: 'nb' },
          ai: { provider: 'compat', models: { compat: 'local-model', gemini: 'gemini-3.8-flash' }, compat: { baseUrl: BASE } }
        })
      )
  })
  const [target] = await waitForPageTargets(port, 1)
  const send = cdp(await openSocket(target.webSocketDebuggerUrl))
  await send('Runtime.enable')
  const page = (body) => evaluate(send, body, PRELUDE)
  const click = async (expr) => {
    const at = await page(`return reachable(${expr})`)
    if (!at) throw new Error(`not reachable by a pointer: ${expr}`)
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, ...at, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 })
  }
  const shot = async (name) => {
    if (!SHOTS) return
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'))
  }
  const openPanel = async () => {
    await until(() => page(`return document.querySelectorAll('.pdf-page').length`), (n) => n > 0, 'the document')
    await page(`[...document.querySelectorAll('button')].find((b) => /^Assistent/.test(b.title)).click()`)
    await until(() => page(`return !!document.querySelector('.ai-composer textarea')`), Boolean, 'the composer')
  }
  return { app, page, click, shot, openPanel, inspect }
}

const dir = mkdtempSync(join(tmpdir(), 'pdfx-ai-wait-'))
const apps = []
try {
  const a = await start(PDF, 9391, 9392)
  apps.push(a.app)
  const { page, click, shot } = a
  await a.openPanel()
  const panel = () => page(`return look(panel())`)
  const IDLE = `!document.querySelector('.ai-composer .ai-send[title="Stopp"]')`

  console.log('1. a local server that says nothing')
  await page(`await ask('Hva er dette?')`)
  await until(() => asked.length, (n) => n === 1, 'the question at the server')
  ok((await panel()).note === '', 'no note to begin with')
  await page(`later(15)`)
  let s = await until(panel, (v) => v.note !== '', 'the note')
  ok(/halvt minutt/.test(s.note), `after a few seconds: «${s.note}»`)
  await page(`later(61)`)
  s = await until(panel, (v) => /livstegn/.test(v.note), 'the silence to be told')
  ok(/Lokale modeller kan bruke flere minutter/.test(s.note), `after a minute: «${s.note}»`)
  ok(s.buttons.join() === 'Stopp', `only Stop is offered: asking again starts a local model over (${s.buttons})`)
  await shot('1-local-silent')
  await click(`button(panel(), 'Stopp')`)
  s = await until(panel, (v) => v.error !== '', 'Stop', 1500)
  ok(/^Avbrutt/.test(s.error) && (await page(`return ${IDLE}`)), 'Stop ends it at once and frees the composer')
  await until(() => closed, (n) => n === 1, 'the connection to close')
  ok(true, 'and the connection is let go')

  console.log('2. asked once more')
  mode = 'answer'
  await shot('2-stopped')
  await click(`button(panel(), 'Prøv igjen')`)
  s = await until(panel, (v) => /hele svaret/.test(v.text), 'the answer')
  ok(s.questions === 1 && s.error === '', 'the answer stands under the one question, the failure gone')
  ok(asked.length === 2 && asked[1].messages.filter((m) => m.role === 'user' && m.content === 'Hva er dette?').length === 1, 'and the model was asked it once')

  console.log('3. no words, but signs of life')
  mode = 'alive'
  await page(`await ask('Tenk lenge.')`)
  await page(`later(15)`)
  s = await until(panel, (v) => v.note !== '', 'the note')
  ok(/Forbindelsen er i orden/.test(s.note), `«${s.note}»`)
  await page(`later(600)`)
  await sleep(2500)
  s = await panel()
  ok(/Forbindelsen er i orden/.test(s.note) && s.buttons.length === 0, 'and still so ten minutes on')
  await shot('3-alive')
  await page(`document.querySelector('.ai-composer .ai-send').click()`)
  await until(() => page(`return ${IDLE}`), Boolean, 'Stop', 1500)

  console.log('4. an answer that stops in the middle')
  mode = 'half'
  await page(`await ask('Oppsummer.')`)
  await until(panel, (v) => /annotering og/.test(v.text), 'the first words')
  ok((await panel()).note === '', 'words on the way: no note')
  await page(`later(61)`)
  s = await until(panel, (v) => /livstegn/.test(v.note), 'the silence')
  ok(/annotering og/.test(s.text), 'the silence is told under what has been written')
  await click(`button(panel(), 'Stopp')`)
  s = await until(panel, (v) => v.error !== '', 'Stop', 1500)
  ok(/annotering og/.test(s.text) && /Avbrutt/.test(s.error), 'stopped, and the words stay')
  await shot('4-half')
  mode = 'answer'
  await page(`await ask('Fortsett.')`)
  s = await until(panel, (v) => /hele svaret/.test(v.text.split('Fortsett.')[1] ?? ''), 'the next answer')
  const turns = asked.at(-1).messages.filter((m) => m.role === 'assistant').map((m) => m.content)
  ok(turns.some((c) => c.includes('annotering')) && turns.every((c) => c.trim() !== ''), 'the model is told what it had written, and no turn is empty')

  console.log('5. a hosted service that says nothing')
  const [node] = await until(() => fetch(`http://127.0.0.1:${a.inspect}/json`).then((r) => r.json()).catch(() => []), (l) => l.length > 0, 'the inspector')
  const toMain = cdp(await openSocket(node.webSocketDebuggerUrl))
  const patched = await toMain('Runtime.evaluate', {
    includeCommandLineAPI: true,
    returnByValue: true,
    expression: `(() => { const { net } = process.mainModule.require('electron'); const real = net.fetch.bind(net);
      net.fetch = (u, i) => String(u).startsWith('https://') ? real('${BASE}/chat/completions', i) : real(u, i); return true })()`
  })
  if (!patched.result?.value) throw new Error('could not reach main')
  // The panel reads the configuration as it opens
  await page(`
    await window.api.aiSetConfig({ provider: 'gemini', keys: { gemini: 'test' } })
    const toggle = [...document.querySelectorAll('button')].find((b) => /^Assistent/.test(b.title))
    toggle.click(); await sleep(400); toggle.click(); await sleep(600)
    button(document.querySelector('.ai-panel'), 'Ny samtale')?.click(); await sleep(200)`)
  mode = 'quiet'
  const before = asked.length
  await page(`await ask('Hvem skrev dette?')`)
  await until(() => asked.length, (n) => n === before + 1, 'the question at the server')
  await page(`later(61)`)
  s = await until(panel, (v) => /livstegn/.test(v.note), 'the silence')
  ok(/Ingen livstegn fra Google Gemini på \d+ sekunder/.test(s.note), `named: «${s.note}»`)
  ok(s.buttons.join() === 'Stopp,Prøv igjen', `both ways out (${s.buttons})`)
  await shot('5-hosted-silent')
  await sleep(1500)
  ok(asked.length === before + 1, 'nothing is asked again by itself')
  mode = 'answer'
  const wasClosed = closed
  await click(`button(panel(), 'Prøv igjen')`)
  s = await until(panel, (v) => /hele svaret/.test(v.text), 'the answer')
  ok(s.questions === 1 && asked.length === before + 2, 'asked once more, in place of the first')
  ok(closed === wasClosed + 1, 'whose connection is let go')

  console.log('6. the selection bubble')
  mode = 'quiet'
  await page(`
    const span = [...document.querySelectorAll('.textLayer span')].filter((s) => s.textContent.trim().length > 12)[1]
    const range = document.createRange(); range.selectNodeContents(span)
    getSelection().removeAllRanges(); getSelection().addRange(range)
    const r = span.getBoundingClientRect()
    for (const type of ['pointerup', 'mouseup']) span.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: r.right, clientY: r.bottom }))
    document.dispatchEvent(new Event('selectionchange'))
    for (let i = 0; i < 40 && !document.querySelector('.menu-ai-chip'); i++) await sleep(100)
    document.querySelector('.menu-ai-chip').click()`)
  const bubble = () => page(`return look(document.querySelector('.ai-quick'))`)
  const n = asked.length
  await until(() => asked.length, (v) => v > n, 'the question at the server')
  await page(`later(61)`)
  s = await until(bubble, (v) => /livstegn/.test(v.note), 'the silence')
  ok(s.buttons.join() === 'Stopp,Prøv igjen', 'the same note and ways out')
  await shot('6-bubble')
  await click(`button(document.querySelector('.ai-quick-body'), 'Stopp')`)
  s = await until(bubble, (v) => v.error !== '', 'Stop', 1500)
  ok(/Avbrutt/.test(s.error), 'Stop ends it and the bubble stays')
  mode = 'answer'
  await click(`button(document.querySelector('.ai-quick-body'), 'Prøv igjen')`)
  s = await until(bubble, (v) => /hele svaret/.test(v.text), 'the answer')
  ok(s.error === '', 'asked once more, answered')
  await a.app.cleanup()
  apps.pop()

  console.log('7. Stop while the document is being read')
  const SCAN = join(dir, 'scan.pdf')
  writeFileSync(SCAN, await scanPdf(readFileSync(PDF), [1, 2, 1, 2, 1, 2, 1, 2, 1, 2]))
  const b = await start(SCAN, 9393, 9394)
  apps.push(b.app)
  await b.openPanel()
  const count = asked.length
  await b.page(`await ask('Hva står det?')`)
  ok(!(await b.page(`return ${IDLE}`)) && asked.length === count, 'the question waits for the scan to be read')
  await b.page(`later(300)`)
  await sleep(1200)
  ok(!/livstegn/.test((await b.page(`return look(panel())`)).note), 'no provider is blamed for that wait')
  ok(asked.length === count, '(still nothing sent)')
  await b.page(`document.querySelector('.ai-composer .ai-send').click()`)
  s = await until(() => b.page(`return look(panel())`), (v) => v.error !== '', 'Stop', 1500)
  ok(/Avbrutt/.test(s.error) && (await b.page(`return ${IDLE}`)), 'Stop is answered at once')
  await sleep(12_000)
  ok(asked.length === count, 'and nothing is sent once the scan has been read')
} catch (err) {
  failures++
  console.error(err)
  console.error(apps.at(-1)?.log().split('\n').slice(-12).join('\n'))
} finally {
  for (const app of apps) await app.cleanup()
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `\nai wait: ${failures} check(s) failed` : '\nai wait: all checks passed')
process.exit(failures ? 1 : 0)
