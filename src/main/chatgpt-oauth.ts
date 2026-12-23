// «Sign in with ChatGPT» for open-source apps that run on the reader's own
// machine: the OAuth flow itself, as OpenAI documents it
// (developers.openai.com/siwc/token-sharing-open-source, read 2026-12-23).
// It replaced the borrowed Codex CLI client the app used until then.
//
// How it goes: every install is a client of its own. The first sign-in with an
// account asks as `dynamic_agent_client`, naming the app and this host, and the
// callback hands back the client id OpenAI issued for that account here. That
// id is what every later sign-in, exchange, renewal and revocation uses. The
// reader's browser does the signing in; the answer comes to a port on
// 127.0.0.1 that is open only while a sign-in is waiting.
//
// No Electron here: opening the browser, the pages it lands on, the network and
// the clock are passed in, so `test:chatgpt-signin` runs the whole flow against
// a scripted OpenAI. chatgpt-auth.ts is the Electron half.
//
// OpenAI's own DevKit for this is under a noncommercial, share-alike licence.
// This file is written from the documentation alone; keep it that way.
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto'
import type { FileError } from '../shared/types'
import { CHATGPT_LOGIN_ERRORS } from '../shared/engine-errors'
import type { ChatgptTokens, RefreshResult } from './chatgpt-renew'

export const ISSUER = 'https://auth.openai.com'
export const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`
export const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`
export const REVOKE_URL = `${ISSUER}/api/accounts/oauth/revoke`
export const JWKS_URL = `${ISSUER}/.well-known/jwks.json`
export const RESOURCE = 'https://api.openai.com/v1'
/** Who asks the FIRST time; never stored, never used at the token endpoint */
export const REGISTRATION_CLIENT = 'dynamic_agent_client'
/** Our actual name, the same in every install. Shown to the reader. */
export const APP_NAME = 'PDF Scholar'
/** The one scope that lets requests run on the plan. A sign-in can succeed
 *  without it: the reader may untick it on OpenAI's page. */
