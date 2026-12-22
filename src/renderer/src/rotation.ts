// The single home for every rotation/spread coordinate transform. A missed
// view↔page conversion at a pointer or selection boundary would write
// corrupted coordinates into the PDF (permanent file damage), so ALL of it
// lives here as pure functions and every boundary routes through this module.
// Round-trip for all four rotations is covered by scripts/test-rotation.mjs
// (`npm run test:rotation`, also run in CI).
//
// Spaces:
//  - PAGE space: PDF points, origin top-left, y down (the page's default
//    viewport, intrinsic /Rotate already applied). Annotations are stored and
//    hit-tested here; this is what mupdf reads.
//  - VIEW space: the page after the user's clockwise rotation is applied.
//    Same units and handedness (origin top-left, y down) but the axes/size
//    swap for 90°/270°. This is what is laid out and rendered on screen.
//
// `rotation` is always clockwise degrees ∈ {0, 90, 180, 270}.
import type { ViewRotation } from '../../shared/types'

export interface Size {
  w: number
  h: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** View-space size of a page of page-space size (pw, ph) under `rotation`. */
export function viewSize(pw: number, ph: number, rotation: ViewRotation): Size {
  return rotation === 90 || rotation === 270 ? { w: ph, h: pw } : { w: pw, h: ph }
}

/** PAGE point → VIEW point. */
export function pagePointToView(
  px: number,
  py: number,
  pw: number,
  ph: number,
  rotation: ViewRotation
): [number, number] {
  switch (rotation) {
    case 90:
      return [ph - py, px]
    case 180:
      return [pw - px, ph - py]
    case 270:
      return [py, pw - px]
    default:
      return [px, py]
  }
}

/** VIEW point → PAGE point (exact inverse of pagePointToView). */
export function viewPointToPage(
  vx: number,
  vy: number,
  pw: number,
  ph: number,
  rotation: ViewRotation
): [number, number] {
  switch (rotation) {
    case 90:
      return [vy, ph - vx]
    case 180:
      return [pw - vx, ph - vy]
    case 270:
      return [pw - vy, vx]
    default:
      return [vx, vy]
  }
}

/** PAGE rect → axis-aligned VIEW rect. */
export function pageRectToView(r: Rect, pw: number, ph: number, rotation: ViewRotation): Rect {
  const [ax, ay] = pagePointToView(r.x, r.y, pw, ph, rotation)
  const [bx, by] = pagePointToView(r.x + r.w, r.y + r.h, pw, ph, rotation)
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(ax - bx), h: Math.abs(ay - by) }
}

/** VIEW rect → axis-aligned PAGE rect (exact inverse of pageRectToView). */
export function viewRectToPage(r: Rect, pw: number, ph: number, rotation: ViewRotation): Rect {
  const [ax, ay] = viewPointToPage(r.x, r.y, pw, ph, rotation)
  const [bx, by] = viewPointToPage(r.x + r.w, r.y + r.h, pw, ph, rotation)
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(ax - bx), h: Math.abs(ay - by) }
}

/** A VIEW-space delta (e.g. a drag vector) → PAGE-space delta. Translation
 *  cancels, so only the rotation's linear part remains. */
export function viewDeltaToPage(
  dx: number,
  dy: number,
  rotation: ViewRotation
): { dx: number; dy: number } {
  switch (rotation) {
    case 90:
      return { dx: dy, dy: -dx }
    case 180:
      return { dx: -dx, dy: -dy }
    case 270:
      return { dx: -dy, dy: dx }
    default:
      return { dx, dy }
  }
}

/** An SVG transform that maps PAGE coordinates into a VIEW-space viewBox, so a
 *  group of page-space geometry (ink strokes, shapes) paints rotated without
 *  transforming every point. Pairs with a viewBox of `0 0 viewW viewH`. */
