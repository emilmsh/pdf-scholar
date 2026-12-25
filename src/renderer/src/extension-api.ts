// Browser-extension implementation of the PdfxApi platform surface.
//
// The renderer is platform-agnostic: it talks to `window.api` (Electron) or a
// fallback (see bridge.ts). This module is the third target — the same UI
// running inside a WebExtension viewer page, where each PDF is a real browser
// tab instead of an in-app tab (Edge/Chrome-style integration).
//
// It is built as an OVERLAY on top of the web fallback (`base`): everything the
// web fallback already does correctly in a plain page (fullscreen, text-file
// export) is inherited; only the genuinely platform-specific pieces are
// overridden here — reading the document handed to us by the browser, tab
// creation, persistence via chrome.storage, and real AI (extension-ai.ts).
// Passing `base` in (rather than importing it) keeps bridge.ts the single owner
// of platform selection and avoids an import cycle.
//
// annotate/updateAnnotation/deleteAnnotation are inherited from the web
// fallback, which routes them to the real browser annotation engine
// (annotation-engine-browser.ts — same EmbedPDF pdfium as the desktop).
// Persistence is this module's saveDocumentBytes/saveFileAs below.

import type {
  DocBookmark,
  FilePayload,
  FileError,
  GoneDocument,
  PdfxApi,
  ReadingPosition,
  LibraryFolder,
  RecentFile,
  RecentThumbView
} from '../../shared/types'
import type { FetchFailure } from '../../shared/insecure-retry'
import {
  RECENT_THUMB_READ_MAX_BYTES,
  sanitizeRecentThumb,
  staleThumbPaths,
  thumbReadableInExtension
} from '../../shared/recent-thumbs'
import { forgetRecentThumbs, loadRecentThumbs, saveRecentThumb } from './extension-recent-thumbs'
import {
  listConversationDocs,
  loadConversationDoc,
  saveConversationDoc,
  subscribeConversationChanges
} from './extension-chat-history'
import { rebindIdentity, sanitizeFingerprints, validFingerprint } from '../../shared/doc-identity'
import { searchConversations, toMeta } from '../../shared/chat-history'
import { offersInsecureRetry } from '../../shared/insecure-retry'
import { buildAssistantUrl, buildViewerUrl, parseViewerTarget, pdfDisplayName } from '../../shared/viewer-url'
import { createZoteroClient, httpZoteroFetch } from '../../shared/zotero'
import { createDoiClient, httpDoiFetch } from '../../shared/doi'
import { createAbstractClient } from '../../shared/abstract'
import { cleanAttachmentName, numberedName } from '../../shared/attachments'
import type { CitationStyleId } from '../../shared/citation-style'
import { subscribeAssistantJumps } from './assistant-channel'
import { store } from './extension-store'
import { createExtensionAi } from './extension-ai'
import { fileAccessGranted } from './extension-file-access'
import {
  ensureReadPermission,
  ensureWritePermission,
  forgetFileHandle,
  loadFileHandle,
  saveFileHandle
} from './extension-fs-grants'
import { t } from './i18n'
import { settingsFromStored } from '../../shared/themes'
import { claimNews, K_NEWS_SEEN } from '../../shared/news'
import {
  normalizeRecents,
  pinRecent,
  recordRecent as recordRecentRule,
  removeRecent,
  restoreRecent,
  trimRecents
} from '../../shared/recents'
import {
  addToFolders,
  applyFolderOp,
  normalizeFolders,
  pruneFolderRefs,
  sanitizeFolderOp
} from '../../shared/library-folders'

/** True when running inside a WebExtension page (has a runtime id). */
export function isExtensionContext(): boolean {
  return typeof chrome !== 'undefined' && !!chrome?.runtime?.id
}

const K_SETTINGS = 'pdfx-settings'
const K_POSITIONS = 'pdfx-positions'
const K_BOOKMARKS = 'pdfx-bookmarks'
const K_RECENTS = 'pdfx-recents'
/** The library's folders (shared/library-folders.ts); membership is on the recents */
const K_LIBRARY_FOLDERS = 'pdfx-library-folders'
/** Each opened document's /ID[0] by path (shared/doc-identity.ts, issue #46) */
const K_FINGERPRINTS = 'pdfx-fingerprints'
/** Why the last document was handed to the browser's own reader — the only trace
 *  of a hand-off that is deliberately invisible (see openInBrowserViewer). */
const K_LAST_FALLBACK = 'pdfx-last-fallback'
/** chrome.storage.session: the document the toolbar icon just took back from the
 *  browser's reader into this tab (background.ts, takeBackIntoViewer). */
const K_TAKEN_BACK = 'pdfx-taken-back'

/** One Zotero client per viewer page — the success cache lives as long as the
 *  tab, which mirrors main's per-app-instance cache on desktop. */