export const PLAN_SCOPE = 'chatgpt.tokens.use.direct'
export const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`
const CALLBACK_PATH = '/auth/callback'
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000
/** Bounded: a renewal runs holding the lock the native host shares */
const REQUEST_TIMEOUT_MS = 20_000

/** An account OpenAI has issued this install a client id for. Kept through a
 *  sign-out, so signing in again does not register the app once more. */
export interface ChatgptRegistration {
  clientId: string
  /** The ID token's `sub`; '' when registration stopped before it was read */
  subject: string
  /** For telling two accounts apart in the settings; not an identity */
  email: string
  /** The last sign-in did not grant the plan: ask for consent again */
  consent?: boolean
}

export interface OauthDeps {
  fetch: typeof fetch
  now: () => number
}

const LIVE: OauthDeps = { fetch: (...a) => fetch(...a), now: Date.now }

interface TokenResponse {
  id_token?: string
  access_token?: string
  refresh_token?: string
  expires_in?: number
  scope?: string
}

const b64url = (buf: Buffer): string => buf.toString('base64url')

const errText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const postForm = (deps: OauthDeps, url: string, params: Record<string, string>, ms = REQUEST_TIMEOUT_MS): Promise<Response> =>
  deps.fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(ms)
  })

/** The machine-readable code of a refusal: OAuth's `{error: "code"}` or the
 *  API's `{error: {code}}`; '' when the body names none */
export function oauthErrorCode(body: string): string {
  try {
    const e = (JSON.parse(body) as { error?: string | { code?: unknown } }).error
    if (typeof e === 'string') return e
    return typeof e?.code === 'string' ? e.code : ''
  } catch {
    return ''
  }
}

// ---------- Renewal ----------

/** The refresh token itself is of no more use; only a new sign-in helps */
const SPENT = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused'
])

export async function refreshTokens(current: ChatgptTokens, deps: OauthDeps = LIVE): Promise<RefreshResult> {
  let res: Response
  let text: string
  try {
    res = await postForm(deps, TOKEN_URL, {
      grant_type: 'refresh_token',
      client_id: current.clientId,
      refresh_token: current.refresh,
      resource: RESOURCE
    })
    text = await res.text()
  } catch (err) {
    return { ok: false, reason: 'unreachable', detail: errText(err) }
  }
  if (!res.ok) {
    const code = oauthErrorCode(text)
    const detail = `HTTP ${res.status}: ${code || text.slice(0, 200)}`
    if (SPENT.has(code)) return { ok: false, reason: 'expired', detail }
    // Theirs to mend, or a crowd: nothing is wrong with what we hold
    if (res.status >= 500 || res.status === 429 || res.status === 408) return { ok: false, reason: 'unreachable', detail }
    return { ok: false, reason: 'refused', detail }
  }
  let t: TokenResponse
  try {
    t = JSON.parse(text) as TokenResponse
  } catch {
    return { ok: false, reason: 'unreachable', detail: 'unreadable token response' }
  }
  if (!t.access_token) return { ok: false, reason: 'unreachable', detail: 'no access token in the response' }
  return {
    ok: true,
    tokens: {
      ...current,
      access: t.access_token,
      // It rotates: the one just spent is kept only if no new one came
      refresh: t.refresh_token || current.refresh,
      expires: deps.now() + (t.expires_in ?? 3600) * 1000
    }
  }
}

// ---------- Sign-out ----------

/** End the session at OpenAI. False = not confirmed, and the reader is told so.
 *  Three short tries: it runs under the sign-in's lock, so well inside the age
 *  at which another process takes that lock over. */
export async function revokeTokens(
  tokens: Pick<ChatgptTokens, 'refresh' | 'clientId'>,
  deps: OauthDeps = LIVE,
  pauses: readonly number[] = [0, 500, 1500]
): Promise<boolean> {
  for (const pause of pauses) {
    if (pause) await new Promise((r) => setTimeout(r, pause))
    try {
      const res = await postForm(
        deps,
        REVOKE_URL,
        { token: tokens.refresh, token_type_hint: 'refresh_token', client_id: tokens.clientId },
        8_000
      )
      if (res.ok) return true
      // Refused outright: asking again would be refused again
      if (res.status < 500 && res.status !== 429) return false
    } catch {
      /* offline: try once more */
    }
  }
  return false
}

// ---------- The ID token ----------

interface IdClaims {
  iss?: unknown
  aud?: unknown
  azp?: unknown
  exp?: unknown
  nonce?: unknown
  sub?: unknown
  email?: unknown
}

const jsonPart = (part: string | undefined): unknown => JSON.parse(Buffer.from(part ?? '', 'base64url').toString('utf8'))

/** Who signed in, from an ID token that is OpenAI's, for this client and this
 *  very attempt. Throws on anything else: nothing unverified is stored. */
export async function verifyIdToken(
  token: string,
  want: { clientId: string; nonce: string },
  deps: OauthDeps = LIVE
): Promise<{ subject: string; email: string }> {
  const [h, p, s, extra] = token.split('.')
  if (!h || !p || !s || extra !== undefined) throw new Error('malformed ID token')
  const header = jsonPart(h) as { alg?: unknown; kid?: unknown }
  // The one algorithm OpenAI signs with; «none» and HMAC are never ours to try
  if (header.alg !== 'RS256') throw new Error('unexpected ID token algorithm')
  const res = await deps.fetch(JWKS_URL, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`signing keys: HTTP ${res.status}`)
  const keys = ((await res.json()) as { keys?: { kty?: string; kid?: string; n?: string; e?: string }[] }).keys ?? []
  const jwk = keys.find((k) => k.kty === 'RSA' && k.kid === header.kid)
  if (!jwk) throw new Error('unknown ID token signing key')
  const key = createPublicKey({ key: jwk, format: 'jwk' })
  if (!verify('RSA-SHA256', Buffer.from(`${h}.${p}`), key, Buffer.from(s, 'base64url')))
    throw new Error('ID token signature does not match')
  const c = jsonPart(p) as IdClaims
  if (c.iss !== ISSUER) throw new Error('ID token from another issuer')
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud]
  if (!aud.includes(want.clientId) || (aud.length > 1 && c.azp !== want.clientId))
    throw new Error('ID token for another client')
  // A minute's grace for this machine's clock
  if (typeof c.exp !== 'number' || c.exp * 1000 < deps.now() - 60_000) throw new Error('ID token has expired')
  if (c.nonce !== want.nonce) throw new Error('ID token from another sign-in')
  if (typeof c.sub !== 'string' || !c.sub) throw new Error('ID token names no account')
  return { subject: c.sub, email: typeof c.email === 'string' ? c.email : '' }
}

// ---------- The browser sign-in ----------

export function authorizeUrl(p: {
  hostId: string
  /** The account to sign in to again; null registers this install for a new one */
  account: ChatgptRegistration | null
  redirectUri: string
  state: string
  nonce: string
  challenge: string
}): string {
  const q = new URLSearchParams({
    client_id: p.account?.clientId ?? REGISTRATION_CLIENT,
    // The name goes with a new registration only
    ...(p.account ? {} : { agent_name_hint: APP_NAME }),
    ext_agent_host_id: p.hostId,
    ...(p.account?.email ? { login_hint: p.account.email } : {}),
    // Only after a sign-in that left the plan out, never routinely
    ...(p.account?.consent ? { prompt: 'consent' } : {}),
    response_type: 'code',
    redirect_uri: p.redirectUri,
    scope: SCOPES,
    resource: RESOURCE,
    state: p.state,
    nonce: p.nonce,
    code_challenge_method: 'S256',
    code_challenge: p.challenge
  })
  return `${AUTHORIZE_URL}?${q.toString()}`
}

/** What the browser is shown once OpenAI has sent it back */
export type CallbackPage = 'cancelled' | 'invalid' | 'signedIn' | 'failed'

export interface SignInOptions {
  hostId: string
  account: ChatgptRegistration | null
  openBrowser: (url: string) => void
  page: (kind: CallbackPage) => string
  /** Aborting it is «cancel»: a second click on the button starts over */
  signal?: AbortSignal
  timeoutMs?: number
  deps?: OauthDeps
}

export type SignInResult =
  | { ok: true; tokens: ChatgptTokens; registration: ChatgptRegistration }
  /** `registration`: OpenAI issued (or already had) a client id, and the next
   *  attempt must use it rather than register again */
  | { ok: false; error: FileError; registration?: ChatgptRegistration }

/** From the code in the callback to a stored-ready bundle */
async function redeem(
  opts: SignInOptions,
  deps: OauthDeps,
  p: { code: string; clientId: string; redirectUri: string; verifier: string; nonce: string }
): Promise<SignInResult> {
  const known: ChatgptRegistration = opts.account ?? { clientId: p.clientId, subject: '', email: '' }
  const failed = (detail: string): SignInResult => ({
    ok: false,
    error: CHATGPT_LOGIN_ERRORS.failed(detail),
    registration: known
  })
  try {
    const res = await postForm(deps, TOKEN_URL, {
      grant_type: 'authorization_code',
      client_id: p.clientId,
      code: p.code,
      code_verifier: p.verifier,
      redirect_uri: p.redirectUri,
      resource: RESOURCE
    })
    const text = await res.text()
    if (!res.ok) return failed(`HTTP ${res.status}: ${oauthErrorCode(text) || text.slice(0, 200)}`)
    const t = JSON.parse(text) as TokenResponse
    if (!t.access_token || !t.id_token) return failed('incomplete token response')
    const who = await verifyIdToken(t.id_token, { clientId: p.clientId, nonce: p.nonce }, deps)
    // Tokens we are not going to keep are ended, not just forgotten
    const discard = async (): Promise<void> => {
      if (t.refresh_token) await revokeTokens({ refresh: t.refresh_token, clientId: p.clientId }, deps, [0])
    }
    if (known.subject && known.subject !== who.subject) {
      await discard()
      return { ok: false, error: CHATGPT_LOGIN_ERRORS.otherAccount, registration: known }
    }
    const registration: ChatgptRegistration = {
      clientId: p.clientId,
      subject: who.subject,
      email: who.email || known.email
    }
    if (!(t.scope ?? '').split(/\s+/).includes(PLAN_SCOPE)) {
      await discard()
      return { ok: false, error: CHATGPT_LOGIN_ERRORS.planDeclined, registration: { ...registration, consent: true } }
    }
    if (!t.refresh_token) return failed('no refresh token')
    return {
      ok: true,
      registration,
      tokens: {
        access: t.access_token,
        refresh: t.refresh_token,
        expires: deps.now() + (t.expires_in ?? 3600) * 1000,
        clientId: p.clientId,
        subject: registration.subject,
        email: registration.email
      }
    }
  } catch (err) {
    return failed(errText(err))
  }
}

/** Run the whole browser sign-in: listen, open the browser, wait for it to come
 *  back, redeem the code. Resolves within `timeoutMs` whatever happens. */
export async function signIn(opts: SignInOptions): Promise<SignInResult> {
  const deps = opts.deps ?? LIVE
  const verifier = b64url(randomBytes(32))
  const state = b64url(randomBytes(32))
  const nonce = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())

  return new Promise((resolve) => {
    let settled = false
    /** The one callback that is ours is being handled; nothing else gets in */
    let taken = false
    let redirectUri = ''
    const cancel = (): void => finish({ ok: false, error: CHATGPT_LOGIN_ERRORS.cancelled })
    const finish = (result: SignInResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', cancel)
      server.close()
      resolve(result)
    }

    const handler = (req: IncomingMessage, res: ServerResponse): void => {
      const url = new URL(req.url ?? '/', redirectUri)
      if (req.method !== 'GET' || url.pathname !== CALLBACK_PATH) {
        res.writeHead(404, { connection: 'close' }).end()
        return
      }
      const html = (status: number, kind: CallbackPage): void => {
        res
          .writeHead(status, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'referrer-policy': 'no-referrer',
            connection: 'close'
          })
          .end(opts.page(kind))
      }
      const q = url.searchParams
      // First of all, and for a refusal as well: a callback without OUR state
      // is not our sign-in. Anything on this machine can call a local port, so
      // it is turned away and the wait goes on.
      if (taken || q.get('state') !== state) {
        html(400, 'invalid')
        return
      }
      taken = true
      const error = q.get('error')
      if (error) {
        html(200, 'cancelled')
        finish({
          ok: false,
          error:
            error === 'access_denied'
              ? CHATGPT_LOGIN_ERRORS.cancelled
              : CHATGPT_LOGIN_ERRORS.failed(q.get('error_description') ?? error)
        })
        return
      }
      const code = q.get('code')
      const issued = q.get('client_id')
      const refuse = (detail: string): void => {
        html(400, 'failed')
        finish({ ok: false, error: CHATGPT_LOGIN_ERRORS.failed(detail) })
      }
      if (!code) return refuse('no code in the callback')
      if (opts.account) {
        // May be left out for an account we know; another one is not an answer
        // to what we asked
        if (issued && issued !== opts.account.clientId) return refuse('the callback named another client')
      } else if (!issued || issued === REGISTRATION_CLIENT) {
        return refuse('registration incomplete: no client id was issued')
      }
      const clientId = opts.account?.clientId ?? issued!
      void redeem(opts, deps, { code, clientId, redirectUri, verifier, nonce }).then((result) => {
        // The browser is told how it really went, not that it began well
        html(200, result.ok ? 'signedIn' : 'failed')
        // Cancelled while the code was being redeemed: nobody will keep these
        if (settled && result.ok) void revokeTokens(result.tokens, deps)
        finish(result)
      })
    }

    const server: Server = createServer(handler)
    const timer = setTimeout(cancel, opts.timeoutMs ?? LOGIN_TIMEOUT_MS)
    server.once('error', (err) =>
      finish({ ok: false, error: CHATGPT_LOGIN_ERRORS.failed(`could not listen on 127.0.0.1: ${errText(err)}`) })
    )
    if (opts.signal?.aborted) return cancel()
    opts.signal?.addEventListener('abort', cancel)
    // Loopback only, by address as OpenAI requires (never «localhost»), and on
    // whichever port is free: only the port may differ between sign-ins
    server.listen(0, '127.0.0.1', () => {
      if (settled) return
      redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}${CALLBACK_PATH}`
      opts.openBrowser(authorizeUrl({ hostId: opts.hostId, account: opts.account, redirectUri, state, nonce, challenge }))
    })
  })
}

