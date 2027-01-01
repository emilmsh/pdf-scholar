// Unified access to the platform layer. In Electron the preload script exposes
// window.api; in a plain browser (dev preview) we fall back to web APIs so the
// UI can be developed and screenshotted without Electron.
import type {
  FilePayload,
  AiChatResult,
  AiConfig,
  AiContentPart,
  DocBookmark,
  PdfxApi,
  ReadingPosition,
  Settings
} from '../../shared/types'
import { t } from './i18n'
import { createExtensionApi, isExtensionContext } from './extension-api'
import { createTabletApi, takeIntoLibrary } from './web-tablet-api'
import { requestAssistantJump, subscribeAssistantJumps } from './assistant-channel'
import { buildAssistantHash } from '../../shared/viewer-url'
import { version as appVersion } from '../../../package.json'
import { DEFAULT_SETTINGS } from '../../shared/defaults'
import { DEFAULT_AI_MODELS } from '../../shared/defaults'
import { settingsFromStored } from '../../shared/themes'
import type { ConversationDoc } from '../../shared/chat-history'
import {
  byNewest,
  docNameFromPath,
  sanitizeConversationDoc,
  sanitizeConversations,
  searchConversations,
  summarizeConversations,
  toMeta
} from '../../shared/chat-history'
import { AI_ERRORS, CHATGPT_LOGIN_ERRORS } from '../../shared/engine-errors'
import { partsAsDeltas } from '../../shared/ai-stream'
import { createDoiClient, httpDoiFetch } from '../../shared/doi'
import { createAbstractClient } from '../../shared/abstract'
import { attachmentMime, cleanAttachmentName } from '../../shared/attachments'
import {
  browserApplyAnnotation,
  browserDeleteAnnotation,
  browserReadSignatures,
  browserSetFormField,
  browserUpdateAnnotation
} from './annotation-engine-browser'

export const isElectron = typeof window !== 'undefined' && !!window.api

/** True in the WebExtension viewer (has a runtime id and no window.api). Unlike
 *  the plain-web dev fallback, the extension can write back to local files via
 *  a retained File System Access handle, so it supports in-place save. */
export const isExtension = !isElectron && isExtensionContext()

/** The tablet trial's build (config/vite.tablet.config.ts): a web page that
 *  keeps the documents it opens, so Save has somewhere to write */
export const isTabletBuild = !isElectron && !isExtension && import.meta.env.MODE === 'tablet'

/** A dropped file with no path of its own: the tablet keeps it like one picked */
export const keepDropped = async (file: FilePayload): Promise<FilePayload> =>
  isTabletBuild ? takeIntoLibrary(file) : file

interface WebState {
  positions: Record<string, ReadingPosition>
  bookmarks: Record<string, DocBookmark[]>
  settings: Settings
}

const LS_KEY = 'pdfx-web-state'


function loadWebState(): WebState {
  const fallback: WebState = { positions: {}, bookmarks: {}, settings: DEFAULT_SETTINGS }
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_KEY) ?? '{}')
    return {
      ...fallback,
      ...parsed,
      settings: settingsFromStored(parsed.settings)
    }
  } catch {
    return fallback
  }
}

function saveWebState(state: WebState): void {
  localStorage.setItem(LS_KEY, JSON.stringify(state))
}

const WEB_CHATS_KEY = 'pdfx-web-chats'

function loadWebChats(): Record<string, ConversationDoc> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(WEB_CHATS_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, ConversationDoc> = {}
    for (const [path, raw] of Object.entries(parsed)) {
      const doc = sanitizeConversationDoc(raw)
      if (doc && doc.path === path) out[path] = doc
    }
    return out
  } catch {
    return {}
  }
}

/** One DOI client for the page — the success cache lives as long as it does */
const webDoiClient = createDoiClient(httpDoiFetch)
/** …and one for the abstracts behind citations (link preview) */
const webAbstractClient = createAbstractClient(httpDoiFetch)