const zoteroClient = createZoteroClient(httpZoteroFetch)
/** Same lifetime for the DOI reserve's cache */
const doiClient = createDoiClient(httpDoiFetch)
/** …and for the abstracts behind citations, whose arXiv queue must be one per
 *  viewer page at least (arXiv's one request per three seconds) */
const abstractClient = createAbstractClient(httpDoiFetch)


/** File System Access handles from in-app "Open" — keyed by the path we return,
 *  so a later docSave can write back silently. file://-opened documents have no
 *  handle and fall back to a save-picker (see docSave). */
const handles = new Map<string, FileSystemFileHandle>()

/** Original file's `lastModified` at the moment its handle was captured —
 *  the baseline docWasModifiedExternally compares against before an
 *  overwrite-via-handle save. */
const handleBaseline = new Map<string, number>()

/** `fsa:` marks a file the user picked in the File System Access dialog: there is
 *  no URL the browser could re-fetch, so the FILE HANDLE is the identity and the
 *  path is just a stable key (its basename). Handles are persisted, so such a
 *  file stays reopenable from the recents list across sessions — two files with
 *  the same basename share the key, and the most recently opened one wins. */
const FSA = 'fsa:'

/** Names resolved from a response's Content-Disposition, keyed by the URL they
 *  came from. Only the fetch sees that header, but the recents row is written
 *  later from the path alone (docOpened) — without this, the same document would
 *  be "attention.pdf" in the tab title and "2401.12345.pdf" in the library. */
const names = new Map<string, string>()

/** Display name for a path: picked files carry the pseudo-prefix, real paths the
 *  name the server declared, else one derived from the URL (see pdfDisplayName). */
function fileNameOf(path: string): string {
  if (path.startsWith(FSA)) return path.slice(FSA.length)
  return names.get(path) ?? pdfDisplayName(path)
}

/** The extension viewer URL for a given source path/URL. */
function viewerUrl(path: string): string {
  return buildViewerUrl(chrome?.runtime?.getURL('viewer.html') ?? 'viewer.html', path)
}

/** The stored folders, shape-checked (shared/library-folders.ts) */
async function loadFolders(): Promise<LibraryFolder[]> {
  return normalizeFolders(await store.get<unknown>(K_LIBRARY_FOLDERS, []))
}

/** The stored recents, shape-checked (shared/recents.ts), with no entry
 *  naming a folder that is not there */
async function loadRecents(): Promise<RecentFile[]> {
  const [raw, folders] = await Promise.all([store.get<unknown>(K_RECENTS, []), loadFolders()])
  return pruneFolderRefs(normalizeRecents(raw), folders)
}

/** Read-modify-write of the recents through one of the shared rules; returns
 *  the list as stored, for the library to redraw from */
async function updateRecents(change: (list: RecentFile[]) => RecentFile[]): Promise<RecentFile[]> {
  const next = change(await loadRecents())
  store.set(K_RECENTS, next)
  return next
}

/** Whether the file behind a path is KNOWN to be gone (issue #46). Only a
 *  file:// URL with file access granted can be: an http(s) URL that fails may
 *  be offline, an fsa: handle needs a gesture to read — both read as present,
 *  so nothing is ever moved or forgotten on their account. */
async function knownGone(path: string): Promise<boolean> {
  if (!/^file:/i.test(path) || (await fileAccessGranted()) !== true) return false
  try {
    const res = await fetch(path)
    void res.body?.cancel()
    return !res.ok
  } catch {
    return true
  }
}

function recordRecent(payload: { path: string; name: string }): void {
  void updateRecents((list) => recordRecentRule(list, payload.path, payload.name, Date.now()))
}

