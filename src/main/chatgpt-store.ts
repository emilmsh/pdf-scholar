// Where the ChatGPT sign-in is kept: sealed with safeStorage (DPAPI /
// Keychain / the Linux keyring) in a file of its own in userData.
//
// Not in the state file, where an API key is: a second process reads AND
// renews it, the windowless native host the browser starts for the extension
// (native-host.ts). The state file is held in memory by the app and written
// whole on every save, so a bundle the host renewed there would be overwritten
// by the app's stale copy at its next save, spent refresh token and all. A
// file of its own is read fresh on every use by both, and written only under
// the lock they share (chatgpt-renew.ts).
//
// Where there is no key store (Linux without a keyring) the bundle is held in
// memory for this process only, as an API key is (ai.ts), and the native
// host, a different process, then finds no sign-in.
import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setChatgptMoved } from './chatgpt-auth'
import type { ChatgptStoreIo, ChatgptTokens } from './chatgpt-renew'
import { getState, mergeAiConfig, saveState } from './storage'

const bundleFile = (): string => join(app.getPath('userData'), 'chatgpt-plan.bin')
/** The sign-in made through Codex CLI's client, until the official flow took
 *  over. Its tokens are of no use to the new one, so it is only ever removed.
 *  A name of its own for the new file, so an older version of the app started
 *  on the same profile neither reads nor drops the new sign-in. */
const oldBundleFile = (): string => join(app.getPath('userData'), 'chatgpt-signin.bin')
export const chatgptLockPath = (): string => join(app.getPath('userData'), 'chatgpt-signin.lock')

/** The bundle as JSON, for this process only, where nothing can be sealed */
let sessionBundle: string | null = null

function readPlain(): string {
  if (sessionBundle !== null) return sessionBundle
  try {
    return safeStorage.decryptString(Buffer.from(readFileSync(bundleFile(), 'utf8').trim(), 'base64'))
  } catch {
    // No file; or sealed by another OS user, or the key store was reset: not
    // ours to read
    return ''
  }
}

export function loadChatgpt(): ChatgptTokens | null {
  const raw = readPlain()
  if (!raw) return null
  try {
    const t = JSON.parse(raw) as ChatgptTokens
    return t.refresh && t.clientId ? t : null
  } catch {
    return null
  }
}

/** Write (or with null, remove) the bundle. Call it holding the lock, through
 *  the functions in chatgpt-renew.ts. */
function writeChatgpt(tokens: ChatgptTokens | null): void {
  const plain = tokens ? JSON.stringify(tokens) : ''
  try {
    if (!safeStorage.isEncryptionAvailable()) {
      sessionBundle = plain || null
      rmSync(bundleFile(), { force: true })
      return
    }
    sessionBundle = null
    if (!plain) {
      rmSync(bundleFile(), { force: true })
      return
    }
    const file = bundleFile()
    mkdirSync(dirname(file), { recursive: true })
    // Atomic: a crash mid-write must not leave half a bundle
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, safeStorage.encryptString(plain).toString('base64'), { mode: 0o600 })
    renameSync(tmp, file)
  } catch (err) {
    console.error('[pdfx] could not store the ChatGPT sign-in:', err)
  }
}

export const chatgptIo: ChatgptStoreIo = { read: loadChatgpt, write: writeChatgpt }

/** App start: a sign-in made the old way is removed, wherever a version put it
 *  (its own file, or the state file before that), and the assistant says why a
 *  new one is needed until there is one. */
export function dropOldChatgptSignIn(): void {
  const state = getState()
  const inState = (state.ai.keys.chatgpt ?? '') !== ''
  const inFile = existsSync(oldBundleFile())
  if (!inState && !inFile) return
  try {
    rmSync(oldBundleFile(), { force: true })
  } catch (err) {
    console.error('[pdfx] could not remove the old ChatGPT sign-in:', err)
  }
  if (inState) {
    state.ai = mergeAiConfig(state.ai, { keys: { chatgpt: '' } })
    saveState()
  }
  if (!loadChatgpt()) setChatgptMoved(true)
}
