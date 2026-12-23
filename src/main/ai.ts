// AI chat IPC for the Electron app (BYO API key). The renderer never sees keys:
// they are encrypted at rest with safeStorage and only decrypted here at call
// time. The provider logic itself (Anthropic native citations, OpenAI/Azure
// prompt quote-contract, mock) lives in the platform-neutral core
// src/shared/ai-chat.ts, shared verbatim with the browser-extension target so
// citation + thinking rules can never drift. This module owns only what is
// genuinely Electron-specific: key encryption, persistence, and the IPC surface.
import { app, ipcMain, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import type {
  AiChatRequest,
  AiChatResult,
  AiCitation,
  AiConfig,
  AiConfigView,
  AiDeltaKind,
  AiProviderId,
  ChatgptLoginResult,
  ChatgptLogoutResult,
  FileError,
  KeyStorageMode
} from '../shared/types'
import { chatgptTurnedAway, runProviderChat } from '../shared/ai-chat'
import { partsAsDeltas } from '../shared/ai-stream'
import { PROVIDER_PROFILES } from '../shared/ai-provider-profile'
import { AI_ERRORS } from '../shared/engine-errors'
import { loginChatgpt, setChatgptMoved } from './chatgpt-auth'
import { accountLabels, refreshTokens, revokeTokens } from './chatgpt-oauth'
import {
  endChatgpt,
  freshChatgptTokens,
  storeChatgptLocked,
  withChatgptTokens,
  type FreshFailure
} from './chatgpt-renew'
import { chatgptIo, chatgptLockPath, dropOldChatgptSignIn, loadChatgpt } from './chatgpt-store'
import { CATALOG_PROVIDERS, catalogStale, refreshCatalog } from '../shared/ai-model-catalog'
import { getState, mergeAiConfig, saveState } from './storage'

const PROVIDERS: AiProviderId[] = [
  'anthropic',
  'openai',
  'chatgpt',
  'azure',
  'openrouter',
  'gemini',
  'xai',
  'mistral',
  'groq',
  'compat',
  'mock'
]

// ---------- Recorded answers, for the screenshot run ----------
//
// The README's two assistant shots are of the same feature on the same paper,
// so the answer behind them only has to be produced ONCE. `PDFX_AI_RECORD=<dir>`
// saves each real answer; `PDFX_AI_FIXTURE=<dir>` replays it. Everything the
// screenshot is actually evidence for still runs live — the chips, the jump to
// the cited sentence, the highlight, the snipped image in the chat — because
// only the provider call is served from disk. So the shots keep working when
// that UI changes, and re-record only when the answer itself should change.
//
// Never available in a shipped app: both are opt-in environment variables AND
// gated on an unpackaged build.
export const devOnlyDir = (name: string): string | null => {
  const dir = process.env[name]
  return dir && !app.isPackaged ? dir : null
}

/** One fixture per kind of request the shoot makes. Keyed by shape, not by the
 *  prompt text, so re-wording a question does not orphan the recording. The
 *  semantic search is shaped exactly like a chat question, which is why the
 *  request carries `purpose` at all — without it the replay would hand the
 *  search the assistant's recorded ANSWER, and the shot would show a results
 *  list built from the wrong recording. */
const fixtureFile = (dir: string, req: AiChatRequest): string =>
  join(
    dir,
    req.messages.some((m) => (m.images?.length ?? 0) > 0)
      ? 'figure.json'
      : req.purpose === 'search'
        ? 'search.json'
        : 'answer.json'
  )

function readFixture(req: AiChatRequest): AiChatResult | null {
  const dir = devOnlyDir('PDFX_AI_FIXTURE')
  if (!dir) return null
  const file = fixtureFile(dir, req)
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as AiChatResult
  } catch {
    return null
  }
}

function writeFixture(req: AiChatRequest, result: AiChatResult): void {
  const dir = devOnlyDir('PDFX_AI_RECORD')
  if (!dir || !('ok' in result) || !result.ok) return
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(fixtureFile(dir, req), JSON.stringify(result, null, 2), 'utf8')
  } catch {
    /* recording is best-effort; the shot itself already has its answer */
  }
}

/** Replay an answer the way the UI met it the first time: streamed. The panel
 *  renders deltas as they arrive and only settles when they stop, so handing it
 *  the whole text at once would photograph a state no reader ever sees. */