export function createExtensionApi(base: PdfxApi): PdfxApi {
  return {
    ...base,

    // Real multi-provider AI (BYO key) — overrides the web mock inherited from
    // `base`. Keys live in chrome.storage.local; calls go straight to the
    // provider from the viewer page (see extension-ai.ts).
    ...createExtensionAi(),

    // ---------- Documents ----------

    // The background/viewer navigation carries the original document URL in the
    // page URL; the shell opens it on mount (mirrors the Electron "pending path"
    // handed to a freshly spawned window). Parsing lives in shared/viewer-url.ts
    // because the redirect rule cannot encode what it writes there.
    getPendingPath: async () => parseViewerTarget(location.href),

    // file:// requires the "Allow access to file URLs" toggle in the extension
    // details page; http(s) requires the host in manifest host_permissions.
    // A picked (fsa:) file is NOT fetchable — it is read back through its stored
    // handle instead, which is what makes it reopenable from the recents list.
    readFile: async (path): Promise<FilePayload | FileError> => {
      if (path.startsWith(FSA)) return readViaHandle(path)
      // Two attempts, on the one axis where we differ from the browser's own
      // reader: cookies. The first fetch is the plain one that has always
      // worked; if the host answers 401/403 or hands back a login page instead
      // of the PDF, retry WITH the site's cookies — which is what the built-in
      // viewer sent for that same navigation. This is the difference between "it
      // opens in Edge" and an error banner for anything behind a session, a
      // paywall or a bot check (Cloudflare's clearance cookie). Credentials are
      // not sent on the first try because an extension page is a cross-site
      // context, and some hosts reject a credentialed request they would
      // otherwise serve.
      const first = await fetchDocument(path, 'same-origin')
      if (!('error' in first)) return first
      if (!/^https?:/i.test(path)) {
        // A file:// fetch that failed while the browser is withholding local
        // files has exactly one cause, and it is fixable in two clicks — name
        // it so the shell can show the switch instead of «Failed to fetch».
        // Only when the browser CONFIRMS the switch is off: with access
        // granted, the same failure means what it says (file moved, renamed).
        if (/^file:/i.test(path) && (await fileAccessGranted()) === false) {
          return { error: first.error, code: 'ext-file-access' }
        }
        return first // no cookies to add for file://
      }
      // A connection that never happened cannot be fixed with a cookie, so that
      // rung is skipped rather than spent waiting for the same wall twice.
      if (first.failure === 'response') {
        const retry = await fetchDocument(path, 'include')
        if (!('error' in retry)) return retry
      }
      // The site never answered at all, and it was reachable in the clear on the
      // same host — name that, so the shell can offer the plaintext retry instead
      // of quoting "Failed to fetch" and handing the tab to a reader that will
      // hit the very same wall. See shared/insecure-retry.ts for why this is an
      // offer and not another rung above.
      return offersInsecureRetry(path, first.failure)
        ? { error: first.error, code: 'doc-unreachable' }
        : first
    },

    openFileDialog: async (): Promise<FilePayload | FileError | null> => {
      const picker = (window as unknown as {
        showOpenFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle[]>
      }).showOpenFilePicker
      if (!picker) return base.openFileDialog()
      try {
        const [handle] = await picker({
          types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }],
          multiple: false
        })
        const file = await handle.getFile()
        const path = `${FSA}${file.name}`
        handles.set(path, handle)
        handleBaseline.set(path, file.lastModified)
        // Persist the handle so the recents entry we are about to write stays
        // openable in a later session (readFile reads it back via readViaHandle).
        saveFileHandle(path, handle)
        recordRecent({ path, name: file.name })
        return { path, name: file.name, data: new Uint8Array(await file.arrayBuffer()) }
      } catch {
        return null // user cancelled the picker
      }
    },

    // ---------- Zotero ----------

    // Works for PDFs opened by NAVIGATING to a file inside Zotero's storage
    // folder: the file:// URL carries the real path (the shared detection
    // percent-decodes it), and the manifest's host permissions make the
    // 127.0.0.1:23119 fetch CORS-exempt — so this platform runs the same shared
    // client as desktop, just from the page. fsa:-picked files expose only a
    // basename and http(s) PDFs are not local files, so detection returns null
    // and no Zotero UI renders for them (docs/PLATFORMS.md).
    zoteroInfo: (path: string, style?: CitationStyleId) => zoteroClient.info(path, style),
    zoteroSelect: async (path: string) => {
      const url = zoteroClient.selectUrl(path)
      if (!url) return { error: 'not a Zotero storage path' }
      // Navigating to an external-protocol URL never leaves the page: the
      // browser shows its own «Open Zotero?» prompt (or silently refuses).
      window.location.assign(url)
      return { ok: true }
    },
    // The DOI reserve works for EVERY document here — file:// and http(s)
    // alike — since it reads the DOI from the document's own text and doi.org
    // answers CORS-open; the manifest's host permissions are not even needed.
    doiCite: (doi: string, style?: CitationStyleId) => doiClient.cite(doi, style),
    // The abstract behind a citation: the same shared client as desktop's
    // main. arXiv sends no CORS header — the manifest's host permissions are
    // what let that one through.
    citationAbstract: (entry: string) => abstractClient.lookup(entry),

    // ---------- Tabs / windows ----------

    // A "new window" in the native app is a new browser tab here.
    // tabs.create is permission-free (see the note in src/extension/background.ts).
    newWindow: (path?: string) => {
      const url = path ? viewerUrl(path) : viewerUrl('')
      if (chrome?.tabs) void chrome.tabs.create({ url, active: true })
      else window.open(url, '_blank')
    },

    // The detached assistant is a second viewer.html tab in assistant mode
    // (?view=assistant&file=…). Citation jumps ride the same BroadcastChannel
    // as dev:web (assistant-channel.ts, inherited assistantJumpToCitation) —
    // what the extension ADDS is the receiving tab pulling itself forward,
    // which chrome.tabs.getCurrent/update can do without the forbidden "tabs"
    // permission (Chrome Web Store rejected declaring it, 2026-07-24).
    openAssistant: (path: string) => {
      const url = buildAssistantUrl(chrome?.runtime?.getURL('viewer.html') ?? 'viewer.html', path)
      if (chrome?.tabs) void chrome.tabs.create({ url, active: true })
      else window.open(url, '_blank')
    },
    onAssistantJumpRequest: (cb) =>
      subscribeAssistantJumps((path, target) => {
        const handled = cb(path, target)
        if (handled && chrome?.tabs) {
          void chrome.tabs.getCurrent().then((tab) => {
            if (tab?.id !== undefined) void chrome?.tabs?.update?.(tab.id, { active: true })
            if (tab?.windowId !== undefined && chrome?.windows)
              void chrome.windows.update(tab.windowId, { focused: true })
          })
        }
        return handled
      }),

    newsClaim: async () => {
      const { since, seen } = claimNews(await store.get<unknown>(K_NEWS_SEEN, null), chrome!.runtime.getManifest().version)
      if (since) store.set(K_NEWS_SEEN, seen)
      return since
    },

    // ---------- Persistence ----------

    getSettings: async () => settingsFromStored(await store.get<unknown>(K_SETTINGS, {})),
    setSettings: (patch) => {
      void store.get<unknown>(K_SETTINGS, {}).then((cur) =>
        store.set(K_SETTINGS, { ...settingsFromStored(cur), ...patch })
      )
    },
    getPosition: async (path) => {
      const all = await store.get<Record<string, ReadingPosition>>(K_POSITIONS, {})
      return all[path] ?? null
    },
    setPosition: (path, pos) => {
      void store
        .get<Record<string, ReadingPosition>>(K_POSITIONS, {})
        .then((all) => store.set(K_POSITIONS, { ...all, [path]: pos }))
    },
    getBookmarks: async (path) => {
      const all = await store.get<Record<string, DocBookmark[]>>(K_BOOKMARKS, {})
      return all[path] ?? []
    },
    setBookmarks: (path, bookmarks) => {
      void store.get<Record<string, DocBookmark[]>>(K_BOOKMARKS, {}).then((all) => {
        const next = { ...all }
        if (bookmarks.length === 0) delete next[path]
        else next[path] = bookmarks
        return store.set(K_BOOKMARKS, next)
      })
    },
    // The AI conversations (issue #46) — IndexedDB, see extension-chat-history.ts.
    // Same contract as desktop's main process: one record per document,
    // nothing evicted, other tabs told over a BroadcastChannel.
    getConversations: loadConversationDoc,
    setConversations: saveConversationDoc,
    listConversations: async () => (await listConversationDocs()).map(toMeta),
    // In the page itself — the extension's store lives here, there is no
    // process boundary to keep the text from crossing
    searchConversations: async (query) => searchConversations(await listConversationDocs(), query),
    onConversationsChanged: subscribeConversationChanges,
    // The MCP server is a process an AI tool starts on its own; an extension
    // has nothing it could start (docs/PLATFORMS.md). «Kopier for KI» works
    // here as on the desktop — it needs no store.
    setDocNotes: async () => {},
    mcpStatus: async () => null,
    mcpConnect: async () => ({ ok: false, code: 'mcp-unsupported', error: 'extension' }),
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

    // A document's identity across a move (issue #46; shared/doc-identity.ts).
    // Only a file:// URL can be known to be GONE here, and only with file
    // access granted: an http(s) URL that fails may be offline, an fsa: handle
    // needs a gesture to read — both read as present, so nothing moves.
    docIdentity: async (path, name, fingerprint) => {
      if (!validFingerprint(fingerprint)) return []
      const map = sanitizeFingerprints(await store.get<unknown>(K_FINGERPRINTS, {}))
      const result = await rebindIdentity(path, name, fingerprint, map, {
        exists: async (p) => !(await knownGone(p)),
        position: {
          get: async (p) => (await store.get<Record<string, ReadingPosition>>(K_POSITIONS, {}))[p] ?? null,
          set: async (p, pos) => {
            const all = { ...(await store.get<Record<string, ReadingPosition>>(K_POSITIONS, {})) }
            if (pos) all[p] = pos
            else delete all[p]
            store.set(K_POSITIONS, all)
          }
        },
        bookmarks: {
          get: async (p) => (await store.get<Record<string, DocBookmark[]>>(K_BOOKMARKS, {}))[p] ?? [],
          set: async (p, list) => {
            const all = { ...(await store.get<Record<string, DocBookmark[]>>(K_BOOKMARKS, {})) }
            if (list.length > 0) all[p] = list
            else delete all[p]
            store.set(K_BOOKMARKS, all)
          }
        },
        conversations: { get: loadConversationDoc, set: saveConversationDoc },
        recents: {
          takeOut: async (p) => {
            const entry = (await loadRecents()).find((r) => r.path === p)
            if (!entry) return { pinned: false }
            await updateRecents((list) => removeRecent(list, p))
            await forgetRecentThumbs([p])
            return { pinned: entry.pinnedAt !== undefined, folders: entry.folders ?? [] }
          },
          pin: async (p) => {
            await updateRecents((list) => pinRecent(list, p, true, Date.now()))
          },
          file: async (p, ids) => {
            await updateRecents((list) => addToFolders(list, p, ids))
          }
        }
      })
      store.set(K_FINGERPRINTS, result.map)
      return result.from
    },

    // The library's tidying (issue #46) — the same «gone» as above, over every
    // path this extension keeps anything for
    goneDocuments: async () => {
      const [summaries, positions, bookmarks, fingerprints, recents] = await Promise.all([
        listConversationDocs(),
        store.get<Record<string, ReadingPosition>>(K_POSITIONS, {}),
        store.get<Record<string, DocBookmark[]>>(K_BOOKMARKS, {}),
        store.get<Record<string, string>>(K_FINGERPRINTS, {}),
        loadRecents()
      ])
      const counts = new Map<string, { name: string; n: number }>()
      for (const s of summaries) {
        const c = counts.get(s.docPath) ?? { name: s.docName, n: 0 }
        c.n++
        counts.set(s.docPath, c)
      }
      const paths = new Set([
        ...counts.keys(),
        ...Object.keys(positions),
        ...Object.keys(bookmarks),
        ...Object.keys(fingerprints),
        ...recents.map((r) => r.path)
      ])
      const out: GoneDocument[] = []
      for (const p of [...paths].sort()) {
        if (!(await knownGone(p))) continue
        const recent = recents.find((r) => r.path === p)
        out.push({
          path: p,
          name: counts.get(p)?.name ?? recent?.name ?? fileNameOf(p),
          conversations: counts.get(p)?.n ?? 0,
          other: p in positions || p in bookmarks || !!recent
        })
      }
      return out
    },
    forgetDocuments: async (paths) => {
      const drop = new Set(paths)
      const strip = <T,>(all: Record<string, T>): Record<string, T> =>
        Object.fromEntries(Object.entries(all).filter(([k]) => !drop.has(k)))
      store.set(K_POSITIONS, strip(await store.get<Record<string, ReadingPosition>>(K_POSITIONS, {})))
      store.set(K_BOOKMARKS, strip(await store.get<Record<string, DocBookmark[]>>(K_BOOKMARKS, {})))
      store.set(K_FINGERPRINTS, strip(await store.get<Record<string, string>>(K_FINGERPRINTS, {})))
      await updateRecents((list) => list.filter((r) => !drop.has(r.path)))
      await forgetRecentThumbs(paths)
      for (const p of paths) await saveConversationDoc(p, '', [])
    },
    // Heal names written before fileNameOf existed (picked files were stored as
    // "fsa:<name>" because the name was derived from the pseudo-path). The cap
    // applies on read too: a list stored when the extension kept 30 shows the
    // same 20 the desktop does until the next open trims it.
    getRecents: async () =>
      trimRecents(await loadRecents()).map((r) =>
        r.name.startsWith(FSA) ? { ...r, name: fileNameOf(r.name) } : r
      ),
    // Same contract as desktop's main (issue #29): a removal takes the picture
    // with it at once, whichever view the library is in.
    removeRecent: async (path) => {
      const next = await updateRecents((list) => removeRecent(list, path))
      void forgetRecentThumbs([path])
      return next
    },
    restoreRecent: async (entry, index) => {
      const [clean] = normalizeRecents([entry])
      return clean ? updateRecents((list) => restoreRecent(list, clean, index)) : loadRecents()
    },
    pinRecent: (path, pinned) => updateRecents((list) => pinRecent(list, path, pinned, Date.now())),
    getLibraryFolders: loadFolders,
    libraryFolderOp: async (op) => {
      const [folders, recents] = await Promise.all([loadFolders(), loadRecents()])
      const clean = sanitizeFolderOp(op)
      if (!clean) return { folders, recents }
      const next = applyFolderOp({ folders, recents }, clean, Date.now())
      if (next.folders !== folders) store.set(K_LIBRARY_FOLDERS, next.folders)
      if (next.recents !== recents) store.set(K_RECENTS, next.recents)
      return next
    },

    // The library's grid pictures (issue #28) — IndexedDB, see
    // extension-recent-thumbs.ts. Same contract as desktop's main process:
    // pruned against the recents on every read, refused for a path not in them.
    getRecentThumbs: async () => {
      const [recents, positions, stored] = await Promise.all([
        store.get<RecentFile[]>(K_RECENTS, []),
        store.get<Record<string, ReadingPosition>>(K_POSITIONS, {}),
        loadRecentThumbs()
      ])
      const paths = recents.map((r) => r.path)
      void forgetRecentThumbs(staleThumbPaths(Object.keys(stored), paths))
      const out: Record<string, RecentThumbView> = {}
      for (const path of paths) {
        const thumb = stored[path]
        if (!thumb) continue
        const page = positions[path]?.page
        out[path] = page === undefined ? thumb : { ...thumb, page }
      }
      return out
    },
    setRecentThumb: (path, thumb) => {
      const clean = sanitizeRecentThumb(thumb)
      if (!clean) return
      void store.get<RecentFile[]>(K_RECENTS, []).then((recents) => {
        if (recents.some((r) => r.path === path)) void saveRecentThumb(path, clean)
      })
    },
    // Only a local file (thumbReadableInExtension), and through fetch rather
    // than readFile so nothing is retried with cookies or recorded as opened.
    readRecentForThumb: async (path) => {
      if (!thumbReadableInExtension(path)) return null
      const recents = await store.get<RecentFile[]>(K_RECENTS, [])
      if (!recents.some((r) => r.path === path)) return null
      try {
        const res = await fetch(path)
        return res.ok ? await readCapped(res, RECENT_THUMB_READ_MAX_BYTES) : null
      } catch {
        return null // moved, renamed, or local files not allowed
      }
    },

    docOpened: (path: string) => {
      // The name is derived from the path tail; the shell also records recents
      // via openFileDialog. Keep this cheap and best-effort.
      if (path) recordRecent({ path, name: fileNameOf(path) })
      // Pre-warm a write grant saved in a previous session so the FIRST save can
      // be silent when the browser still holds the permission. queryPermission
      // never prompts (interactive:false); a grant that needs re-confirming just
      // waits for the Save click, where requestPermission is allowed to prompt.
      if (path && !handles.has(path)) {
        void loadFileHandle(path).then(async (stored) => {
          if (stored && (await ensureWritePermission(stored, false))) handles.set(path, stored)
        })
      }
    },

    // ---------- Save model ----------
    // NOTE: docSave/docConfirmClose stay on the inherited base no-ops. In the
    // browser the real save path is saveDocumentBytes (below) fed by the
    // renderer's live annotation engine, and the unsaved-changes prompt is the
    // in-app dialog in App.tsx — same three verdicts as the desktop's native
    // dialog, with 'save' wired to this same byte path.

    // Save a copy anywhere on disk. The File System Access picker is a real
    // native Save dialog (choose folder + name); fall back to a plain download
    // when it is unavailable.
    saveFileAs: (defaultName, data) => saveViaPicker(defaultName, data, base),

    // «Lagre alle» vedlegg: a real folder, like the desktop's, through the
    // directory picker — nine exhibits as nine separate downloads is what this
    // replaces. One saved attachment stays a download (inherited from base).
    saveAttachments: async (files, docPath) => {
      const picker = (window as unknown as {
        showDirectoryPicker?: (opts: unknown) => Promise<FileSystemDirectoryHandle>
      }).showDirectoryPicker
      if (!picker) return base.saveAttachments(files, docPath)
      let dir: FileSystemDirectoryHandle
      try {
        dir = await picker({ mode: 'readwrite' })
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return null
        return { error: err instanceof Error ? err.message : String(err) }
      }
      try {
        let count = 0
        for (const file of files) {
          const clean = cleanAttachmentName(file.name, t('attach.fallbackName'))
          // Never over a file already in the folder: the first free « (n)»
          let name = clean
          for (let n = 2; n < 1000 && (await fileExists(dir, name)); n++) name = numberedName(clean, n)
          const handle = await dir.getFileHandle(name, { create: true })
          const writable = await handle.createWritable()
          await writable.write(file.data as unknown as BufferSource)
          await writable.close()
          count++
        }
        return { folder: dir.name, count }
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) }
      }
    },

    // In-place "save over the current file". When the document was opened via
    // the app's picker we already hold a writable handle and overwrite it
    // silently — same feel as the desktop app. A URL/file://-opened PDF was
    // fetched read-only (no handle): the browser's security model forbids a web
    // page from writing to a local file until the user points at it once, so
    // the FIRST save opens a Save picker to establish write access. That handle
    // is then RETAINED for the session AND persisted across sessions
    // (extension-fs-grants.ts), so the same file is granted at most once ever —
    // every later save (and Ctrl+S), this session or a future one, overwrites
    // silently. (Edge's built-in PDF viewer skips even that one grant because it
    // is privileged first-party browser code, not sandboxed web content.)
    saveDocumentBytes: async (path, name, data): Promise<{ path: string } | FileError | null> => {
      // Per-file only (not folder-wide) — never asks for broader access than the
      // user reached for. Keyed by the file URL, or by the fsa: basename for a
      // picked file (see FSA above).
      let handle = handles.get(path)
      // Restore a grant from a previous session before asking again.
      if (!handle) {
        const stored = await loadFileHandle(path)
        if (stored && (await ensureWritePermission(stored))) {
          handle = stored
          handles.set(path, handle)
        }
      }
      if (!handle) {
        const picker = (window as unknown as {
          showSaveFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle>
        }).showSaveFilePicker
        if (!picker) return saveViaPicker(name, data, base) // very old browser
        try {
          handle = await picker({
            suggestedName: name,
            types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }]
          })
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return null // cancelled
          return { error: err instanceof Error ? err.message : String(err) }
        }
        handles.set(path, handle)
        saveFileHandle(path, handle)
      }
      try {
        const writable = await handle.createWritable()
        await writable.write(data as unknown as BufferSource)
        await writable.close()
        // This write IS the new baseline — otherwise every later save would
        // keep flagging a "conflict" against the pre-fix mtime forever.
        handleBaseline.set(path, (await handle.getFile()).lastModified)
        return { path }
      } catch (err) {
        // The handle is stale (file moved/deleted, or permission lost): drop it
        // so the next save re-establishes access instead of failing forever.
        handles.delete(path)
        forgetFileHandle(path)
        return { error: err instanceof Error ? err.message : String(err) }
      }
    },

    // True when the file behind a retained handle changed since it was
    // captured — a URL-opened PDF (no handle) has no in-place target, so
    // there is nothing to conflict with.
    docWasModifiedExternally: async (path): Promise<boolean> => {
      const handle = handles.get(path)
      const baseline = handleBaseline.get(path)
      if (!handle || baseline == null) return false
      try {
        return (await handle.getFile()).lastModified > baseline
      } catch {
        return false
      }
    }
  }
}

