// «Innhold» follows the reader: which entry of the table of contents the page
// on screen belongs to, and which branches are unfolded for it. The branch
// being read opens and the one left behind folds again, so a long outline shows
// the chapter at hand and the headings around it, never everything at once.
//
// A reader's own fold wins over it: a branch opened by hand elsewhere stays
// open until the reading has been through it, and the branch being read stays
// shut if it was shut by hand, until the reading leaves it.
//
// An entry is known by its place in the tree («2.0.1» = third, first, second),
// which survives the outline being read again after every write to the file.
// Pure, so the test can lay out outlines of its own.

export interface OutlineSpot {
  id: string
  /** Where its heading stands down the column, in the scroll's own pixels */
  top: number
}

export interface OutlineFolds {
  /** Open because of where the reading is */
  auto: ReadonlySet<string>
  /** Opened (true) or shut (false) by hand, against what `auto` says */
  byHand: ReadonlyMap<string, boolean>
}

export const NO_FOLDS: OutlineFolds = { auto: new Set(), byHand: new Map() }

/** The entry and everything above it: «2.0.1» → «2», «2.0», «2.0.1» */
export function outlineTrail(id: string | null): string[] {
  if (id === null) return []
  const parts = id.split('.')
  return parts.map((_, i) => parts.slice(0, i + 1).join('.'))
}

/** The entry whose heading is the last one at or above `line`. Entries come in
 *  the outline's order; of several at one place the last is the innermost (a
 *  chapter and its first section often share a point). An outline need not be in
 *  page order, so all are looked at. Null above the first heading. */
export function sectionAt(spots: readonly OutlineSpot[], line: number): string | null {
  let best: OutlineSpot | null = null
  for (const s of spots) if (s.top <= line && (!best || s.top >= best.top)) best = s
  return best?.id ?? null
}

export function isUnfolded(folds: OutlineFolds, id: string): boolean {
  return folds.byHand.get(id) ?? folds.auto.has(id)
}

/** The reading is now in `current`. `keepOpen` = open what it needs and fold
 *  nothing yet: rows must not move under a pointer that is among them. */
export function followReading(folds: OutlineFolds, current: string | null, keepOpen: boolean): OutlineFolds {
  const auto = new Set([...(keepOpen ? folds.auto : []), ...outlineTrail(current)])
  // Opened by hand and now reached: it follows the reading from here on.
  // Shut by hand and now left: likewise.
  const byHand = new Map([...folds.byHand].filter(([id, open]) => open !== auto.has(id)))
  if (byHand.size === folds.byHand.size && auto.size === folds.auto.size && [...auto].every((id) => folds.auto.has(id)))
    return folds
  return { auto, byHand }
}

/** The reader folds or unfolds a branch */
export function foldByHand(folds: OutlineFolds, id: string, open: boolean): OutlineFolds {
  if (isUnfolded(folds, id) === open) return folds
  const byHand = new Map(folds.byHand)
  if (folds.auto.has(id) === open) byHand.delete(id)
  else byHand.set(id, open)
  return { auto: folds.auto, byHand }
}
