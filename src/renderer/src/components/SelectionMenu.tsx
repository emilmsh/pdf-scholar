import { useCallback, useEffect, useRef, useState } from 'react'
import { addCustomColor, colorLabel, hexToRgb, HIGHLIGHT_COLORS, UNDERLINE_COLORS } from '../annotations'
import type { HighlightColor } from '../annotations'
import { normalizeHex } from '../../../shared/custom-colors'
import { renderSwatches, useCustomColors, withCustomColors } from './ColorSwatches'
import { t, useLang } from '../i18n'
import type { MsgKey } from '../i18n'
import { useDraggable } from '../useDraggable'
import { useResizable } from '../useResizable'
import type { BoxSize } from '../useResizable'
import { useDismissable } from '../useDismissable'
import {
  IconBook,
  IconComment,
  IconCopy,
  IconBookmark,
  IconGlobe,
  IconImageGrab,
  IconMarkupHighlight,
  IconMarkupSquiggly,
  IconMarkupStrikeout,
  IconMarkupUnderline,
  IconMore,
  IconNote,
  IconSparkle,
  IconSummary,
  IconTally,
  IconTranslate
} from './icons'
import { inTextField } from './TextContextMenu'
import { looksLikeReference } from '../../../shared/abstract'
import { copyableLink } from '../../../shared/link-target'

const WHEEL_START = '#ffd54a'

/** The page selection as it stands, to be put back before the pick lands.
 *  The pop takes focus — the hex field as it opens, the wheel when clicked —
 *  and a focused field owns the document's one selection, so by the time a
 *  colour was chosen the words the reader had marked were no longer selected:
 *  applyMarkup read an empty selection and marked nothing, while the colour
 *  was remembered all the same (issue #50, «I can't use the palette»). */
function saveSelection(): Range | null {
  const sel = window.getSelection()
  return sel && sel.rangeCount > 0 && !sel.isCollapsed ? sel.getRangeAt(0).cloneRange() : null
}

function restoreSelection(range: Range | null): void {
  const sel = window.getSelection()
  if (!range || !sel) return
  // Still standing (a pick by keyboard that never moved focus): leave it
  if (sel.rangeCount > 0 && !sel.isCollapsed) return
  sel.removeAllRanges()
  sel.addRange(range)
}

/** Small popover behind the "+" swatch: a colour wheel and a hex field so
 *  users can pick visually or paste an exact #rrggbb. Exported for the
 *  toolbar's marker and markup menus (Emil, 2026-10-24: they showed the
 *  remembered picks but had no way to make one — parity with the selection
 *  menu, where «+» had lived alone). */
