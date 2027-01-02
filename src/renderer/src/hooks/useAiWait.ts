// What an AI surface knows about an answer it is waiting for: how long it has
// waited, and how long since the provider last sent ANYTHING (any delta, the
// 'alive' ones included - shared/ai-liveness.ts). One hook for the chat panel
// and the selection bubble, so the two cannot drift apart on it.
import { useCallback, useEffect, useRef, useState } from 'react'
import { SILENCE_HINT_S } from '../../../shared/ai-liveness'

export interface AiWait {
  /** Seconds since the question was asked; 0 once there is text to show */
  waited: number
  /** Seconds without a sign of life, once that is worth saying; else 0. Never
   *  counted before the request is sent: reading a scanned document first can
   *  take minutes, and no provider is to blame for those. */
  silent: number
  /** The provider has sent something, and lately */
  alive: boolean
}

const IDLE: AiWait = { waited: 0, silent: 0, alive: false }

export function useAiWait(
  active: boolean,
  hasText: boolean
): AiWait & { onAsked: () => void; onSent: () => void; onSign: () => void } {
  const [wait, setWait] = useState<AiWait>(IDLE)
  const asked = useRef(0)
  const sign = useRef<number | null>(null)
  const heard = useRef(false)

  const tick = useCallback((): void => {
    const now = Date.now()
    const quiet = sign.current === null ? 0 : Math.floor((now - sign.current) / 1000)
    const next: AiWait = {
      waited: hasText ? 0 : Math.floor((now - asked.current) / 1000),
      silent: quiet >= SILENCE_HINT_S ? quiet : 0,
      alive: heard.current && quiet < SILENCE_HINT_S
    }
    // The same object while nothing changed: a streaming answer is not drawn
    // once more every second for a count nobody sees
    setWait((w) => (w.waited === next.waited && w.silent === next.silent && w.alive === next.alive ? w : next))
  }, [hasText])

  useEffect(() => {
    if (!active) {
      setWait(IDLE)
      return
    }
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [active, tick])

  const onAsked = useCallback((): void => {
    asked.current = Date.now()
    sign.current = null
    heard.current = false
    setWait(IDLE)
  }, [])
  const onSent = useCallback((): void => {
    sign.current = Date.now()
  }, [])
  const onSign = useCallback((): void => {
    sign.current = Date.now()
    heard.current = true
    setWait((w) => (w.silent ? { ...w, silent: 0, alive: true } : w))
  }, [])
  // Gone with the first word, not at the next tick
  return { ...wait, waited: hasText ? 0 : wait.waited, onAsked, onSent, onSign }
}
