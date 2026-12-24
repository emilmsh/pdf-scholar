// «Sign in with ChatGPT» in the REAL app, against a scripted OpenAI: an old
// sign-in found at start, the settings row, the browser round trip, a question
// on the plan, the usage limit, signing out, and signing in again.
//
// OpenAI is replaced INSIDE the main process, over Node's inspector: its
// `fetch` answers for auth.openai.com and api.openai.com, and
// `shell.openExternal` plays the reader's browser by calling the loopback
// address it was given. Nothing leaves the machine and no browser opens. The
// flow's own rules are test-chatgpt-signin.mjs; this is the wiring around it.
//   npm run build && node scripts/test-chatgpt-desktop.mjs [--shots <folder>]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, evaluate, launchApp, openSocket, sleep, waitForPageTargets } from './lib/cdp.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PDF = join(ROOT, 'src', 'renderer', 'public', 'sample.pdf')
const PORT = 9397
const INSPECT = 9398
const shotsAt = process.argv.indexOf('--shots')
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null

let failures = 0
const ok = (cond, msg) => {
  console.log(`  ${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) failures++
}
async function until(read, good, what, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    const v = await read()
    if (good(v)) return v
  }
  throw new Error(`gave up waiting for ${what}`)
}

/** Runs in main: OpenAI and the reader's browser */
const FAKE = `(() => {
  const { shell } = process.mainModule.require('electron');
  const crypto = process.mainModule.require('node:crypto');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
  const real = globalThis.fetch;
  const f = (globalThis.__openai = { calls: [], opened: [], limit: false, revoke: 200, accounts: 0, nonce: '' });
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const sse = (events) => new Response(events.map((e) => 'data: ' + JSON.stringify(e) + '\\n\\n').join(''), { headers: { 'content-type': 'text/event-stream' } });
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (!/^https:/.test(url)) return real(input, init);
    const form = url.includes('/oauth/') ? Object.fromEntries(new URLSearchParams(init.body)) : null;
    const auth = new Headers(init.headers).get('authorization');
    f.calls.push({ url, form, auth, body: !form && init.body ? JSON.parse(init.body) : null });
    if (url.endsWith('/jwks.json')) return json({ keys: [jwk] });
    if (url.endsWith('/oauth/revoke')) return new Response('', { status: f.revoke });
    if (url.endsWith('/oauth/token')) {
      const n = form.client_id.slice(-1);
      const head = b64({ alg: 'RS256', kid: 'k1' }) + '.' + b64({ iss: 'https://auth.openai.com', aud: form.client_id, exp: Date.now() / 1000 + 3600, nonce: f.nonce, sub: 'user-' + n, email: 'leser' + n + '@example.no' });
      return json({ access_token: 'access-' + n, refresh_token: 'refresh-' + n, expires_in: 3600, scope: 'openid chatgpt.tokens.use.direct',
        id_token: head + '.' + crypto.sign('RSA-SHA256', Buffer.from(head), privateKey).toString('base64url') });
    }
    if (url.endsWith('/v1/models')) return json({ models: [{ slug: 'gpt-6.2-sol', visibility: 'list' }] });
    if (url.endsWith('/v1/responses')) {
      if (f.limit) return json({ error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'Usage limit reached' } }, 429);
      const text = 'Svar fra abonnementet.';
      return sse([{ type: 'response.output_text.delta', delta: text },
        { type: 'response.completed', response: { model: 'gpt-6.2-sol', usage: { input_tokens: 9, output_tokens: 3 }, output: [{ type: 'message', content: [{ type: 'output_text', text }] }] } }]);
    }
    return json({}, 404);
  };
  shell.openExternal = async (url) => {
    f.opened.push(url);
    const q = new URL(url).searchParams;
    if (!q.get('redirect_uri')) return;
    f.nonce = q.get('nonce');
    const client = q.get('client_id') === 'dynamic_agent_client' ? 'oaiapp_' + ++f.accounts : q.get('client_id');
    real(q.get('redirect_uri') + '?' + new URLSearchParams({ state: q.get('state'), code: 'code', client_id: client })).then((r) => r.text()).catch(() => {});
  };
  return 0;
})()`

const app = launchApp({
  root: ROOT,
  mainJs: join(ROOT, 'out', 'main', 'index.js'),
  args: [PDF, `--inspect=${INSPECT}`],
  port: PORT,
  prepareProfile: (p) => {
    // Signed in the old way: the app only has to find the file, never read it
    writeFileSync(join(p, 'chatgpt-signin.bin'), 'c3BlbnQ=')
    writeFileSync(join(p, 'pdfx-state.json'), JSON.stringify({ ai: { provider: 'chatgpt' } }))
  }
})
try {
  const [node] = await until(
    () => fetch(`http://127.0.0.1:${INSPECT}/json`).then((r) => r.json()).catch(() => []),
    (l) => l.length > 0,
    'the inspector of the main process'
  )
  const toMain = cdp(await openSocket(node.webSocketDebuggerUrl))
  const inMain = async (expression) => {
    const r = await toMain('Runtime.evaluate', { expression, includeCommandLineAPI: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(`main: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
    return r.result?.value
  }
  await inMain(FAKE)
  const openai = () => inMain('({ ...globalThis.__openai })')

  const [target] = await waitForPageTargets(PORT, 1)
  const send = cdp(await openSocket(target.webSocketDebuggerUrl))
  await send('Runtime.enable')
  const PRELUDE = `
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const byTitle = (...p) => [...document.querySelectorAll('button')].find((b) => p.some((x) => b.title.startsWith(x)))
    const row = () => document.querySelector('.ai-provider[data-provider="chatgpt"]')
    const button = (re, root = document) => [...root.querySelectorAll('button, a')].find((b) => re.test(b.textContent))
    const openSettings = async () => {
      if (!document.querySelector('.ai-settings')) {
        document.querySelector('.ai-model-chip, .ai-model-name')?.closest('button')?.click()
        await sleep(300)
        document.querySelector('.ai-model-more')?.click()
      }
      for (let i = 0; i < 50 && !row(); i++) await sleep(100)
      const head = row().querySelector('.ai-provider-head')
      if (head.getAttribute('aria-expanded') !== 'true') head.click()
      await sleep(150)
      row().scrollIntoView({ block: 'center' })
    }
    const ask = async (q) => {
      const ta = document.querySelector('.ai-composer textarea')
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, q)
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      await sleep(100)
      document.querySelector('.ai-composer .ai-send').click()
    }`
  const page = (body) => evaluate(send, body, PRELUDE)
  const shot = async (name) => {
    if (!SHOTS) return
    await sleep(300)
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'))
  }
  const rowText = () => page(`return row()?.innerText ?? ''`)
  /** A sign-in that worked saves and closes the settings; open them on the row */
  const signedIn = async (who) => {
    await until(() => page(`return !document.querySelector('.ai-settings')`), Boolean, `the settings to close on ${who}`)
    await page('await openSettings()')
    await until(rowText, (s) => /(Logget inn som|Signed in as)/.test(s) && s.includes(who), `${who} in the row`)
  }
  const stateFile = () => JSON.parse(readFileSync(join(app.profile, 'pdfx-state.json'), 'utf8'))

  console.log('1. signed in the old way')
  await until(() => page(`return !!byTitle('Assistent', 'Assistant')`), Boolean, 'the toolbar')
  ok(!existsSync(join(app.profile, 'chatgpt-signin.bin')), 'the old sign-in is removed at start')
  await page(`byTitle('Assistent', 'Assistant').click(); for (let i = 0; i < 50 && !document.querySelector('.ai-settings'); i++) await sleep(100)`)
  await page(`await openSettings()`)
  ok(/Logg inn på nytt|Sign in again/.test(await rowText()), 'the row says why a new sign-in is needed')
  ok(await page(`return !!button(/^(Fortsett med ChatGPT|Continue with ChatGPT)$/, row())`), '«Continue with ChatGPT»')
  ok(await page(`return !!button(/^(Personvern|Privacy)$/, row())`), 'the privacy notice is linked beside it')
  await shot('1-moved')

  console.log('2. the first sign-in')
  await page(`button(/^(Fortsett med ChatGPT|Continue with ChatGPT)$/, row()).click()`)
  await signedIn('leser1@example.no')
  let f = await openai()
  const first = new URL(f.opened[0]).searchParams
  ok(first.get('client_id') === 'dynamic_agent_client' && first.get('agent_name_hint') === 'PDF Scholar', 'registered under our own name')
  ok(!/Logg inn på nytt|Sign in again/.test(await rowText()), 'the notice is gone')
  await until(stateFile, (s) => s.chatgptClient?.accounts?.length === 1, 'the account in the state file')
  let saved = stateFile().chatgptClient
  ok(saved.hostId === first.get('ext_agent_host_id') && saved.accounts[0].clientId === 'oaiapp_1' && !saved.moved, 'host id and client id kept, the notice cleared')
  const sealed = readFileSync(join(app.profile, 'chatgpt-plan.bin'), 'utf8')
  ok(sealed.length > 100 && !Buffer.from(sealed, 'base64').toString('latin1').includes('refresh-1'), 'the tokens are sealed')
  ok(!JSON.stringify(stateFile()).includes('refresh-1'), '… and nowhere in the state file')
  await shot('2-signed-in')

  console.log('3. a question on the plan')
  await page(`
    document.querySelector('.ai-settings-actions .btn-primary').click()
    for (let i = 0; i < 50 && document.querySelector('.ai-settings'); i++) await sleep(100)
    await ask('Hva er dette?')
  `)
  await until(() => page(`return document.querySelector('.ai-messages')?.innerText ?? ''`), (s) => s.includes('Svar fra abonnementet'), 'the answer')
  f = await openai()
  const asked = f.calls.find((c) => c.url.endsWith('/v1/responses'))
  ok(asked.url === 'https://api.openai.com/v1/responses' && asked.auth === 'Bearer access-1' && asked.body.store === false, 'answered on the public endpoint with the plan’s token')
  await page(`document.querySelector('.ai-model-name').closest('button').click(); await sleep(400)`)
  const menu = await page(`return document.querySelector('.ai-plan-note')?.innerText ?? ''`)
  ok(/ChatGPT/.test(menu) && /Administrer bruk|Manage usage/.test(menu), `the model menu says what is spent (got «${menu}»)`)
  await shot('3-menu')
  await page(`document.querySelector('.ai-model-name').closest('button').click(); await sleep(200)`)

  console.log('4. the usage limit')
  await inMain('globalThis.__openai.limit = true; globalThis.__openai.opened = []; 0')
  await page(`await ask('Og nå?')`)
  await until(() => page(`return !!document.querySelector('.ai-error-action')`), Boolean, 'the failure and its button')
  await shot('4-limit')
  await page(`document.querySelector('.ai-error-action').click(); await sleep(300)`)
  ok((await openai()).opened[0] === 'https://chatgpt.com/settings/usage', '«Manage usage» opens ChatGPT’s own page')

  console.log('5. signing out, and in again')
  await inMain('globalThis.__openai.limit = false; globalThis.__openai.revoke = 400; globalThis.__openai.opened = []; 0')
  await page(`await openSettings(); button(/^(Logg ut|Sign out)$/, row()).click()`)
  await until(rowText, (s) => /Sist brukt|Last used/.test(s), 'the signed-out row')
  f = await openai()
  ok(f.calls.some((c) => c.url.endsWith('/oauth/revoke') && c.form.token === 'refresh-1' && c.form.client_id === 'oaiapp_1'), 'the session is ended at OpenAI')
  ok(/bekreftet det ikke|did not confirm/.test(await rowText()), 'a sign-out OpenAI refused is said')
  ok(!existsSync(join(app.profile, 'chatgpt-plan.bin')), 'the tokens are gone from this machine all the same')
  await shot('5-signed-out')
  await page(`button(/^(Bruk en annen konto|Use another account)$/, row()).click()`)
  await signedIn('leser2@example.no')
  f = await openai()
  ok(new URL(f.opened[0]).searchParams.get('client_id') === 'dynamic_agent_client', 'another account registers anew')
  await inMain('globalThis.__openai.revoke = 200; globalThis.__openai.opened = []; 0')
  await page(`button(/^(Logg ut|Sign out)$/, row()).click()`)
  await until(rowText, (s) => /leser2@example\.no/.test(s) && /(Bruk|Use) leser1@example\.no/.test(s), 'both accounts offered')
  ok(!/bekreftet det ikke|did not confirm/.test(await rowText()), 'a confirmed sign-out says nothing')
  await shot('6-two-accounts')
  await page(`button(/^(Bruk|Use) leser1@/, row()).click()`)
  await signedIn('leser1@example.no')
  const back = new URL((await openai()).opened[0]).searchParams
  ok(back.get('client_id') === 'oaiapp_1' && !back.has('agent_name_hint') && back.get('login_hint') === 'leser1@example.no', 'a known account is asked for by its own client id')
  ok(back.get('ext_agent_host_id') === saved.hostId, '… from the same host')
} catch (err) {
  failures++
  console.error(err)
  console.error(app.log().split('\n').slice(-15).join('\n'))
} finally {
  await app.cleanup()
}
console.log(failures ? `\nchatgpt desktop: ${failures} check(s) failed` : '\nchatgpt desktop: all checks passed')
process.exit(failures ? 1 : 0)