async function replay(
  result: AiChatResult,
  emit: (text: string, kind?: AiDeltaKind, citation?: AiCitation) => void
): Promise<AiChatResult> {
  const parts = 'parts' in result ? result.parts : []
  const full = parts.map((p) => p.text).join('')
  const step = Math.max(1, Math.ceil(full.length / 8))
  const chunks = (text: string): string[] =>
    Array.from({ length: Math.ceil(text.length / step) }, (_, i) => text.slice(i * step, (i + 1) * step))
  // Citations ride along per part, as a native stream delivers them
  for (const delta of partsAsDeltas(parts, chunks)) {
    emit(delta.text, delta.kind, delta.citation)
    if (!delta.kind) await new Promise((r) => setTimeout(r, 60))
  }
  return result
}

// ---------- Key storage ----------
//
// Windows and macOS always have a key store, so the normal path is DPAPI /
// Keychain via safeStorage. Linux needs a keyring daemon (gnome-keyring or
// kwallet) and may not have one; `safeStorage.isEncryptionAvailable()` reports
// false there.
//
// In that case we keep the key in memory for the session instead of writing it
// to userData/pdfx-state.json. The app used to store `plain:<base64>` — which is
// not encryption, only an encoding — so a readable file held a live billable
// credential for as long as the user kept it. Forgetting the key on quit is
// worse UX and better security, and it is the most protection the platform
// actually offers: with no OS key store there is nowhere safe to keep a
// key-encryption key either, so anything we derived locally would be
// obfuscation dressed up as encryption.

/** Provider → plaintext key, for the session-only path. Never persisted. */
const sessionKeys = new Map<AiProviderId, string>()

const canUseKeystore = (): boolean => safeStorage.isEncryptionAvailable()

function keyStorageMode(): KeyStorageMode {
  // A surviving `plain:` blob outranks everything else we could say. Migration
  // clears these at startup, but it has to write the state file to do so — if
  // that write failed (read-only profile, full disk), the plaintext is still
  // there and still being read. Reporting the mode we WISH we had would be the
  // one lie this type exists to prevent.
  const keys = getState().ai.keys
  if (PROVIDERS.some((p) => (keys[p] ?? '').startsWith('plain:'))) return 'plaintext'
  if (canUseKeystore()) return 'os-keystore'
  return 'session-only'
}

/** Encrypt for persistence, or null when this platform must not persist. */
function encryptKey(plain: string): string | null {
  if (!plain) return ''
  if (!canUseKeystore()) return null
  return safeStorage.encryptString(plain).toString('base64')
}

function decryptKey(stored: string): string {
  if (!stored) return ''
  // Legacy: written by versions that fell back to plaintext when no keyring was
  // present. Still read so an upgrade does not silently lose the key, but
  // migrateLegacyPlaintextKeys() clears it from disk on the next launch.
  if (stored.startsWith('plain:')) {
    return Buffer.from(stored.slice(6), 'base64').toString('utf-8')
  }
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch {
    return ''
  }
}

/** The usable key for a provider: the session one when we are not persisting,
 *  otherwise whatever is on disk. */
function keyFor(provider: AiProviderId): string {
  const session = sessionKeys.get(provider)
  if (session !== undefined) return session
  return decryptKey(getState().ai.keys[provider] ?? '')
}

/** Take any `plain:` key off disk at startup. Where a key store exists we
 *  re-encrypt it properly; where none does we move it into memory for this
 *  session. Either way the plaintext stops sitting in a readable file — a
 *  security fix that applies to keys stored by older versions. */
function migrateLegacyPlaintextKeys(): void {
  const ai = getState().ai
  const rewritten: Partial<Record<AiProviderId, string>> = {}
  let changed = false
  for (const p of PROVIDERS) {
    const stored = ai.keys[p] ?? ''
    if (!stored.startsWith('plain:')) continue
    const plain = Buffer.from(stored.slice(6), 'base64').toString('utf-8')
    if (canUseKeystore()) {
      rewritten[p] = safeStorage.encryptString(plain).toString('base64')
    } else {
      sessionKeys.set(p, plain)
      rewritten[p] = ''
    }
    changed = true
  }
  if (!changed) return
  const state = getState()
  state.ai = mergeAiConfig(state.ai, { keys: rewritten })
  saveState()
  console.log(
    `[pdfx] migrated ${Object.keys(rewritten).length} plaintext API key(s) off disk (${keyStorageMode()})`
  )
}

// ---------- ChatGPT sign-in ----------
//
// The token bundle is sealed with safeStorage like an API key, but in a file
// of its own (chatgpt-store.ts) — the native host the extension borrows the
// sign-in through reads and renews it too, under a lock both take
// (chatgpt-renew.ts). Who the app is to OpenAI (this host's id, the accounts
// it has a client id for) is in the state file and outlives a sign-out.
// The bundle is never shown, and never settable from the renderer
// (ai:set-config skips it).

