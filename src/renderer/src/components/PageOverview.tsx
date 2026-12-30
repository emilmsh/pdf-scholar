// Every page of the document at once, over the whole viewer: «Sider» with room
// to see them in. A page is chosen and the overview is gone; how large the
// pages are shown is remembered.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { clamp } from '../clamp'
import { t, useLang } from '../i18n'
import { commandForEvent, isKeyboardCaptured, withShortcut } from '../keymap'
import { IconMinus, IconPlus } from './icons'
import { Thumbnail, useVisibleThumbs } from './PageThumbs'

/** Page widths, from «which page has the figure» to nearly readable */
const WIDTHS = [96, 132, 180, 250, 350, 500]
const DEFAULT_SIZE = 2
const LS_SIZE = 'pdfx.pageOverviewSize'
/** Wheel travel per step: one notch of a mouse, a short pinch of a trackpad */
const WHEEL_STEP = 60
/** The list's side padding, both sides, and a thumb's own frame */
const SIDE_ROOM = 48 + 14

function storedSize(): number {
  try {
    const n = Number(window.localStorage.getItem(LS_SIZE) ?? DEFAULT_SIZE)
    return Number.isInteger(n) ? clamp(n, 0, WIDTHS.length - 1) : DEFAULT_SIZE
  } catch {
    return DEFAULT_SIZE
  }
}

interface Props {
  /** The tab in front: only its keys are the overview's */
  active: boolean
  pdf: PDFDocumentProxy
  sizes: readonly { w: number; h: number }[]
  currentPage: number
  darkText: boolean
  onPick(page: number): void
  onClose(): void
}

