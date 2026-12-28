// The command palette's matching and its memory of what was last run — the
// rules alone, so they can be tested without a window (test:palette).
//
// VS Code's palette is the model (Emil, 2026-12-28): what was run last stands
// on top, words may come in any order, the first letters of a name's words
// find it («vkm» → «Vis kommentarer i margen»), and the letters that matched
// are marked. Two things are ours: a command is also found by its English name
// and by other words for the same thing («utskrift», «dark mode»), and those
// hits always stand under the ones the name itself gives.
import { foldForSearch } from './text-fold'

export interface PaletteText {
  id: string
  /** The name the row shows */
  label: string
  /** The kind of thing it is, shown beside it («Visning») */
  group: string
  /** Never shown: the English name, synonyms */
  aliases?: string
}

export interface PaletteHit<T extends PaletteText> {
  item: T
  /** The parts of `label` that matched, [from, to) */
  marks: [number, number][]
}

/** How many run commands are remembered, and shown above the rest */
export const PALETTE_RECENT_MAX = 6

const isWordChar = (ch: string | undefined): boolean => ch !== undefined && /[\p{L}\p{N}]/u.test(ch)

/** Where `word` starts a word in `text`, or -1 */
function wordStart(text: string, word: string): number {
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    if (!isWordChar(text[at - 1])) return at
  }
  return -1
}

/** The letters of `query` as the beginnings of the words of `text`, in order;
 *  words between may be skipped. Null when they are not. */
function initials(text: string, query: string): number[] | null {
  const starts: number[] = []
  for (let i = 0; i < text.length; i++) if (isWordChar(text[i]) && !isWordChar(text[i - 1])) starts.push(i)
  const walk = (word: number, from: number): number[] | null => {
    if (from === query.length) return []
    for (let w = word; w < starts.length; w++) {
      if (text[starts[w]] !== query[from]) continue
      const rest = walk(w + 1, from + 1)
      if (rest) return [starts[w], ...rest]
    }
    return null
  }
  return walk(0, 0)
}

function matchOne(item: PaletteText, words: string[], whole: string): { tier: number; marks: [number, number][] } | null {
  const label = foldForSearch(item.label)
  // Folding can change a name's length; its places are then not the label's
  const same = label.length === item.label.length
  const mark = (list: [number, number][]): [number, number][] =>
    same ? list.sort((a, b) => a[0] - b[0]) : []
  if (label.startsWith(whole)) return { tier: 0, marks: mark([[0, whole.length]]) }
  const starts = words.map((w) => wordStart(label, w))
  if (starts.every((at) => at >= 0)) return { tier: 1, marks: mark(starts.map((at, i) => [at, at + words[i].length])) }
  const places = words.map((w) => label.indexOf(w))
  if (places.every((at) => at >= 0)) return { tier: 2, marks: mark(places.map((at, i) => [at, at + words[i].length])) }
  if (words.length === 1 && whole.length > 1) {
    const at = initials(label, whole)
    if (at) return { tier: 3, marks: mark(at.map((i) => [i, i + 1])) }
  }
  // Only word beginnings outside the name: a hit the reader cannot see the
  // reason for must at least be a whole beginning of something
  const rest = `${label} ${foldForSearch(item.group)} ${foldForSearch(item.aliases ?? '')}`
  if (words.every((w) => wordStart(rest, w) >= 0)) {
    return { tier: 4, marks: mark(starts.flatMap((at, i): [number, number][] => (at >= 0 ? [[at, at + words[i].length]] : []))) }
  }
  return null
}

/** The rows for a query, best first. An empty query gives everything, the ones
 *  last run on top in the order they were run; among equally good hits those
 *  come first too, and the rest keep the order they were given in. */
export function searchPalette<T extends PaletteText>(items: readonly T[], query: string, recent: readonly string[]): PaletteHit<T>[] {
  const recency = (id: string): number => {
    const at = recent.indexOf(id)
    return at === -1 ? recent.length : at
  }
  const whole = foldForSearch(query).trim().replace(/\s+/g, ' ')
  const words = whole.split(' ').filter((w) => w !== '')
  const hits = items.flatMap((item, order) => {
    const hit = words.length === 0 ? { tier: 0, marks: [] } : matchOne(item, words, whole)
    return hit ? [{ item, order, ...hit }] : []
  })
  hits.sort((a, b) => a.tier - b.tier || recency(a.item.id) - recency(b.item.id) || a.order - b.order)
  return hits.map(({ item, marks }) => ({ item, marks }))
}

/** The list after running `id` */
export function rememberRun(recent: readonly string[], id: string): string[] {
  return [id, ...recent.filter((x) => x !== id)].slice(0, PALETTE_RECENT_MAX)
}

/** What was stored, as untrusted input: an id no row has is simply never shown */
export function recentRuns(stored: unknown): string[] {
  if (!Array.isArray(stored)) return []
  const ids = stored.filter((x): x is string => typeof x === 'string' && x !== '' && x.length <= 80)
  return [...new Set(ids)].slice(0, PALETTE_RECENT_MAX)
}
