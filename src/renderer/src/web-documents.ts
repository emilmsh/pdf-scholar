// The tablet build's documents (web-tablet-api.ts): a page cannot reach a file
// again once it is closed, so the library keeps its own copy in IndexedDB.
// Two stores: `saved` is what the reader opened or last saved, `draft` the
// same document with the marks made since. A mark reaches the draft by itself
// — iPadOS drops a page in the background without asking.
const DB_NAME = 'pdfx-web-documents'
type Store = 'saved' | 'draft'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('saved')
      req.result.createObjectStore('draft')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB'))
  })
}

/** One transaction over both stores, settled when it is on disk */
async function write(change: (store: (name: Store) => IDBObjectStore) => void): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['saved', 'draft'], 'readwrite')
      change((name) => tx.objectStore(name))
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('IndexedDB'))
    })
  } finally {
    db.close()
  }
}

/** The document as last seen: with its unsaved marks, if it has any */
export async function loadDocument(path: string): Promise<Uint8Array | null> {
  const db = await openDb()
  try {
    const tx = db.transaction(['saved', 'draft'], 'readonly')
    const read = (name: Store): Promise<unknown> =>
      new Promise((resolve, reject) => {
        const req = tx.objectStore(name).get(path)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error ?? new Error('IndexedDB'))
      })
    const [draft, saved] = await Promise.all([read('draft'), read('saved')])
    const bytes = draft ?? saved
    return bytes instanceof Uint8Array ? bytes : null
  } finally {
    db.close()
  }
}

/** Opened or saved: these bytes are the document, and no draft stands over it */
export const saveDocument = (path: string, bytes: Uint8Array): Promise<void> =>
  write((store) => {
    store('saved').put(bytes, path)
    store('draft').delete(path)
  })

export const saveDraft = (path: string, bytes: Uint8Array): Promise<void> =>
  write((store) => void store('draft').put(bytes, path))

export const dropDraft = (path: string): Promise<void> => write((store) => void store('draft').delete(path))

export const deleteDocument = (path: string): Promise<void> =>
  write((store) => {
    store('saved').delete(path)
    store('draft').delete(path)
  })
