// Text selected with a FINGER: a word held, then the system's two handles
// dragged. No mouseup tells when that is done, so the selection counts as made
// once it has rested and no finger is down. `done` then marks it or opens the
// menu, like lifting the mouse does.

/** The reader reaches for a handle in this time; an armed tool marks for good */
const REST_ARMED_MS = 1100
const REST_MS = 500

export function installTouchSelect(armed: () => boolean, done: (end: DOMRect) => void): () => void {
  let timer = 0
  let fingers = 0
  /** The selection is a finger's: a key or another pointer takes it over */
  let byTouch = false

  const settled = (): void => {
    const sel = window.getSelection()
    if (!byTouch || !sel || sel.isCollapsed || sel.rangeCount === 0 || !sel.toString().trim()) return
    const rects = sel.getRangeAt(0).getClientRects()
    const last = rects[rects.length - 1]
    if (!last) return
    byTouch = false
    done(last)
  }
  const arm = (): void => {
    window.clearTimeout(timer)
    timer = 0
    if (!byTouch) return
    timer = window.setTimeout(() => {
      if (fingers > 0) return // touchend arms again
      timer = 0
      settled()
    }, armed() ? REST_ARMED_MS : REST_MS)
  }
  const onDown = (e: PointerEvent): void => {
    byTouch = e.pointerType === 'touch'
  }
  const onKey = (): void => {
    byTouch = false
  }
  const onTouch = (e: TouchEvent): void => {
    fingers = e.touches.length
    // Only a selection still waiting: a tap elsewhere is not one
    if (fingers === 0 && timer) arm()
  }
  document.addEventListener('selectionchange', arm)
  window.addEventListener('pointerdown', onDown, true)
  window.addEventListener('keydown', onKey, true)
  for (const type of ['touchstart', 'touchend', 'touchcancel'] as const)
    window.addEventListener(type, onTouch, { passive: true })
  return () => {
    window.clearTimeout(timer)
    document.removeEventListener('selectionchange', arm)
    window.removeEventListener('pointerdown', onDown, true)
    window.removeEventListener('keydown', onKey, true)
    for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) window.removeEventListener(type, onTouch)
  }
}
