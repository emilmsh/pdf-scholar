// Two fingers on the pages: their distance zooms, their middle moves the page.
// One reading of the touches for both split columns; each column turns it into
// its own gesture (the CSS preview and the anchored commit it already has).

/** Fingers that only move are never quite the same distance apart. Until the
 *  distance has changed by this much the gesture is a scroll, not a zoom. */
const ZOOM_SLOP = 14

export interface TwoFingers {
  /** New gesture, or (`zooming`) the next stretch of one already zooming */
  start(t: TouchList, zooming?: boolean): void
  /** A third finger came or went: the two that count are others, the page stays */
  swap(t: TouchList): void
  /** Zoom since `start`, and the way the middle has gone since the last call */
  move(t: TouchList): { factor: number; dx: number; dy: number }
}

const dist = (t: TouchList): number => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)

export function createTwoFingers(): TwoFingers {
  let from = 1
  let base = 1
  let factor = 1
  let zooming = false
  let x = 0
  let y = 0
  const middle = (t: TouchList): void => {
    x = (t[0].clientX + t[1].clientX) / 2
    y = (t[0].clientY + t[1].clientY) / 2
  }
  return {
    start(t, already = false) {
      from = Math.max(1, dist(t))
      base = factor = 1
      zooming = already
      middle(t)
    },
    swap(t) {
      from = Math.max(1, dist(t))
      base = factor
      middle(t)
    },
    move(t) {
      const d = Math.max(1, dist(t))
      if (!zooming && Math.abs(d - from) > ZOOM_SLOP) {
        // From here on, so that the page does not jump by the slop
        zooming = true
        from = d
      }
      if (zooming) factor = (base * d) / from
      const [px, py] = [x, y]
      middle(t)
      return { factor, dx: x - px, dy: y - py }
    }
  }
}

/** Move the column with the fingers by really scrolling it: the browser clamps
 *  at the ends, and the gesture's origin stays on the same point of the page. */
export function scrollWith(
  el: HTMLElement,
  g: { originX: number; originY: number; fx: number; fy: number; sideways?: boolean },
  dx: number,
  dy: number
): void {
  el.scrollTop -= dy
  g.fy = g.originY - el.scrollTop
  if (!g.sideways) return
  el.scrollLeft -= dx
  g.fx = g.originX - el.scrollLeft
}
