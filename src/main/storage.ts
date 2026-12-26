import { app } from 'electron'
import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type {
  AiConfig,
  AiModelCatalog,
  AiProviderId,
  DocBookmark,
  LibraryFolder,
  Patch,
  ReadingPosition,
  RecentFile,
  Settings
} from '../shared/types'
import { DEFAULT_AI_MODELS, DEFAULT_SETTINGS } from '../shared/defaults'
import { settingsFromStored } from '../shared/themes'
import { sanitizeMcpPolicy, type McpPolicy } from '../shared/mcp'
import { normalizeRecents, pinRecent, recordRecent, removeRecent, restoreRecent } from '../shared/recents'
import {
  addToFolders,
  applyFolderOp,
  normalizeFolders,
  pruneFolderRefs,
  sanitizeFolderOp
} from '../shared/library-folders'
import { sanitizeSession, type StoredSession } from '../shared/session'
import { sanitizeFingerprints } from '../shared/doc-identity'
import { seedAuthor } from '../shared/annot-author'
import { claimNews } from '../shared/news'
import { sanitizeUpdateMemory, type UpdateMemory } from '../shared/update-channel'
import { sanitizeChatgptClient, type ChatgptClient } from './chatgpt-oauth'
export type { Settings }

export interface StoredAiConfig extends AiConfig {
  /** API keys, encrypted with safeStorage, base64-encoded ('' = not set) */
  keys: Record<AiProviderId, string>
}

export interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized?: boolean
}

export interface AppState {
  recents: RecentFile[]
  /** The library's folders (shared/library-folders.ts); what is in each is
   *  recorded on the recents entries */
  libraryFolders: LibraryFolder[]
  positions: Record<string, ReadingPosition>
  /** Per-file page bookmarks, keyed by the same path as `positions` */
  bookmarks: Record<string, DocBookmark[]>
  /** Each opened file's /ID[0] (shared/doc-identity.ts, issue #46): what lets
   *  a moved or renamed file's records follow it to its new path */
  fingerprints: Record<string, string>
  settings: Settings
  ai: StoredAiConfig
  /** Live model lists cached from the providers (see shared/ai-model-catalog.ts) */
  modelCatalog: AiModelCatalog
  window?: WindowState
  /** The detached ASSISTANT window's remembered bounds — its own key, so a
   *  small chat window closing can never clobber the main window's bounds */
  assistantWindow?: WindowState
  /** Each window's tabs when the app last quit (issue #29; shared/session.ts).
   *  Written by main as the renderers report their strips; read once at
   *  launch. Shape-checked on load like the recents. */
  session?: StoredSession
  /** What AI tools outside the app may read (shared/mcp.ts): each tool's
   *  switch and what is kept out. Its own key, not in `settings` — resetting
   *  the preferences must not let a document the reader kept out back in.
   *  The MCP server reads it from this file on every call. */
  mcp: McpPolicy
  /** The file each notes record was last built from, as `mtime:size` by path
   *  — so the library's quiet pass over the recents reads a document again
   *  only once it has changed (src/renderer/src/notes-backfill.ts) */
  notesScanned: Record<string, string>
  /** «Navn på merknader» has been filled in from the system once
   *  (shared/annot-author.ts) — a reader who clears it afterwards stays
   *  unsigned. Its own key, so «Tilbakestill» does not re-sign them either. */
  annotAuthorSeeded?: boolean
  /** The newest version whose news has been offered (shared/news.ts). A new
   *  profile starts at its own version; a profile without the field is from
   *  before it existed. */
  newsSeen?: string
  /** The last update check and the version whose notice was closed
   *  (shared/update-channel.ts) */
  updates: UpdateMemory
  /** Who this install is to «Sign in with ChatGPT»: the host's id and the
   *  accounts it holds a client id for (chatgpt-oauth.ts). No tokens; those are
   *  sealed in a file of their own (chatgpt-store.ts). Outside `settings`, so
   *  «Tilbakestill» does not make OpenAI meet the app as a stranger. */
  chatgptClient: ChatgptClient
}