// ---------- The accounts this install knows ----------

/** What survives a sign-out: this host's id and the accounts it has a client id
 *  for, the last one used first. No tokens. Kept in the state file. */
export interface ChatgptClient {
  hostId: string
  accounts: ChatgptRegistration[]
  /** Signed in the old way (through Codex's client) before the change, and not
   *  since: say why a new sign-in is needed. Gone at the next sign-in. */
  moved?: boolean
}

const HOST_ID_RE = /^urn:uuid:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const str = (v: unknown, max = 400): string => (typeof v === 'string' && v.length <= max ? v : '')

/** A stored record is untrusted input like the rest of the state file */
export function sanitizeChatgptClient(v: unknown): ChatgptClient {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const accounts: ChatgptRegistration[] = []
  for (const a of Array.isArray(o.accounts) ? o.accounts.slice(0, 20) : []) {
    const r = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>
    const clientId = str(r.clientId)
    if (!clientId || clientId === REGISTRATION_CLIENT || accounts.some((x) => x.clientId === clientId)) continue
    accounts.push({
      clientId,
      subject: str(r.subject),
      email: str(r.email),
      ...(r.consent === true ? { consent: true } : {})
    })
  }
  const hostId = str(o.hostId)
  return { hostId: HOST_ID_RE.test(hostId) ? hostId : '', accounts, ...(o.moved === true ? { moved: true } : {}) }
}

/** The account just used, first; one entry per client id */
export const rememberAccount = (accounts: ChatgptRegistration[], used: ChatgptRegistration): ChatgptRegistration[] => [
  used,
  ...accounts.filter((a) => a.clientId !== used.clientId)
]

/** What the settings call each known account: its e-mail, numbered where two
 *  registrations share one (one address in two workspaces) */
export function accountLabels(accounts: ChatgptRegistration[]): { id: string; label: string }[] {
  // Numbered by client id, not by the order of use, so a label stays put
  const twins = (a: ChatgptRegistration): string[] =>
    accounts.filter((b) => b.email === a.email).map((b) => b.clientId).sort()
  return accounts
    .filter((a) => a.email)
    .map((a) => {
      const same = twins(a)
      return { id: a.clientId, label: same.length > 1 ? `${a.email} (${same.indexOf(a.clientId) + 1})` : a.email }
    })
}
