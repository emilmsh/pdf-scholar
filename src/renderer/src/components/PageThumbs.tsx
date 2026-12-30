// Small pages, shared by the panel's «Sider» and the page overview: which of
// them are near enough to the window to be drawn, and the drawing.
import { memo, useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { prepareDarkText } from '../dark-text'

/** Drawn at a time. pdf.js gives every page being drawn a slice of each frame,
 *  so a screenful of small pages started at once would hold the window still. */
const AT_ONCE = 3
let drawing = 0
const waiting: (() => void)[] = []

async function takeTurn(): Promise<void> {
  if (drawing < AT_ONCE) {
    drawing++
    return
  }
  // The turn is handed over, so the count stands
  await new Promise<void>((resolve) => waiting.push(resolve))
}

function giveTurn(): void {
  const next = waiting.shift()
  if (next) next()
  else drawing--
}

/** The pages whose `[data-thumb]` element is within reach of the list's window */
export function useVisibleThumbs(
  listRef: React.RefObject<HTMLElement | null>,
  on: boolean,
  count: number
): ReadonlySet<number> {
  const [visible, setVisible] = useState<ReadonlySet<number>>(new Set())
  useEffect(() => {
    const list = listRef.current
    if (!list || !on) return
    const observer = new IntersectionObserver(
      (entries) => {
        setVisible((prev) => {
          const next = new Set(prev)
          for (const entry of entries) {
            const page = Number((entry.target as HTMLElement).dataset.thumb)
            if (entry.isIntersecting) next.add(page)
            else next.delete(page)
          }
          return next
        })
      },
      { root: list, rootMargin: '400px 0px' }
    )
    for (const el of list.querySelectorAll('[data-thumb]')) observer.observe(el)
    return () => observer.disconnect()
  }, [listRef, on, count])
  return visible
}

export const Thumbnail = memo(function Thumbnail({
  pdf,
  pageNumber,
  width,
  aspect,
  active,
  darkText
}: {
  pdf: PDFDocumentProxy
  pageNumber: number
  width: number
  aspect: number
  active: boolean
  darkText: boolean
}): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    if (!active) {
      host.replaceChildren()
      return
    }
    let cancelled = false
    let task: { cancel(): void } | null = null
    void (async () => {
      await takeTurn()
      try {
        if (cancelled) return
        const page = await pdf.getPage(pageNumber)
        if (cancelled) return
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const scale = width / page.getViewport({ scale: 1 }).width
        const viewport = page.getViewport({ scale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        if (darkText) prepareDarkText(canvas)
        const render = page.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined
        })
        task = render
        await render.promise
        if (!cancelled) host.replaceChildren(canvas)
        // pdf.js keeps a drawn page's images decoded, tens of megabytes for a
        // scan. Those of a page no column shows are only in the way.
        if (!document.querySelector(`.pdf-page[data-page="${pageNumber}"]`)) page.cleanup()
      } catch {
        // cancelled, or a page pdf.js cannot draw: the empty sheet stays
      } finally {
        giveTurn()
      }
    })()
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [pdf, pageNumber, width, active, darkText])

  return <div className="thumb-canvas" ref={hostRef} style={{ width, height: width * aspect }} />
})