export function svgRotationTransform(pw: number, ph: number, rotation: ViewRotation): string {
  // matrix(a b c d e f): (x,y) → (a·x + c·y + e, b·x + d·y + f), matching
  // pagePointToView above.
  switch (rotation) {
    case 90:
      return `matrix(0 1 -1 0 ${ph} 0)`
    case 180:
      return `matrix(-1 0 0 -1 ${pw} ${ph})`
    case 270:
      return `matrix(0 -1 1 0 0 ${pw})`
    default:
      return ''
  }
}

// ---------- Layout (rows for single-page and two-page spread) ----------

// The page-column metrics. They live here, next to buildRows which consumes
// them, because BOTH columns of a split view must use the same numbers: two
// columns of equal width have to land on the same fit-width zoom or the split
// looks lopsided even though the halves are identical. PagesPane used to keep
// its own copies, and RENDER_MARGIN had already diverged (700 vs 800).

export const PAGE_GAP = 16
/** Horizontal gap between the two pages of a spread. Narrower than PAGE_GAP
 *  on purpose (2026-10-10, was 24): wider than the rows' gap, the pages of a
 *  pair read as two columns of a grid rather than as an open book. At 8 the
 *  pair holds together and the two page shadows meet in the gutter like a
 *  binding; any closer and they start to merge into one sheet. */
export const SPREAD_GAP = 8
/** The margin a fitted page leaves against its column. These are NOT decoration:
 *  fit-width divides by `clientWidth - SIDE_PAD` and buildRows adds the same
 *  SIDE_PAD to the content column, so the two must stay equal or a fitted page
 *  gets a horizontal scrollbar. Kept deliberately small — "fit width" should
 *  mean the page reaches the edges of its column (and, in split view, that the
 *  two pages are separated by the divider and nothing else), not that it stops
 *  a finger's width short. */
export const PAD_TOP = 10
export const PAD_BOTTOM = 10
export const SIDE_PAD = 8
/** Pages within this many px of the viewport get rendered */
export const RENDER_MARGIN = 800
/** Margin view (comments beside the page): card column + its gap from the page
 *  edge, in CSS px — fixed, never zoomed, so the comments stay readable at any
 *  scale. Reserved from the usable width in every layout/fit computation, the
 *  same way SIDE_PAD is, so page + cards centre together and fit-width still
 *  fits with the column open. */
export const MARGIN_NOTES_CARD_W = 200
export const MARGIN_NOTES_GAP = 14
export const MARGIN_NOTES_W = MARGIN_NOTES_CARD_W + MARGIN_NOTES_GAP + 8
/** ms of wheel silence before a pinch/ctrl-wheel gesture commits a re-render */
export const GESTURE_SETTLE = 160

/** How far a pinch/ctrl-wheel ZOOM-IN runs on the CSS preview before it
 *  re-renders mid-gesture. The preview is the bitmap stretched, so it softens
 *  as it grows; a mid-gesture commit fixes that, but it rasterises every
 *  mounted page at once on the main thread — where the pinch's own wheel
 *  events wait their turn — and on a 2× screen that raster is four times the
 *  pixels of a 1× one: the pinch stutters. There a preview may grow to 2×,
 *  which still leaves one device pixel per CSS pixel (as sharp as a standard
 *  screen), and the crisp render waits for the fingers to stop. Below 2× the
 *  1.3 step stands. Zoom-OUT keeps 1/1.3 everywhere: shrinking uncovers pages
 *  that are not mounted yet, and its commit reuses the bitmaps it has. */
export function midGestureZoomIn(dpr: number): number {
  return dpr >= 2 ? 2 : 1.3
}

export interface PageBox {
  /** 0-based page index */
  index: number
  /** view-space top-left in px (scale already applied) */
  top: number
  left: number
  /** view-space size in px (scale already applied) */
  width: number
  height: number
}

export interface LayoutRow {
  /** The row's band: its pages are centred inside it. In the continuous view
   *  the band is the row itself; in the paged view it is the row's SLOT — at
   *  least a viewport tall — so everything that walks rows by `top` (the
   *  current page, the page handle) reads a slot as the row. */
  top: number
  height: number
  pages: PageBox[]
}

