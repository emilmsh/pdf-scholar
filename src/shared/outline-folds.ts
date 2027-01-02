// The table of contents in the side panel: which entry the place being read
// belongs to (it is marked), and which branches are open. Only the reader opens
// and folds: one branch at its chevron, or all of them at once. Reading on never
// moves a row, and never scrolls the list (Emil, 2027-01-01: «Jeg vil ikke ha
// dynamikk i innholdsfortegnelsen», a small mark at the current chapter is fine).
//
// An entry is known by its place in the tree («2.0.1» = third, first, second),
// which survives the outline being read again after every write to the file.
// Pure, so the test can lay out outlines of its own.

export interface OutlineSpot {
  id: string
  /** Where its heading stands down the column, in the scroll's own pixels */
  top: number
}

interface Branching {
  items: readonly Branching[]
}

export function outlineId(parent: string, index: number): string {
  return parent ? `${parent}.${index}` : `${index}`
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

/** Every entry with something under it, at every level */
export function outlineBranches(nodes: readonly Branching[], parent = ''): string[] {
  return nodes.flatMap((node, i) => {
    if (node.items.length === 0) return []
    const id = outlineId(parent, i)
    return [id, ...outlineBranches(node.items, id)]
  })
}

/** Something is open on screen: a branch open inside a folded chapter is not */
export function anyUnfolded(nodes: readonly Branching[], unfolded: ReadonlySet<string>): boolean {
  return nodes.some((node, i) => node.items.length > 0 && unfolded.has(outlineId('', i)))
}

/** The one button: with anything open it folds everything, else it opens
 *  everything, down to the last level */
export function toggleAll(nodes: readonly Branching[], unfolded: ReadonlySet<string>): ReadonlySet<string> {
  return new Set(anyUnfolded(nodes, unfolded) ? [] : outlineBranches(nodes))
}

export function withFold(unfolded: ReadonlySet<string>, id: string, open: boolean): ReadonlySet<string> {
  if (unfolded.has(id) === open) return unfolded
  const next = new Set(unfolded)
  if (open) next.add(id)
  else next.delete(id)
  return next
}
