import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AiConfigView,
  LibraryFolder,
  LibraryFolderOp,
  RecentFile,
  RecentsGridSize,
  Settings,
  UpdateCheckOutcome,
  UpdateUnsupportedReason
} from '../../../shared/types'
import { openNews } from './News'
import { BREW_UPGRADE_COMMAND } from '../../../shared/update-channel'
import { readingProgress } from '../../../shared/recent-thumbs'
import { recentsGridSizeOrDefault, splitRecents, stepRecentsGridSize } from '../../../shared/recents'
import {
  folderCounts,
  folderEntries,
  recentView,
  searchRecents,
  sortFolders
} from '../../../shared/library-folders'
import { ENTRY_DRAG_MIME, EntryFolderMenu, FolderBar } from './LibraryFolders'
import { bridge, isElectron, isExtension } from '../bridge'
import { locale, t, useLang } from '../i18n'
import {
  AppMark,
  IconArrowLeft,
  IconComment,
  IconDocument,
  IconFolder,
  IconFolderOpen,
  IconGrid,
  IconHeart,
  IconList,
  IconLock,
  IconMinus,
  IconPin,
  IconPlus,
  IconSearch,
  IconSparkle
} from './icons'
import { AiSettings } from './AiPanel'
import FileAccessNotice from './FileAccessNotice'
import { dismissFileAccessNotice, fileAccessGranted, fileAccessNoticeDismissed } from '../extension-file-access'
import { useRecentThumbs } from '../hooks/useRecentThumbs'
import ConversationsLibrary from './ConversationsLibrary'
import type { ConversationMeta } from '../chat-store'
import { countByDocument } from '../../../shared/chat-library'
import { listAllConversations, onConversationsChanged } from '../chat-store'

type LibraryTab = 'recents' | 'conversations'
const LIBRARY_TAB_KEY = 'pdfx-library-tab'

/** The tab the reader last chose — a per-viewer convenience (localStorage),
 *  falling back to «Nylig lest» wherever storage is unavailable */
function loadLibraryTab(): LibraryTab {
  try {
    return localStorage.getItem(LIBRARY_TAB_KEY) === 'conversations' ? 'conversations' : 'recents'
  } catch {
    return 'recents'
  }
}

const LIBRARY_FOLDER_KEY = 'pdfx-library-folder'

/** The folder the reader last had open, per viewer like the tab; a folder
 *  since deleted reads as none */
function loadLibraryFolder(): string | null {
  try {
    return localStorage.getItem(LIBRARY_FOLDER_KEY)
  } catch {
    return null
  }
}

/** A new folder's id. randomUUID needs a secure context, which every page of
 *  ours is; the fallback is for a page that somehow is not. */
function newFolderId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  }
}

type RecentsView = Settings['recentsView']

interface Props {
  recents: RecentFile[]
  onOpenDialog(): void
  onOpenRecent(path: string): Promise<void> | void
  /** «Nylig lest» as the compact list or as a grid of first pages (issue #28) */
  recentsView: RecentsView
  onRecentsViewChange(view: RecentsView): void
  /** How large the grid's first pages are drawn (issue #29) */
  recentsGridSize: RecentsGridSize
  onRecentsGridSizeChange(size: RecentsGridSize): void
  /** The list as the store now holds it, after a pin, a removal or its undo
   *  here — the library calls the bridge itself and hands the answer up */
  onRecentsChange(recents: RecentFile[]): void
  /** A document still open behind this screen, and the way back to it.
   *
   *  The extension only. There, this screen IS the library and there is no tab
   *  strip to return through — so without this the back arrow was a one-way
   *  door with an unsaved document stranded behind it (Emil, 2026-08-09). The
   *  desktop leaves it undefined: its tab strip is the way back, and a second
   *  control saying the same thing would be clutter. */
  resume?: { name: string; onResume(): void } | undefined
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
}

