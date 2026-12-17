// Where on the page a citation found in the text stands (issue #215): the DOM
// half of text-citations.ts, used by PdfPage to lay its anchors.

import type { PDFDocumentProxy } from 'pdfjs-dist'
import { linesRunDown } from './annotations'
import { inLists, listFor, listPage, mayCite, pageStream, referenceLists, textCitations } from './text-citations'
import type { PageStream, TextCitation } from './text-citations'

/** A box in per cent of the page, the way the link layer places its anchors */
export interface PctBox {
  left: number
  top: number
  width: number
  height: number
}

/** The citations in a page's own text that name exactly one entry of the
 *  document's reference list. Null where there is nothing to look for — the
 *  document is then not read at all. */
export async function pageCitations(
  pdf: PDFDocumentProxy,
  pageIndex: number,
  view: readonly number[],
  items: readonly unknown[]
): Promise<{ stream: PageStream; citations: TextCitation[] } | null> {
  if (!mayCite(pageStream(items).text)) return null
  const lists = await referenceLists(pdf)
  const list = listFor(lists, pageIndex)
  if (!list) return null
  const stream = pageStream(items, inLists(lists, pageIndex, listPage(view, items)))
  const citations = textCitations(stream.text, list)
  return citations.length ? { stream, citations } : null
}

/** A citation's boxes, one per line it runs over, measured on the text layer's
 *  own spans — the glyphs' widths are the browser's, and nothing else knows
 *  where inside a run «Smith (2010)» begins. Empty when the layer and the stream do not agree. */
export function citationBoxes(textDiv: Element, stream: PageStream, start: number, end: number): PctBox[] {
  const host = textDiv.getBoundingClientRect()
  if (!host.width || !host.height) return []
  const spans = textDiv.querySelectorAll<HTMLElement>(':scope > span')
  const rects: DOMRect[] = []
  for (let i = start; i < end; ) {
    const item = stream.item[i]!
    if (item < 0) {
      i++
      continue
    }
    let last = i
    while (last + 1 < end && stream.item[last + 1] === item) last++
    const node = spans[item]?.firstChild
    const from = stream.offset[i]!
    const to = stream.offset[last]! + 1
    if (!(node instanceof Text) || node.length < to) return []
    const range = document.createRange()
    range.setStart(node, from)
    range.setEnd(node, to)
    rects.push(range.getBoundingClientRect())
    i = last + 1
  }
  // Runs side by side on one line are one box; a page shown sideways has its
  // lines running down the screen
  const sideways = linesRunDown(textDiv)
  const lines: { l: number; t: number; r: number; b: number }[] = []
  for (const q of rects) {
    if (!q.width || !q.height) continue
    const line = lines[lines.length - 1]
    const shared = !line
      ? 0
      : sideways
        ? (Math.min(line.r, q.right) - Math.max(line.l, q.left)) / Math.min(line.r - line.l, q.width)
        : (Math.min(line.b, q.bottom) - Math.max(line.t, q.top)) / Math.min(line.b - line.t, q.height)
    if (line && shared > 0.5) {
      line.l = Math.min(line.l, q.left)
      line.t = Math.min(line.t, q.top)
      line.r = Math.max(line.r, q.right)
      line.b = Math.max(line.b, q.bottom)
    } else lines.push({ l: q.left, t: q.top, r: q.right, b: q.bottom })
  }
  return lines.map((k) => ({
    left: (100 * (k.l - host.left)) / host.width,
    top: (100 * (k.t - host.top)) / host.height,
    width: (100 * (k.r - k.l)) / host.width,
    height: (100 * (k.b - k.t)) / host.height
  }))
}

/** Do two boxes share ground? A hair's touch is not sharing. */
export const boxesMeet = (a: PctBox, b: PctBox): boolean =>
  Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left) > 0.05 &&
  Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top) > 0.15 * Math.min(a.height, b.height)
