// A row that scrolls sideways instead of wrapping: the tab strip and the
// library's folder row. No scrollbar in a row this tight — the edge that has
// more beyond it fades instead (the CSS reads `fade-start` / `fade-end`).
import { useEffect, useLayoutEffect, useState } from 'react'

export interface SideFade {
  start: boolean
  end: boolean
}

/** Tracks which edges of `ref` have more beyond them, and turns a vertical
 *  mouse wheel over it into a sideways scroll */
export function useSideScroll(ref: React.RefObject<HTMLElement | null>): SideFade {
  const [fade, setFade] = useState<SideFade>({ start: false, end: false })
  const update = (): void => {
    const el = ref.current
    if (!el) return
    const start = el.scrollLeft > 1
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setFade((f) => (f.start === start && f.end === end ? f : { start, end }))
  }
  useLayoutEffect(update)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', update, { passive: true })
    // A mouse wheel turns vertically; over the row that means sideways. A
    // gesture that is ALREADY sideways — a touchpad's two-finger pan, a tilt
    // wheel, Shift+wheel — is left to the browser, which scrolls the row
    // natively (and a finger on a touch screen pans it the same way). Wheel
    // notches glide to an accumulated target so a fast spin loses nothing;
    // a touchpad's small vertical steps move the row directly. A row with
    // nothing to scroll lets the wheel through to the page.
    const wheel = { at: 0, target: 0 }
    const onWheel = (e: WheelEvent): void => {
      const room = el.scrollWidth - el.clientWidth
      if (room <= 0 || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
      e.preventDefault()
      const px = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * el.clientWidth : e.deltaY
      const now = performance.now()
      const base = now - wheel.at < 300 ? wheel.target : el.scrollLeft
      wheel.target = Math.max(0, Math.min(room, base + px))
      wheel.at = now
      if (Math.abs(px) >= 40) el.scrollTo({ left: wheel.target, behavior: 'smooth' })
      else el.scrollLeft = wheel.target
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
      el.removeEventListener('wheel', onWheel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return fade
}

/** Scrolls `item` into view inside the row `strip`, clear of its fades by
 *  `margin` px */
export function scrollIntoRow(strip: HTMLElement, item: HTMLElement, margin: number, behavior: ScrollBehavior): void {
  const left = item.offsetLeft - margin
  const right = item.offsetLeft + item.offsetWidth + margin
  if (left < strip.scrollLeft) strip.scrollTo({ left, behavior })
  else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollTo({ left: right - strip.clientWidth, behavior })
}