export const webApi: PdfxApi = {
  openFileDialog: () =>
    new Promise((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'application/pdf,.pdf'
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) return resolve(null)
        resolve({ path: file.name, name: file.name, data: new Uint8Array(await file.arrayBuffer()) })
      }
      input.click()
    }),
  readFile: async (path) => {
    try {
      const res = await fetch(path)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const name = path.split('/').pop() ?? path
      return { path, name, data: new Uint8Array(await res.arrayBuffer()) }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  },
  getRecents: async () => [],
  // No recents here, so nothing for the grid to picture
  getRecentThumbs: async () => ({}),
  setRecentThumb: () => {},
  readRecentForThumb: async () => null,
  removeRecent: async () => [],
  restoreRecent: async () => [],
  pinRecent: async () => [],
  getLibraryFolders: async () => [],
  libraryFolderOp: async () => ({ folders: [], recents: [] }),
  getSettings: async () => loadWebState().settings,
  getPosition: async (path) => loadWebState().positions[path] ?? null,
  getBookmarks: async (path) => loadWebState().bookmarks?.[path] ?? [],
  // No tab strip of its own outside Electron: the browser keeps its tabs
  getPendingSession: async () => null,
  setSessionTabs: () => {},
  getPendingPath: async () => {
    // A new browser tab opened via newWindow() carries #open=<path>
    const m = /#open=([^&]+)/.exec(location.hash)
    return m ? decodeURIComponent(m[1]) : null
  },
  setPosition: (path, pos) => {
    const state = loadWebState()
    state.positions[path] = pos
    saveWebState(state)
  },
  setBookmarks: (path, bookmarks) => {
    const state = loadWebState()
    state.bookmarks = state.bookmarks ?? {}
    if (bookmarks.length === 0) delete state.bookmarks[path]
    else state.bookmarks[path] = bookmarks
    saveWebState(state)
  },
  // The AI conversations (issue #46): localStorage here, the same contract as
  // desktop's files and the extension's IndexedDB. A quota hit loses the
  // write, which is what a browser preview costs — the panel keeps its copy.
  getConversations: async (path) => loadWebChats()[path]?.conversations ?? [],
  setConversations: async (path, name, list) => {
    const all = loadWebChats()
    const clean = sanitizeConversations(list)
    if (clean.length === 0) delete all[path]
    else all[path] = { path, name: name.trim() || docNameFromPath(path), conversations: clean }
    try {
      localStorage.setItem(WEB_CHATS_KEY, JSON.stringify(all))
    } catch {
      /* quota: the panel keeps its copy until the next write */
    }
  },
  listConversations: async () => byNewest(Object.values(loadWebChats()).flatMap(summarizeConversations)).map(toMeta),
  searchConversations: async (query) =>
    searchConversations(Object.values(loadWebChats()).flatMap(summarizeConversations), query),
  // A browser preview cannot tell whether a fetched path is gone, and a
  // record is only ever moved away from a path known to be gone — so no
  // rebinding here (shared/doc-identity.ts; desktop and the extension do it)
  docIdentity: async () => [],
  // Nothing here can be known gone (see docIdentity above)…
  goneDocuments: async () => [],
  // …but forgetting is plain bookkeeping, the same as everywhere
  forgetDocuments: async (paths) => {
    const chats = loadWebChats()
    const state = loadWebState()
    for (const p of paths) {
      delete chats[p]
      delete state.positions[p]
      if (state.bookmarks) delete state.bookmarks[p]
    }
    try {
      localStorage.setItem(WEB_CHATS_KEY, JSON.stringify(chats))
    } catch {
      /* quota: nothing was added, so this cannot really happen */
    }
    saveWebState(state)
  },
  // No other program can start anything a browser tab holds: nothing to keep
  // for one, nothing to connect
  setDocNotes: async () => {},
  mcpStatus: async () => null,
  mcpConnect: async () => ({ ok: false, code: 'mcp-unsupported', error: 'web' }),
  mcpPolicy: async () => null,
  mcpSetPolicy: async () => null,
  onToolRequest: () => () => {},
  toolSessions: async () => [],
  toolSession: async () => null,
  removeToolSession: async () => {},
  removeToolEntries: async () => {},
  onToolSessionsChanged: () => () => {},
  mcpPickFolder: async () => null,
  mcpDocuments: async () => [],
  notesBackfillTargets: async () => [],
  // `storage` fires in OTHER tabs only, and names no document — the listener
  // refreshes whatever it shows
  onConversationsChanged: (cb) => {
    const onStorage = (e: StorageEvent): void => {
      if (e.key === WEB_CHATS_KEY) cb(null)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  },
  setSettings: (patch) => {
    const state = loadWebState()
    state.settings = { ...state.settings, ...patch }
    saveWebState(state)
  },
  // Real annotation writes in the browser: the same EmbedPDF pdfium engine the
  // desktop uses, editing an in-memory twin of the document (the viewer
  // registers the bytes on mount). Platform parity — not a mock.
  annotate: (req) => browserApplyAnnotation(req),
  updateAnnotation: (req) => browserUpdateAnnotation(req),
  deleteAnnotation: (req) => browserDeleteAnnotation(req),
  setFormField: (req) => browserSetFormField(req),
  openExternal: (url) => {
    window.open(url, '_blank', 'noopener')
  },
  // Save model: the browser preview has no real files — everything is a
  // harmless no-op so the save UI can still be exercised
  docOpened: () => {},
  docClosed: () => {},
  // Nothing to hand over: outside Electron the annotation engine is in this same
  // renderer and already holds the password (registerBrowserDoc took it).
  docUnlock: async () => {},
  docSignatures: (path) => browserReadSignatures(path),
  docIsDirty: async () => false,
  docWasModifiedExternally: async () => false,
  docSave: async () => ({ ok: true }),
  docConfirmClose: async () => ({ verdict: 'discard' }),
  docConfirmExternalUpdate: async () => 'discard',
  docDiscard: async () => {},
  // No cross-window annotation sync outside Electron: a second browser tab has
  // its own in-memory copy of the document with no shared draft to re-read, so
  // there is nothing to notify about. See docs/PLATFORMS.md.
  onAnnotationsChangedElsewhere: () => () => {},
  onDraftEndedElsewhere: () => () => {},
  // No file watcher in a browser: a changed file is re-opened by hand
  onFileChangedOnDisk: () => () => {},
  // Browser preview: a new browser tab stands in for a new app window
  newWindow: (path) => {
    window.open(path ? `${location.origin}/#open=${encodeURIComponent(path)}` : location.href, '_blank')
  },
  // No native file drag and no cross-window cursor hit-testing in a plain
  // browser: the strip keeps its HTML5 drag (reorder + drag-to-split inside
  // the window) and a release is a no-op, so dev:web keeps working
  dragTabFile: async () => 'same',
  tabDropAtCursor: async () => 'same',
  // A browser page has no title bar of its own to lose the pointer in
  pointerInWindow: async () => null,
  fileDropLanded: () => {},
  // Browser preview: open the PDF in a new tab — its viewer has print
  printFile: async (path) => {
    window.open(path, '_blank', 'noopener')
    return { ok: true }
  },
  saveTextFile: async (defaultName, content) => {
    const blob = new Blob([content as BlobPart], { type: downloadType(defaultName) })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = defaultName
    a.click()
    URL.revokeObjectURL(url)
    return { path: defaultName }
  },
  // No main process out here, so the async clipboard API it is. Chromium
  // grants clipboard-write to the focused page; a refusal (an unfocused
  // window, a browser without ClipboardItem) is reported rather than thrown,
  // and the caller says the copy did not happen.
  copyImage: async (dataBase64) => {
    try {
      const Item = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem
      if (!Item || !navigator.clipboard?.write) return false
      const blob = base64ToBlob(dataBase64, 'image/png')
      await navigator.clipboard.write([new Item({ 'image/png': blob })])
      return true
    } catch {
      return false
    }
  },
  // Browser preview: a blob download stands in for a save dialog (the browser's
  // own "ask where to save" setting decides whether the user picks a folder).
  saveFileAs: async (defaultName, data) => downloadBlob(defaultName, data),
  saveDocumentBytes: async (_path, name, data) => downloadBlob(name, data),
  // Embedded files: a page cannot start a program, so «open» and «save» are
  // the same download here — the browser's own download UI opens it, and the
  // browser marks the download as coming from the web by itself.
  saveAttachment: async (name, data) => downloadAttachment(name, data),
  saveAttachments: async (files) => {
    for (const [i, file] of files.entries()) {
      // A beat between them: Chromium coalesces a burst of anchor-click
      // downloads, and the later ones can silently go missing.
      if (i > 0) await new Promise((resolve) => setTimeout(resolve, 250))
      downloadAttachment(file.name, file.data)
    }
    return { folder: '', count: files.length }
  },
  openAttachment: async (name, data) => {
    downloadAttachment(name, data)
    return { ok: true }
  },
  showInFolder: () => {},
  // Zotero lives on the desktop's filesystem; the preview's paths are
  // basenames/URLs, so the shared path detection can never match and no
  // Zotero UI ever renders here (docs/PLATFORMS.md).
  zoteroInfo: async () => null,
  zoteroSelect: async () => ({ error: 'Zotero unavailable in the web preview' }),
  // The DOI reserve needs no filesystem: doi.org is CORS-open, so the preview
  // runs the same shared client from the page (and so does the extension).
  doiCite: (doi, style) => webDoiClient.cite(doi, style),
  // Crossref, Europe PMC and OpenAlex answer CORS-open; arXiv does not, so in
  // the preview an arXiv paper falls through to OpenAlex by its 10.48550 DOI
  citationAbstract: (entry) => webAbstractClient.lookup(entry),
  setFullscreen: (on) => {
    if (on) document.documentElement.requestFullscreen?.().catch(() => {})
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  },
  onFullScreen: (cb) => {
    const listener = (): void => cb(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', listener)
    return () => document.removeEventListener('fullscreenchange', listener)
  },
  setTitleBarColors: () => {},
  getPathForFile: () => null,
  onOpenPath: () => () => {},
  getVersion: async () => appVersion,
  // Nothing is installed here, so nothing is updated (the extension has its own)
  newsClaim: async () => null,
  // The browser's language list — in the extension the one the reader set in
  // Edge/Chrome, which is as close to the system's as a page can get
  systemLanguages: async () =>
    navigator.languages?.length ? [...navigator.languages] : [navigator.language || 'en'],
  // Auto-update is a desktop concern — the browser/extension just no-ops
  onUpdateAvailable: () => () => {},
  onUpdateProgress: () => () => {},
  onUpdateReady: () => () => {},
  onUpdateManual: () => () => {},
  updateSupport: async () => 'dev' as const,
  updateCheck: async () => ({ status: 'unsupported' as const, current: '', reason: 'dev' as const }),
  updateSkip: () => {},
  updateDownload: () => {},
  updateRestart: () => {},
  // The Explorer file icon is a Windows-install concern; the browser has no files
  fileIconSupported: async () => false,
  setFileIcon: async () => ({
    ok: false as const,
    code: 'file-icon-unavailable' as const,
    error: 'no file association in the browser'
  }),
  // AI in the browser preview: only the offline mock provider is available,
  // so the chat UI (streaming, citation chips, jump+highlight) can be tested.
  aiGetConfig: async () => ({
    ...loadWebAiConfig(),
    hasKey: { anthropic: false, openai: false, chatgpt: false, azure: false, openrouter: false, gemini: false, xai: false, mistral: false, groq: false, compat: false, mock: true },
    // Mock-only preview: no key is ever stored, so there is nothing to protect
    keyStorage: 'session-only' as const,
    keysSupported: false,
    catalog: {},
    chatgpt: { supported: false, account: '', borrowed: false, known: [] }
  }),
  aiSetConfig: async (patch) => {
    const current = loadWebAiConfig()
    const next: AiConfig = {
      provider: patch.provider ?? current.provider,
      models: { ...current.models, ...patch.models },
      azure: { ...current.azure, ...patch.azure },
      compat: { ...current.compat, ...patch.compat },
      thinking: patch.thinking ?? current.thinking,
      access: patch.access ?? current.access
    }
    localStorage.setItem('pdfx-web-ai', JSON.stringify(next))
    return {
      ...next,
      hasKey: { anthropic: false, openai: false, chatgpt: false, azure: false, openrouter: false, gemini: false, xai: false, mistral: false, groq: false, compat: false, mock: true },
      keyStorage: 'session-only' as const,
      keysSupported: false,
      catalog: {},
      chatgpt: { supported: false, account: '', borrowed: false, known: [] }
    }
  },
  // No keys in the preview → nothing to fetch; hand back the current view
  aiRefreshModels: async () => webApi.aiGetConfig(),
  // The ChatGPT sign-in needs main's localhost listener (src/main/chatgpt-oauth.ts)
  aiChatgptLogin: async () => CHATGPT_LOGIN_ERRORS.unsupported,
  aiChatgptLogout: async () => ({ config: await webApi.aiGetConfig(), confirmed: true }),
  aiChat: async (request): Promise<AiChatResult> => {
    const config = loadWebAiConfig()
    // Dead-man switch: the mock sends nothing anywhere, but honouring the mode
    // here keeps the preview behaving exactly like the real transports.
    if (config.access === 'off') return AI_ERRORS.disabled
    if (config.provider !== 'mock') {
      return { error: t('ai.mockOnlyWeb') }
    }
    const doc = request.document
    const imageCount = request.messages.reduce((n, m) => n + (m.images?.length ?? 0), 0)
    const answerA = imageCount
      ? `Dette er et testsvar fra mock-leverandøren. Jeg mottok ${imageCount} bilde${imageCount > 1 ? 'r' : ''} og ser innholdet`
      : 'Dette er et testsvar fra mock-leverandøren. Dokumentets innledning slår an tonen for resten av teksten'
    const answerB = doc
      ? ' og lenger ut i dokumentet utdypes dette med et konkret resonnement du kan hoppe rett til.'
      : '.'
    // Fake an external source so the chip UI is testable: always in 'on' mode,
    // in 'ask' mode only when the last user message looks like a search request
    const lastUser = [...request.messages].reverse().find((m) => m.role === 'user')
    const askedForWeb = /søk|search|nett|web/i.test(lastUser?.text ?? '')
    const searching =
      request.webSearch === 'on' || (request.webSearch === 'ask' && askedForWeb)
    const answerC = searching ? ' Et nettsøk bekrefter dette i en ekstern kilde.' : ''
    const full = answerA + answerB + answerC
    const mid = doc ? Math.floor(doc.text.length * 0.4) : 0
    const parts: AiContentPart[] = doc
      ? [
          {
            text: answerA,
            citations: [
              { kind: 'char', start: 0, end: Math.min(90, doc.text.length), citedText: doc.text.slice(0, 90) }
            ]
          },
          {
            text: answerB,
            citations: [
              {
                kind: 'char',
                start: mid,
                end: Math.min(mid + 120, doc.text.length),
                citedText: doc.text.slice(mid, mid + 120)
              }
            ]
          }
        ]
      : [{ text: answerA + answerB, citations: [] }]
    if (answerC) {
      parts.push({
        text: answerC,
        citations: [{ kind: 'web', url: 'https://example.org/kilde', title: 'Eksempelkilde (mock)' }]
      })
    }
    // Few large chunks: background-tab timer clamping (≥1s) would make
    // word-by-word streaming crawl in the automated preview. Each part streams
    // as a native block (block, citations, text), like the real provider.
    const step = Math.ceil(full.length / 5)
    const chunks = (text: string): string[] =>
      Array.from({ length: Math.ceil(text.length / step) }, (_, i) => text.slice(i * step, (i + 1) * step))
    for (const delta of partsAsDeltas(parts, chunks)) {
      if (webAiAborted.has(request.requestId)) {
        webAiAborted.delete(request.requestId)
        return { error: t('ai.aborted') }
      }
      for (const cb of webAiDeltaListeners) cb(request.requestId, delta.text, delta.kind, delta.citation)
      if (!delta.kind) await new Promise((resolve) => setTimeout(resolve, 30))
    }
    return {
      ok: true,
      parts,
      usage: {
        inputTokens: doc ? Math.ceil(doc.text.length / 4) : 50,
        outputTokens: Math.ceil(full.length / 4),
        cacheReadTokens: 0,
        cacheWriteTokens: 0
      },
      model: 'mock-1'
    }
  },
  aiAbort: (requestId) => {
    webAiAborted.add(requestId)
  },
  onAiDelta: (cb) => {
    webAiDeltaListeners.add(cb)
    return () => {
      webAiDeltaListeners.delete(cb)
    }
  },
  // Detached assistant in a plain browser: a second tab carrying #assistant=,
  // with citation jumps relayed over a BroadcastChannel (assistant-channel.ts).
  // The receiving tab cannot raise itself here — that is a browser rule, not
  // ours; the extension layer adds tab activation where chrome.tabs exists.
  openAssistant: (path) => {
    window.open(`${location.origin}/#${buildAssistantHash(path)}`, '_blank')
  },
  assistantJumpToCitation: (path, target) => requestAssistantJump(path, target),
  onAssistantJumpRequest: (cb) => subscribeAssistantJumps(cb)
}

/** The media type a download should carry, from the name the caller chose.
 *  The browser writes the file under that name either way, but a wrong type
 *  makes Chromium append `.txt` to it — which is how a saved .png used to
 *  arrive as `figure.png.txt`. */
function downloadType(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  switch (ext) {
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'html':
      return 'text/html;charset=utf-8'
    case 'md':
      return 'text/markdown;charset=utf-8'
    default:
      return 'text/plain;charset=utf-8'
  }
}

/** Base64 → Blob, without a data: URL round-trip (a multi-megabyte crop as a
 *  string is the one place that shows up). */
function base64ToBlob(dataBase64: string, type: string): Blob {
  const bin = atob(dataBase64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

/** Trigger a browser download of PDF bytes (the browser decides folder prompt). */
function downloadBlob(name: string, data: Uint8Array): { path: string } {
  const blob = new Blob([data as BlobPart], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
  return { path: name }
}

/** Download an embedded file under its cleaned name and the type that name
 *  implies (attachmentMime — a wrong type makes Chromium rename the file). */
export function downloadAttachment(rawName: string, data: Uint8Array): { path: string } {
  const name = cleanAttachmentName(rawName, t('attach.fallbackName'))
  const blob = new Blob([data as BlobPart], { type: attachmentMime(name) })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // Revoked later rather than at once: a large blob is still being read by the
  // download when click() returns, and revoking under it cancels the download.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return { path: name }
}

const webAiDeltaListeners = new Set<Parameters<PdfxApi['onAiDelta']>[0]>()
const webAiAborted = new Set<number>()

function loadWebAiConfig(): AiConfig {
  const fallback: AiConfig = {
    provider: 'mock',
    models: { ...DEFAULT_AI_MODELS },
    azure: { endpoint: '', deployment: '', apiVersion: '' },
    compat: { baseUrl: '' },
    thinking: 'medium',
    access: 'on'
  }
  try {
    const parsed = JSON.parse(localStorage.getItem('pdfx-web-ai') ?? '{}')
    return {
      ...fallback,
      ...parsed,
      models: { ...fallback.models, ...parsed.models },
      azure: { ...fallback.azure, ...parsed.azure },
      compat: { ...fallback.compat, ...parsed.compat }
    }
  } catch {
    return fallback
  }
}

// Platform selection: Electron (window.api) → WebExtension → plain-web fallback.
// The extension bridge is an overlay on the web fallback (see extension-api.ts).
export const bridge: PdfxApi = window.api
  ? window.api
  : isExtensionContext()
    ? createExtensionApi(webApi)
    : isTabletBuild
      ? createTabletApi(webApi)
      : webApi