/** One fetch attempt for a document URL, in the platform's payload/error shape.
 *  `credentials` is the axis readFile retries on. A failure also says which KIND
 *  it was: whether the server answered decides both whether a cookie could help
 *  and whether the plaintext retry is worth offering (see shared/insecure-retry). */
async function fetchDocument(
  path: string,
  credentials: RequestCredentials
): Promise<FilePayload | (FileError & { failure: FetchFailure })> {
  try {
    const res = await fetch(path, { credentials })
    if (!res.ok) {
      return { error: t('doc.httpError', { status: String(res.status) }), failure: 'response' }
    }
    const data = new Uint8Array(await res.arrayBuffer())
    // A host that refuses the extension usually answers with a login, consent or
    // bot-check PAGE — sometimes with 200. Passing that to pdf.js surfaces much
    // later as an unrelated "invalid PDF", so name it here instead. Narrow on
    // purpose: it takes BOTH a missing PDF header and markup in the body, so a
    // real document served under a wrong content type still opens.
    if (!hasPdfHeader(data) && looksLikeWebPage(res, data)) {
      return { error: t('doc.notPdf'), failure: 'response' }
    }
    // The server's own name beats anything the URL can tell us — remember it so
    // every later use of this path agrees (see `names`).
    const name = pdfDisplayName(path, res.headers.get('content-disposition'))
    names.set(path, name)
    return { path, name, data }
  } catch (err) {
    // `fetch` only rejects when there was no response at all — the network layer
    // gave up (DNS, TLS, a reset). Everything the server said is handled above.
    return { error: err instanceof Error ? err.message : String(err), failure: 'transport' }
  }
}

