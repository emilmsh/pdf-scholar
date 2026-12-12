// The library's folders (shared/library-folders.ts): the row of folder chips
// above «Nylig lest», and the menu an entry's folder button opens. A folder is
// the library's own — a name over the recents, never a folder on disk.
//
// Every control here is a button that works the same by touch; dragging an
// entry onto a chip is a shortcut on top, never the only way (feedback:
// discoverability, touch parity).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { LibraryFolder } from '../../../shared/types'
import { cleanFolderName, folderNameTaken } from '../../../shared/library-folders'
import { t } from '../i18n'
import { IconChevronDown, IconFolder, IconMore, IconPlus } from './icons'
import { scrollIntoRow, useSideScroll } from '../side-scroll'

/** The MIME an entry carries when dragged onto a folder chip — ours alone, so
 *  nothing is pasted into a text field and the window's file drop ignores it */
export const ENTRY_DRAG_MIME = 'application/x-pdfx-library-entry'

/** How far the folder row's edges fade — the tab strip's measure */
const ROW_FADE_PX = 28

/** Closes on a press outside `ref` or on Esc. A press on `opener` (the button
 *  that opened the menu) is left to that button, which closes it itself —
 *  otherwise the press closes the menu and the click opens it again. */
function useDismiss(
  ref: React.RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
  opener: string
): void {
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent): void => {
      const target = e.target as Element
      if (target.closest?.(opener)) return
      if (ref.current && !ref.current.contains(target)) onClose()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
    }
  }, [ref, open, onClose, opener])
}

/** A one-line name field: Enter keeps a name no other folder has, Esc or a
 *  press elsewhere gives up. Says so when the name is taken. */
function NameField({
  folders,
  initial,
  except,
  onDone,
  onCancel
}: {
  folders: readonly LibraryFolder[]
  initial: string
  except?: string
  onDone(name: string): void
  onCancel(): void
}): React.JSX.Element {
  const [value, setValue] = useState(initial)
  const name = cleanFolderName(value)
  const taken = name !== null && folderNameTaken(folders, name, except)
  // Enter ends the field, and a blur from its unmounting must not end it twice
  const ended = useRef(false)
  const end = (keep: boolean): void => {
    if (ended.current) return
    ended.current = true
    if (keep && name !== null) onDone(name)
    else onCancel()
  }
  return (
    <span className="folder-name-field">
      <input
        autoFocus
        value={value}
        placeholder={t('folders.namePlaceholder')}
        aria-label={t('folders.namePlaceholder')}
        aria-invalid={taken}
        title={taken ? t('folders.nameTaken') : undefined}
        className={taken ? 'is-taken' : ''}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') {
            e.preventDefault()
            if (!taken) end(name !== null && name !== initial)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            end(false)
          }
        }}
        onBlur={() => end(name !== null && !taken && name !== initial)}
      />
      {taken && <span className="folder-name-taken">{t('folders.nameTaken')}</span>}
    </span>
  )
}

/** Every folder in one list, for the row that has more than it shows (Emil,
 *  2026-12-12): the tab strip's «Alle faner» for the library. Type a few
 *  letters, ↑/↓, Enter — or press a row. */