export function CustomColorPicker({ onPick }: { onPick(hex: string): void }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [hex, setHex] = useState('#')
  const ref = useRef<HTMLDivElement>(null)
  const wheelRef = useRef<HTMLInputElement>(null)
  const selectionRef = useRef<Range | null>(null)
  /** Where the pop goes, measured from the «+» as it opens. The menus it
   *  lives in scroll (`overflow-y: auto` on .selection-menu and .tool-menu,
   *  for the compact form and small windows), and a scroll box clips an
   *  absolutely placed child — the pop over the FIRST row stuck out above
   *  the menu and only its lower edge showed (Emil, 2026-10-24: «funker
   *  ikke»). Fixed placement escapes the box; the menus are themselves
   *  fixed and do not move while open, so one measurement is enough. */
  const [anchor, setAnchor] = useState<{ top: number; bottom: number; right: number } | null>(null)

  const closePicker = useCallback(() => setOpen(false), [])
  useDismissable(ref, open, closePicker)

  const toggle = (): void => {
    if (!open) {
      selectionRef.current = saveSelection()
      const r = ref.current?.getBoundingClientRect()
      setAnchor(r ? { top: r.top, bottom: r.bottom, right: r.right } : null)
    }
    setOpen(!open)
  }

  // Above the «+» as designed (the rows below stay uncovered), below it when
  // the top of the window is too near; right-aligned to the button, but never
  // past the window's left edge
  const POP_H = 52
  const POP_W = 170
  const popStyle: React.CSSProperties = anchor
    ? {
        right: Math.max(8, Math.min(window.innerWidth - anchor.right, window.innerWidth - 8 - POP_W)),
        ...(anchor.top >= POP_H + 8
          ? { bottom: window.innerHeight - anchor.top + 6 }
          : { top: anchor.bottom + 6 })
      }
    : {}

  const commit = (value: string): void => {
    const picked = normalizeHex(value)
    if (!picked) return
    restoreSelection(selectionRef.current)
    onPick(picked)
    setOpen(false)
  }
  const commitRef = useRef(commit)
  commitRef.current = commit

  // The wheel reports EVERY movement as an `input` event — the OS dialog on
  // macOS, Electron's own popup picker on every platform — and React's
  // onChange is that event. Picking on it meant the first movement marked
  // the words in a half-chosen colour, closed the menu under the dialog and
  // remembered that colour; a few tries filled all three slots with shades of
  // the yellow the wheel starts on (issue #50). The pick is the dialog
  // CLOSING: the native `change` event, which React folds into onChange, so
  // it is listened for by hand — and only a value the wheel actually moved
  // to counts, so a dialog cancelled untouched picks nothing.
  useEffect(() => {
    const el = wheelRef.current
    if (!open || !el) return
    const opened = el.value
    const onClose = (): void => {
      if (el.value !== opened) commitRef.current(el.value)
    }
    el.addEventListener('change', onClose)
    return () => el.removeEventListener('change', onClose)
  }, [open])

  return (
    <div className="color-plus-wrap" ref={ref}>
      <button className="color-plus" title={t('menu.customColor')} onClick={toggle}>
        +
      </button>
      {/* Kept inside the menu's DOM on purpose: the menus close on a pointerdown
          outside THEIR element, so a pop portalled to the body would close
          its menu — and the picker with it — on its own first click. (The
          menus' open animation translates them for 120 ms, which in a hidden
          dev:web tab freezes and puts this fixed pop off-screen; a real
          window finishes the animation before anyone can click «+».) */}
      {open && (
        <div className="color-picker-pop" style={popStyle} onMouseDown={(e) => e.stopPropagation()}>
          {/* The wheel is the system's own colour dialog behind a swatch;
              drawn as a rainbow ring so it reads as «open the picker», not
              as one more colour (Emil, 2026-10-24: «bare hex dukker opp») */}
          <input
            ref={wheelRef}
            type="color"
            className="color-picker-wheel"
            title={t('menu.customColorWheel')}
            aria-label={t('menu.customColorWheel')}
            value={normalizeHex(hex) ?? WHEEL_START}
            onChange={(e) => setHex(e.target.value)}
          />
          <input
            type="text"
            className="color-picker-hex"
            value={hex}
            placeholder="#rrggbb"
            spellCheck={false}
            autoFocus
            onChange={(e) => setHex(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter') commit(hex)
              if (e.key === 'Escape') setOpen(false)
            }}
          />
          <button
            className="color-picker-apply"
            disabled={!normalizeHex(hex)}
            onClick={() => commit(hex)}
          >
            ✓
          </button>
        </div>
      )}
    </div>
  )
}

/** Palette dots/bars + last-used custom colors + a custom hex/wheel picker */
export function MarkupColorRow({
  palette,
  swatch,
  tipKey,
  onPick
}: {
  palette: HighlightColor[]
  swatch: 'dot' | 'bar'
  tipKey: MsgKey
  onPick(color: HighlightColor): void
}): React.JSX.Element {
  const colors = withCustomColors(palette, useCustomColors())
  const pickCustom = (hex: string): void => {
    addCustomColor(hex)
    onPick({ key: 'custom', hex, rgb: hexToRgb(hex) })
  }
  return (
    <div className="color-row">
      {renderSwatches(colors, (c) =>
        swatch === 'dot' ? (
          <button
            key={c.hex}
            className="color-dot"
            style={{ background: c.hex }}
            title={t(tipKey, { color: colorLabel(c).toLowerCase() })}
            onClick={() => onPick(c)}
          />
        ) : (
          <button
            key={c.hex}
            className="color-bar"
            title={t(tipKey, { color: colorLabel(c).toLowerCase() })}
            onClick={() => onPick(c)}
          >
            <span style={{ background: c.hex }} />
          </button>
        )
      )}
      <CustomColorPicker onPick={pickCustom} />
    </div>
  )
}