export default function PageOverview({
  active,
  pdf,
  sizes,
  currentPage,
  darkText,
  onPick,
  onClose
}: Props): React.JSX.Element {
  useLang()
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(storedSize)
  const [listW, setListW] = useState(0)
  const visible = useVisibleThumbs(listRef, true, sizes.length)
  // A narrow window takes the page down to its own width
  const width = listW > 0 ? Math.min(WIDTHS[size], Math.max(60, listW - SIDE_ROOM)) : WIDTHS[size]

  const thumb = (page: number): HTMLElement | null =>
    listRef.current?.querySelector<HTMLElement>(`[data-thumb="${page}"]`) ?? null

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    setListW(list.clientWidth)
    const watch = new ResizeObserver(() => setListW(list.clientWidth))
    watch.observe(list)
    return () => watch.disconnect()
  }, [])

  // Opens on the page being read, the keyboard on it
  useLayoutEffect(() => {
    const el = thumb(currentPage)
    el?.scrollIntoView({ block: 'center' })
    el?.focus({ preventScroll: true })
    // Once: the page behind does not move while this is up
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------- Size: what was in the middle (or under the pointer) stays put ----------
  const lastRef = useRef(currentPage)
  const anchorRef = useRef<{ page: string; y: number } | null>(null)
  const resize = useCallback((to: (size: number) => number, at?: Element | null) => {
    const list = listRef.current
    if (!list) return
    const box = list.getBoundingClientRect()
    const middle = box.top + box.height / 2
    let el = at?.closest<HTMLElement>('[data-thumb]') ?? null
    if (!el) {
      const far = (e: HTMLElement): number => {
        const r = e.getBoundingClientRect()
        return Math.abs(r.top + r.height / 2 - middle)
      }
      // The page last on the keyboard (first the one being read) if it is on
      // screen, else the one nearest the middle
      const own = list.querySelector<HTMLElement>(`[data-thumb="${lastRef.current}"]`)
      el =
        own && far(own) < box.height / 2
          ? own
          : [...list.querySelectorAll<HTMLElement>('[data-thumb]')].reduce<HTMLElement | null>(
              (best, e) => (!best || far(e) < far(best) ? e : best),
              null
            )
    }
    const r = el?.getBoundingClientRect()
    anchorRef.current = el && r ? { page: el.dataset.thumb!, y: r.top + r.height / 2 } : null
    setSize((s) => clamp(to(s), 0, WIDTHS.length - 1))
  }, [])
  useLayoutEffect(() => {
    const anchor = anchorRef.current
    anchorRef.current = null
    const list = listRef.current
    const r = anchor && thumb(Number(anchor.page))?.getBoundingClientRect()
    if (list && anchor && r) list.scrollTop += r.top + r.height / 2 - anchor.y
    try {
      window.localStorage.setItem(LS_SIZE, String(size))
    } catch {
      /* private mode: remembered for as long as it is open */
    }
  }, [size])

  // Ctrl + wheel, and the pinch Chromium reports as one. By hand and not
  // passive: the window's own zoom must not have it.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    let travel = 0
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      e.stopPropagation()
      if (Math.sign(e.deltaY) !== Math.sign(travel)) travel = 0
      travel += e.deltaY
      if (Math.abs(travel) < WHEEL_STEP) return
      const step = travel < 0 ? 1 : -1
      travel = 0
      resize((s) => s + step, e.target as Element)
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    return () => root.removeEventListener('wheel', onWheel)
  }, [resize])

  // ---------- Keys. The viewer's own stand down while this is up. ----------
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent): void => {
      if (isKeyboardCaptured()) return
      // A dialog of the app's over this one has the keys
      const over = [...document.querySelectorAll('[aria-modal="true"]')].some(
        (d) => d !== rootRef.current && d.checkVisibility({ visibilityProperty: true })
      )
      if (over) return
      const command = commandForEvent(e, false)
      const bare = !e.ctrlKey && !e.altKey && !e.metaKey
      if ((e.key === 'Escape' && bare) || command === 'view.pageOverview') onClose()
      else if (command === 'zoom.in' || (bare && e.key === '+')) resize((s) => s + 1)
      else if (command === 'zoom.out' || (bare && e.key === '-')) resize((s) => s - 1)
      else if (command === 'zoom.actual') resize(() => DEFAULT_SIZE)
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active, onClose, resize])

  const onGridKey = (e: React.KeyboardEvent): void => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    const all = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-thumb]') ?? [])]
    const at = all.indexOf(e.target as HTMLElement)
    if (at === -1) return
    const perRow = Math.max(1, all.filter((el) => el.offsetTop === all[0].offsetTop).length)
    const to = {
      ArrowLeft: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at - perRow,
      ArrowDown: at + perRow,
      Home: 0,
      End: all.length - 1
    }[e.key]
    if (to === undefined) return
    e.preventDefault()
    const el = all[to]
    el?.focus({ preventScroll: true })
    el?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className="page-overview" role="dialog" aria-modal="true" aria-label={t('overview.title')} ref={rootRef}>
      <div className="page-overview-bar">
        <span className="page-overview-title">{t('overview.title')}</span>
        <div className="page-overview-size">
          <button
            className="tb-btn"
            disabled={size === 0}
            onClick={() => resize((s) => s - 1)}
            title={withShortcut(t('overview.smaller'), 'zoom.out')}
            aria-label={t('overview.smaller')}
          >
            <IconMinus size={15} />
          </button>
          <input
            type="range"
            min={0}
            max={WIDTHS.length - 1}
            step={1}
            value={size}
            onChange={(e) => {
              const to = Number(e.target.value)
              resize(() => to)
            }}
            aria-label={t('overview.size')}
          />
          <button
            className="tb-btn"
            disabled={size === WIDTHS.length - 1}
            onClick={() => resize((s) => s + 1)}
            title={withShortcut(t('overview.larger'), 'zoom.in')}
            aria-label={t('overview.larger')}
          >
            <IconPlus size={15} />
          </button>
        </div>
        <button className="tb-btn page-overview-close" onClick={onClose} title={`${t('app.close')} (Esc)`} aria-label={t('app.close')}>
          ✕
        </button>
      </div>
      <div
        className="page-overview-list"
        ref={listRef}
        style={{ gridTemplateColumns: `repeat(auto-fill, ${width + 14}px)` }}
        onKeyDown={onGridKey}
        onFocus={(e) => {
          const page = Number((e.target as HTMLElement).dataset.thumb)
          if (page) lastRef.current = page
        }}
      >
        {sizes.map((s, i) => {
          const page = i + 1
          return (
            <button
              key={page}
              data-thumb={page}
              className={`thumb${page === currentPage ? ' current' : ''}`}
              aria-label={t('side.page', { page })}
              aria-current={page === currentPage ? 'page' : undefined}
              onClick={() => onPick(page)}
            >
              <Thumbnail
                pdf={pdf}
                pageNumber={page}
                width={width}
                aspect={s.h / s.w}
                active={visible.has(page)}
                darkText={darkText}
              />
              <span>{page}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
