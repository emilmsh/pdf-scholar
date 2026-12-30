// The table of contents in the side panel. It follows the reader: the entry
// being read is marked, its branch is unfolded, and the branch left behind
// folds again (the rules are in shared/outline-follow.ts).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  followReading,
  foldByHand,
  isUnfolded,
  NO_FOLDS,
  sectionAt
} from '../../../shared/outline-follow'
import type { OutlineFolds, OutlineSpot } from '../../../shared/outline-follow'
import { bridge } from '../bridge'
import { t } from '../i18n'
import { resolvePreviewTarget } from '../link-preview'
import type { PaneHandle } from '../pane-handle'

export interface OutlineNode {
  title: string
  dest: unknown
  url?: string | null
  items: OutlineNode[]
}

interface Target {
  page: number
  /** Down from the page's top, in page space */
  y: number
}

/** The line that decides what is being read: the one the page number uses */
const READING_LINE = 0.35
/** An entry gone to stays the marked one until the reader scrolls this far. It
 *  lands at the window's top, and the next heading may already be above the
 *  reading line; near the document's end it may not reach the top at all. */
const HOLD_PX = 24
/** Destinations asked for at a time: each is a message to pdf.js's worker,
 *  which also has pages to draw */
const RESOLVE_BATCH = 40

function flatten(nodes: readonly OutlineNode[], parent = ''): { id: string; dest: unknown }[] {
  return nodes.flatMap((node, i) => {
    const id = parent ? `${parent}.${i}` : `${i}`
    return [{ id, dest: node.dest }, ...flatten(node.items, id)]
  })
}

interface Props {
  nodes: OutlineNode[]
  /** The panel is on screen: closed, nothing is resolved and nothing followed */
  open: boolean
  pdf: PDFDocumentProxy | null
  sizes: readonly { w: number; h: number }[]
  /** The column the outline belongs to and moves */
  readingPane(): PaneHandle | null
  /** Changes when that column becomes another one, or turns a page */
  readingKey: string
  /** Resolves once the column has moved */
  onJump(dest: unknown): Promise<void>
}

