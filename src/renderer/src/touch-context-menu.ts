// A long press opens what a right-click opens — on an iPad too.
//
// Everywhere else the browser sends `contextmenu` for a finger held still, and
// every menu in the app is built on that event. Safari on iPadOS and iOS never
// sends it for a touch (WebKit bug 213953), so there the press is timed here
// and the event sent in its place; what listens cannot tell the difference.
import { isIOS } from './platform'

const PRESS_MS = 450
const MOVED_PX = 8

/** Presses that already mean something of their own: typing, selecting a word
 *  (the selection menu follows), a link's preview, a stroke */
const OWN_PRESS = 'input, textarea, [contenteditable="true"], .textLayer span, .pdf-page a, .draw-layer'

export function installTouchContextMenu(): void {
  if (!isIOS) return
  let press: { x: number; y: number; target: Element; start: TouchEvent; timer: number } | null = null
  /** The press opened something: lifting the finger must not also click it */
  let opened = false

  const end = (): void => {
    if (press) window.clearTimeout(press.timer)
    press = null
  }
  const fire = (): void => {
    if (!press) return
    const { x, y, target, start } = press
    press = null
    // Held for something else (a pen marking text — pen-select.ts)
    if (start.defaultPrevented || !target.isConnected) return
    opened = !target.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        composed: true,
        button: 2,
        clientX: x,
        clientY: y
      })
    )
  }

  window.addEventListener(
    'touchstart',
    (e) => {
      end()
      opened = false
      const target = e.target instanceof Element ? e.target : null
      if (e.touches.length !== 1 || !target || target.closest(OWN_PRESS)) return
      const { clientX: x, clientY: y } = e.touches[0]
      press = { x, y, target, start: e, timer: window.setTimeout(fire, PRESS_MS) }
    },
    { capture: true, passive: true }
  )
  window.addEventListener(
    'touchmove',
    (e) => {
      const at = e.touches[0]
      if (press && Math.hypot(at.clientX - press.x, at.clientY - press.y) > MOVED_PX) end()
    },
    { capture: true, passive: true }
  )
  window.addEventListener(
    'touchend',
    (e) => {
      end()
      if (opened && e.cancelable) e.preventDefault()
      opened = false
    },
    { capture: true, passive: false }
  )
  window.addEventListener('touchcancel', end, { capture: true, passive: true })
  // The system starts selecting the nearest word under the same held finger
  document.addEventListener('selectstart', (e) => {
    if (opened) e.preventDefault()
  })
}
