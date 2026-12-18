// Locked scrolling between the two split columns (issue #221: an original
// paper beside its translation, two revisions of a manuscript).
//
// A column's place is read as a DOCUMENT POSITION: the 0-based index of the
// page at the viewport's top edge plus how far the edge has come towards the
// next row — a continuous number, so a follower moves smoothly instead of
// stalling on each page and jumping at the next. The two columns may differ in
// zoom, page size, page count, rotation and spread; a position means the same
// place in both. The lock keeps the DIFFERENCE between the two positions it
// found when it was turned on, so turning it on never moves anything and a
// translation with an extra cover page stays aligned.
//
// Pure arithmetic over the layout's rows (`RowLayout.rows`): in the paged view
// a row's band is its slot, so whole slots come out as whole numbers.

export interface SyncRow {
  /** The row's band top in px (its slot in the paged view) */
  top: number
  pages: { index: number }[]
}

/** Where row i's band starts and ends. The first band starts at 0, so the very
 *  top of one column maps to the very top of the other (the padding above the
 *  first page is no place of its own); the last ends at the layout's total. */
function band(rows: SyncRow[], i: number, total: number): [number, number] {
  const start = i === 0 ? 0 : rows[i].top
  const end = i + 1 < rows.length ? rows[i + 1].top : Math.max(total, rows[i].top)
  return [start, Math.max(start, end)]
}

/** The row whose band holds `y` (binary search; rows are in band order) */
function rowAt(rows: SyncRow[], y: number): number {
  let lo = 0
  let hi = rows.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (rows[mid].top <= y) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** scrollTop → document position (0 … page count). Null for an empty layout. */
export function docPosition(rows: SyncRow[], total: number, scrollTop: number): number | null {
  if (rows.length === 0 || rows[0].pages.length === 0) return null
  const y = Math.max(0, scrollTop)
  const i = rowAt(rows, y)
  const [start, end] = band(rows, i, total)
  const f = end > start ? Math.min(1, Math.max(0, (y - start) / (end - start))) : 0
  return rows[i].pages[0].index + f * rows[i].pages.length
}

/** Document position → scrollTop, the inverse of docPosition. `whole` lands on
 *  the start of the row holding the nearest whole page — the paged view, where
 *  a column must never stop between two slots. The browser clamps what is past
 *  the end. */
export function scrollTopFor(rows: SyncRow[], total: number, pos: number, whole = false): number | null {
  if (rows.length === 0 || rows[0].pages.length === 0) return null
  const last = rows[rows.length - 1]
  const count = last.pages[0].index + last.pages.length
  let p = Math.min(count, Math.max(0, pos))
  if (whole) p = Math.min(count - 1, Math.round(p))
  // The row whose pages hold p: the last row starting at or before it
  let lo = 0
  let hi = rows.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (rows[mid].pages[0].index <= p) lo = mid
    else hi = mid - 1
  }
  const row = rows[lo]
  const [start, end] = band(rows, lo, total)
  if (whole) return start
  const f = Math.min(1, Math.max(0, (p - row.pages[0].index) / row.pages.length))
  return start + f * (end - start)
}
