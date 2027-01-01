// The tablet trial's PdfxApi: the app as a web page on an iPad or an Android
// tablet (docs/PLATFORMS.md, «Tablet trial»). An overlay on the web fallback
// like the extension's (extension-api.ts). What it adds is a library: the
// documents opened are kept in the browser (web-documents.ts) with their marks,
// since neither system lets a page open the same file again by itself.
import type {
  FileError,
  FilePayload,
  LibraryFolder,
  PdfxApi,
  RecentFile,
  RecentThumbView
} from '../../shared/types'
import { applyFolderOp, normalizeFolders, pruneFolderRefs, sanitizeFolderOp } from '../../shared/library-folders'
import { sanitizeRecentThumb } from '../../shared/recent-thumbs'
import { normalizeRecents, pinRecent, recordRecent, removeRecent, restoreRecent } from '../../shared/recents'
import { searchConversations, toMeta } from '../../shared/chat-history'
import { browserCurrentBytes } from './annotation-engine-browser'
import {
  listConversationDocs,
  loadConversationDoc,
  saveConversationDoc,
  subscribeConversationChanges
} from './extension-chat-history'
import { forgetRecentThumbs, loadRecentThumbs, saveRecentThumb } from './extension-recent-thumbs'
import { deleteDocument, dropDraft, loadDocument, saveDocument, saveDraft } from './web-documents'

const K_RECENTS = 'pdfx-tablet-recents'
const K_FOLDERS = 'pdfx-tablet-folders'
/** path → SHA-256 of the file as it was opened, to know it when it comes back */
const K_OPENED = 'pdfx-tablet-opened'
/** A mark reaches the draft this long after the last one: serializing the
 *  document costs, and a line of handwriting is many strokes */
const DRAFT_DELAY_MS = 1200
/** A removed entry can be undone, so its document goes a while later */
const FORGET_DELAY_MS = 60_000

const read = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
const store = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage refused: the session goes on without remembering */
  }
}

const folders = (): LibraryFolder[] => normalizeFolders(read(K_FOLDERS))
const recents = (): RecentFile[] => pruneFolderRefs(normalizeRecents(read(K_RECENTS)), folders())
const opened = (): Record<string, string> => {
  const raw = read(K_OPENED)
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, string>) : {}
}
const nameOf = (path: string): string => recents().find((r) => r.path === path)?.name ?? path

interface ClaudeHost {
  use?(name: 'downloads'): Promise<{ save(req: { filename: string; data: Blob }): Promise<unknown> } | null>
}

/** Hand the reader a file: the host page's own save where there is one, the
 *  system's share sheet (on an iPad that is «Save to Files»), else a download.
 *  Null when the reader called it off. */
async function handOver(
  name: string,
  data: Uint8Array,
  download: () => Promise<{ path: string } | FileError | null>
): Promise<{ path: string } | FileError | null> {
  const blob = new Blob([data as BlobPart], { type: 'application/pdf' })
  const host = (window as unknown as { claude?: ClaudeHost }).claude
  if (host?.use) {
    const downloads = await host.use('downloads')
    if (downloads) {
      try {
        await downloads.save({ filename: name, data: blob })
        return { path: name }
      } catch (err) {
        const code = (err as { code?: string } | null)?.code
        return code === 'declined' ? null : { error: code ?? String(err) }
      }
    }
  }
  const file = new File([blob], name, { type: 'application/pdf' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return { path: name }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return null
      // Refused here (a frame, a gesture long past): the download is left
    }
  }
  return download()
}

/** A file the reader picked or dropped, kept in the library from now on */
export async function takeIntoLibrary(picked: FilePayload): Promise<FilePayload> {
  const print = await digest(picked.data)
  const prints = opened()
  // The same file again is the library's copy of it, marks and all
  const known = recents().find((r) => prints[r.path] === print)
  const held = known && (await loadDocument(known.path).catch(() => null))
  if (known && held) {
    store(K_RECENTS, recordRecent(recents(), known.path, known.name, Date.now()))
    return { path: known.path, name: known.name, data: held }
  }
  // Another file of the same name goes beside the first, whose marks stay
  const stem = picked.name.replace(/\.pdf$/i, '')
  let path = picked.name
  for (let n = 2; recents().some((r) => r.path === path); n++) path = `${stem} (${n}).pdf`
  try {
    await saveDocument(path, picked.data)
    store(K_OPENED, { ...prints, [path]: print })
    void navigator.storage?.persist?.().catch(() => false)
  } catch (err) {
    // No room, or no storage at all: it can still be read now
    console.error('[pdfx] document not kept:', err)
  }
  store(K_RECENTS, recordRecent(recents(), path, path, Date.now()))
  return { path, name: path, data: picked.data }
}

