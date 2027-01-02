// The pen's eraser end with no drawing tool armed. The draw layer answers it
// while one is (PdfPage); without one there is no layer, and turning the pen
// around did nothing. It erases what the eraser tool would.

/** `buttons` bit 32: the eraser end is in contact */
const ERASER = 32

export function installPenEraser(el: HTMLElement, erase: (page: HTMLElement, x: number, y: number) => void): () => void {
  let on = false
  const at = (e: PointerEvent): void => {
    const page = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.pdf-page')
    if (page) erase(page, e.clientX, e.clientY)
  }
  const onDown = (e: PointerEvent): void => {
    on = false
    if (e.pointerType !== 'pen' || (e.buttons & ERASER) === 0) return
    const t = e.target instanceof Element ? e.target : null
    if (!t?.closest('.pdf-page') || t.closest('.draw-layer, input, textarea, [contenteditable="true"]')) return
    on = true
    e.preventDefault()
    e.stopPropagation()
    at(e)
  }
  const onMove = (e: PointerEvent): void => {
    if (!on || e.pointerType !== 'pen') return
    if ((e.buttons & ERASER) === 0) on = false
    else for (const p of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) at(p)
  }
  const onEnd = (): void => {
    on = false
  }
  // The contact is a touch to Chromium too, and would pan the page
  const onTouch = (e: TouchEvent): void => {
    if (on && e.cancelable) e.preventDefault()
  }
  el.addEventListener('pointerdown', onDown, true)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onEnd)
  window.addEventListener('pointercancel', onEnd)
  el.addEventListener('touchstart', onTouch, { passive: false })
  return () => {
    el.removeEventListener('pointerdown', onDown, true)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onEnd)
    window.removeEventListener('pointercancel', onEnd)
    el.removeEventListener('touchstart', onTouch)
  }
}