function chatgptFailure(r: FreshFailure): FileError {
  switch (r.reason) {
    case 'signed-out':
      return getState().chatgptClient.moved ? AI_ERRORS.chatgptMoved : AI_ERRORS.chatgptSignedOut
    case 'expired':
      return AI_ERRORS.chatgptSessionExpired
    case 'refused':
      return AI_ERRORS.chatgptRefused(r.detail)
    case 'unreachable':
      return AI_ERRORS.endpointUnreachable('auth.openai.com', r.detail)
  }
}

function forgetPlanModels(): void {
  const { chatgpt: _gone, ...rest } = getState().modelCatalog
  getState().modelCatalog = rest
}

function configView(): AiConfigView {
  const ai = getState().ai
  const hasKey = {} as Record<AiProviderId, boolean>
  // "Has a key" means the key is actually usable — a blob that fails DPAPI
  // decryption must show as not-set so the user re-enters it, instead of the
  // settings claiming a key exists while every request fails.
  for (const p of PROVIDERS) hasKey[p] = PROVIDER_PROFILES[p].keyRequired ? keyFor(p) !== '' : true
  // compat's key really is optional, so "has key" means "ready to use":
  // endpoint + model id configured. Drives the same UI the key flags drive
  // (model-menu enabling, the add-a-key callout, the settings auto-switch).
  hasKey.compat = ai.compat.baseUrl.trim() !== '' && ai.models.compat.trim() !== ''
  const chatgpt = loadChatgpt()
  hasKey.chatgpt = chatgpt !== null
  const labels = accountLabels(getState().chatgptClient.accounts)
  return {
    provider: ai.provider,
    models: { ...ai.models },
    azure: { ...ai.azure },
    compat: { ...ai.compat },
    thinking: ai.thinking,
    access: ai.access,
    hasKey,
    keyStorage: keyStorageMode(),
    keysSupported: true,
    catalog: getState().modelCatalog,
    chatgpt: {
      supported: true,
      account: chatgpt
        ? (labels.find((a) => a.id === chatgpt.clientId)?.label ?? (chatgpt.email || chatgpt.subject))
        : '',
      borrowed: false,
      known: labels,
      moved: !chatgpt && getState().chatgptClient.moved === true
    }
  }
}

// ---------- IPC ----------

/** In-flight chats keyed by `${webContents.id}:${requestId}` — the renderer's
 *  request counter is per WINDOW, so two windows (a viewer and a detached
 *  assistant, or simply two app windows) can mint the same id. Keying on the
 *  id alone let one window's abort kill the other window's request. */
const activeRequests = new Map<string, AbortController>()

