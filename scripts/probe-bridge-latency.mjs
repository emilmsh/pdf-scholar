// How long the running app takes to answer «Les sammen» requests while its
// window is in front, minimized, and covered — with Chromium's throttling of
// hidden windows as the installed app has it (`--throttle`, the default) or
// turned off as every desktop test turns it off (`--no-throttle`).
// Run: npm run build && node scripts/probe-bridge-latency.mjs [--no-throttle]
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, electronBinary, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 9371
const SCRIPT = join(ROOT, 'out', 'mcp', 'pdf-scholar-mcp.cjs')
const noThrottle = process.argv.includes('--no-throttle')
const samples = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 8)

const dir = mkdtempSync(join(tmpdir(), 'pdfx-latency-'))
const profile = join(dir, 'profile')
const DOC = join(dir, 'paper.pdf')
const OTHER = join(dir, 'other.pdf')
copyFileSync(join(ROOT, 'src', 'renderer', 'public', 'sample.pdf'), DOC)
copyFileSync(join(ROOT, 'src', 'renderer', 'public', 'sample.pdf'), OTHER)
mkdirSync(profile, { recursive: true })
writeFileSync(join(profile, 'pdfx-state.json'), JSON.stringify({ mcp: { clients: { claude: false, codex: false, other: true }, live: true } }))

const flags = noThrottle
  ? ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling']
  : []
const app = spawn(electronBinary(ROOT), [join(ROOT, 'out', 'main', 'index.js'), DOC, ...flags, `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`], {
  cwd: ROOT,
  stdio: 'ignore'
})

/** ShowWindow on the app's own window (Electron has no CDP Browser domain) */
function showWindow(cmd) {
  const ps = `Add-Type -Namespace W -Name S -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);'; [void][W.S]::ShowWindow((Get-Process -Id ${app.pid}).MainWindowHandle, ${cmd})`
  spawnSync('powershell.exe', ['-NoProfile', '-Command', ps])
}

function server() {
  const child = spawn(process.execPath, [SCRIPT, '--data', profile, '--client', 'other'], { stdio: ['pipe', 'pipe', 'ignore'] })
  let out = ''
  let id = 1
  const waiting = new Map()
  child.stdout.on('data', (d) => {
    out += d
    for (let nl = out.indexOf('\n'); nl !== -1; nl = out.indexOf('\n')) {
      const line = out.slice(0, nl)
      out = out.slice(nl + 1)
      if (!line.trim()) continue
      const msg = JSON.parse(line)
      waiting.get(msg.id)?.(msg)
    }
  })
  const rpc = (method, params) =>
    new Promise((done) => {
      const mine = ++id
      waiting.set(mine, done)
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: mine, method, params })}\n`)
    })
  return {
    init: () => rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'p', version: '1' } }),
    call: async (name, args = {}) => {
      const t0 = Date.now()
      const res = await rpc('tools/call', { name, arguments: args })
      return { ms: Date.now() - t0, text: res.result?.content?.[0]?.text ?? '' }
    },
    close: () => child.kill()
  }
}

async function measure(s, label) {
  const ctx = []
  const holds = []
  for (let i = 0; i < samples; i++) {
    const c = await s.call('get_reading_context')
    ctx.push(`${c.ms}${/no document/.test(c.text) ? '!' : ''}`)
    // A path no tab holds and no file is at: the time is holds() alone
    const h = await s.call('show_passage', { path: join(dir, `none-${i}.pdf`), page: 1, quote: 'x', show: false })
    holds.push(h.ms)
    await sleep(700)
  }
  // A file read for the first time: pdf.js in the window, not the cache
  const fresh = join(dir, `${label.replace(/\W/g, '')}.pdf`)
  copyFileSync(OTHER, fresh)
  const cite = await s.call('show_passage', { path: fresh, page: 1, quote: `probe ${label}`, show: false })
  console.log(`${label.padEnd(10)} context ms: ${ctx.join(' ')}   holds ms: ${holds.join(' ')}   cite (no tab) ${cite.ms} ms`)
}

try {
  const [target] = await waitForPageTargets(PORT, 1)
  void target
  await sleep(4000)
  const s = server()
  await s.init()
  console.log(`throttling ${noThrottle ? 'OFF (as the tests run)' : 'ON (as installed)'}`)
  await measure(s, 'front')
  showWindow(6) // SW_MINIMIZE
  await sleep(6000)
  await measure(s, 'minimized')
  await sleep(30_000)
  await measure(s, 'min +30s')
  showWindow(9) // SW_RESTORE
  await sleep(1500)
  await measure(s, 'restored')
  s.close()
} finally {
  // The whole tree: kill() alone leaves Electron's main process on Windows
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'])
  else app.kill()
}
process.exit(0)
