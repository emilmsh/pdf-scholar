// A usable ChatGPT access token, renewed when it is (nearly) out of date —
// shared by the app's assistant (src/main/ai.ts) and the native host the
// browser extension borrows the sign-in through (src/main/native-host.ts).
//
// The refresh token ROTATES: renewing spends it and hands back a new one. Two
// processes renewing from the same stored bundle would leave the loser
// holding a spent token, and a refused refresh reads as «signed out» — the
// loser would wipe a perfectly good sign-in. So a renewal happens under a
// lock in userData that both processes take (file-lock.ts), and the bundle is
// read AGAIN once the lock is held: the other process may have renewed it
// while this one waited, and then there is nothing left to do.
//
// No Electron here (the sealed store is passed in), so the test can run two
// of these in two Node processes against one folder.
import { withFileLock } from './file-lock'

/** What the store keeps (sealed) — see chatgpt-oauth.ts for where it comes from */
export interface ChatgptTokens {
  access: string
  refresh: string
  /** Epoch ms when `access` stops working */
  expires: number
  /** The client id OpenAI issued THIS install for this account. The tokens are
   *  renewed and ended with it, and with no other. */
  clientId: string
  /** The account's identity, from its verified ID token */
  subject: string
  /** For the settings row («Logget inn som …»); '' when the token has none */
  email: string
}

export type RefreshResult =
  | { ok: true; tokens: ChatgptTokens }
  /** expired: the refresh token is spent, revoked or too old. refused: OpenAI
   *  said no to something else (this client, say). unreachable: no answer, or
   *  a fault on their side. Only the first drops the sign-in. */
  | { ok: false; reason: 'expired' | 'refused' | 'unreachable'; detail: string }

export interface ChatgptStoreIo {
  read(): ChatgptTokens | null
  write(tokens: ChatgptTokens | null): void
}

export type FreshFailure =
  /** No bundle stored (never signed in, signed out, or not readable here) */
  | { ok: false; reason: 'signed-out' }
  /** The refresh token was refused; the bundle has been dropped */
  | { ok: false; reason: 'expired' }
  /** Renewal failed some other way; the bundle is untouched */
  | { ok: false; reason: 'refused' | 'unreachable'; detail: string }
export type FreshResult = { ok: true; tokens: ChatgptTokens } | FreshFailure

/** Renew this long before the access token runs out, so a request that
 *  takes a while is not refused half-way */
export const RENEW_MARGIN_MS = 60_000

const usable = (t: ChatgptTokens, now: number): boolean => t.access !== '' && t.expires > now + RENEW_MARGIN_MS

export async function freshChatgptTokens(
  io: ChatgptStoreIo,
  refresh: (current: ChatgptTokens) => Promise<RefreshResult>,
  lockPath: string,
  now: () => number = Date.now
): Promise<FreshResult> {
  const current = io.read()
  if (!current) return { ok: false, reason: 'signed-out' }
  if (usable(current, now())) return { ok: true, tokens: current }
  return withFileLock(lockPath, async (): Promise<FreshResult> => {
    // The other process may have renewed it while we waited
    const latest = io.read()
    if (!latest) return { ok: false, reason: 'signed-out' }
    if (usable(latest, now())) return { ok: true, tokens: latest }
    const r = await refresh(latest)
    if (r.ok) {
      io.write(r.tokens)
      return { ok: true, tokens: r.tokens }
    }
    if (r.reason === 'expired') {
      io.write(null)
      return { ok: false, reason: 'expired' }
    }
    return { ok: false, reason: r.reason, detail: r.detail }
  })
}

/** Run one request on the plan. OpenAI tells nobody when the reader takes the
 *  app's access away in ChatGPT's settings, so a token that should have lasted
 *  can be refused: then it is renewed ahead of time and the request asked once
 *  more. A renewal that is refused too is the answer (signed out, and the bundle
 *  dropped); a request that is refused twice is handed back as it stands. */
export async function withChatgptTokens<T>(
  io: ChatgptStoreIo,
  refresh: (current: ChatgptTokens) => Promise<RefreshResult>,
  lockPath: string,
  run: (tokens: ChatgptTokens) => Promise<T>,
  turnedAway: (result: T) => boolean
): Promise<{ ok: true; result: T } | FreshFailure> {
  const first = await freshChatgptTokens(io, refresh, lockPath)
  if (!first.ok) return first
  const result = await run(first.tokens)
  if (!turnedAway(result)) return { ok: true, result }
  await withFileLock(lockPath, async () => {
    const latest = io.read()
    // Only the token that was refused: another process may have renewed it
    if (latest?.access === first.tokens.access) io.write({ ...latest, expires: 0 })
  })
  const second = await freshChatgptTokens(io, refresh, lockPath)
  if (!second.ok) return second
  return { ok: true, result: await run(second.tokens) }
}

/** Sign out: end the session at OpenAI, then forget it here whatever came of
 *  that. False = OpenAI did not confirm, and the reader is told. Under the
 *  lock, so the token that is ended is the one that is stored. */
export function endChatgpt(
  io: ChatgptStoreIo,
  revoke: (tokens: ChatgptTokens) => Promise<boolean>,
  lockPath: string
): Promise<boolean> {
  return withFileLock(lockPath, async () => {
    const tokens = io.read()
    try {
      return tokens ? await revoke(tokens) : true
    } finally {
      io.write(null)
    }
  })
}

/** Store a bundle (a sign-in) under the same lock, so a sign-in can
 *  never be overwritten by a renewal of the bundle it replaced */
export function storeChatgptLocked(io: ChatgptStoreIo, tokens: ChatgptTokens | null, lockPath: string): Promise<void> {
  return withFileLock(lockPath, async () => io.write(tokens))
}