export default function Outline({
  nodes,
  open,
  pdf,
  sizes,
  readingPane,
  readingKey,
  onJump
}: Props): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const [targets, setTargets] = useState<ReadonlyMap<string, Target>>(new Map())
  const [current, setCurrent] = useState<string | null>(null)
  const [folds, setFolds] = useState<OutlineFolds>(NO_FOLDS)
  const heldRef = useRef<{ id: string; top: number } | null>(null)
  const pointerInRef = useRef(false)

  // The targets known so far stay in force while they are read again: every
  // write to the file brings a new pdf.js document and a new outline
  useEffect(() => {
    if (!open || !pdf) return
    let cancelled = false
    void (async () => {
      const entries = flatten(nodes).filter((e) => e.dest)
      const found = new Map<string, Target>()
      for (let i = 0; i < entries.length && !cancelled; i += RESOLVE_BATCH) {
        await Promise.all(
          entries.slice(i, i + RESOLVE_BATCH).map(async ({ id, dest }) => {
            const at = await resolvePreviewTarget(pdf, dest)
            const size = at && sizes[at.pageIndex]
            if (!at || !size) return
            const y = at.y === null ? 0 : Math.min(size.h, Math.max(0, size.h - at.y))
            found.set(id, { page: at.pageIndex + 1, y })
          })
        )
      }
      // In the outline's order, whatever order the answers came in
      if (!cancelled)
        setTargets(new Map(entries.flatMap(({ id }) => (found.has(id) ? [[id, found.get(id)!]] : []))))
    })()
    return () => {
      cancelled = true
    }
  }, [open, pdf, nodes, sizes])

  // Its own scroll listener, one look per frame, and a render only when the
  // section changes: the viewer must not re-render on every scroll for this
  useEffect(() => {
    if (!open || targets.size === 0) return
    let raf = 0
    let retry = 0
    let el: HTMLElement | null = null
    const look = (): void => {
      raf = 0
      const pane = readingPane()
      if (!pane || !el) return
      const held = heldRef.current
      if (held && Math.abs(el.scrollTop - held.top) < HOLD_PX) {
        setCurrent(held.id)
        return
      }
      heldRef.current = null
      const spots: OutlineSpot[] = []
      for (const [id, at] of targets) {
        const top = pane.topOf(at.page, at.y)
        if (top !== null) spots.push({ id, top })
      }
      setCurrent(sectionAt(spots, el.scrollTop + el.clientHeight * READING_LINE))
    }
    const onScroll = (): void => {
      if (!raf) raf = requestAnimationFrame(look)
    }
    const start = (): void => {
      const pane = readingPane()
      // A column still being laid out has no place to read
      if (!pane?.ready()) {
        retry = window.setTimeout(start, 150)
        return
      }
      el = pane.el()
      el?.addEventListener('scroll', onScroll, { passive: true })
      look()
    }
    start()
    return () => {
      window.clearTimeout(retry)
      cancelAnimationFrame(raf)
      el?.removeEventListener('scroll', onScroll)
    }
  }, [open, targets, readingPane, readingKey])

  useEffect(() => {
    setFolds((f) => followReading(f, current, pointerInRef.current))
  }, [current])

  // Keep the marked entry in view, but never scroll the list under the pointer
  useEffect(() => {
    if (!open || pointerInRef.current) return
    rootRef.current?.querySelector('.outline-row.current')?.scrollIntoView({ block: 'nearest' })
  }, [current, folds, open])

  const go = useCallback(
    async (id: string, node: OutlineNode): Promise<void> => {
      // Clicking a parent heading reveals its subheadings (and navigates)
      if (node.items.length > 0) setFolds((f) => foldByHand(f, id, true))
      // Some PDFs (e.g. journal front-matter) build the outline out of
      // EXTERNAL LINKS rather than internal destinations — open those in
      // the browser instead of silently doing nothing.
      if (!node.dest) {
        if (node.url) bridge.openExternal(node.url)
        return
      }
      await onJump(node.dest)
      const el = readingPane()?.el()
      if (!el || !targets.has(id)) return
      heldRef.current = { id, top: el.scrollTop }
      setCurrent(id)
    },
    [onJump, readingPane, targets]
  )

  const level = (items: OutlineNode[], parent: string, depth: number): React.JSX.Element[] =>
    items.map((node, i) => {
      const id = parent ? `${parent}.${i}` : `${i}`
      const hasChildren = node.items.length > 0
      const expanded = hasChildren && isUnfolded(folds, id)
      // A branch shut over the entry being read stands in for it
      const isCurrent = current === id || (!expanded && !!current?.startsWith(`${id}.`))
      return (
        <div key={id}>
          <div
            className={`outline-row${isCurrent ? ' current' : ''}`}
            style={{ paddingLeft: 10 + depth * 16 }}
          >
            {hasChildren ? (
              <button
                className={`outline-chevron${expanded ? ' expanded' : ''}`}
                onClick={() => setFolds((f) => foldByHand(f, id, !expanded))}
                aria-label={expanded ? t('side.collapse') : t('side.expand')}
                aria-expanded={expanded}
              >
                ›
              </button>
            ) : (
              <span className="outline-chevron-spacer" />
            )}
            <button
              className="outline-title"
              title={node.url ? node.url : node.title}
              aria-current={isCurrent ? 'location' : undefined}
              onClick={() => void go(id, node)}
            >
              {node.title}
            </button>
          </div>
          {expanded && level(node.items, id, depth + 1)}
        </div>
      )
    })

  return (
    <div
      ref={rootRef}
      onPointerEnter={(e) => {
        // A finger is gone the moment it lifts; nothing is held for it
        pointerInRef.current = e.pointerType !== 'touch'
      }}
      onPointerLeave={() => {
        pointerInRef.current = false
        setFolds((f) => followReading(f, current, false))
      }}
    >
      {level(nodes, '', 0)}
    </div>
  )
}
