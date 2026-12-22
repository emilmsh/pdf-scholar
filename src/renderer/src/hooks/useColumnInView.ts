// The column's sideways reach follows the rows in view (issue #225; the rule
// and the cut layout are in rotation.ts). This is the half that lives in a
// pages column — both of them, the tab's own and the split's: how far the
// column reaches now, the swap to another reach, and the scrollLeft that
// answers it.
//
// A document whose rows all fit the window, or are all one width, never comes
// through here: `layout` is the layout it was handed and `settle(left)`
// is a plain scrollLeft write.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { columnIsMixed, columnReach, columnShift, cutColumn, SIDE_PAD, widestInView, type RowLayout } from '../rotation'

/** `scrollend` says when a scroll is over — a wheel animation run out, a
 *  finger lifted and its fling spent. This is only the net under it: a column
 *  that has not moved for this long is taken to be at rest, so a scrollend
 *  that never comes cannot hold the swap back for good. */
const SCROLL_REST_MS = 1000

export interface ColumnInView {
  /** The layout to draw: `base`, or `base` with its column cut to the rows in view */
  layout: RowLayout | null
  /** True while the cut form is drawn: the pages element clips the rows that
   *  hang over its edges, or they would give the sideways reach back */
  clipped: boolean
  /** Bring the column in line with the rows now in view. Call it wherever the
   *  scroll position has just changed. `left` is a scrollLeft worked out
   *  against the layout AS DRAWN (a zoom's anchor): it is written here rather
   *  than by the caller, because the reach the new place calls for may not be
   *  the one drawn, and then it lands with the swap, moved by the shift. */
  settle: (left?: number) => void
  /** Call first thing in the column's scroll handler. While the column is
   *  moving the swap WAITS: it writes scrollLeft, and Chromium ends a
   *  wheel or touch scroll in flight on any write from script — the notch that
   *  brought the wide page in would stop short. Nothing shows meanwhile:
   *  every reach draws the same picture, only the sideways reach differs, and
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
  // The page whose row the column is cut to. None yet — the window's width —
  // until the first settle (before paint) has seen what is in view. A page and
  // not a width, so a zoom keeps it: the new layout is drawn at the same reach
  // in its own measure, and the settle that follows corrects it if need be.
  const [page, setPage] = useState(-1)
  const reach = base ? (mixed ? columnReach(base, page, viewWidth, SIDE_PAD) : base.contentWidth) : 0
  const clipped = base !== null && reach < base.contentWidth
  const layout = useMemo(
    () => (base && clipped ? cutColumn(base, reach, devicePixelRatio) : base),
    [base, clipped, reach, devicePixelRatio]
  )

  const live = useRef({ base, mixed, page, viewWidth, devicePixelRatio })
  live.current.base = base
  live.current.mixed = mixed
  live.current.viewWidth = viewWidth
  live.current.devicePixelRatio = devicePixelRatio
  /** Where scrollLeft goes once the swap `settle` asked for is drawn, and the
   *  layout it was worked out against. `placed`: the viewer's own placement,
   *  which holds whatever layout the swap is drawn with */
  const landRef = useRef<{ left: number; base: RowLayout; placed: boolean } | null>(null)
  const moving = useRef(false)
  const restTimer = useRef<number | null>(null)

  const settle = useCallback(
    (left?: number): void => {
      const el = scroller.current
      const s = live.current
      if (!el || !s.base) return
      const want = s.mixed ? widestInView(s.base, el.scrollTop, el.clientHeight) : s.page
      const drawn = columnReach(s.base, s.page, s.viewWidth, SIDE_PAD)
      const next = columnReach(s.base, want, s.viewWidth, SIDE_PAD)
      // Under a pixel is no swap: the pages of a scan differ by that much, and
      // the side padding has room for it
      if (!s.mixed || Math.abs(next - drawn) < 1) {
        if (left !== undefined) el.scrollLeft = Math.max(0, left)
        return
      }
      // Mid-scroll the swap waits for the column to come to rest (`scrolled`).
      // A placement with a `left` is the viewer's own and lands now.
      if (left === undefined && moving.current) return
      // Every row moves by the difference between the two shifts, so scrollLeft
      // does too. Read HERE, before the swap is drawn: a column that shrinks
      // has scrollLeft clamped to its new reach by the time it can be answered.
      const moved =
        columnShift(s.base, drawn, s.devicePixelRatio) - columnShift(s.base, next, s.devicePixelRatio)
      landRef.current = { left: (left ?? el.scrollLeft) + moved, base: s.base, placed: left !== undefined }
      s.page = want
      setPage(want)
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

  // The swap is drawn: answer it with scrollLeft in the same pre-paint pass, so
  // nothing moves on screen — unless the place scrolled to is past the new
  // reach, and then the browser clamps it and the page is back in view. Only a
  // swap under the SAME base layout is answered — a new one (zoom, resize,
  // rotation) places the reader by its own rules, through `settle(left)`.
  useLayoutEffect(() => {
    const land = landRef.current
    landRef.current = null
    const el = scroller.current
    if (!el || !base || !land) return
    if (land.placed || land.base === base) el.scrollLeft = Math.max(0, land.left)
  }, [base, reach, scroller])

  return { layout, clipped, settle, scrolled }
}
