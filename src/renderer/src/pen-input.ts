// Pen proximity, app-wide. Windows pens report hover from ~5–10 mm above the
// glass, so pen pointer events arrive BEFORE the tip (or a palm) touches —
// which is what makes both of these work:
//
//  - touch-action switching: `touch-action` cannot tell a pen from a finger
//    (both are direct-manipulation pointers on Windows), so the draw layer
//    allows finger panning by default and flips to `none` via html.pen-near
//    while a pen is in range — the pen draws, the finger scrolls.
//  - palm rejection: a touch that lands while the pen is in range is a palm,
//    never an intent, whatever the finger-draw preference says. The OS
//    suppresses most of these; this catches the rest.
//
// The listener lives in PdfViewer (one per window); this module is the shared
// clock so per-page event handlers can ask without threading a prop through.

let lastPenAt = -Infinity

/** How long the pen stays "near" after its last event. Long enough to bridge
 *  hover dropouts mid-writing, short enough that putting the pen down and
 *  swiping with a finger doesn't feel dead. */
export const PEN_NEAR_MS = 700

export function notePenEvent(): void {
  lastPenAt = performance.now()
}

export function penNear(): boolean {
  return performance.now() - lastPenAt < PEN_NEAR_MS
}

/** A touch that lands while the pen is in range is the hand the pen is held
 *  with, not an intent — the same rule the draw layer applies, in the one
 *  shape every click-to-place overlay can use.
 *
 *  This matters most where an overlay covers the WHOLE window and a single
 *  pointerdown commits something: arming a signature and reaching in to place
 *  it put the stamp wherever the palm touched down first (reproduced, then
 *  fixed). The note tool's overlay had the same hole. */
export function palmResting(e: { pointerType: string }): boolean {
  return e.pointerType === 'touch' && penNear()
}

// Fingers on the glass, app-wide. Two of them are never drawing: the page is
// being moved or zoomed, and what the first one began is thrown away. Stays
// true until all are lifted, so the last finger left does not draw either.
const fingers = new Set<number>()
let several = false

export function watchFingers(): void {
  const down = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return
    if (fingers.size === 0) several = false
    fingers.add(e.pointerId)
    if (fingers.size > 1) several = true
  }
  const gone = (e: PointerEvent): void => void fingers.delete(e.pointerId)
  const none = (e: TouchEvent): void => {
    if (e.touches.length === 0) fingers.clear()
  }
  window.addEventListener('pointerdown', down, { capture: true, passive: true })
  window.addEventListener('pointerup', gone, { capture: true, passive: true })
  window.addEventListener('pointercancel', gone, { capture: true, passive: true })
  window.addEventListener('touchend', none, { capture: true, passive: true })
}

/** One of several fingers, or the last one left of them */
export function oneOfSeveral(e: { pointerType: string }): boolean {
  return e.pointerType === 'touch' && several
}
