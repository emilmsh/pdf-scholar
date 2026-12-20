// The column's sideways reach follows the rows in view (issue #225; the rule
// and its two layout forms are in rotation.ts). This is the half that lives
// in a pages column — both of them, the tab's own and the split's: which form
// is on, the swap between them, and the scrollLeft that answers it.
//
// A document whose rows all fit the window, or of which none does, never
// comes through here: `layout` is the layout it was handed and `settle(left)`
// is a plain scrollLeft write.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { columnIsMixed, columnShift, narrowColumn, SIDE_PAD, wideRowInView, type RowLayout } from '../rotation'

/** `scrollend` says when a scroll is over — a wheel animation run out, a
 *  finger lifted and its fling spent. This is only the net under it: a column
 *  that has not moved for this long is taken to be at rest, so a scrollend
 *  that never comes cannot hold the swap back for good. */
const SCROLL_REST_MS = 1000

export interface ColumnInView {
  /** The layout to draw: `base`, or `base` with its column cut to the window */
  layout: RowLayout | null
  /** True while the cut form is drawn: the pages element clips the rows that
   *  hang over its edges, or they would give the sideways reach back */
  clipped: boolean
  /** Bring the column in line with the rows now in view. Call it wherever the
   *  scroll position has just changed. `left` is a scrollLeft worked out
   *  against the layout AS DRAWN (a zoom's anchor): it is written here rather
   *  than by the caller, because the form that fits the new place may not be
   *  the one drawn, and then it lands with the swap, moved by the shift. */
  settle: (left?: number) => void
  /** Call first thing in the column's scroll handler. While the column is
   *  moving the swap WAITS: going wide writes scrollLeft, and Chromium ends a
   *  wheel or touch scroll in flight on any write from script — the notch that
   *  brought the wide page in would stop short. Nothing shows meanwhile: the
   *  two forms draw the same picture, only the sideways reach differs, and
   *  that comes a beat after the column stops. */
  scrolled: () => void
}

export function useColumnInView(
  base: RowLayout | null,
  scroller: RefObject<HTMLElement | null>,
  /** The width the layout was built for (the margin view's gutter taken off) */
  viewWidth: number,
  devicePixelRatio?: number
): ColumnInView {
  const mixed = useMemo(
    () => base !== null && columnIsMixed(base, viewWidth, SIDE_PAD),
    [base, viewWidth]
  )
  // Cut until a row that does not fit is seen: a document opens at its top,
  // and the first settle (before paint) corrects the guess
  const [narrowed, setNarrowed] = useState(true)
  const clipped = mixed && narrowed
  const layout = useMemo(
    () => (base && clipped ? narrowColumn(base, viewWidth, devicePixelRatio) : base),
    [base, clipped, viewWidth, devicePixelRatio]
  )

  const live = useRef({ base, mixed, narrowed, viewWidth, devicePixelRatio })
  live.current.base = base
  live.current.mixed = mixed
  live.current.viewWidth = viewWidth
  live.current.devicePixelRatio = devicePixelRatio
  /** Where scrollLeft goes once the swap `settle` asked for is drawn */
  const landRef = useRef<number | null>(null)
  const moving = useRef(false)
  const restTimer = useRef<number | null>(null)

  const settle = useCallback(
    (left?: number): void => {
      const el = scroller.current
      const s = live.current
      if (!el || !s.base) return
      const want = s.mixed
        ? !wideRowInView(s.base, el.scrollTop, el.clientHeight, s.viewWidth, SIDE_PAD)
        : s.narrowed
      if (want === s.narrowed) {
        if (left !== undefined) el.scrollLeft = Math.max(0, left)
        return
      }
      // Mid-scroll the swap waits for the column to come to rest (`scrolled`).
      // A placement with a `left` is the viewer's own and lands now.
      if (left === undefined && moving.current) return
      const shift = columnShift(s.base, s.viewWidth, s.devicePixelRatio)
      if (left !== undefined) landRef.current = left + (want ? -shift : shift)
      s.narrowed = want
      setNarrowed(want)
    },
    [scroller]
  )

  const rest = useCallback((): void => {
    if (restTimer.current !== null) window.clearTimeout(restTimer.current)
    restTimer.current = null
    if (!moving.current) return
    moving.current = false
    settle()
  }, [settle])
  const scrolled = useCallback((): void => {
    moving.current = true
    if (restTimer.current !== null) window.clearTimeout(restTimer.current)
    restTimer.current = window.setTimeout(rest, SCROLL_REST_MS)
  }, [rest])
  useEffect(() => {
    const el = scroller.current
    el?.addEventListener('scrollend', rest)
    return () => {
      el?.removeEventListener('scrollend', rest)
      if (restTimer.current !== null) window.clearTimeout(restTimer.current)
    }
  }, [scroller, rest])

  // The swap is drawn: answer it with scrollLeft in the same pre-paint pass.
  // Going wide every row moved right by the shift, so scrollLeft follows and
  // nothing moves on screen; going narrow the browser clamps it to 0 itself.
  // Only a swap under the SAME base layout is answered — a new one (zoom,
  // resize, rotation) places the reader by its own rules.
  const drawn = useRef({ base, clipped })
  useLayoutEffect(() => {
    const prev = drawn.current
    drawn.current = { base, clipped }
    const land = landRef.current
    landRef.current = null
    const el = scroller.current
    if (!el || !base || prev.clipped === clipped) return
    if (land !== null) el.scrollLeft = Math.max(0, land)
    else if (!clipped && prev.base === base) {
      el.scrollLeft += columnShift(base, viewWidth, devicePixelRatio)
    }
  }, [base, clipped, viewWidth, devicePixelRatio, scroller])

  return { layout, clipped, settle, scrolled }
}