/** A response body, or null once it passes `max` bytes — read as a stream and
 *  abandoned there, so an oversized file is never held whole just to be
 *  measured (a file:// response need not declare its length). */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get('content-length'))
  if (declared > max || !res.body) {
    void res.body?.cancel()
    return null
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      void reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}

/** `%PDF` somewhere in the first KB — the same tolerance pdf.js allows for files
 *  that carry junk before the header. */
function hasPdfHeader(data: Uint8Array): boolean {
  const head = data.subarray(0, 1024)
  for (let i = 0; i + 4 <= head.length; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46) {
      return true
    }
  }
  return false
}

/** True when the body is a web page rather than a document. */
function looksLikeWebPage(res: Response, data: Uint8Array): boolean {
  if (/^\s*(text\/html|application\/xhtml)/i.test(res.headers.get('content-type') ?? '')) return true
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(data.subarray(0, 512))
    .trimStart()
    .toLowerCase()
  return head.startsWith('<!doctype html') || head.startsWith('<html')
}

/** Hand the tab back to the browser's own reader for a URL we cannot fetch (a
 *  host that rejects the extension's request outright, an interstitial, a cookie
 *  wall, a spent one-shot link): step our redirect rules aside in this tab, then
 *  navigate there so the built-in viewer takes it.
 *
 *  The parity bar for this extension is Edge's built-in reader — if it would have
 *  rendered the navigation we hijacked, the user must end up looking at the
 *  document, not at our error banner. So the shell calls this *automatically* for
 *  the navigation that opened the tab; `reason` is kept in storage under
 *  K_LAST_FALLBACK because that hand-off is otherwise completely silent, and the
 *  page that knew why is gone a moment later.
 *
 *  Scoped to the TAB rather than to the URL, deliberately. An anchored per-URL
 *  rule looks tighter but misses the case this exists for: the host answers with
 *  a redirect of its own, and the content-type rule then grabs the *next* URL and
 *  drops the user right back into the error they were escaping. The cost is that
 *  this one tab prefers the browser's reader for the rest of the session (session
 *  rules die with it) — a new tab gets our viewer back.
 *
 *  NB: tabs.getCurrent/update need no "tabs" permission (see background.ts) —
 *  that permission only gates the sensitive tab fields, which we never read. */