export interface RowLayout {
  rows: LayoutRow[]
  /** per-page arrays, indexed by 0-based page index, in px */
  tops: number[]
  lefts: number[]
  widths: number[]
  heights: number[]
  total: number
  contentWidth: number
}

/** Shift a finished layout horizontally (margin view on the LEFT reserves its
 *  gutter before the pages). Both the per-page lefts and the row boxes move —
 *  they describe the same geometry and must not disagree. */
export function shiftLayoutX(lay: RowLayout, dx: number, dpr?: number): RowLayout {
  dx = snapToDevicePixels(dx, dpr) // a gutter of 322 CSS px is 402.5 device px at 1.25×
  if (dx === 0) return lay
  return {
    ...lay,
    lefts: lay.lefts.map((l) => l + dx),
    rows: lay.rows.map((row) => ({
      ...row,
      pages: row.pages.map((p) => ({ ...p, left: p.left + dx }))
    }))
  }
}

// ---------- The column's sideways reach (issue #225) ----------
// The content column is as wide as the document's WIDEST row, and every row
// is centred in it. For a document whose pages are all one width that is the
// whole story: the column is wider than the window exactly when the page is.
// With one landscape table among portrait pages it is not — the wide page made
// the column wide for every page, so a page that fitted the window with room
// to spare sat off-centre and could be scrolled out of view sideways.
//
// The reach therefore follows the rows IN VIEW: the column is cut to the
// widest of them (`cutColumn`), and to the window while they all fit it. It is
// the widest row in view and never merely «one of them does not fit, so the
// whole column»: that was the first form of this rule (v0.95.1), and a page
// zoomed a hair past the window got the reach of a plate 350 pages away — a
// scanned book of 393 pt pages with one of 730 pt could still be dragged clean
// off the screen. Every cut has every row on the same axis, `columnShift`
// apart, so the viewer moves scrollLeft by the difference as it swaps them and
// nothing moves on screen. A document whose rows are all as wide as its widest
// has one form only (`columnIsMixed`) and is left exactly as it was.

/** A row's own width: its pages and the gap between them. */
function rowWidth(row: LayoutRow): number {
  const first = row.pages[0]
  const last = row.pages[row.pages.length - 1]
  return first && last ? last.left + last.width - first.left : 0
}

/** A row this much over the window still fits it, and two rows this close are
 *  one width. A page fitted to the width is snapped to whole device pixels
 *  afterwards, and at a fractional ratio that can leave it a fraction of a
 *  pixel wide of the fit (631.2 px + padding in a 639 px column at 1.25×) —
 *  which is a fitted page, not one to scroll. */
const FIT_SLACK = 1

/** True when the column is wider than the window and some row is narrower than
 *  the column — the only layout whose sideways reach depends on what is in
 *  view. */
export function columnIsMixed(lay: RowLayout, containerWidth: number, sidePad: number): boolean {
  if (lay.contentWidth <= containerWidth + FIT_SLACK) return false
  return lay.rows.some((row) => rowWidth(row) + sidePad < lay.contentWidth - FIT_SLACK)
}

/** The first page of the widest row inside the band [top, top + height), or -1
 *  with no row in it. A page rather than a width: the answer is kept across a
 *  zoom, which changes every width and no page. */
export function widestInView(lay: RowLayout, top: number, height: number): number {
  const bottom = top + height
  let page = -1
  let widest = 0
  for (const row of lay.rows) {
    if (row.top >= bottom) break
    if (row.top + row.height <= top) continue
    const w = rowWidth(row)
    if (w > widest) {
      widest = w
      page = row.pages[0].index
    }
  }
  return page
}

/** How wide the column is when `page`'s row is the widest in view: what
 *  `buildRows` would have made it for that row alone. The window's width for a
 *  row that fits (or no row), the whole column's for the document's widest. */