export function registerAiIpc(): void {
  // Before anything can read a key: get any legacy plaintext off disk.
  migrateLegacyPlaintextKeys()
  dropOldChatgptSignIn()

  ipcMain.handle('ai:get-config', () => configView())

  ipcMain.handle(
    'ai:set-config',
    (_e, patch: Partial<AiConfig> & { keys?: Partial<Record<AiProviderId, string>> }) => {
      const state = getState()
      const encryptedKeys: Partial<Record<AiProviderId, string>> = {}
      if (patch.keys) {
        for (const p of PROVIDERS) {
          // The ChatGPT bundle is written by the sign-in only
          if (p === 'chatgpt') continue
          const value = patch.keys[p]
          // Empty/blank means "no change" — there is no remove-key UI, and
          // treating '' as a wipe is how stored keys get lost by accident
          if (value === undefined || value.trim() === '') continue
          const trimmed = value.trim()
          const sealed = encryptKey(trimmed)
          if (sealed === null) {
            // No key store on this platform: hold it for the session and make
            // sure nothing lands on disk for this provider.
            sessionKeys.set(p, trimmed)
            encryptedKeys[p] = ''
          } else {
            encryptedKeys[p] = sealed
          }
        }
      }
      state.ai = mergeAiConfig(state.ai, {
        provider: patch.provider,
        models: patch.models,
        azure: patch.azure,
        compat: patch.compat,
        thinking: patch.thinking,
        access: patch.access,
        keys: encryptedKeys
      })
      saveState()
      return configView()
    }
  )

  // Refresh the live model catalog from every provider with a usable key.
  // TTL-gated inside refreshCatalog unless forced, so the UI can call this on
  // every settings/menu open without hammering the providers; failures keep
  // the previous snapshot and are invisible here by design.
  ipcMain.handle('ai:refresh-models', async (_e, force: boolean) => {
    const state = getState()
    const compatBase = state.ai.compat.baseUrl.trim()
    // Which models the PLAN serves is asked with the plan's own token
    const plan =
      loadChatgpt() && (force === true || catalogStale(state.modelCatalog, 'chatgpt'))
        ? await freshChatgptTokens(chatgptIo, refreshTokens, chatgptLockPath())
        : null
    const next = await refreshCatalog(
      state.modelCatalog,
      {
        anthropic: { key: keyFor('anthropic') },
        openai: { key: keyFor('openai') },
        ...(plan?.ok ? { chatgpt: { key: plan.tokens.access } } : {}),
        openrouter: { key: keyFor('openrouter') },
        gemini: { key: keyFor('gemini') },
        xai: { key: keyFor('xai') },
        mistral: { key: keyFor('mistral') },
        groq: { key: keyFor('groq') },
        ...(compatBase ? { compat: { baseUrl: compatBase, key: keyFor('compat') || undefined } } : {})
      },
      force === true
    )
    if (CATALOG_PROVIDERS.some((p) => next[p] !== state.modelCatalog[p])) {
      state.modelCatalog = next
      saveState()
    }
    return configView()
  })

  ipcMain.handle('ai:chat', async (e: IpcMainInvokeEvent, req: AiChatRequest): Promise<AiChatResult> => {
    // The dead-man switch, checked before ANYTHING else (even the dev-only
    // fixture replay): with access 'off' this handler is the guarantee that no
    // request leaves the machine, whatever the renderer thought it was doing.
    if (getState().ai.access === 'off') return AI_ERRORS.disabled
    const sender = e.sender
    const controller = new AbortController()
    const requestKey = `${sender.id}:${req.requestId}`
    activeRequests.set(requestKey, controller)
    const emit = (text: string, kind?: AiDeltaKind, citation?: AiCitation): void => {
      if (!sender.isDestroyed()) sender.send('ai:delta', req.requestId, text, kind, citation)
    }
    try {
      const recorded = readFixture(req)
      if (recorded) return await replay(recorded, emit)
      const ai = getState().ai
      const key = keyFor(ai.provider)
      if (ai.provider !== 'chatgpt' && PROVIDER_PROFILES[ai.provider].keyRequired && !key) {
        // Three different reasons, three different remedies: a stored blob that
        // will not decrypt (DPAPI ties encryption to the OS user, so credential
        // changes or a copied profile invalidate it), a session-only key that
        // this launch has not been given yet, or simply never entered.
        if (ai.keys[ai.provider] !== '') return AI_ERRORS.keyUndecryptable
        return keyStorageMode() === 'session-only' ? AI_ERRORS.keySessionOnly : AI_ERRORS.keyMissing
      }
      const ask = (bearer: string): Promise<AiChatResult> =>
        runProviderChat({
          provider: ai.provider,
          key: bearer,
          models: ai.models,
          azure: ai.azure,
          compat: ai.compat,
          userAgent: `PDF-Scholar/${app.getVersion()}`,
          thinking: ai.thinking,
          catalog: getState().modelCatalog,
          req,
          emit,
          signal: controller.signal
        })
      let result: AiChatResult
      if (ai.provider === 'chatgpt') {
        const r = await withChatgptTokens(
          chatgptIo,
          refreshTokens,
          chatgptLockPath(),
          (tokens) => ask(tokens.access),
          chatgptTurnedAway
        )
        if (!r.ok) return chatgptFailure(r)
        result = r.result
      } else {
        result = await ask(key)
      }
      writeFixture(req, result)
      return result
    } finally {
      activeRequests.delete(requestKey)
    }
  })

  // The browser sign-in. On success the provider switches to 'chatgpt' — the
  // one thing a user who just signed in wants — and the view comes back.
  ipcMain.handle('ai:chatgpt-login', async (_e, account?: unknown): Promise<ChatgptLoginResult> => {
    const result = await loginChatgpt(typeof account === 'string' ? account : undefined)
    if (!result.ok) return result.error
    await storeChatgptLocked(chatgptIo, result.tokens, chatgptLockPath())
    setChatgptMoved(false)
    const state = getState()
    state.ai = mergeAiConfig(state.ai, { provider: 'chatgpt' })
    // Another account may be served other models
    forgetPlanModels()
    saveState()
    return { ok: true, config: configView() }
  })

  ipcMain.handle('ai:chatgpt-logout', async (): Promise<ChatgptLogoutResult> => {
    const confirmed = await endChatgpt(chatgptIo, (t) => revokeTokens(t), chatgptLockPath())
    forgetPlanModels()
    saveState()
    return { config: configView(), confirmed }
  })

  ipcMain.on('ai:abort', (e, requestId: number) => {
    activeRequests.get(`${e.sender.id}:${requestId}`)?.abort()
  })
}