export async function openInBrowserViewer(url: string, reason?: string): Promise<boolean> {
  const dnr = chrome?.declarativeNetRequest
  const tabs = chrome?.tabs
  if (!dnr?.updateSessionRules || !tabs?.getCurrent) return false
  try {
    const tabId = (await tabs.getCurrent())?.id
    if (tabId == null) return false
    console.warn(`[PDF Scholar] handing ${url} to the browser's reader: ${reason ?? 'unknown'}`)
    // Awaited, not fire-and-forget: the navigation below tears this page down.
    await chrome?.storage?.local.set({ [K_LAST_FALLBACK]: { url, reason, at: Date.now() } })
    const existing = (await dnr.getSessionRules?.()) ?? []
    await dnr.updateSessionRules({
      addRules: [
        {
          id: Math.max(0, ...existing.map((r) => r.id)) + 1,
          // Beats both redirect rules (priority 1), in the response phase too —
          // Chrome re-applies matching allow rules when it evaluates those.
          priority: 2,
          action: { type: 'allow' },
          condition: { resourceTypes: ['main_frame'], tabIds: [tabId] }
        }
      ]
    })
    await tabs.update?.(tabId, { url })
    return true
  } catch {
    return false
  }
}

/** True — once — when the toolbar icon put `path` in this tab by hand, taking
 *  it back from the browser's reader. Such a document must not be handed back
 *  on failure: that is exactly where the click came from, and a silent bounce
 *  would read as the icon doing nothing. The banner says why instead. */