function AllFolders({
  folders,
  counts,
  current,
  anchor,
  onSelect,
  onClose
}: {
  folders: readonly LibraryFolder[]
  counts: Map<string, number>
  current: string | null
  anchor: { right: number; bottom: number }
  onSelect(id: string | null): void
  onClose(): void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  useDismiss(ref, true, onClose, '.folder-all')
  // «Nylige» first, as in the row; a search lists the folders alone
  const rows = useMemo(() => {
    const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean)
    const hits = folders.filter((f) => {
      const name = f.name.toLocaleLowerCase()
      return words.every((w) => name.includes(w))
    })
    const all: { id: string | null; name: string }[] = hits.map((f) => ({ id: f.id, name: f.name }))
    return words.length ? all : [{ id: null, name: t('folders.recent') }, ...all]
  }, [folders, query])
  const [highlight, setHighlight] = useState(() => Math.max(0, folders.findIndex((f) => f.id === current) + 1))
  useEffect(() => {
    listRef.current?.querySelector('.is-highlighted')?.scrollIntoView({ block: 'nearest' })
  }, [highlight, query])
  const choose = (id: string | null): void => {
    onSelect(id)
    onClose()
  }
  const right = Math.max(8, window.innerWidth - anchor.right)
  return (
    <div
      ref={ref}
      className="tab-all-menu folder-all-menu"
      role="dialog"
      aria-label={t('folders.all')}
      style={{ right, top: anchor.bottom + 4, maxHeight: Math.max(160, window.innerHeight - anchor.bottom - 16) }}
    >
      <input
        className="tab-all-search"
        type="search"
        autoFocus
        value={query}
        placeholder={t('folders.search')}
        aria-label={t('folders.search')}
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value)
          setHighlight(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const n = rows.length
            if (n > 0) setHighlight((h) => (h + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            const row = rows[Math.min(highlight, rows.length - 1)]
            if (row) choose(row.id)
          }
        }}
      />
      <div className="tab-all-list" ref={listRef}>
        {rows.length === 0 && <div className="tab-all-empty">{t('folders.searchNone')}</div>}
        {rows.map((r, i) => (
          <div key={r.id ?? ''} className={`tab-all-row${i === highlight ? ' is-highlighted' : ''}`}>
            <button
              className={`menu-item folder-all-item${r.id === current ? ' is-active' : ''}`}
              aria-current={r.id === current ? 'true' : undefined}
              onClick={() => choose(r.id)}
            >
              {r.id !== null ? <IconFolder size={14} /> : <span className="folder-all-spacer" aria-hidden="true" />}
              <span className="folder-all-name">{r.name}</span>
              {r.id !== null && <span className="folder-chip-count">{counts.get(r.id) ?? 0}</span>}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

export function FolderBar({
  folders,
  counts,
  current,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  onDropEntry
}: {
  /** Sorted */
  folders: readonly LibraryFolder[]
  counts: Map<string, number>
  /** The folder shown; null for «Nylige» */
  current: string | null
  onSelect(id: string | null): void
  onCreate(name: string): void
  onRename(id: string, name: string): void
  onDelete(folder: LibraryFolder): void
  onDropEntry(id: string, path: string): void
}): React.JSX.Element {
  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [dropOn, setDropOn] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  useDismiss(menuRef, menu !== null, () => setMenu(null), '.folder-chip-more')

  // One row that scrolls sideways, never wrapping onto a second (Emil,
  // 2026-12-11: many folders over several rows read badly) — the tab strip's
  // way, with «Ny mappe» kept in view at its end. The chosen folder and a
  // name being edited are scrolled clear of the fades.
  const rowRef = useRef<HTMLDivElement>(null)
  const fade = useSideScroll(rowRef)
  const [all, setAll] = useState<{ right: number; bottom: number } | null>(null)
  const scrolledOnce = useRef(false)
  useLayoutEffect(() => {
    const row = rowRef.current
    const el = row?.querySelector<HTMLElement>('.folder-chip.is-editing, .folder-chip-wrap.is-active, .folder-chip.is-active')
    if (!row || !el) return
    scrollIntoRow(row, el, ROW_FADE_PX, scrolledOnce.current ? 'smooth' : 'auto')
    scrolledOnce.current = true
  }, [current, renaming, folders.length])

  const openMenu = (id: string, el: HTMLElement): void => {
    const r = el.getBoundingClientRect()
    setMenu({ id, x: Math.min(r.left, window.innerWidth - 200), y: r.bottom + 4 })
  }

  const dropProps = (id: string): React.HTMLAttributes<HTMLElement> => ({
    onDragOver: (e) => {
      if (!e.dataTransfer.types.includes(ENTRY_DRAG_MIME)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setDropOn(id)
    },
    onDragLeave: () => setDropOn((d) => (d === id ? null : d)),
    onDrop: (e) => {
      const path = e.dataTransfer.getData(ENTRY_DRAG_MIME)
      setDropOn(null)
      if (!path) return
      e.preventDefault()
      onDropEntry(id, path)
    }
  })

  const menuFolder = menu ? folders.find((f) => f.id === menu.id) : undefined

  return (
    <div className="library-folders" role="toolbar" aria-label={t('folders.bar')}>
      <div
        ref={rowRef}
        className={`folder-row${fade.start ? ' fade-start' : ''}${fade.end ? ' fade-end' : ''}`}
        // The options menu is placed from its chip; a scroll would leave it behind
        onScroll={() => setMenu(null)}
      >
      {folders.length > 0 && (
        <button
          className={`folder-chip${current === null ? ' is-active' : ''}`}
          aria-pressed={current === null}
          onClick={() => onSelect(null)}
        >
          {t('folders.recent')}
        </button>
      )}
      {folders.map((f) =>
        renaming === f.id ? (
          <span key={f.id} className="folder-chip is-editing">
            <IconFolder size={14} />
            <NameField
              folders={folders}
              initial={f.name}
              except={f.id}
              onDone={(name) => {
                onRename(f.id, name)
                setRenaming(null)
              }}
              onCancel={() => setRenaming(null)}
            />
          </span>
        ) : (
          <span
            key={f.id}
            className={`folder-chip-wrap${current === f.id ? ' is-active' : ''}${dropOn === f.id ? ' is-drop' : ''}`}
            {...dropProps(f.id)}
          >
            <button
              className={`folder-chip${current === f.id ? ' is-active' : ''}`}
              aria-pressed={current === f.id}
              onClick={() => onSelect(f.id)}
              onDoubleClick={() => setRenaming(f.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                openMenu(f.id, e.currentTarget)
              }}
            >
              <IconFolder size={14} />
              <span className="folder-chip-name">{f.name}</span>
              <span className="folder-chip-count">{counts.get(f.id) ?? 0}</span>
            </button>
            {/* The chosen folder's own options, a button and not only the
                right-click, so a finger reaches them too */}
            {current === f.id && (
              <button
                className="folder-chip-more"
                title={t('folders.options')}
                aria-label={t('folders.options')}
                aria-haspopup="menu"
                aria-expanded={menu?.id === f.id}
                onClick={(e) => (menu ? setMenu(null) : openMenu(f.id, e.currentTarget))}
              >
                <IconMore size={14} />
              </button>
            )}
          </span>
        )
      )}
      </div>
      {/* Offered once the row holds more than it shows */}
      {(fade.start || fade.end || all) && (
        <button
          className={`folder-all${all ? ' is-open' : ''}`}
          title={t('folders.all')}
          aria-label={t('folders.all')}
          aria-haspopup="dialog"
          aria-expanded={all !== null}
          onClick={(e) => {
            if (all) return setAll(null)
            const r = e.currentTarget.getBoundingClientRect()
            setAll({ right: r.right, bottom: r.bottom })
          }}
        >
          <IconChevronDown size={14} />
        </button>
      )}
      {all && (
        <AllFolders
          folders={folders}
          counts={counts}
          current={current}
          anchor={all}
          onSelect={onSelect}
          onClose={() => setAll(null)}
        />
      )}
      {creating ? (
        <span className="folder-chip is-editing">
          <IconFolder size={14} />
          <NameField
            folders={folders}
            initial=""
            onDone={(name) => {
              onCreate(name)
              setCreating(false)
            }}
            onCancel={() => setCreating(false)}
          />
        </span>
      ) : (
        <button className="folder-chip folder-chip-new" onClick={() => setCreating(true)}>
          <IconPlus size={14} />
          {t('folders.new')}
        </button>
      )}

      {menu && menuFolder && (
        <div ref={menuRef} className="tab-menu folder-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          <button
            className="menu-item"
            role="menuitem"
            onClick={() => {
              setRenaming(menuFolder.id)
              setMenu(null)
            }}
          >
            {t('folders.rename')}
          </button>
          <button
            className="menu-item"
            role="menuitem"
            onClick={() => {
              onDelete(menuFolder)
              setMenu(null)
            }}
          >
            {t('folders.delete')}
          </button>
        </div>
      )}
    </div>
  )
}

/** What an entry's folder button opens: every folder, ticked where the entry
 *  is in it — a press puts it in or takes it out, and the menu stays for the
 *  next — and «Ny mappe …», which makes a folder with the entry in it */
export function EntryFolderMenu({
  folders,
  entryFolders,
  anchor,
  onToggle,
  onCreate,
  onClose
}: {
  folders: readonly LibraryFolder[]
  entryFolders: readonly string[]
  /** The button's box: the menu opens under it, or over it when there is no
   *  room below (a low row in the list, which does not scroll the page) */
  anchor: { left: number; top: number; bottom: number }
  onToggle(id: string, member: boolean): void
  onCreate(name: string): void
  onClose(): void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [creating, setCreating] = useState(folders.length === 0)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useDismiss(ref, true, onClose, '.recent-actions.is-open .recent-action[aria-haspopup]')
  // Measured before paint, and again when the name field changes its height
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const below = anchor.bottom + 4
    const top =
      below + height <= window.innerHeight - 8
        ? below
        : Math.max(8, Math.min(anchor.top - 4 - height, window.innerHeight - 8 - height))
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - 8 - width))
    setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }))
  }, [anchor.left, anchor.top, anchor.bottom, creating, folders.length])
  return (
    <div
      ref={ref}
      className="tab-menu folder-menu"
      role="menu"
      style={pos ?? { left: anchor.left, top: anchor.bottom + 4, visibility: 'hidden' }}
    >
      {folders.map((f) => {
        const member = entryFolders.includes(f.id)
        return (
          <button
            key={f.id}
            className={`menu-item folder-menu-item${member ? ' is-on' : ''}`}
            role="menuitemcheckbox"
            aria-checked={member}
            onClick={() => onToggle(f.id, !member)}
          >
            <span className="folder-menu-check" aria-hidden="true">
              {member ? '✓' : ''}
            </span>
            <IconFolder size={14} />
            <span className="folder-menu-name">{f.name}</span>
          </button>
        )
      })}
      {folders.length > 0 && <div className="menu-sep" />}
      {creating ? (
        <div className="folder-menu-new">
          <NameField
            folders={folders}
            initial=""
            onDone={(name) => {
              onCreate(name)
              setCreating(false)
            }}
            onCancel={() => (folders.length === 0 ? onClose() : setCreating(false))}
          />
        </div>
      ) : (
        <button className="menu-item folder-menu-item" role="menuitem" onClick={() => setCreating(true)}>
          <span className="folder-menu-check" aria-hidden="true" />
          <IconPlus size={14} />
          <span className="folder-menu-name">{t('folders.newMenu')}</span>
        </button>
      )}
    </div>
  )
}