export function createTabletApi(base: PdfxApi): PdfxApi {
  const pending = new Map<string, number>()
  const cancelDraft = (path: string): void => {
    window.clearTimeout(pending.get(path))
    pending.delete(path)
  }
  const flushDraft = async (path: string): Promise<void> => {
    cancelDraft(path)
    const bytes = await browserCurrentBytes(path)
    if (bytes) await saveDraft(path, bytes)
  }
  const marked = (path: string): void => {
    cancelDraft(path)
    pending.set(
      path,
      window.setTimeout(() => {
        flushDraft(path).catch((err) => console.error('[pdfx] draft not kept:', err))
      }, DRAFT_DELAY_MS)
    )
  }
  // The page is about to be put away: what waits is written now
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return
    for (const path of [...pending.keys()]) void flushDraft(path).catch(() => {})
  })
  /** An engine write, then the draft — only when the write landed */
  const thenDraft = async <T extends object>(path: string, op: Promise<T>): Promise<T> => {
    const result = await op
    if (!('error' in result)) marked(path)
    return result
  }

  return {
    ...base,

    openFileDialog: async (): Promise<FilePayload | FileError | null> => {
      const picked = await base.openFileDialog()
      if (!picked || 'error' in picked) return picked
      return takeIntoLibrary(picked)
    },
    readFile: async (path) => {
      try {
        const data = await loadDocument(path)
        return data ? { path, name: nameOf(path), data } : { error: path }
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) }
      }
    },
    docOpened: (path) => {
      if (recents().some((r) => r.path === path))
        store(K_RECENTS, recordRecent(recents(), path, nameOf(path), Date.now()))
    },

    // ---------- Library ----------
    getRecents: async () => recents(),
    removeRecent: async (path) => {
      const next = removeRecent(recents(), path)
      store(K_RECENTS, next)
      window.setTimeout(() => {
        if (recents().some((r) => r.path === path)) return
        void forgetRecentThumbs([path])
        void deleteDocument(path).catch(() => {})
      }, FORGET_DELAY_MS)
      return next
    },
    restoreRecent: async (entry, index) => {
      const [clean] = normalizeRecents([entry])
      if (clean) store(K_RECENTS, restoreRecent(recents(), clean, index))
      return recents()
    },
    pinRecent: async (path, pinned) => {
      store(K_RECENTS, pinRecent(recents(), path, pinned, Date.now()))
      return recents()
    },
    getLibraryFolders: async () => folders(),
    libraryFolderOp: async (op) => {
      const clean = sanitizeFolderOp(op)
      if (clean) {
        const next = applyFolderOp({ folders: folders(), recents: recents() }, clean, Date.now())
        store(K_FOLDERS, next.folders)
        store(K_RECENTS, next.recents)
      }
      return { folders: folders(), recents: recents() }
    },
    getRecentThumbs: async () => {
      const stored = await loadRecentThumbs()
      const out: Record<string, RecentThumbView> = {}
      for (const { path } of recents()) {
        if (!stored[path]) continue
        const page = (await base.getPosition(path))?.page
        out[path] = page === undefined ? stored[path] : { ...stored[path], page }
      }
      return out
    },
    setRecentThumb: (path, thumb) => {
      const clean = sanitizeRecentThumb(thumb)
      if (clean && recents().some((r) => r.path === path)) void saveRecentThumb(path, clean)
    },
    readRecentForThumb: (path) => loadDocument(path).catch(() => null),

    // ---------- Marks ----------
    annotate: (req) => thenDraft(req.path, base.annotate(req)),
    updateAnnotation: (req) => thenDraft(req.path, base.updateAnnotation(req)),
    deleteAnnotation: (req) => thenDraft(req.path, base.deleteAnnotation(req)),
    setFormField: (req) => thenDraft(req.path, base.setFormField(req)),
    docDiscard: async (path) => {
      cancelDraft(path)
      await dropDraft(path)
    },
    // Save keeps the document in the library; a copy is what leaves it
    saveDocumentBytes: async (path, _name, data) => {
      cancelDraft(path)
      try {
        await saveDocument(path, data)
        return { path }
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) }
      }
    },
    saveFileAs: (name, data) => handOver(name, data, () => base.saveFileAs(name, data)),

    // ---------- Conversations (kept as the extension keeps them) ----------
    getConversations: loadConversationDoc,
    setConversations: saveConversationDoc,
    listConversations: async () => (await listConversationDocs()).map(toMeta),
    searchConversations: async (query) => searchConversations(await listConversationDocs(), query),
    onConversationsChanged: subscribeConversationChanges,

    openExternal: (url) => {
      // A link pressed, not window.open: a page shown inside another is often
      // refused the latter
      const a = document.createElement('a')
      a.href = url
      a.target = '_blank'
      a.rel = 'noopener'
      a.click()
    },
    // No provider can be reached from the trial, so the assistant is off
    // rather than answering with the preview's stand-in
    aiGetConfig: async () => ({ ...(await base.aiGetConfig()), access: 'off' as const })
  }
}

async function digest(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