export async function consumeTakenBack(path: string): Promise<boolean> {
  const session = chrome?.storage?.session
  if (!session || !chrome?.tabs?.getCurrent) return false
  try {
    const got = (await session.get(K_TAKEN_BACK))[K_TAKEN_BACK] as { tabId?: unknown; url?: unknown } | undefined
    if (!got) return false
    const tabId = (await chrome.tabs.getCurrent())?.id
    if (got.tabId !== tabId) return false
    await session.remove(K_TAKEN_BACK)
    const bare = (u: string): string => u.split('#')[0]
    return typeof got.url === 'string' && bare(got.url) === bare(path)
  } catch {
    return false
  }
}

/** Read a picked (fsa:) file back through its File System Access handle — the
 *  session handle if we still hold one, otherwise the one persisted when the
 *  user picked it. After a browser restart the stored handle usually needs its
 *  permission re-confirmed, which is a prompt: this runs from the click on the
 *  recents row, so the gesture is there to spend. If the handle is gone (grants
 *  cleared, file moved, private window) say so in words the user can act on —
 *  "Failed to fetch" was the old, useless failure. */
async function readViaHandle(path: string): Promise<FilePayload | FileError> {
  let handle = handles.get(path)
  if (!handle) {
    const stored = await loadFileHandle(path)
    if (stored && (await ensureReadPermission(stored))) {
      handle = stored
      handles.set(path, handle)
    }
  }
  if (!handle) return { error: t('doc.pickedUnavailable') }
  try {
    const file = await handle.getFile()
    handleBaseline.set(path, file.lastModified)
    return { path, name: file.name, data: new Uint8Array(await file.arrayBuffer()) }
  } catch {
    // Moved, renamed or deleted since we stored it — drop the dead handle so the
    // entry stops pretending it can be reopened.
    handles.delete(path)
    forgetFileHandle(path)
    return { error: t('doc.pickedUnavailable') }
  }
}

async function fileExists(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name)
    return true
  } catch {
    return false
  }
}

/** Save bytes through the File System Access "Save file" picker (real folder
 *  chooser); fall back to a plain download when the API is unavailable. */
async function saveViaPicker(
  suggestedName: string,
  data: Uint8Array,
  base: PdfxApi
): Promise<{ path: string } | FileError | null> {
  const picker = (window as unknown as {
    showSaveFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle>
  }).showSaveFilePicker
  if (!picker) return base.saveFileAs(suggestedName, data)
  try {
    const handle = await picker({
      suggestedName,
      types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }]
    })
    const writable = await handle.createWritable()
    await writable.write(data as unknown as BufferSource)
    await writable.close()
    return { path: handle.name }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null // cancelled
    return { error: err instanceof Error ? err.message : String(err) }
  }
}