const DEFAULT_AI: StoredAiConfig = {
  provider: 'anthropic',
  models: { ...DEFAULT_AI_MODELS },
  azure: { endpoint: '', deployment: '', apiVersion: '' },
  compat: { baseUrl: '' },
  thinking: 'medium',
  access: 'on',
  keys: {
    anthropic: '',
    openai: '',
    // Never set: the ChatGPT sign-in has a file of its own (chatgpt-store.ts)
    chatgpt: '',
    azure: '',
    openrouter: '',
    gemini: '',
    xai: '',
    mistral: '',
    groq: '',
    compat: '',
    mock: ''
  }
}

const DEFAULTS: AppState = {
  recents: [],
  libraryFolders: [],
  positions: {},
  bookmarks: {},
  fingerprints: {},
  settings: { ...DEFAULT_SETTINGS },
  ai: DEFAULT_AI,
  modelCatalog: {},
  mcp: sanitizeMcpPolicy(null),
  notesScanned: {},
  updates: {},
  chatgptClient: sanitizeChatgptClient(null)
}

const sanitizeScanned = (v: unknown): Record<string, string> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Record<string, string> = {}
  for (const [k, s] of Object.entries(v as Record<string, unknown>)) {
    if (typeof s === 'string' && /^\d+(\.\d+)?:\d+$/.test(s)) out[k] = s
  }
  return out
}

export function mergeAiConfig(
  base: StoredAiConfig,
  patch: Patch<AiConfig> & { keys?: Partial<Record<AiProviderId, string>> | undefined }
): StoredAiConfig {
  return {
    ...base,
    provider: patch.provider ?? base.provider,
    models: { ...base.models, ...patch.models },
    azure: { ...base.azure, ...patch.azure },
    compat: { ...base.compat, ...patch.compat },
    thinking: patch.thinking ?? base.thinking,
    access: patch.access ?? base.access,
    keys: { ...base.keys, ...patch.keys }
  }
}

let cached: AppState | null = null

const stateFile = (): string => join(app.getPath('userData'), 'pdfx-state.json')

export function mergeSettings(base: Settings, patch: Partial<Settings>): Settings {
  return { ...base, ...patch }
}

export function getState(): AppState {
  if (cached) return cached
  let loaded: AppState
  try {
    const parsed = JSON.parse(readFileSync(stateFile(), 'utf-8'))
    const libraryFolders = normalizeFolders(parsed.libraryFolders)
    loaded = {
      ...DEFAULTS,
      ...parsed,
      libraryFolders,
      recents: pruneFolderRefs(normalizeRecents(parsed.recents), libraryFolders),
      fingerprints: sanitizeFingerprints(parsed.fingerprints),
      session: sanitizeSession(parsed.session),
      settings: settingsFromStored(parsed.settings),
      ai: mergeAiConfig(DEFAULT_AI, parsed.ai ?? {}),
      mcp: sanitizeMcpPolicy(parsed.mcp),
      notesScanned: sanitizeScanned(parsed.notesScanned),
      updates: sanitizeUpdateMemory(parsed.updates),
      chatgptClient: sanitizeChatgptClient(parsed.chatgptClient)
    }
  } catch (err) {
    // A file that exists but won't parse holds data (encrypted API keys!)
    // that the next saveState would otherwise overwrite with defaults —
    // keep a copy so nothing is lost permanently.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('pdfx: state file unreadable, backing it up', err)
      try {
        copyFileSync(stateFile(), stateFile() + '.corrupt')
      } catch {
        /* backup is best-effort */
      }
    }
    loaded = { ...structuredClone(DEFAULTS), newsSeen: app.getVersion() }
  }
  cached = loaded
  return loaded
}