export function columnReach(lay: RowLayout, page: number, containerWidth: number, sidePad: number): number {
  const row = lay.rows.find((r) => r.pages.some((p) => p.index === page))
  const need = row ? rowWidth(row) + sidePad : 0
  if (need <= containerWidth + FIT_SLACK) return containerWidth
  return need >= lay.contentWidth - FIT_SLACK ? lay.contentWidth : need
}

/** How far every row moves between the whole column and one cut to `reach`. On
 *  a whole device pixel, so the scrollLeft that answers it is one too. */
export function columnShift(lay: RowLayout, reach: number, dpr?: number): number {
  return Math.max(0, snapToDevicePixels((lay.contentWidth - reach) / 2, dpr))
}

/** The layout with its column cut to `reach`: every row where it was on the
 *  axis, the rows wider than that hanging over both edges (the viewer clips
 *  them — none of them is in view while this form is used). */
export function cutColumn(lay: RowLayout, reach: number, dpr?: number): RowLayout {
  if (lay.contentWidth <= reach) return lay
  return { ...shiftLayoutX(lay, -columnShift(lay, reach, dpr), dpr), contentWidth: reach }
}

export interface LayoutOpts {
  containerWidth: number
  pageGap: number
  padTop: number
  padBottom: number
  sidePad: number
  spreadGap: number
  /** «Bla side for side» (issue #29): the viewport height. When set, every
   *  row gets a slot of its own at least this tall, its pages centred in it
   *  with padTop/padBottom as the least margin, the slots touching — so the
   *  neighbouring rows always sit a viewport away and never show. A row taller
   *  than the viewport (zoomed in) gets a slot of its own height plus the
   *  margins, to be scrolled within. pageGap does not apply. */
  pagedHeight?: number
  /** The display's device pixel ratio. When set, every page box edge — left,
   *  top, width, height, and the rows' slots — lands on a whole device pixel
   *  (issue #53: text read as «fuzzy» at most zoom levels, and ±1 % cured
   *  it). A page centred at (contentWidth − rowWidth) / 2 sits on a half
   *  pixel every other width, and a page 595.28 CSS px wide on a 1.5× screen
   *  is 892.9 device pixels: the canvas bitmap, an integer, was stretched
   *  over it and Chromium resampled every glyph. Snapped, the bitmap PdfPage
   *  sizes from the box maps 1:1 onto the screen. Omitted: the unsnapped
   *  arithmetic, which the tests pin. */
  devicePixelRatio?: number
}

/** `v` moved to the nearest whole device pixel, as a CSS length. */
export function snapToDevicePixels(v: number, dpr: number | undefined): number {
  if (!dpr || !(dpr > 0)) return v
  return Math.round(v * dpr) / dpr
}

/** Left-page index of the spread row containing page index i. Cover mode
 *  (Edge's "show cover page separately") shows page 1 alone, so the pairs
 *  start at index 1 — facing pages align the way they do in a bound book. */
export function spreadRowStart(i: number, cover: boolean): number {
  if (!cover) return i - (i % 2)
  return i === 0 ? 0 : i - ((i + 1) % 2)
}

/** The page indices of the spread row containing page index i (1 or 2 entries,
 *  never past n). The one grouping rule, shared by layout and the fit modes —
 *  a fit computed against a different pairing than the layout draws would be
 *  wrong by exactly one page width. */
export function spreadRow(i: number, n: number, cover: boolean): number[] {
  const s = spreadRowStart(i, cover)
  return s + 1 < n && !(cover && s === 0) ? [s, s + 1] : [s]
}

/** Page index a book-style page turn lands on: the first page of the row
 *  before/after the row that holds index i — so in spread mode a turn moves a
 *  whole spread and the left/right pairing never changes, exactly like leaves
 *  in a bound book. null at either end of the document (a turn never wraps). */
