// A pen dragged over text with a markup tool armed marks that text.
//
// Left to the browser a pen PANS the pages, on Windows and the iPad alike, so
// the armed highlighter scrolled under the pen. Here the pen picks the text
// itself: the caret under the tip is looked up as it moves, and lifting it
// hands the selection over. A finger keeps scrolling. The same rule serves
// both systems; how the pan is held off differs (touch-action from hover in
// app.css, a cancelled touchstart where there is no hover — pen-input.ts).
import { caretBelowLinks } from './link-drag-select'
import { isStylusTouch } from './pen-input'

const DRAG_PX = 4

/** Wire one column of pages. `armed` is asked at contact; `onSelected` runs
 *  when the pen lifts, with the text selected. */
export function installPenSelect(
  el: HTMLElement,
  armed: () => boolean,
  onSelected: () => void
): () => void {
  let run: { id: number; x: number; y: number; from: { node: Node; offset: number } | null; moved: boolean } | null =
    null
  let touchHeld = false

  const pageAt = (target: EventTarget | null): HTMLElement | null =>
    target instanceof Element ? target.closest<HTMLElement>('.pdf-page') : null
  const caretAt = (x: number, y: number): { node: Node; offset: number } | null => {
    const page = pageAt(document.elementFromPoint(x, y))
    return page ? caretBelowLinks(page.querySelector<HTMLElement>('.link-host') ?? page, x, y) : null
  }
  /** Controls drawn on the page (a margin card's field, a handle) keep the pen */
  const takes = (target: EventTarget | null): boolean =>
    armed() &&
    !!pageAt(target) &&
    !(target as Element).closest('input, textarea, button, [contenteditable="true"]')

  const onTouchStart = (e: TouchEvent): void => {
    touchHeld = e.cancelable && isStylusTouch(e) && takes(e.target)
    if (touchHeld) e.preventDefault()
  }
  const onDown = (e: PointerEvent): void => {
    if (e.pointerType !== 'pen' || e.button !== 0 || !takes(e.target)) return
    // No compat mouse events: the browser would select along, and its mouseup
    // would open the new mark's own menu
    e.preventDefault()
    touchHeld = false
    run = { id: e.pointerId, x: e.clientX, y: e.clientY, from: caretAt(e.clientX, e.clientY), moved: false }
  }
  const onMove = (e: PointerEvent): void => {
    if (!run || run.id !== e.pointerId) return
    if (!run.moved && Math.hypot(e.clientX - run.x, e.clientY - run.y) < DRAG_PX) return
    run.moved = true
    const to = caretAt(e.clientX, e.clientY)
    if (!to) return
    // Contact just off the words: the first ones the pen reaches are the start
    run.from ??= to
    window.getSelection()?.setBaseAndExtent(run.from.node, run.from.offset, to.node, to.offset)
  }
  const onUp = (e: PointerEvent): void => {
    if (!run || run.id !== e.pointerId) return
    const moved = run.moved
    run = null
    if (moved) {
      onSelected()
      return
    }
    // A tap is a click like any other (a mark's menu, a link) — given back,
    // the click itself only where the cancelled touch took that too
    const again = ['mousedown', 'mouseup', ...(touchHeld ? ['click'] : [])]
    for (const type of again)
      e.target?.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY })
      )
  }
  const onCancel = (e: PointerEvent): void => {
    if (run?.id === e.pointerId) run = null
  }

  el.addEventListener('touchstart', onTouchStart, { passive: false })
  el.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  return () => {
    el.removeEventListener('touchstart', onTouchStart)
    el.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
  }
}
