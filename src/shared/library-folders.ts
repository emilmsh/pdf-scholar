// Folders in the library (Emil, 2026-12-11, from a reader's wish to sort his
// PDFs into Math, Physics, CS …): a shell over the recents list, the way
// «Festet» is — never the file system's folders. A folder is a name; a
// document is in it when its recents entry names the folder's id
// (`RecentFile.folders`), so a document can sit in several, and a document in
// a folder outlives the RECENTS_MAX cap the way a pinned one does.
//
// Two stores keep this (main's pdfx-state.json and the extension's
// chrome.storage), so every change goes through `applyFolderOp` here, and
// everything that arrives from a renderer or a stored file is untrusted input.
// Pure functions: scripts/test-library-folders.mjs runs them as they are.
import type { LibraryFolder, LibraryFolderOp, RecentFile } from './types'
import { foldForSearch, matchesAllWords } from './text-fold'
import { RECENTS_MAX } from './defaults'

/** More than anyone sorts a library into, few enough that a runaway list
 *  cannot bloat the state file */
export const FOLDERS_MAX = 100
export const FOLDER_NAME_MAX = 60

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/

export function validFolderId(id: unknown): id is string {
  return typeof id === 'string' && ID_RE.test(id)
}

/** A typed name as it is kept: control and bidi characters out, whitespace
 *  runs one space, trimmed, cut at FOLDER_NAME_MAX; null when nothing is left */
export function cleanFolderName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (name === '') return null
  return [...name].slice(0, FOLDER_NAME_MAX).join('').trim()
}

const fold = foldForSearch

/** Another folder already has this name (case-folded) */
export function folderNameTaken(folders: readonly LibraryFolder[], name: string, except?: string): boolean {
  const key = fold(name)
  return folders.some((f) => f.id !== except && fold(f.name) === key)
}

/** Alphabetical, numbers in number order («Kurs 2» before «Kurs 10») */
export function sortFolders(folders: readonly LibraryFolder[]): LibraryFolder[] {
  return [...folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
}

/** The stored list, shape-checked: an entry without a valid id and a name is
 *  dropped, an id or a name twice keeps the first, at most FOLDERS_MAX */
export function normalizeFolders(raw: unknown): LibraryFolder[] {
  if (!Array.isArray(raw)) return []
  const out: LibraryFolder[] = []
  for (const f of raw) {
    if (out.length >= FOLDERS_MAX) break
    if (!f || typeof f !== 'object') continue
    const { id, name, createdAt } = f as Record<string, unknown>
    if (!validFolderId(id) || out.some((o) => o.id === id)) continue
    const clean = cleanFolderName(name)
    if (clean === null || folderNameTaken(out, clean)) continue
    out.push({
      id,
      name: clean,
      createdAt: typeof createdAt === 'number' && Number.isFinite(createdAt) ? createdAt : 0
    })
  }
  return out
}

/** An entry's folder list as stored: valid ids, each once, bounded */
export function normalizeEntryFolders(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const id of raw) {
    if (out.length >= FOLDERS_MAX) break
    if (validFolderId(id) && !out.includes(id)) out.push(id)
  }
  return out
}

/** The entry with `folders` set — the key left out when the list is empty,
 *  so an entry in no folder is byte for byte what it always was */
export function withFolders(entry: RecentFile, folders: readonly string[]): RecentFile {
  const { folders: _old, ...rest } = entry
  return folders.length > 0 ? { ...rest, folders: [...folders] } : rest
}

/** Ids naming no folder taken out of every entry — a folder deleted in another
 *  window, a hand-edited file. Entries without a stale id come back as they were. */
export function pruneFolderRefs(recents: RecentFile[], folders: readonly LibraryFolder[]): RecentFile[] {
  const known = new Set(folders.map((f) => f.id))
  return recents.map((r) => {
    if (!r.folders || r.folders.every((id) => known.has(id))) return r
    return withFolders(r, r.folders.filter((id) => known.has(id)))
  })
}

/** The entry at `path` put into these folders as well (a moved file taking
 *  its old entry's folders along, shared/doc-identity.ts) */
export function addToFolders(recents: RecentFile[], path: string, ids: readonly string[]): RecentFile[] {
  return recents.map((r) =>
    r.path === path ? withFolders(r, [...new Set([...(r.folders ?? []), ...ids])]) : r
  )
}