export interface MenuState {
  /** viewport (client) coordinates */
  x: number
  y: number
  pageNumber: number
  mode: 'selection' | 'point'
  /** click point in page space (point mode) */
  pagePoint?: { x: number; y: number }
  /** Opened over the split column's OTHER document. The markup, note and copy
   *  actions work there like anywhere else; the AI actions do not appear,
   *  because they ask about the tab's document and would answer from the
   *  wrong file. */
  foreign?: boolean
  /** Point mode over a link: the annotation's own target (the page only shows
   *  its text), so the menu can offer to copy it */
  linkUrl?: string | undefined
}

/** Word Counter Plus-style stats for the current selection. Words split on
 *  any Unicode whitespace; sentences on terminal punctuation (a non-empty
 *  selection without punctuation still counts as one). Reading time at a
 *  calm 200 wpm — the figure people quote for prose. */
interface SelectionStats {
  words: number
  characters: number
  charactersNoSpaces: number
  sentences: number
  /** whole minutes at 200 wpm; 0 means "under a minute" (with words > 0) */
  minutes: number
}

function countSelection(text: string): SelectionStats {
  const trimmed = text.trim()
  // A "word" must carry a letter or number — a lone dash or bullet doesn't
  // count (matches how Word Counter Plus tallies).
  const words = trimmed ? trimmed.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0
  const characters = text.length
  const charactersNoSpaces = text.replace(/\s/g, '').length
  const sentenceMarks = (trimmed.match(/[.!?…]+(?=\s|$)/g) ?? []).length
  const sentences = trimmed ? Math.max(1, sentenceMarks) : 0
  return { words, characters, charactersNoSpaces, sentences, minutes: Math.floor(words / 200) }
}

