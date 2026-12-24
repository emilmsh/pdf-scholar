// «Sign in with ChatGPT» against a scripted OpenAI (src/main/chatgpt-oauth.ts,
// src/main/chatgpt-renew.ts): the whole browser flow with a real loopback
// server and real RS256 signatures, no account and no network.
//
// What would fail quietly, or be unsafe, and is held here:
//  - what is asked for: a first sign-in registers this install under our own
//    name, a later one uses the client id OpenAI issued and never registers
//    again; loopback by address; PKCE; the scope that lets the plan be used;
//  - who may answer: a callback without our state is turned away and the wait
//    goes on, and an ID token that is not OpenAI's, not ours, too old, unsigned
//    or for another attempt stores nothing;
//  - the plan permission: signing in without it is NOT signed in;
//  - renewal: which refusals drop a sign-in and which leave it alone;
//  - a request turned away with a token that should have lasted: renewed and
//    asked once more, never in a loop;
//  - signing out: ended at OpenAI too, and said when that is not confirmed.
// Whether OpenAI really behaves like this is only seen with a real account.
// Run: node scripts/test-chatgpt-signin.mjs
import { build } from 'esbuild'
import { createHash, createHmac, generateKeyPairSync, sign as rsaSign } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'chatgpt-signin-'))
async function load(entry, name) {
  const outfile = join(dir, name)
  await build({
    entryPoints: [fileURLToPath(new URL(`../src/${entry}`, import.meta.url))],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent'
  })
  return import(pathToFileURL(outfile).href)
}
const oauth = await load('main/chatgpt-oauth.ts', 'oauth.mjs')
const renew = await load('main/chatgpt-renew.ts', 'renew.mjs')

let failures = 0
function ok(cond, msg) {
  if (!cond) {
    failures++
    console.error(`  ✗ ${msg}`)
  }
}
const eq = (got, want, msg) =>
  ok(JSON.stringify(got) === JSON.stringify(want), `${msg}\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`)

// ---------- The scripted OpenAI ----------

const NOW = Date.UTC(2026, 11, 23, 12)
const HOST = 'urn:uuid:123e4567-e89b-42d3-a456-426614174000'
const ISSUED = 'oaiapp_issued1'
const mine = generateKeyPairSync('rsa', { modulusLength: 2048 })
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 })
const JWK = { ...mine.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url')

function idToken(claims, { key = mine.privateKey, header = { alg: 'RS256', kid: 'k1' }, signature } = {}) {
  const head = `${b64(header)}.${b64(claims)}`
  return `${head}.${signature ? signature(head) : rsaSign('RSA-SHA256', Buffer.from(head), key).toString('base64url')}`
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status })

/** One sign-in from click to result. `script` bends the scripted side. */
async function attempt(script = {}) {
  const seen = { authorize: null, token: [], revoked: [], pages: [], status: [] }
  let nonce = ''
  const deps = {
    now: () => NOW,
    fetch: async (url, init) => {
      if (url === oauth.JWKS_URL) return json({ keys: [JWK] })
      const form = Object.fromEntries(new URLSearchParams(init.body))
      if (url === oauth.REVOKE_URL) {
        seen.revoked.push(form)
        return new Response('', { status: 200 })
      }
      if (url !== oauth.TOKEN_URL) throw new Error(`unexpected address ${url}`)
      seen.token.push(form)
      if (script.token) return script.token()
      const claims = {
        iss: oauth.ISSUER,
        aud: form.client_id,
        exp: NOW / 1000 + 3600,
        nonce,
        sub: 'user-1',
        email: 'leser@example.no',
        ...script.claims
      }
      return json({
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        id_token: idToken(claims, script.sign),
        token_type: 'Bearer',
        expires_in: 3600,
        scope: script.scope ?? oauth.SCOPES
      })
    }
  }
  const visit = async (params) => {
    const res = await fetch(`${seen.authorize.redirect_uri}?${new URLSearchParams(params)}`)
    seen.status.push(res.status)
    seen.pages.push(await res.text())
    return res
  }
  const result = await oauth.signIn({
    hostId: HOST,
    account: script.account ?? null,
    page: (kind) => kind,
    deps,
    timeoutMs: script.timeoutMs ?? 5000,
    signal: script.signal,
    openBrowser: (url) => {
      seen.url = new URL(url)
      seen.authorize = Object.fromEntries(seen.url.searchParams)
      nonce = seen.authorize.nonce
      const go = script.browser ?? ((v, a) => v({ state: a.state, code: 'code-1', client_id: ISSUED }))
      seen.browser = Promise.resolve(go(visit, seen.authorize)).catch(() => {})
    }
  })
  await seen.browser
  return { result, seen }
}