/** A change sent from a renderer, shape-checked; null for anything else */
export function sanitizeFolderOp(raw: unknown): LibraryFolderOp | null {
  if (!raw || typeof raw !== 'object') return null
  const op = raw as Record<string, unknown>
  if (!validFolderId(op.id)) return null
  switch (op.kind) {
    case 'create': {
      const name = cleanFolderName(op.name)
      if (name === null) return null
      const paths = Array.isArray(op.paths)
        ? op.paths.filter((p): p is string => typeof p === 'string' && p !== '').slice(0, 10_000)
        : []
      return { kind: 'create', id: op.id, name, paths }
    }
    case 'rename': {
      const name = cleanFolderName(op.name)
      return name === null ? null : { kind: 'rename', id: op.id, name }
    }
    case 'delete':
      return { kind: 'delete', id: op.id }
    case 'file':
      if (typeof op.path !== 'string' || op.path === '') return null
      return { kind: 'file', id: op.id, path: op.path, member: op.member === true }
    default:
      return null
  }
}

export interface Library {
  folders: LibraryFolder[]
  recents: RecentFile[]
}

/** One change to the folders, as both stores apply it. A change that cannot
 *  be made (a name taken, a folder or entry that is not there, the cap) leaves
 *  the library as it was. Nothing here trims the recents: a folder deleted, or
 *  a document taken out of one, stays in the list until newer files push it
 *  out — the rule unpinning follows. */
export function applyFolderOp(lib: Library, op: LibraryFolderOp, now: number): Library {
  const { folders, recents } = lib
  switch (op.kind) {
    case 'create': {
      // `create` with the id of a folder just deleted, and its documents, is
      // also how a deletion is undone
      if (folders.some((f) => f.id === op.id)) return lib
      if (folders.length >= FOLDERS_MAX || folderNameTaken(folders, op.name)) return lib
      const into = new Set(op.paths ?? [])
      return {
        folders: [...folders, { id: op.id, name: op.name, createdAt: now }],
        recents: recents.map((r) =>
          into.has(r.path) ? withFolders(r, [...(r.folders ?? []), op.id]) : r
        )
      }
    }
    case 'rename': {
      if (!folders.some((f) => f.id === op.id) || folderNameTaken(folders, op.name, op.id)) return lib
      return { folders: folders.map((f) => (f.id === op.id ? { ...f, name: op.name } : f)), recents }
    }
    case 'delete': {
      if (!folders.some((f) => f.id === op.id)) return lib
      return {
        folders: folders.filter((f) => f.id !== op.id),
        recents: recents.map((r) =>
          r.folders?.includes(op.id) ? withFolders(r, r.folders.filter((id) => id !== op.id)) : r
        )
      }
    }
    case 'file': {
      if (!folders.some((f) => f.id === op.id)) return lib
      const at = recents.findIndex((r) => r.path === op.path)
      if (at < 0) return lib
      const entry = recents[at]
      const has = entry.folders?.includes(op.id) ?? false
      if (has === op.member) return lib
      const next = op.member
        ? [...(entry.folders ?? []), op.id]
        : (entry.folders ?? []).filter((id) => id !== op.id)
      const out = [...recents]
      out[at] = withFolders(entry, next)
      return { folders, recents: out }
    }
  }
}

/** The documents in a folder, in the list's own order (newest first) */
export function folderEntries(recents: readonly RecentFile[], id: string): RecentFile[] {
  return recents.filter((r) => r.folders?.includes(id))
}

/** How many documents each folder holds */
export function folderCounts(recents: readonly RecentFile[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of recents) for (const id of r.folders ?? []) out.set(id, (out.get(id) ?? 0) + 1)
  return out
}

/** What «Nylig lest» shows with no folder chosen and nothing typed: the pinned
 *  entries and the RECENTS_MAX newest of the rest — exactly the list before
 *  folders. A document kept only because it is in a folder lives in its folder
 *  and in search, not here. */
export function recentView(recents: readonly RecentFile[]): RecentFile[] {
  let unpinned = 0
  return recents.filter((r) => r.pinnedAt !== undefined || ++unpinned <= RECENTS_MAX)
}

/** The library's search: every typed word must occur in the name, the path
 *  or the name of a folder the document is in, case-folded, regex characters
 *  literal — the «Alle faner» rule. So «fysikk» finds what is filed under
 *  Fysikk, and «fysikk kvante» the quantum papers in it. */
export function searchRecents(
  recents: readonly RecentFile[],
  query: string,
  folders: readonly LibraryFolder[] = []
): RecentFile[] {
  const names = new Map(folders.map((f) => [f.id, f.name]))
  return recents.filter((r) => {
    const filed = (r.folders ?? []).map((id) => names.get(id)).filter((n): n is string => !!n)
    return matchesAllWords([r.name, r.path, ...filed].join(' '), query)
  })
}