export function updateOutcomeText(outcome: UpdateCheckOutcome): string {
  switch (outcome.status) {
    case 'none':
      return t('update.upToDate', { current: outcome.current })
    case 'available':
      return t('update.checkAvailable', { version: outcome.version ?? '' })
    case 'ready':
      return t('update.checkReady', { version: outcome.version ?? '' })
    case 'manual':
      // The notice raised alongside this carries the copyable command; this
      // line is the one-liner for the toolbar menu and the welcome screen.
      return outcome.channel === 'brew'
        ? t('update.checkManualBrew', {
            version: outcome.version ?? '',
            command: BREW_UPGRADE_COMMAND
          })
        : t('update.checkManualDownload', { version: outcome.version ?? '' })
    case 'unsupported':
      if (outcome.reason === 'store') return t('update.unsupportedStore')
      return t('update.unsupportedDev')
    case 'error':
      return t('update.checkError')
  }
}

/** A picked file has no folder path — the `fsa:` pseudo-path is an internal
 *  key, so show the same hint the sidebar uses. */
function recentLocation(path: string): string {
  return path.startsWith('fsa:') ? t('doc.pickedHint') : path
}

export default function Welcome({
  recents,
  onOpenDialog,
  onOpenRecent,
  recentsView,
  onRecentsViewChange,
  recentsGridSize,
  onRecentsGridSizeChange,
  onRecentsChange,
  resume
}: Props): React.JSX.Element {
  useLang()
  const gridSize = recentsGridSizeOrDefault(recentsGridSize)

  // ---------- Folders and search ----------
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  // Read again whenever the recents are: the app refreshes those each time
  // the library comes into view, and a folder made in another window must
  // show up here as its documents do
  useEffect(() => {
    let stale = false
    void bridge.getLibraryFolders().then((f) => {
      if (!stale) setFolders(f)
    })
    return () => {
      stale = true
    }
  }, [recents])
  const sortedFolders = useMemo(() => sortFolders(folders), [folders])
  const counts = useMemo(() => folderCounts(recents), [recents])
  const [folderChoice, setFolderChoice] = useState<string | null>(loadLibraryFolder)
  const chooseFolder = (id: string | null): void => {
    setFolderChoice(id)
    try {
      if (id === null) localStorage.removeItem(LIBRARY_FOLDER_KEY)
      else localStorage.setItem(LIBRARY_FOLDER_KEY, id)
    } catch {
      /* remembered for this visit only */
    }
  }
  const currentFolder = folders.find((f) => f.id === folderChoice) ?? null
  const [query, setQuery] = useState('')
  const q = query.trim()
  // «Nylige» with nothing typed is the list as it always was; a search in it
  // covers the whole library, documents kept only in a folder included
  const currentId = currentFolder?.id ?? null
  const shown = useMemo(() => {
    const scope = currentId ? folderEntries(recents, currentId) : q ? recents : recentView(recents)
    return q ? searchRecents(scope, q, folders) : scope
  }, [recents, currentId, q, folders])
  const { pinned, recent } = splitRecents(shown)
  // The grid pictures what it SHOWS: with folders the stored list is no
  // longer bounded by the cap, and a first page drawn for every document ever
  // filed would read every one of those files on the first look at the grid
  const thumbs = useRecentThumbs(shown, recentsView === 'grid')

  /** The entry whose folder menu is open, and where */
  const [entryMenu, setEntryMenu] = useState<{ path: string; anchor: { left: number; top: number; bottom: number } } | null>(null)
  const menuEntry = entryMenu ? recents.find((r) => r.path === entryMenu.path) : undefined

  const folderOp = useCallback(
    (op: LibraryFolderOp): Promise<void> =>
      bridge.libraryFolderOp(op).then((next) => {
        setFolders(next.folders)
        onRecentsChange(next.recents)
      }),
    [onRecentsChange]
  )
  const createFolder = (name: string, paths: string[] = []): void => {
    const id = newFolderId()
    void folderOp({ kind: 'create', id, name, paths })
  }

  /** The last folder deleted, while its «Angre» is on offer — with the
   *  documents that were in it, so the undo puts them back */
  const [deletedFolder, setDeletedFolder] = useState<{ folder: LibraryFolder; paths: string[] } | null>(null)
  const deletedTimerRef = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (deletedTimerRef.current !== null) window.clearTimeout(deletedTimerRef.current)
    },
    []
  )
  const deleteFolder = (folder: LibraryFolder): void => {
    const paths = folderEntries(recents, folder.id).map((r) => r.path)
    if (folderChoice === folder.id) chooseFolder(null)
    void folderOp({ kind: 'delete', id: folder.id })
    if (deletedTimerRef.current !== null) window.clearTimeout(deletedTimerRef.current)
    // One «Angre» on offer at a time: this one replaces a removal's
    setRemoved(null)
    setDeletedFolder({ folder, paths })
    deletedTimerRef.current = window.setTimeout(() => setDeletedFolder(null), 6000)
  }
  const undoDeleteFolder = (): void => {
    if (!deletedFolder) return
    const { folder, paths } = deletedFolder
    void folderOp({ kind: 'create', id: folder.id, name: folder.name, paths })
    setDeletedFolder(null)
  }

  // ---------- «Samtaler» (issue #46) ----------
  const [conversations, setConversations] = useState<ConversationMeta[]>([])
  /** «Vis samtaler» on a recents entry: the tab, filtered on that document */
  const [docFilter, setDocFilter] = useState<string | null>(null)
  const convCounts = useMemo(() => countByDocument(conversations), [conversations])
  const [tabChoice, setTabChoice] = useState<LibraryTab>(loadLibraryTab)
  const [tidyOpen, setTidyOpen] = useState(false)
  const [reading, setReading] = useState(false)
  const reloadConversations = useCallback(() => {
    void listAllConversations().then(setConversations)
  }, [])
  useEffect(() => {
    reloadConversations()
    return onConversationsChanged(() => reloadConversations())
  }, [reloadConversations])
  const chooseTab = (tab: LibraryTab): void => {
    setTabChoice(tab)
    try {
      localStorage.setItem(LIBRARY_TAB_KEY, tab)
    } catch {
      /* remembered for this visit only */
    }
  }
  // A tab with nothing in it is never the one shown
  const tab: LibraryTab =
    conversations.length === 0 ? 'recents' : recents.length === 0 ? 'conversations' : tabChoice
  const showConvs = tab === 'conversations'

  // ---------- Keeping the list tidy (issue #29) ----------
  /** The last entry taken out, while its «Angre» is still on offer. Only the
   *  last: a second removal replaces the offer rather than stacking them. */
  const [removed, setRemoved] = useState<{ entry: RecentFile; index: number } | null>(null)
  const removedTimerRef = useRef<number | null>(null)
  const clearRemovedTimer = (): void => {
    if (removedTimerRef.current !== null) window.clearTimeout(removedTimerRef.current)
    removedTimerRef.current = null
  }
  useEffect(() => clearRemovedTimer, [])

  const removeEntry = useCallback(
    (entry: RecentFile) => {
      const index = recents.findIndex((r) => r.path === entry.path)
      void bridge.removeRecent(entry.path).then(onRecentsChange)
      clearRemovedTimer()
      setDeletedFolder(null)
      setRemoved({ entry, index: Math.max(0, index) })
      removedTimerRef.current = window.setTimeout(() => setRemoved(null), 6000)
    },
    [recents, onRecentsChange]
  )
  const undoRemove = (): void => {
    if (!removed) return
    clearRemovedTimer()
    void bridge.restoreRecent(removed.entry, removed.index).then(onRecentsChange)
    setRemoved(null)
  }
  const togglePin = (entry: RecentFile): void => {
    void bridge.pinRecent(entry.path, entry.pinnedAt === undefined).then(onRecentsChange)
  }

  /** The entry's own two actions, beside — never inside — its button (a
   *  button cannot hold buttons). Revealed on hover and focus, always shown
   *  on touch; Delete on the focused entry does what the cross does. */
  const entryActions = (r: RecentFile): React.JSX.Element => {
    const isPinned = r.pinnedAt !== undefined
    const pinLabel = t(isPinned ? 'welcome.recentsUnpin' : 'welcome.recentsPin')
    const convs = convCounts.get(r.path) ?? 0
    const filed = (r.folders?.length ?? 0) > 0
    const menuOpen = entryMenu?.path === r.path
    // In a folder the cross takes the document out of that folder; elsewhere
    // it takes it out of the library
    const removeLabel = currentFolder
      ? t('folders.takeOut', { name: currentFolder.name })
      : t('welcome.recentsRemove')
    return (
      <span className={`recent-actions${menuOpen ? ' is-open' : ''}`}>
        {convs > 0 && (
          <button
            className="recent-action"
            title={t('lib.showConversations')}
            aria-label={t('lib.showConversations')}
            onClick={() => {
              setDocFilter(r.path)
              chooseTab('conversations')
            }}
          >
            <IconComment size={14} />
          </button>
        )}
        <button
          className={`recent-action${filed ? ' is-on' : ''}`}
          title={t('folders.entry')}
          aria-label={t('folders.entry')}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={(e) => {
            if (menuOpen) return setEntryMenu(null)
            const b = e.currentTarget.getBoundingClientRect()
            setEntryMenu({ path: r.path, anchor: { left: b.left, top: b.top, bottom: b.bottom } })
          }}
        >
          <IconFolder size={14} />
        </button>
        <button
          className={`recent-action${isPinned ? ' is-on' : ''}`}
          title={pinLabel}
          aria-label={pinLabel}
          aria-pressed={isPinned}
          onClick={() => togglePin(r)}
        >
          {/* The upright tack, lit when pinned (the toolbar's convention) */}
          <IconPin size={14} />
        </button>
        <button
          className="recent-action"
          title={removeLabel}
          aria-label={removeLabel}
          onClick={() => removeOrTakeOut(r)}
        >
          ✕
        </button>
      </span>
    )
  }
  const removeOrTakeOut = (r: RecentFile): void => {
    if (currentFolder) void folderOp({ kind: 'file', id: currentFolder.id, path: r.path, member: false })
    else removeEntry(r)
  }
  const onEntryKey = (e: React.KeyboardEvent, r: RecentFile): void => {
    if (e.key !== 'Delete') return
    e.preventDefault()
    removeOrTakeOut(r)
  }
  /** An entry dragged onto a folder chip goes into that folder */
  const onEntryDragStart = (e: React.DragEvent, r: RecentFile): void => {
    e.dataTransfer.setData(ENTRY_DRAG_MIME, r.path)
    e.dataTransfer.effectAllowed = 'copy'
  }

  /** A quiet mark on an entry that has conversations — the count beside a
   *  speech bubble, in the secondary text colour. Not a button (it sits
   *  inside the entry's own); «Vis samtaler» among the actions goes there. */
  const convBadge = (r: RecentFile): React.JSX.Element | null => {
    const n = convCounts.get(r.path) ?? 0
    if (n === 0) return null
    const label = t('lib.badge', { count: String(n) })
    return (
      <span className="recent-convs" title={label} aria-label={label}>
        <IconComment size={12} />
        {n}
      </span>
    )
  }

  const gridItem = (r: RecentFile): React.JSX.Element => {
    const thumb = thumbs[r.path]
    const progress = readingProgress(thumb?.page, thumb?.pages)
    const at = progress
      ? t('welcome.recentsProgress', {
          page: String(progress.page),
          pages: String(progress.pages)
        })
      : null
    return (
      <li key={r.path} className="recent-item">
        <button
          className="recent-card"
          onClick={() => onOpenRecent(r.path)}
          onKeyDown={(e) => onEntryKey(e, r)}
          draggable
          onDragStart={(e) => onEntryDragStart(e, r)}
          title={[recentLocation(r.path), formatDate(r.lastOpened)].join('\n')}
        >
          {/* A fixed frame whatever arrives in it, so a picture drawn late
              never moves the grid. The sheet is white paper recoloured as a
              whole, picture and margin alike, so a letterboxed page has no
              visible seam. */}
          <span className="recent-cover">
            <span className="recent-sheet">
              {thumb?.url && <img src={thumb.url} alt="" draggable={false} />}
            </span>
            {!thumb?.url && (thumb?.locked ? <IconLock size={22} /> : <IconDocument size={22} />)}
            {progress && (
              <span className="recent-progress" style={{ width: `${progress.fraction * 100}%` }} />
            )}
          </span>
          <span className="recent-card-name">{r.name}</span>
          {/* One line under the name: the page on the left, the conversation
              count at the right edge (Emil, 2026-10-24 — they stacked) */}
          {(at || convCounts.get(r.path)) && (
            <span className="recent-card-foot">
              {at && <span className="recent-card-meta">{at}</span>}
              {convBadge(r)}
            </span>
          )}
        </button>
        {entryActions(r)}
      </li>
    )
  }

  const listItem = (r: RecentFile): React.JSX.Element => (
    <li key={r.path} className="recent-item">
      <button
        className="recent-row"
        onClick={() => onOpenRecent(r.path)}
        onKeyDown={(e) => onEntryKey(e, r)}
        draggable
        onDragStart={(e) => onEntryDragStart(e, r)}
        title={r.path.startsWith('fsa:') ? undefined : r.path}
      >
        <IconDocument />
        <span className="recent-name">{r.name}</span>
        <span className="recent-path">{recentLocation(r.path)}</span>
        <span className="recent-date">
          {convBadge(r)}
          {formatDate(r.lastOpened)}
        </span>
      </button>
      {entryActions(r)}
    </li>
  )

  const group = (items: RecentFile[]): React.JSX.Element =>
    recentsView === 'grid' ? (
      <ul className={`recents-grid size-${gridSize}`}>{items.map(gridItem)}</ul>
    ) : (
      <ul className="recents-list">{items.map(listItem)}</ul>
    )
  const [config, setConfig] = useState<AiConfigView | null>(null)
  const [showAiSetup, setShowAiSetup] = useState(false)
  const [updateChecking, setUpdateChecking] = useState(false)
  const [updateOutcome, setUpdateOutcome] = useState<UpdateCheckOutcome | null>(null)
  const [version, setVersion] = useState('')
  // undefined while probing; 'store' hides the manual check (the Store owns
  // updates there, so the control would only ever say "nothing to do").
  const [updSupport, setUpdSupport] = useState<UpdateUnsupportedReason | null | undefined>(undefined)

  // The browser-extension target only: ask for «Gi tilgang til URL-adresser for
  // fil» when the browser says we do not have it. A store install never does,
  // and nothing in the install flow can say so — this card is the whole ask
  // (see extension-file-access.ts). Dismissible, because until the user opens a
  // local PDF nothing is actually broken.
  const [needsFileAccess, setNeedsFileAccess] = useState(false)

  useEffect(() => {
    void bridge.getVersion().then(setVersion)
    void bridge.updateSupport().then(setUpdSupport)
  }, [])

  useEffect(() => {
    if (!isExtension) return
    let stale = false
    void (async () => {
      if ((await fileAccessGranted()) !== false) return
      if (await fileAccessNoticeDismissed()) return
      if (!stale) setNeedsFileAccess(true)
    })()
    return () => {
      stale = true
    }
  }, [])

  const showUpdateCheck = isElectron && updSupport !== undefined && updSupport !== 'store'

  const checkForUpdates = (): void => {
    if (updateChecking) return
    setUpdateChecking(true)
    setUpdateOutcome(null)
    void bridge
      .updateCheck()
      .then(setUpdateOutcome)
      .catch(() => setUpdateOutcome({ status: 'error', current: '' }))
      .finally(() => setUpdateChecking(false))
  }

  // Load the AI config so we can invite first-time users to add a key. Gate the
  // invitation on "no key for the active provider" so it disappears once set up.
  useEffect(() => {
    let stale = false
    void bridge.aiGetConfig().then((view) => {
      if (!stale) setConfig(view)
    })
    return () => {
      stale = true
    }
  }, [])

  const hasKey = config ? config.hasKey[config.provider] : true

  return (
    <div className="welcome">
      <div className="welcome-inner">
        <div className="welcome-lockup">
          <AppMark className="welcome-mark" />
          <div className="welcome-logo">PDF Scholar</div>
        </div>
        <p className="welcome-tagline">{t('welcome.tagline')}</p>

        <div className="welcome-actions">
          {/* The document you came from leads, because you are one click from
              having meant to go back to it. Opening another is the secondary
              act while one is already open. */}
          {resume && (
            <button className="btn-primary" onClick={resume.onResume}>
              <IconArrowLeft />
              {t('welcome.resume', { name: resume.name })}
            </button>
          )}
          <button className={resume ? 'btn-secondary' : 'btn-primary'} onClick={onOpenDialog}>
            <IconFolderOpen />
            {t('welcome.openPdf')}
          </button>
        </div>
        <p className="welcome-hint">{t('welcome.dragHint')}</p>

        {needsFileAccess && (
          <FileAccessNotice
            variant="welcome"
            onDismiss={() => {
              dismissFileAccessNotice()
              setNeedsFileAccess(false)
            }}
          />
        )}

        {config && !hasKey && (
          <div className="welcome-ai-card">
            <div className="welcome-ai-icon">
              <IconSparkle size={18} />
            </div>
            <div className="welcome-ai-text">
              <div className="welcome-ai-title">{t('welcome.aiTitle')}</div>
              <p className="welcome-ai-body">{t('welcome.aiBody')}</p>
            </div>
            <button className="btn-secondary welcome-ai-btn" onClick={() => setShowAiSetup(true)}>
              {t('welcome.aiSetup')}
            </button>
          </div>
        )}

        {(recents.length > 0 || conversations.length > 0) && (
          <div
            className={`recents${showConvs ? ' is-convs' : recentsView === 'grid' ? ' is-grid' : ''}${showConvs && reading ? ' is-reading' : ''}`}
          >
            <div className="recents-head">
              {conversations.length === 0 ? (
                <h2>{t('welcome.recents')}</h2>
              ) : (
                <div className="library-tabs" role="tablist">
                  {recents.length > 0 && (
                    <button role="tab" aria-selected={!showConvs} className={showConvs ? '' : 'is-active'} onClick={() => chooseTab('recents')}>
                      {t('welcome.recents')}
                    </button>
                  )}
                  <button role="tab" aria-selected={showConvs} className={showConvs ? 'is-active' : ''} onClick={() => chooseTab('conversations')}>
                    {t('lib.tab')}
                  </button>
                </div>
              )}
              {showConvs ? (
                !reading && (
                  <button
                    className={`library-tidy-btn${tidyOpen ? ' is-active' : ''}`}
                    aria-pressed={tidyOpen}
                    onClick={() => setTidyOpen((o) => !o)}
                  >
                    {t('lib.tidy')}
                  </button>
                )
              ) : (
              <div className="recents-tools">
                {/* The library's search: name and path, every word, as the
                    «Alle faner» search reads them */}
                <label className="recents-search">
                  <IconSearch size={14} />
                  <input
                    type="search"
                    value={query}
                    placeholder={
                      currentFolder ? t('lib.searchIn', { name: currentFolder.name }) : t('lib.search')
                    }
                    aria-label={
                      currentFolder ? t('lib.searchIn', { name: currentFolder.name }) : t('lib.search')
                    }
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && query !== '') {
                        e.preventDefault()
                        e.stopPropagation()
                        setQuery('')
                      }
                    }}
                  />
                </label>
                {/* Three fixed sizes — presets, not a slider — and only while
                    there are first pages to size */}
                {recentsView === 'grid' && (
                  <div className="recents-view recents-size" role="group" aria-label={t('welcome.recentsSize')}>
                    <button
                      title={t('welcome.recentsSmaller')}
                      aria-label={t('welcome.recentsSmaller')}
                      disabled={gridSize === 'small'}
                      onClick={() => onRecentsGridSizeChange(stepRecentsGridSize(gridSize, -1))}
                    >
                      <IconMinus size={15} />
                    </button>
                    <button
                      title={t('welcome.recentsLarger')}
                      aria-label={t('welcome.recentsLarger')}
                      disabled={gridSize === 'large'}
                      onClick={() => onRecentsGridSizeChange(stepRecentsGridSize(gridSize, 1))}
                    >
                      <IconPlus size={15} />
                    </button>
                  </div>
                )}
                <div className="recents-view" role="group" aria-label={t('welcome.recentsView')}>
                  <button
                    className={recentsView === 'list' ? 'is-active' : ''}
                    aria-pressed={recentsView === 'list'}
                    title={t('welcome.recentsList')}
                    aria-label={t('welcome.recentsList')}
                    onClick={() => onRecentsViewChange('list')}
                  >
                    <IconList size={16} />
                  </button>
                  <button
                    className={recentsView === 'grid' ? 'is-active' : ''}
                    aria-pressed={recentsView === 'grid'}
                    title={t('welcome.recentsGrid')}
                    aria-label={t('welcome.recentsGrid')}
                    onClick={() => onRecentsViewChange('grid')}
                  >
                    <IconGrid size={16} />
                  </button>
                </div>
              </div>
              )}
            </div>
            {showConvs ? (
              <ConversationsLibrary
                conversations={conversations}
                docFilter={docFilter}
                onDocFilterChange={setDocFilter}
                onChanged={reloadConversations}
                onOpenDocument={onOpenRecent}
                onRecentsMaybeChanged={() => void bridge.getRecents().then(onRecentsChange)}
                tidyOpen={tidyOpen}
                onTidyOpenChange={setTidyOpen}
                onReadingChange={setReading}
              />
            ) : (
            <>
            <FolderBar
              folders={sortedFolders}
              counts={counts}
              current={currentFolder?.id ?? null}
              onSelect={chooseFolder}
              onCreate={(name) => createFolder(name)}
              onRename={(id, name) => void folderOp({ kind: 'rename', id, name })}
              onDelete={deleteFolder}
              onDropEntry={(id, path) => void folderOp({ kind: 'file', id, path, member: true })}
            />
            <div className="recents-box">
              {shown.length === 0 && (
                <p className="recents-empty">
                  {q ? t('lib.searchNone', { query: q }) : t('folders.empty')}
                </p>
              )}
              {/* One box, one scroll: «Festet» on top under its own label,
                  then the rest below a hairline. With nothing pinned there is
                  no label, and the box is the list it always was. */}
              {pinned.length > 0 && (
                <section className="recents-group">
                  <h3>{t('welcome.recentsPinned')}</h3>
                  {group(pinned)}
                </section>
              )}
              {recent.length > 0 && (
                <section className={`recents-group${pinned.length > 0 ? ' after-pinned' : ''}`}>
                  {group(recent)}
                </section>
              )}
            </div>
            </>
            )}
          </div>
        )}

        {/* Quiet footer: version + manual update check (the toolbar's gear
            menu offers the same — this is the copy you see before any
            document is open). If a newer version is found, the regular
            update toast (with its download button) appears alongside. */}
        <div className="welcome-updates">
          {version && <span className="welcome-version">PDF Scholar {version}</span>}
          <button className="welcome-updates-btn" data-place="open.news" onClick={openNews}>
            {t('news.open')}
          </button>
          {showUpdateCheck && (
            <button className="welcome-updates-btn" onClick={checkForUpdates} disabled={updateChecking}>
              {updateChecking ? t('update.checking') : t('update.check')}
            </button>
          )}
          {updateOutcome && <span className="welcome-updates-result">{updateOutcomeText(updateOutcome)}</span>}
        </div>

        <p className="welcome-credit">
          <button
            className="welcome-credit-link"
            onClick={() => bridge.openExternal('https://www.linkedin.com/in/elisabeth-walle-239028140/')}
          >
            {t('welcome.logoCredit')}
          </button>
          <span className="welcome-credit-sep">·</span>
          <button
            className="welcome-sponsor"
            onClick={() => bridge.openExternal('https://github.com/sponsors/emilmsh')}
            title={t('app.sponsorTip')}
          >
            <IconHeart size={12} />
            {t('app.sponsor')}
          </button>
        </p>
      </div>

      {removed && (
        <div className="toast app-toast recents-undo" role="status">
          <span>{t('welcome.recentsRemoved', { name: removed.entry.name })}</span>
          <button className="toast-action" onClick={undoRemove}>
            {t('welcome.recentsUndo')}
          </button>
        </div>
      )}

      {deletedFolder && (
        <div className="toast app-toast recents-undo" role="status">
          <span>{t('folders.deleted', { name: deletedFolder.folder.name })}</span>
          <button className="toast-action" onClick={undoDeleteFolder}>
            {t('welcome.recentsUndo')}
          </button>
        </div>
      )}

      {entryMenu && menuEntry && (
        <EntryFolderMenu
          folders={sortedFolders}
          entryFolders={menuEntry.folders ?? []}
          anchor={entryMenu.anchor}
          onToggle={(id, member) => void folderOp({ kind: 'file', id, path: menuEntry.path, member })}
          onCreate={(name) => createFolder(name, [menuEntry.path])}
          onClose={() => setEntryMenu(null)}
        />
      )}

      {showAiSetup && config && (
        <div className="welcome-ai-backdrop" onMouseDown={() => setShowAiSetup(false)}>
          <div className="welcome-ai-modal" onMouseDown={(e) => e.stopPropagation()}>
            <header className="welcome-ai-modal-head">
              <IconSparkle size={16} />
              <span>{t('welcome.aiTitle')}</span>
            </header>
            <p className="welcome-ai-guide">{t('welcome.aiGuide')}</p>
            <AiSettings
              config={config}
              onSaved={(next) => {
                setConfig(next)
                setShowAiSetup(false)
              }}
              onClose={() => setShowAiSetup(false)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