export function flipTarget(
  i: number,
  dir: -1 | 1,
  n: number,
  spread: boolean,
  cover: boolean
): number | null {
  if (n === 0) return null
  const row = spread ? spreadRow(i, n, cover) : [i]
  const step = dir > 0 ? row[row.length - 1] + 1 : row[0] - 1
  if (step < 0 || step >= n) return null
  return spread ? spreadRowStart(step, cover) : step
}

/**
 * Vertical stack of rows. In single mode each row is one page; in spread mode
 * pages pair up strictly (1-2, 3-4, …), or — with `cover` — page 1 stands
 * alone and the pairs run 2-3, 4-5, …. Each page's view size accounts for the
 * rotation; a row is as tall as its tallest page and its pages are centred
 * within it, and every row is centred horizontally in the content column
 * (a lone page — cover or trailing odd page — centres like any other row).
 * With `opts.pagedHeight` each row sits in a viewport-tall slot instead (see
 * LayoutOpts) — the paged view.
 */
export function buildRows(
  sizes: Size[],
  scale: number,
  rotation: ViewRotation,
  spread: boolean,
  opts: LayoutOpts,
  cover = false
): RowLayout {
  const { containerWidth, pageGap, padTop, padBottom, sidePad, spreadGap } = opts
  const paged = opts.pagedHeight !== undefined && opts.pagedHeight > 0 ? opts.pagedHeight : 0
  const snap = (v: number): number => snapToDevicePixels(v, opts.devicePixelRatio)
  const n = sizes.length
  const widths: number[] = new Array(n)
  const heights: number[] = new Array(n)
  for (let i = 0; i < n; i++) {
    const v = viewSize(sizes[i].w, sizes[i].h, rotation)
    widths[i] = snap(v.w * scale)
    heights[i] = snap(v.h * scale)
  }

  // Group page indices into rows
  const groups: number[][] = []
  if (spread) {
    for (let i = 0; i < n; ) {
      const g = spreadRow(i, n, cover)
      groups.push(g)
      i += g.length
    }
  } else {
    for (let i = 0; i < n; i++) groups.push([i])
  }

  // Widest row drives the content column (so rows stay centred, not shoved)
  let maxRowWidth = 0
  for (const g of groups) {
    let rw = 0
    for (const i of g) rw += widths[i]
    if (g.length > 1) rw += spreadGap
    maxRowWidth = Math.max(maxRowWidth, rw)
  }
  const contentWidth = Math.max(containerWidth, maxRowWidth + sidePad)

  const tops: number[] = new Array(n)
  const lefts: number[] = new Array(n)
  const rows: LayoutRow[] = []
  // Every y below is snapped as it is reached: the gaps and margins are whole
  // CSS pixels, which is not the same as whole device pixels (10 px is 12.5
  // of them at 1.25×), so the sum must be snapped, not the terms
  let y = snap(paged ? 0 : padTop)
  for (const g of groups) {
    let rowWidth = 0
    for (const i of g) rowWidth += widths[i]
    if (g.length > 1) rowWidth += spreadGap
    const rowHeight = Math.max(...g.map((i) => heights[i]))
    // The band the row is centred in: the row itself, or its slot. A row that
    // fits the viewport to within a pixel — a fit-page zoom, after rounding —
    // takes exactly the viewport, so a fitted page never leaves a sliver to
    // scroll through.
    const need = rowHeight + padTop + padBottom
    const band = snap(paged ? (need <= paged + 1 ? paged : need) : rowHeight)
    let x = snap((contentWidth - rowWidth) / 2)
    const boxes: PageBox[] = []
    for (const i of g) {
      const top = snap(y + (band - heights[i]) / 2)
      tops[i] = top
      lefts[i] = x
      boxes.push({ index: i, top, left: x, width: widths[i], height: heights[i] })
      x = snap(x + widths[i] + spreadGap)
    }
    rows.push({ top: y, height: band, pages: boxes })
    y = snap(y + (paged ? band : rowHeight + pageGap))
  }

  const total = paged ? y : snap(y - pageGap + padBottom)
  return { rows, tops, lefts, widths, heights, total, contentWidth }
}
