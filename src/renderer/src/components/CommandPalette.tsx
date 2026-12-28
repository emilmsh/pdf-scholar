// The command palette: type a few letters of what you want done, Enter does it.
// VS Code's is the model (Emil, 2026-12-28) — its keys (Ctrl+Shift+P and F1),
// its place under the top of the window, what was run last on top, each
// command's shortcut beside it, and only what can be done right now. What it
// offers is palette-items.ts, how it searches shared/palette.ts.
// Hosted once per window (App.tsx, ExtensionApp.tsx).
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { recentRuns, rememberRun, searchPalette } from '../../../shared/palette'
import type { Settings } from '../../../shared/types'
import type { PaletteItem } from '../command-host'
import { t, useLang } from '../i18n'
import { commandForEvent, isKeyboardCaptured, setKeyboardCaptured } from '../keymap'
import { isMac } from '../platform'
import { paletteItems, withOptions } from '../palette-items'
import type { ThemeLook } from '../theme-tune'
import { useDismissable } from '../useDismissable'
import { IconCheck, IconChevronRight, IconLocate } from './icons'

const OPEN_EVENT = 'pdfx:palette'
const LS_RECENT = 'pdfx-palette-recent'
const PAGE = 8

export function openPalette(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

function storedRecent(): string[] {
  try {
    return recentRuns(JSON.parse(window.localStorage.getItem(LS_RECENT) ?? '[]'))
  } catch {
    return []
  }
}

/** A dialog waiting for an answer, or the presentation, has the window to
 *  itself. A tab behind the one in front may hold a dialog of its own. */
const windowTaken = (): boolean =>
  [...document.querySelectorAll('[aria-modal="true"], .presentation')].some((e) => e.checkVisibility({ visibilityProperty: true }))

function Marked({ text, marks }: { text: string; marks: [number, number][] }): React.JSX.Element {
  const out: React.ReactNode[] = []
  let at = 0
  for (const [from, to] of marks) {
    if (from < at) continue
    out.push(text.slice(at, from), <mark key={from}>{text.slice(from, to)}</mark>)
    at = to
  }
  return (
    <>
      {out}
      {text.slice(at)}
    </>
  )
}

interface Props {
  settings: Settings
  look: ThemeLook
  onSettingsChange(patch: Partial<Settings>): void
}

export default function CommandPalette(props: Props): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const openRef = useRef(open)
  openRef.current = open
  /** Where the keyboard was, and what was selected: both are put back */
  const before = useRef<{ focus: Element | null; range: Range | null }>({ focus: null, range: null })

  useEffect(() => {
    const show = (): void => {
      if (openRef.current || windowTaken()) return
      const sel = window.getSelection()
      before.current = { focus: document.activeElement, range: sel && !sel.isCollapsed ? sel.getRangeAt(0).cloneRange() : null }
      setSaid(null)
      setOpen(true)
    }
    // Capture phase: also from a text field that keeps its keys to itself, and
    // before the browser's own use of the chord in the extension
    const onKey = (e: KeyboardEvent): void => {
      if (openRef.current || isKeyboardCaptured()) return
      if (commandForEvent(e, false) !== 'app.palette') return
      const el = e.target instanceof HTMLElement ? e.target : null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      if (typing && commandForEvent(e, true) !== 'app.palette') return
      e.preventDefault()
      e.stopPropagation()
      show()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener(OPEN_EVENT, show)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener(OPEN_EVENT, show)
    }
  }, [])

  useEffect(() => {
    if (!said) return
    const timer = window.setTimeout(() => setSaid(null), 1600)
    return () => window.clearTimeout(timer)
  }, [said])

  const close = (): void => {
    // At once: what runs next may take the keyboard itself, and must find the
    // app as it stood before the palette
    flushSync(() => setOpen(false))
    const { focus, range } = before.current
    if (focus instanceof HTMLElement && focus !== document.body && focus.isConnected) focus.focus({ preventScroll: true })
    const sel = window.getSelection()
    if (range?.startContainer.isConnected && sel?.isCollapsed) {
      sel.removeAllRanges()
      sel.addRange(range)
    }
  }

  return (
    <>
      {open &&
        createPortal(
          <Palette
            {...props}
            onClose={close}
            onLocate={(show) => {
              close()
              show()
            }}
            onRun={(item) => {
              close()
              item.run?.()
              if (item.announce) setSaid(item.announce)
            }}
          />,
          document.body
        )}
      {said &&
        createPortal(
          <div className="palette-said" role="status">
            {said}
          </div>,
          document.body
        )}
    </>
  )
}