/** Count block expanded on demand from the «Ordtelling» menu item. */
function SelectionCount({ text }: { text: string }): React.JSX.Element | null {
  useLang()
  if (!text.trim()) return null
  const s = countSelection(text)
  const readingTime = s.words === 0 || s.minutes < 1 ? t('menu.readingUnderMin') : `${s.minutes} min`
  const rows: [MsgKey, string][] = [
    ['menu.words', String(s.words)],
    ['menu.characters', String(s.characters)],
    ['menu.charactersNoSpaces', String(s.charactersNoSpaces)],
    ['menu.sentences', String(s.sentences)],
    ['menu.readingTime', readingTime]
  ]
  return (
    <dl className="selection-stats">
      {rows.map(([key, value]) => (
        <div className="selection-stat" key={key}>
          <dt>{t(key)}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export type MenuAction =
  | { kind: 'highlight'; color: HighlightColor }
  | { kind: 'underline'; color: HighlightColor }
  | { kind: 'strikeout'; color: HighlightColor }
  | { kind: 'squiggly'; color: HighlightColor }
  | { kind: 'note' }
  | { kind: 'comment' }
  | { kind: 'bookmark' }
  | { kind: 'copy' }
  /** The address of the link under the pointer (point menu) */
  | { kind: 'copyLink' }
  | { kind: 'search' }
  | { kind: 'dictionary' }
  | { kind: 'translate' }
  | { kind: 'ai'; mode: 'explain' | 'simplify' }
  | { kind: 'reference' }
  | { kind: 'critique' }
  | { kind: 'ask' }
  | { kind: 'snip' }
  | { kind: 'grabImage' }
  /** The abstract of the paper a selected reference-list entry names */
  | { kind: 'abstract' }

interface MenuProps {
  menu: MenuState
  onAction(action: MenuAction): void
  /** false while the dead-man switch is off — hides every AI entry (the chip
   *  grid, snip-to-explain) rather than offering actions that cannot fire */
  aiEnabled: boolean
  /** Why «Forklar område» cannot run (the chosen model reads no images): the
   *  row stays, greyed, with this on hover. null when it can. */
  snipBlocked?: string | null
  /** The SAME menu at a smaller scale (Settings.selectionMenuCompact): tighter
   *  colour rows, every action as an icon with its name on hover, the
   *  assistant's labelled chips behind ✦. Nothing is left out — which action
   *  matters is the reader's call, not ours (Emil, 2026-10-04). The point menu
   *  is three rows already and ignores it. */
  compact?: boolean
}

export function SelectionMenu({ menu, onAction, aiEnabled, snipBlocked = null, compact = false }: MenuProps): React.JSX.Element {
  useLang()
  const isSelection = menu.mode === 'selection'
  // Compact: the assistant chips unfold under the ✦, and «⋯» swaps in the
  // full panel for THIS menu only (Emil, 2026-10-04 — the setting is the
  // habit, the dots are the exception). Both happen IN PLACE: the bubble
  // grows, nothing moves first (one layout change per gesture). A new menu
  // starts compact and folded again.
  const [aiOpen, setAiOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    setAiOpen(false)
    setExpanded(false)
  }, [menu])
  // Draggable, like the note and comment bubbles: this menu is the tallest
  // popup in the app, and a reader who wants to see what is under it should be
  // able to pull it aside rather than close it and lose the selection.
  //
  // The anchor is passed as a ZERO-HEIGHT avoid rect, which reproduces exactly
  // the placement this menu has always had — 10px below the pointer, flipped
  // above it when that would overflow the bottom, then edge-clamped — so
  // nothing about how it opens changes; only the drag is new.
  // Growing in place (the ✦ chips, the word count) re-clamps to the viewport:
  // the taller bubble must not run off the bottom edge where it fitted before.
  const { ref, style, handleProps } = useDraggable<HTMLDivElement>(menu.x, menu.y, [aiOpen, expanded], {
    top: menu.y,
    bottom: menu.y,
    left: menu.x
  })
  // Snapshot the selected text at mount — the menu preserves the live
  // selection (mousedown is prevented), so this is stable while it's open.
  const [selText] = useState(() => window.getSelection()?.toString() ?? '')
  /** Word count expands on demand instead of tailing every menu */
  const [showCount, setShowCount] = useState(false)
  /** «Sammendrag» only where it can work: a selection that reads like a
   *  reference-list entry (shared/abstract.ts looksLikeReference) — prose
   *  never grows a network action it has no use for */
  const isReference = isSelection && looksLikeReference(selText)
  const link = isSelection ? null : copyableLink(menu.linkUrl)

  const showAi = aiEnabled && !menu.foreign
  /* All assistant actions are siblings of one gesture ("ask the assistant
     about this selection") — one uniform chip grid, where «Spør …» opens the
     popover with a free-form question box. Shared by the full panel and the
     compact row's ✦. */
  const aiGrid = (
    <div className="menu-ai-grid">
      <button
        className="menu-ai-chip"
        title={t('menu.aiExplainTip')}
        onClick={() => onAction({ kind: 'ai', mode: 'explain' })}
      >
        {t('menu.aiExplain')}
      </button>
      <button
        className="menu-ai-chip"
        title={t('menu.aiSimplifyTip')}
        onClick={() => onAction({ kind: 'ai', mode: 'simplify' })}
      >
        {t('menu.aiSimplify')}
      </button>
      <button
        className="menu-ai-chip"
        title={t('menu.aiCritiqueTip')}
        onClick={() => onAction({ kind: 'critique' })}
      >
        {t('menu.aiCritique')}
      </button>
      <button
        className="menu-ai-chip"
        title={t('menu.aiReferenceTip')}
        onClick={() => onAction({ kind: 'reference' })}
      >
        {t('menu.aiReference')}
      </button>
      <button
        className="menu-ai-chip menu-ai-chip-wide"
        title={t('menu.aiAskTip')}
        onClick={() => onAction({ kind: 'ask' })}
      >
        {t('menu.aiAsk')}
      </button>
    </div>
  )

  const keepSelection = (e: React.MouseEvent): void => {
    // Keep the text selection alive while interacting with the menu
    e.preventDefault()
    e.stopPropagation()
  }

  /** The four markup rows, shared by both forms — only the row icon's size
   *  differs; the swatches themselves scale through CSS. */
  const markupRows = (iconSize: number): React.JSX.Element => (
    <>
      <div className="menu-color-group">
        <span className="menu-row-label" title={t('menu.marker')}>
          <IconMarkupHighlight size={iconSize} />
        </span>
        <MarkupColorRow
          palette={HIGHLIGHT_COLORS}
          swatch="dot"
          tipKey="menu.markerTip"
          onPick={(color) => onAction({ kind: 'highlight', color })}
        />
      </div>
      <div className="menu-color-group">
        <span className="menu-row-label" title={t('menu.underline')}>
          <IconMarkupUnderline size={iconSize} />
        </span>
        <MarkupColorRow
          palette={UNDERLINE_COLORS}
          swatch="bar"
          tipKey="menu.underlineTip"
          onPick={(color) => onAction({ kind: 'underline', color })}
        />
      </div>
      <div className="menu-color-group">
        <span className="menu-row-label" title={t('menu.strikeout')}>
          <IconMarkupStrikeout size={iconSize} />
        </span>
        <MarkupColorRow
          palette={UNDERLINE_COLORS}
          swatch="bar"
          tipKey="menu.strikeoutTip"
          onPick={(color) => onAction({ kind: 'strikeout', color })}
        />
      </div>
      <div className="menu-color-group">
        <span className="menu-row-label" title={t('menu.squiggly')}>
          <IconMarkupSquiggly size={iconSize} />
        </span>
        <MarkupColorRow
          palette={UNDERLINE_COLORS}
          swatch="bar"
          tipKey="menu.squigglyTip"
          onPick={(color) => onAction({ kind: 'squiggly', color })}
        />
      </div>
    </>
  )

  if (compact && isSelection && !expanded) {
    return (
      <div
        className="selection-menu is-compact"
        ref={ref}
        style={style}
        onMouseDown={keepSelection}
        onContextMenu={(e) => {
          if (!inTextField(e.target)) e.preventDefault()
        }}
      >
        <span className="menu-grip" title={t('menu.dragTip')} {...handleProps} />
        {markupRows(16)}
        <div className="menu-sep" />
        {/* Every action of the full panel, as an icon with its name on hover —
            the same order, the same groups, no text */}
        <div className="compact-actions">
          <button className="compact-btn" title={t('menu.comment')} onClick={() => onAction({ kind: 'comment' })}>
            <IconComment size={16} />
          </button>
          <button className="compact-btn" title={t('menu.note')} onClick={() => onAction({ kind: 'note' })}>
            <IconNote size={16} />
          </button>
          {!menu.foreign && (
            <button className="compact-btn" title={t('menu.bookmarkTip')} onClick={() => onAction({ kind: 'bookmark' })}>
              <IconBookmark size={16} />
            </button>
          )}
          <button className="compact-btn" title={t('menu.copy')} onClick={() => onAction({ kind: 'copy' })}>
            <IconCopy size={16} />
          </button>
          {isReference && (
            <button className="compact-btn" title={t('menu.abstractTip')} onClick={() => onAction({ kind: 'abstract' })}>
              <IconSummary size={16} />
            </button>
          )}
          <span className="compact-sep" />
          <button className="compact-btn" title={t('menu.webSearch')} onClick={() => onAction({ kind: 'search' })}>
            <IconGlobe size={16} />
          </button>
          <button className="compact-btn" title={t('menu.dictionary')} onClick={() => onAction({ kind: 'dictionary' })}>
            <IconBook size={16} />
          </button>
          <button className="compact-btn" title={t('menu.translate')} onClick={() => onAction({ kind: 'translate' })}>
            <IconTranslate size={16} />
          </button>
          <button
            className={`compact-btn${showCount ? ' is-active' : ''}`}
            title={t('menu.count')}
            aria-expanded={showCount}
            onClick={() => setShowCount((v) => !v)}
          >
            <IconTally size={16} />
          </button>
          {/* ✦ sends nothing itself: it unfolds the labelled chips, which is
              where the AI is named and triggered (the transparency rule) */}
          {showAi && (
            <>
              <span className="compact-sep" />
              <button
                className={`compact-btn${aiOpen ? ' is-active' : ''}`}
                title={t('menu.aiSection')}
                aria-expanded={aiOpen}
                onClick={() => setAiOpen((v) => !v)}
              >
                <IconSparkle size={16} />
              </button>
            </>
          )}
          <span className="compact-sep" />
          <button className="compact-btn" title={t('menu.more')} onClick={() => setExpanded(true)}>
            <IconMore size={16} />
          </button>
        </div>
        {showCount && <SelectionCount text={selText} />}
        {aiOpen && showAi && <div className="compact-ai">{aiGrid}</div>}
      </div>
    )
  }

  return (
    <div
      className="selection-menu"
      ref={ref}
      style={style}
      onMouseDown={keepSelection}
      onContextMenu={(e) => {
        if (!inTextField(e.target)) e.preventDefault()
      }}
    >
      {/* Every other row of this menu is a target, so the drag needs its own
          strip rather than "anywhere on the chrome" — grabbing a colour dot to
          move the menu would mark the text instead. */}
      <span className="menu-grip" title={t('menu.dragTip')} {...handleProps} />
      {isSelection && (
        <>
          {markupRows(19)}
          <div className="menu-sep" />
          {/* Comment = highlight bound to the text with the note prompt up
              front; Notat stays the free-floating sticky */}
          <button className="menu-item" onClick={() => onAction({ kind: 'comment' })}>
            <span className="menu-icon"><IconComment size={15} /></span> {t('menu.comment')}
          </button>
          <button className="menu-item" onClick={() => onAction({ kind: 'note' })}>
            <span className="menu-icon"><IconNote size={15} /></span> {t('menu.note')}
          </button>
          {/* A bookmark named by the selected text (issue #39). Bookmarks
              belong to the tab's own file, so the split column's other
              document offers none. */}
          {!menu.foreign && (
            <button className="menu-item" title={t('menu.bookmarkTip')} onClick={() => onAction({ kind: 'bookmark' })}>
              <span className="menu-icon"><IconBookmark size={15} /></span> {t('menu.bookmark')}
            </button>
          )}
          <button className="menu-item" onClick={() => onAction({ kind: 'copy' })}>
            <span className="menu-icon"><IconCopy size={15} /></span> {t('menu.copy')}
          </button>
          {isReference && (
            <button className="menu-item" title={t('menu.abstractTip')} onClick={() => onAction({ kind: 'abstract' })}>
              <span className="menu-icon"><IconSummary size={15} /></span> {t('menu.abstract')}
            </button>
          )}
          {showAi && (
            <>
              <div className="menu-sep" />
              <div className="menu-section-label">
                <IconSparkle size={11} />
                {t('menu.aiSection')}
              </div>
              {aiGrid}
            </>
          )}
          <div className="menu-sep" />
          <button className="menu-item" onClick={() => onAction({ kind: 'search' })}>
            <span className="menu-icon"><IconGlobe size={15} /></span> {t('menu.webSearch')}
          </button>
          <button className="menu-item" onClick={() => onAction({ kind: 'dictionary' })}>
            <span className="menu-icon"><IconBook size={15} /></span> {t('menu.dictionary')}
          </button>
          <button className="menu-item" onClick={() => onAction({ kind: 'translate' })}>
            <span className="menu-icon"><IconTranslate size={15} /></span> {t('menu.translate')}
          </button>
          <button className="menu-item" onClick={() => setShowCount((v) => !v)}>
            <span className="menu-icon"><IconTally size={15} /></span> {t('menu.count')}
          </button>
          {showCount && <SelectionCount text={selText} />}
        </>
      )}
      {!isSelection && (
        <>
          <button className="menu-item" onClick={() => onAction({ kind: 'note' })}>
            <span className="menu-icon"><IconNote size={15} /></span> {t('menu.newNoteHere')}
          </button>
          {/* First when the pointer is on a link: it is what a right-click
              there is after. Reads the annotation's target, not the printed
              text, so it also works on a «click here» or a wrapped address. */}
          {link && (
            <button className="menu-item" onClick={() => onAction({ kind: 'copyLink' })}>
              <span className="menu-icon"><IconCopy size={15} /></span>{' '}
              {t(link.kind === 'email' ? 'menu.copyEmail' : 'menu.copyLink')}
            </button>
          )}
          {/* Works in the split column's other document too — it renders from
              the page under the pointer, not from the tab's file. */}
          <button
            className="menu-item"
            title={t('menu.grabImageTip')}
            onClick={() => onAction({ kind: 'grabImage' })}
          >
            <span className="menu-icon"><IconImageGrab size={15} /></span> {t('menu.grabImage')}
          </button>
          {aiEnabled && !menu.foreign && (
            <button
              className="menu-item"
              disabled={snipBlocked !== null}
              title={snipBlocked ?? t('menu.snipTip')}
              onClick={() => onAction({ kind: 'snip' })}
            >
              <span className="menu-icon"><IconSparkle size={15} /></span> {t('menu.snip')}
            </button>
          )}
        </>
      )}
    </div>
  )
}

interface NoteProps {
  x: number
  y: number
  /** Markup rect (viewport coords) to open clear of, so it stays readable.
   *  Forwarded from an optional field on the note draft — see AnnotPopover. */
  avoid?: { top: number; bottom: number; left: number } | null | undefined
  /** Save and close: the Lagre button, Ctrl+Enter */
  onSave(text: string): void
  /** The draft is going away with text in it (a second note started, the tab
   *  closed): persist what was typed, without touching the draft state. */
  onFlush(text: string): void
  onCancel(): void
}

export function NotePopover({ x, y, avoid, onSave, onFlush, onCancel }: NoteProps): React.JSX.Element {
  useLang()
  const [text, setText] = useState('')
  const taRef = useRef<HTMLTextAreaElement>(null)
  // Closing must never lose a typed note. The comment popover on a mark saves
  // on its way out; a note typed and then left — a second note started
  // elsewhere, the tab closed — went with the draft (issue #34: the two read
  // as the same bubble and behaved differently). So the text is handed up on
  // unmount too, unless the reader chose Avbryt/Esc or already saved.
  const doneRef = useRef(false)
  const flushRef = useRef({ text, onFlush })
  flushRef.current = { text, onFlush }
  useEffect(
    () => () => {
      const { text: latest, onFlush: flush } = flushRef.current
      if (!doneRef.current && latest.trim()) flush(latest.trim())
    },
    []
  )
  const cancel = (): void => {
    doneRef.current = true
    onCancel()
  }
  const save = (): void => {
    doneRef.current = true
    onSave(text.trim())
  }
  // Opens clear of the markup (below/above it) so the marked text stays
  // readable; draggable from its chrome (the textarea keeps its own pointer).
  const { ref, style, positioned, handleProps } = useDraggable(x, y + 10, [], avoid)
  // A NEW note always opens at the default shape, so the default never gets
  // lost behind a drag — hence local state, which dies with the draft. (The
  // comment popover on an EXISTING annotation remembers its size; see
  // AnnotPopover + bubbleSizes in PdfViewer.)
  const [size, setSize] = useState<BoxSize | null>(null)
  const { gripProps, style: sizeStyle } = useResizable(ref, size, setSize, {
    axis: 'both',
    minW: 224,
    // Floor = a usable text field plus the Avbryt/Lagre row
    minH: 152
  })

  // Focus once the box is measured and visible — focusing while still
  // `visibility: hidden` (pre-measure) is a no-op.
  const focusedRef = useRef(false)
  useEffect(() => {
    if (positioned && !focusedRef.current) {
      focusedRef.current = true
      taRef.current?.focus()
    }
  }, [positioned])

  return (
    <div
      className="note-popover"
      ref={ref}
      style={{ ...style, ...sizeStyle }}
      onMouseDown={(e) => e.stopPropagation()}
      {...handleProps}
    >
      <textarea
        ref={taRef}
        value={text}
        placeholder={t('menu.notePlaceholder')}
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) save()
          if (e.key === 'Escape') cancel()
          e.stopPropagation()
        }}
      />
      <div className="note-actions" onPointerDown={(e) => e.stopPropagation()}>
        <button className="btn-secondary" onClick={cancel}>
          {t('app.cancel')}
        </button>
        <button className="btn-primary" disabled={!text.trim()} onClick={save}>
          {t('app.save')}
        </button>
      </div>

      <span className="box-grip" title={t('bubble.resizeTip')} {...gripProps} />
    </div>
  )
}
