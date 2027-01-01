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

/** A touch event whose fresh contact is the PEN. Only WebKit says so
 *  (`Touch.touchType`), and only WebKit needs it: an iPad without Pencil hover
 *  (every one before the M2 models) gives no event before contact, so the
 *  html.pen-near flip arrives after Safari has read `touch-action` for the
 *  touch. Chromium reports the same contact as a hovering pen first. */
export function isStylusTouch(e: TouchEvent): boolean {
  const t = e.changedTouches[0] as (Touch & { touchType?: string }) | undefined
  return t?.touchType === 'stylus'
}

/** Keep the pen — and the palm beside it — from panning the page under `el`.
 *  Cancelling touchstart stops WebKit's pan for that contact alone; pointer
 *  events still arrive, so the drawing code is the same as with a hovering
 *  pen. A finger with no pen about is left alone and scrolls. */
export function holdPageUnderPen(el: HTMLElement): () => void {
  const onStart = (e: TouchEvent): void => {
    if (e.cancelable && (isStylusTouch(e) || penNear())) e.preventDefault()
  }
  el.addEventListener('touchstart', onStart, { passive: false })
  return () => el.removeEventListener('touchstart', onStart)
}