const ACCOUNT = { clientId: ISSUED, subject: 'user-1', email: 'leser@example.no' }

// ---------- 1. The first sign-in ----------
console.log('1. a first sign-in: what is asked for, and what is kept')
{
  const { result, seen } = await attempt()
  const a = seen.authorize
  eq(`${seen.url.origin}${seen.url.pathname}`, 'https://auth.openai.com/api/accounts/authorize', 'the documented address')
  eq(a.client_id, 'dynamic_agent_client', 'registers as a new client')
  eq(a.agent_name_hint, 'PDF Scholar', 'under our own name')
  eq(a.ext_agent_host_id, HOST, 'with this host’s id')
  ok(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(a.redirect_uri), `loopback by address (got ${a.redirect_uri})`)
  eq(a.scope, 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct', 'the scopes')
  eq([a.response_type, a.resource, a.code_challenge_method], ['code', 'https://api.openai.com/v1', 'S256'], 'code + resource + PKCE')
  ok(!('prompt' in a) && !('login_hint' in a), 'no forced consent, no hint about an account we do not know')
  ok(a.state.length >= 40 && a.nonce.length >= 40 && a.state !== a.nonce, 'state and nonce are long and their own')

  const t = seen.token[0]
  eq([t.grant_type, t.client_id, t.code, t.redirect_uri, t.resource],
    ['authorization_code', ISSUED, 'code-1', a.redirect_uri, 'https://api.openai.com/v1'], 'the code is redeemed as the ISSUED client, at the same redirect')
  eq(createHash('sha256').update(t.code_verifier).digest('base64url'), a.code_challenge, 'the verifier matches the challenge')
  ok(!('client_secret' in t), 'no secret: there is none')

  ok(result.ok, `signed in (${JSON.stringify(result.error)})`)
  eq(result.tokens, { access: 'access-1', refresh: 'refresh-1', expires: NOW + 3_600_000, clientId: ISSUED, subject: 'user-1', email: 'leser@example.no' }, 'the stored bundle: nothing more')
  eq(result.registration, ACCOUNT, 'the account to come back to')
  eq(seen.pages, ['signedIn'], 'the browser is told it went well')

  const again = await attempt()
  ok(again.seen.authorize.state !== a.state && again.seen.authorize.nonce !== a.nonce && again.seen.authorize.code_challenge !== a.code_challenge, 'every attempt has its own state, nonce and challenge')
}

// ---------- 2. Signing in again ----------
console.log('2. signing in again: the issued client, never a new registration')
{
  const { result, seen } = await attempt({
    account: ACCOUNT,
    // OpenAI may leave client_id out for a client it knows
    browser: (v, a) => v({ state: a.state, code: 'code-2' })
  })
  eq(seen.authorize.client_id, ISSUED, 'asks as the issued client')
  ok(!('agent_name_hint' in seen.authorize), 'the name goes with a first registration only')
  eq([seen.authorize.ext_agent_host_id, seen.authorize.login_hint], [HOST, 'leser@example.no'], 'same host, and which account')
  ok(!('prompt' in seen.authorize), 'consent is not asked for again as a matter of routine')
  ok(result.ok && seen.token[0].client_id === ISSUED, 'and is signed in')

  const other = await attempt({ account: ACCOUNT, browser: (v, a) => v({ state: a.state, code: 'c', client_id: 'oaiapp_other' }) })
  ok(!other.result.ok && other.seen.token.length === 0, 'a callback naming another client is not redeemed')

  const swapped = await attempt({ account: ACCOUNT, claims: { sub: 'user-2' } })
  eq(swapped.result.error?.code, 'ai-chatgpt-login-other-account', 'another account picked in the browser: named')
  eq(swapped.result.registration, ACCOUNT, '… and the known account is not overwritten by it')
  eq(swapped.seen.revoked.map((r) => r.token), ['refresh-1'], '… and the tokens nobody keeps are ended')
}

// ---------- 3. Who may answer ----------
console.log('3. the callback: only our own attempt is answered')
{
  const { result, seen } = await attempt({
    browser: async (v, a) => {
      await v({ state: 'forged', code: 'evil', client_id: ISSUED })
      await v({ code: 'evil', client_id: ISSUED })
      // A refusal is checked as well: anyone could cancel it otherwise
      await v({ state: 'forged', error: 'access_denied' })
      const elsewhere = await fetch(a.redirect_uri.replace('/auth/callback', '/other'))
      seen404 = elsewhere.status
      await v({ state: a.state, code: 'code-1', client_id: ISSUED })
    }
  })
  eq(seen.status, [400, 400, 400, 200], 'three strangers turned away, and the wait goes on')
  eq(seen404, 404, 'nothing else is served')
  ok(result.ok && seen.token.length === 1 && seen.token[0].code === 'code-1', 'our own code is the only one redeemed')

  const twice = await attempt({
    browser: (v, a) => Promise.allSettled([1, 2].map(() => v({ state: a.state, code: 'code-1', client_id: ISSUED })))
  })
  eq(twice.seen.token.length, 1, 'a callback delivered twice is redeemed once')

  const no = await attempt({ browser: (v, a) => v({ state: a.state, error: 'access_denied' }) })
  eq([no.result.error?.code, no.seen.pages[0]], ['ai-chatgpt-login-cancelled', 'cancelled'], '«Cancel» on OpenAI’s page is a cancel')
  const fault = await attempt({ browser: (v, a) => v({ state: a.state, error: 'server_error', error_description: 'try later' }) })
  eq([fault.result.error?.code, fault.result.error?.error], ['ai-chatgpt-login-failed', 'try later'], 'another error keeps its sentence')

  const incomplete = await attempt({ browser: (v, a) => v({ state: a.state, code: 'code-1' }) })
  ok(!incomplete.result.ok && incomplete.seen.token.length === 0 && !incomplete.result.registration, 'a registration that issued no client id is not one')

  const late = await attempt({ timeoutMs: 60, browser: () => {} })
  eq(late.result.error?.code, 'ai-chatgpt-login-cancelled', 'a browser that never comes back ends the wait')
  const stop = new AbortController()
  const stopped = await attempt({ signal: stop.signal, browser: () => stop.abort() })
  eq(stopped.result.error?.code, 'ai-chatgpt-login-cancelled', 'a second click cancels the first')
}
var seen404

// ---------- 4. The ID token ----------
console.log('4. an ID token that is not OpenAI’s, or not for us, signs nobody in')
{
  const publicPem = mine.publicKey.export({ type: 'spki', format: 'pem' })
  const bad = {
    'another key': { sign: { key: stranger.privateKey } },
    'an unknown key id': { sign: { header: { alg: 'RS256', kid: 'k9' } } },
    'alg none': { sign: { header: { alg: 'none', kid: 'k1' }, signature: () => '' } },
    'HMAC with the public key': {
      sign: { header: { alg: 'HS256', kid: 'k1' }, signature: (h) => createHmac('sha256', publicPem).update(h).digest('base64url') }
    },
    'another issuer': { claims: { iss: 'https://evil.example' } },
    'another client': { claims: { aud: 'oaiapp_other' } },
    'several audiences and no word of which': { claims: { aud: [ISSUED, 'oaiapp_other'] } },
    'an old one': { claims: { exp: NOW / 1000 - 600 } },
    'no expiry': { claims: { exp: undefined } },
    'another attempt’s nonce': { claims: { nonce: 'n' } },
    'no account': { claims: { sub: '' } }
  }
  for (const [name, script] of Object.entries(bad)) {
    const { result, seen } = await attempt(script)
    ok(!result.ok && result.error.code === 'ai-chatgpt-login-failed', `${name}: refused`)
    ok(!result.ok && !('tokens' in result), `${name}: nothing to store`)
    eq(seen.pages, ['failed'], `${name}: the browser is not told it went well`)
  }
  const failed = await attempt({ token: () => json({ error: 'invalid_grant' }, 400) })
  ok(!failed.result.ok && /invalid_grant/.test(failed.result.error.error), 'a refused code is named')
  eq(failed.result.registration, { clientId: ISSUED, subject: '', email: '' }, '… and the client id just issued is kept for the next try')
}

// ---------- 5. The plan permission ----------
console.log('5. signed in without the plan is not signed in')
{
  const { result, seen } = await attempt({ scope: 'openid profile email offline_access' })
  eq(result.error?.code, 'ai-chatgpt-login-plan-declined', 'named for what it is')
  eq(result.registration, { ...ACCOUNT, consent: true }, 'the account is remembered as one to ask again')
  eq(seen.revoked.map((r) => [r.token, r.client_id]), [['refresh-1', ISSUED]], 'its tokens are ended')
  const next = await attempt({ account: result.registration })
  eq(next.seen.authorize.prompt, 'consent', 'the next try asks for consent')
  ok(next.seen.authorize.scope.includes('chatgpt.tokens.use.direct'), '… with the full set of scopes')
  eq(next.result.registration, ACCOUNT, '… and once given, not again')
}

// ---------- 6. Renewal and sign-out at OpenAI ----------
console.log('6. renewal: what drops a sign-in and what does not')
const TOKENS = { access: 'a0', refresh: 'r0', expires: NOW - 1, clientId: ISSUED, subject: 'user-1', email: 'leser@example.no' }
{
  const with_ = (answer, log = []) => ({ now: () => NOW, fetch: async (url, init) => (log.push([url, Object.fromEntries(new URLSearchParams(init.body))]), answer()) })
  const log = []
  const good = await oauth.refreshTokens(TOKENS, with_(() => json({ access_token: 'a1', refresh_token: 'r1', expires_in: 1800 }), log))
  eq(good, { ok: true, tokens: { ...TOKENS, access: 'a1', refresh: 'r1', expires: NOW + 1_800_000 } }, 'both tokens are replaced')
  eq(log, [[oauth.TOKEN_URL, { grant_type: 'refresh_token', client_id: ISSUED, refresh_token: 'r0', resource: 'https://api.openai.com/v1' }]], 'asked as the issued client, with no scope')
  const reason = async (answer) => (await oauth.refreshTokens(TOKENS, with_(answer))).reason
  for (const code of ['invalid_grant', 'refresh_token_reused', 'refresh_token_expired', 'refresh_token_invalidated'])
    eq(await reason(() => json({ error: { code } }, 401)), 'expired', `${code}: a new sign-in is needed`)
  eq(await reason(() => json({ error: 'invalid_grant' }, 400)), 'expired', 'the plain OAuth form reads the same')
  eq(await reason(() => json({ error: 'invalid_client' }, 401)), 'refused', 'invalid_client is not a spent token')
  eq(await reason(() => json({}, 503)), 'unreachable', 'a fault on their side')
  eq(await reason(() => json({}, 429)), 'unreachable', 'a crowd')
  eq(await reason(() => { throw new Error('offline') }), 'unreachable', 'offline')
  eq(await reason(() => new Response('<html>portal</html>', { status: 200 })), 'unreachable', 'a hotel’s sign-in page')

  const out = []
  eq(await oauth.revokeTokens(TOKENS, with_(() => new Response(''), out)), true, 'an empty 200 is a confirmed sign-out')
  eq(out, [[oauth.REVOKE_URL, { token: 'r0', token_type_hint: 'refresh_token', client_id: ISSUED }]], 'the refresh token is what is ended')
  let n = 0
  eq(await oauth.revokeTokens(TOKENS, with_(() => (++n < 3 ? json({}, 503) : new Response(''))), [0, 1, 1]), true, 'a fault is tried again')
  n = 0
  eq(await oauth.revokeTokens(TOKENS, with_(() => (n++, json({}, 503))), [0, 1, 1]), false, 'and given up after three')
  eq(n, 3, 'three tries')
  n = 0
  eq(await oauth.revokeTokens(TOKENS, with_(() => (n++, json({}, 400))), [0, 1, 1]), false, 'a refusal is not confirmed')
  eq(n, 1, '… and not asked again')
}

// ---------- 7. One request on the plan ----------
console.log('7. a request turned away: renewed and asked once more')
{
  const lock = join(dir, 'signin.lock')
  const fresh = { ...TOKENS, expires: Date.now() + 3_600_000 }
  const store = (first) => {
    const io = { value: first, read: () => io.value, write: (v) => { io.value = v } }
    return io
  }
  const turned = (r) => r === '401'
  const renewTo = (access) => async (cur) => ({ ok: true, tokens: { ...cur, access, refresh: 'r1', expires: Date.now() + 3_600_000 } })

  let io = store(fresh)
  let asked = []
  let r = await renew.withChatgptTokens(io, async () => { throw new Error('no renewal') }, lock, async (t) => (asked.push(t.access), 'answer'), turned)
  eq([r, asked], [{ ok: true, result: 'answer' }, ['a0']], 'an answer is an answer: asked once, not renewed')

  asked = []
  r = await renew.withChatgptTokens(io, renewTo('a1'), lock, async (t) => (asked.push(t.access), t.access === 'a1' ? 'answer' : '401'), turned)
  eq([r, asked, io.value.refresh], [{ ok: true, result: 'answer' }, ['a0', 'a1'], 'r1'], 'turned away: renewed ahead of time, asked again, and stored')

  asked = []
  io = store(fresh)
  r = await renew.withChatgptTokens(io, renewTo('a1'), lock, async (t) => (asked.push(t.access), '401'), turned)
  eq([r, asked], [{ ok: true, result: '401' }, ['a0', 'a1']], 'turned away twice: handed back, no loop')
  ok(io.value !== null, '… and the sign-in is left alone')

  io = store(fresh)
  r = await renew.withChatgptTokens(io, async () => ({ ok: false, reason: 'expired', detail: '' }), lock, async () => '401', turned)
  eq([r, io.value], [{ ok: false, reason: 'expired' }, null], 'access taken away in ChatGPT: signed out here too')

  io = store(fresh)
  r = await renew.withChatgptTokens(io, async () => ({ ok: false, reason: 'unreachable', detail: 'offline' }), lock, async () => '401', turned)
  ok(!r.ok && r.reason === 'unreachable' && io.value.refresh === 'r0', 'offline in between: the sign-in is kept')

  // Another process renewed it while this request was out
  io = store(fresh)
  asked = []
  r = await renew.withChatgptTokens(io, async () => { throw new Error('no renewal') }, lock, async (t) => {
    asked.push(t.access)
    if (t.access === 'a2') return 'answer'
    io.value = { ...fresh, access: 'a2', refresh: 'r2' }
    return '401'
  }, turned)
  eq([r, asked], [{ ok: true, result: 'answer' }, ['a0', 'a2']], 'a token the other process renewed is used, not renewed over')

  io = store(fresh)
  eq([await renew.endChatgpt(io, async () => true, lock), io.value], [true, null], 'signed out, confirmed')
  io = store(fresh)
  eq([await renew.endChatgpt(io, async () => false, lock), io.value], [false, null], 'signed out here even when OpenAI did not answer, and that is known')
  io = store(null)
  eq(await renew.endChatgpt(io, async () => { throw new Error('nothing to end') }, lock), true, 'nothing stored, nothing to end')
}

// ---------- 8. The accounts kept in the state file ----------
console.log('8. the known accounts: untrusted input, order, labels')
{
  const clean = oauth.sanitizeChatgptClient
  for (const junk of [null, undefined, 'x', 7, [], { accounts: 'x', hostId: 5 }]) eq(clean(junk), { hostId: '', accounts: [] }, `junk ${JSON.stringify(junk)}`)
  eq(clean({ hostId: 'urn:uuid:not-one', accounts: [null, {}, { clientId: 'dynamic_agent_client' }, ACCOUNT, ACCOUNT, { clientId: 'b', subject: 4, consent: 'yes' }], moved: 'yes' }),
    { hostId: '', accounts: [ACCOUNT, { clientId: 'b', subject: '', email: '' }] }, 'only well-formed entries, each once')
  eq(clean({ hostId: HOST, accounts: [{ ...ACCOUNT, consent: true }], moved: true }), { hostId: HOST, accounts: [{ ...ACCOUNT, consent: true }] }, 'a good record comes back whole, a field we do not know dropped')
  const b = { clientId: 'oaiapp_b', subject: 'user-2', email: 'leser@example.no' }
  const c = { clientId: 'oaiapp_c', subject: 'user-3', email: 'andre@example.no' }
  eq(oauth.rememberAccount([ACCOUNT, b], b), [b, ACCOUNT], 'the account just used goes first, once')
  const labels = oauth.accountLabels([b, c, ACCOUNT, { clientId: 'x', subject: '', email: '' }])
  eq(labels, [{ id: 'oaiapp_b', label: 'leser@example.no (1)' }, { id: 'oaiapp_c', label: 'andre@example.no' }, { id: ISSUED, label: 'leser@example.no (2)' }],
    'one address in two workspaces is told apart; an account never seen has no label')
  eq(oauth.accountLabels([ACCOUNT, b]).find((l) => l.id === ISSUED).label, 'leser@example.no (2)', '… and keeps its number whatever the order')
}

rmSync(dir, { recursive: true, force: true })
if (failures) {
  console.error(`\nchatgpt-signin: ${failures} check(s) failed`)
  process.exit(1)
}
console.log('\nchatgpt-signin: all checks passed')
