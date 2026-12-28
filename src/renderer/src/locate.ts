// «Show where it is» in the command palette: the menu a setting lives in opens
// and the setting is marked there, unchanged, among its neighbours. A reader
// learns the place instead of searching each time, and a setting whose name
// they do not know is often beside one they do (Emil, 2026-12-28).
//
// The control itself carries `data-place="<palette id>"` (several ids with a
// space between). What has to be opened first to bring it on screen is the
// host's to say (CommandHost.place); what stands on screen already needs no one.
import { hostPlace } from './command-host'

/** The longest a menu may take to be drawn, in frames */
const WAIT_FRAMES = 60
/** The mark goes on the next press or key, or after this long */
const MARK_MS = 8000

/** Tabs behind the one in front have toolbars of their own */
const placed = (id: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>(`[data-place~="${CSS.escape(id)}"]`)].find((e) =>
    e.checkVisibility({ visibilityProperty: true })
  )

let unmark: (() => void) | null = null

function mark(el: HTMLElement): void {
  unmark?.()
  el.scrollIntoView({ block: 'center', inline: 'nearest' })
  el.dataset.located = ''
  const off = (): void => {
    delete el.dataset.located
    window.clearTimeout(timer)
    window.removeEventListener('pointerdown', off, true)
    window.removeEventListener('keydown', onKey, true)
    unmark = null
  }
  // The keys that asked for it may still be down, and repeating
  const onKey = (e: KeyboardEvent): void => {
    if (!e.repeat && !['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)) off()
  }
  const timer = window.setTimeout(off, MARK_MS)
  window.addEventListener('pointerdown', off, true)
  window.addEventListener('keydown', onKey, true)
  unmark = off
}

/** Shows where `id` lives, or undefined when it has no place on screen: a
 *  command only the keys and the right-click menus know */
export function placeOf(id: string): (() => void) | undefined {
  const open = hostPlace(id)
  if (!open && !placed(id)) return undefined
  return () => {
    open?.()
    let frames = 0
    const look = (): void => {
      const el = placed(id)
      if (el) mark(el)
      else if (++frames < WAIT_FRAMES) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }
}