function Palette({
  settings,
  look,
  onSettingsChange,
  onClose,
  onRun,
  onLocate
}: Props & { onClose(): void; onRun(item: PaletteItem): void; onLocate(show: () => void): void }): React.JSX.Element {
  const lang = useLang()
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  /** The choice whose options are listed */
  const [inside, setInside] = useState<PaletteItem | null>(null)
  /** Where the list stood when the choice was opened: going back lands there */
  const above = useRef({ query: '', at: 0 })
  const [recent] = useState(storedRecent)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  // Read as it opens: what can be done does not change under an open palette
  const items = useMemo(() => paletteItems(settings, look, onSettingsChange), [settings, look, onSettingsChange, lang])
  const hits = useMemo(() => {
    if (inside?.options) return searchPalette(inside.options, query, [])
    return searchPalette(query.trim() ? withOptions(items) : items, query, recent)
  }, [items, inside, query, recent])
  const recentShown = !inside && !query.trim() ? hits.filter((h) => recent.includes(h.item.id)).length : 0

  useDismissable(root, true, onClose)
  useEffect(() => {
    // No shortcut runs behind it
    setKeyboardCaptured(true)
    input.current?.focus()
    return () => setKeyboardCaptured(false)
  }, [])
  useEffect(() => {
    list.current?.querySelector('.is-at')?.scrollIntoView({ block: 'nearest' })
  }, [at, hits])

  const enter = (item: PaletteItem): void => {
    if (item.options) {
      above.current = { query, at: Math.max(0, hits.findIndex((h) => h.item.id === item.id)) }
      setInside(item)
      setQuery('')
      setAt(Math.max(0, item.options.findIndex((o) => o.current)))
      input.current?.focus()
      return
    }
    // A choice is remembered as the setting it belongs to
    const id = inside?.id ?? items.find((i) => i.options?.some((o) => o.id === item.id))?.id ?? item.id
    try {
      window.localStorage.setItem(LS_RECENT, JSON.stringify(rememberRun(recent, id)))
    } catch {
      // Not remembered, then
    }
    onRun(item)
  }

  const back = (): void => {
    setInside(null)
    setQuery(above.current.query)
    setAt(above.current.at)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    // ← and → go out of and into a choice, as in any menu, once the caret has
    // no text left to move through in that direction
    const field = e.currentTarget
    const plain = !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey
    const caretAt = (edge: number): boolean => plain && field.selectionStart === edge && field.selectionEnd === edge
    const chosen = hits[at]?.item
    const last = hits.length - 1
    const go = (to: number): void => {
      e.preventDefault()
      setAt(to)
    }
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown') go(at >= last ? 0 : at + 1)
    else if (e.key === 'ArrowUp') go(at <= 0 ? Math.max(0, last) : at - 1)
    else if (e.key === 'PageDown') go(Math.max(0, Math.min(last, at + PAGE)))
    else if (e.key === 'PageUp') go(Math.max(0, at - PAGE))
    else if (e.key === 'Tab') e.preventDefault()
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        if (chosen?.locate) onLocate(chosen.locate)
      } else if (chosen) enter(chosen)
    } else if (e.key === 'ArrowRight' && chosen?.options && caretAt(query.length)) {
      e.preventDefault()
      enter(chosen)
    } else if (inside && ((e.key === 'ArrowLeft' && caretAt(0)) || (e.key === 'Backspace' && query === ''))) {
      e.preventDefault()
      back()
    } else if (commandForEvent(e, true) === 'app.palette') {
      e.preventDefault()
      onClose()
    }
  }

  const locateTip = `${t('palette.locate')} (${isMac ? '⌘↩' : 'Ctrl+Enter'})`

  return (
    <div className="palette" ref={root} role="dialog" aria-label={t('keys.palette')}>
      <div className="palette-field">
        {inside && <span className="palette-inside">{inside.label}</span>}
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={hits[at] ? `palette-${at}` : undefined}
          aria-label={t('palette.placeholder')}
          value={query}
          placeholder={inside ? t('palette.choose') : t('palette.placeholder')}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value)
            setAt(0)
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="palette-list" id="palette-list" role="listbox" ref={list}>
        {hits.length === 0 && <div className="palette-empty">{t('keys.noMatches', { query: query.trim() })}</div>}
        {hits.map(({ item, marks }, i) => (
          <Fragment key={item.id}>
            {recentShown > 0 && i === recentShown && <div className="palette-rule" role="presentation" />}
            <div
              id={`palette-${i}`}
              role="option"
              aria-selected={i === at}
              className={`palette-row${i === at ? ' is-at' : ''}`}
              data-id={item.id}
              // The field keeps the keyboard
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => enter(item)}
            >
              {!inside && <span className="palette-group">{item.group}</span>}
              <span className="palette-label">
                <Marked text={item.label} marks={marks} />
              </span>
              {item.locate && (
                <button
                  className="palette-locate"
                  tabIndex={-1}
                  title={locateTip}
                  aria-label={locateTip}
                  onClick={(e) => {
                    e.stopPropagation()
                    onLocate(item.locate!)
                  }}
                >
                  <IconLocate size={14} />
                </button>
              )}
              {recentShown > 0 && i === 0 && <span className="palette-note">{t('palette.recent')}</span>}
              {item.value && <span className="palette-value">{item.value}</span>}
              {item.shortcut && <kbd>{item.shortcut}</kbd>}
              {item.options && <IconChevronRight size={12} />}
              {item.current && <IconCheck size={14} />}
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  )
}