export function saveState(): void {
  try {
    mkdirSync(dirname(stateFile()), { recursive: true })
    // Atomic write: a crash mid-write must never truncate the state file —
    // it holds the encrypted API keys, and a half-written JSON would be
    // replaced by defaults on the next launch.
    const tmp = stateFile() + '.tmp'
    writeFileSync(tmp, JSON.stringify(getState(), null, 2))
    renameSync(tmp, stateFile())
  } catch (err) {
    console.error('pdfx: failed to save state', err)
  }
}

export function addRecent(path: string, name: string): void {
  const state = getState()
  state.recents = recordRecent(state.recents, path, name, Date.now())
  saveState()
}

export function removeRecentEntry(path: string): RecentFile[] {
  const state = getState()
  state.recents = removeRecent(state.recents, path)
  saveState()
  return state.recents
}

export function restoreRecentEntry(entry: RecentFile, index: number): RecentFile[] {
  const state = getState()
  // Through the same shape check as a loaded file: this arrives over IPC
  const [clean] = normalizeRecents([entry])
  if (clean) {
    // …and its folders against the ones that still exist
    state.recents = pruneFolderRefs(restoreRecent(state.recents, clean, index), state.libraryFolders)
  }
  saveState()
  return state.recents
}

export function pinRecentEntry(path: string, pinned: boolean): RecentFile[] {
  const state = getState()
  state.recents = pinRecent(state.recents, path, pinned, Date.now())
  saveState()
  return state.recents
}

/** The library's folders (shared/library-folders.ts). `op` arrives over IPC
 *  and is shape-checked here; a change that cannot be made changes nothing. */
export function libraryFolderChange(op: unknown): { folders: LibraryFolder[]; recents: RecentFile[] } {
  const state = getState()
  const clean = sanitizeFolderOp(op)
  if (clean) {
    const next = applyFolderOp(
      { folders: state.libraryFolders, recents: state.recents },
      clean,
      Date.now()
    )
    if (next.folders !== state.libraryFolders || next.recents !== state.recents) {
      state.libraryFolders = next.folders
      state.recents = next.recents
      saveState()
    }
  }
  return { folders: state.libraryFolders, recents: state.recents }
}

/** A moved file's entry taking its old entry's folders along */
export function fileRecentEntry(path: string, ids: string[]): void {
  const state = getState()
  const known = new Set(state.libraryFolders.map((f) => f.id))
  state.recents = addToFolders(state.recents, path, ids.filter((id) => known.has(id)))
  saveState()
}

export function setPosition(path: string, pos: ReadingPosition): void {
  getState().positions[path] = pos
  saveState()
}

export function getBookmarks(path: string): DocBookmark[] {
  return getState().bookmarks[path] ?? []
}

/** Replace one file's bookmarks. An empty list drops the key rather than storing
 *  `[]`, so unbookmarking the last page leaves no trace in the state file. */
export function setBookmarks(path: string, bookmarks: DocBookmark[]): void {
  const state = getState()
  if (bookmarks.length === 0) delete state.bookmarks[path]
  else state.bookmarks[path] = bookmarks
  saveState()
}

/** The version the reader updated from, for the one window that asks first */
export function claimNewsSince(): string | null {
  const state = getState()
  const { since, seen } = claimNews(state.newsSeen, app.getVersion())
  if (since) {
    state.newsSeen = seen
    saveState()
  }
  return since
}

/** Fill «Navn på merknader» from the system, once per profile (shared/annot-author.ts).
 *  Runs before the first window, so every renderer reads the seeded name. */
export async function seedAnnotAuthor(lookup: () => Promise<string>): Promise<void> {
  const state = getState()
  if (state.annotAuthorSeeded) return
  const current = state.settings.annotAuthor ?? ''
  const name = current.trim() ? '' : await lookup().catch(() => '')
  state.settings = mergeSettings(state.settings, { annotAuthor: seedAuthor(current, false, name) })
  state.annotAuthorSeeded = true
  saveState()
}
