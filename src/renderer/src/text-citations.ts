// Citations read from the TEXT of a PDF that links none of them (issue #215).
//
// Most papers printed before hyperref, and many since, say «Smith (2010)» or
// «[3, 5–9]» with nothing behind it. The reference list is in the document all
// the same, so the link can be made here: the list is read entry by entry, the
// page's text is read for citations, and a citation that names EXACTLY ONE
// entry gets the anchor the file should have had — the same card on hover, the
// same click, the same Ctrl+click.
//
// Nothing tells the reader such a link was inferred, so a wrong one is worse
// than none. Every rule here refuses when the text is not plain: two entries
// that fit, a year without its letter, a second author the entry does not
// have, a bracket with one number the list lacks. The file's own links always
// win (PdfPage), and a document that names its citations is left alone.
//
// Pure rules first, then the reading of a document (referenceLists). Measured
// against papers that DO link their citations:
// docs/agent-notes/siteringer-uten-lenker.md

import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  citationBracket,
  destEntries,
  entrySegments,
  isBackMatter,
  lineLabel,
  linkKind,
  pageColumns,
  textLines,
  uprightItems
} from './link-preview'
import type { CardEntry, TextLine, UriLink } from './link-preview'
import { dedupeTextContent } from './search'

// ---------- A page's text as one string, addressed back to its glyph runs ----------

/** A page's running text with line breaks healed and accents folded, and for
 *  every character of it where it came from */
export interface PageStream {
  text: string
  /** Per character: the text item (counted over the items whose `str` is not
   *  empty — the text layer's spans, one to one) and the offset in it; −1 for
   *  a blank put in between two items */
  item: number[]
  offset: number[]
}

/** Accents a PDF may set as glyphs of their own: acute, grave, diaeresis,
 *  tilde, circumflex, cedilla, ring, caron, dot */
const ACCENT = '\\u00B4\\u0060\\u00A8\\u02DC\\u02C6\\u00B8\\u02DA\\u02C7\\u02D9'
const ACCENT_RE = new RegExp(`[${ACCENT}]`)

/** A character as names are compared: ligatures apart, accents off (a PDF
 *  writes «é» as one glyph, as two, or as the accent and the letter), curly
 *  apostrophes straight. Case is kept — the rules below read it. */
function foldChar(c: string): string {
  if (c === '’' || c === '‘' || c === 'ʼ') return "'"
  if (ACCENT_RE.test(c)) return ''
  return c.normalize('NFKD').replace(/\p{M}/gu, '')
}

/** A string folded the same way, the blank after a free-standing accent gone */
export function foldName(s: string): string {
  const closed = s.replace(new RegExp(`([${ACCENT}])\\s(?=\\p{L})`, 'gu'), '$1')
  return [...closed].map(foldChar).join('').replace(/\s+/g, ' ').trim()
}

interface Item {
  str: string
  transform: number[]
  width: number
}

/** Quarter turns text is drawn at: 0 upright, 1 up the page, 2 upside down,
 *  3 down it; -1 for anything between */
function quarter([a = 0, b = 0, c = 0, d = 0]: readonly number[]): number {
  const none = (v: number, of: number): boolean => Math.abs(v) < 1e-3 * Math.abs(of)
  if (a && none(b, a) && none(c, a)) return a > 0 ? 0 : 2
  if (b && none(a, b) && none(d, b)) return b > 0 ? 1 : 3
  return -1
}

/** The way a page's text runs: upright, unless most of it is drawn turned —
 *  a landscape table. What runs another way than the page (a margin stamp, the
 *  words along a figure's axis) is not read. */
function pageWay(items: readonly unknown[]): number {
  const n = [0, 0, 0, 0]
  for (const raw of items) {
    const it = raw as Partial<Item>
    const q = typeof it.str === 'string' && Array.isArray(it.transform) ? quarter(it.transform) : -1
    if (q >= 0) n[q]! += it.str!.trim().length
  }
  const most = n.indexOf(Math.max(...n))
  return n[most]! * 2 > n[0]! + n[1]! + n[2]! + n[3]! ? most : 0
}

/** `skip` leaves an item out of the text (the reference list itself) */
export function pageStream(items: readonly unknown[], skip?: (it: { transform: number[] }) => boolean): PageStream {
  const item: number[] = []
  const offset: number[] = []
  let text = ''
  const put = (c: string, i: number, o: number): void => {
    // UTF-16 units: the arrays are addressed by the string's own offsets
    for (let k = 0; k < c.length; k++) {
      item.push(i)
      offset.push(o)
    }
    text += c
  }
  const blank = (): void => {
    if (text && !text.endsWith(' ')) put(' ', -1, 0)
  }
  const way = pageWay(items)
  let n = -1
  let prev: { x1: number; y: number; size: number } | null = null
  for (const raw of items) {
    const it = raw as Partial<Item>
    if (typeof it.str !== 'string' || it.str === '') continue
    n++
    if (!Array.isArray(it.transform)) continue
    const [, , c = 0, d = 0, e = 0, f = 0] = it.transform
    if (quarter(it.transform) !== way || skip?.(it as Item)) {
      blank()
      prev = null
      continue
    }
    // Along the line and up from it, whichever way the text runs
    const [x, y] = [[e, f], [f, -e], [-e, -f], [-f, e]][way]! as [number, number]
    const size = Math.hypot(c, d) || 10
    const str = it.str
    if (str.trim()) {
      const sameLine =
        prev !== null && Math.abs(y - prev.y) < Math.max(size, prev.size) * 0.5 && x > prev.x1 - size && x - prev.x1 < size * 2.5
      if (prev && !sameLine) {
        // A word broken over two lines is whole again; a double name broken
        // at its hyphen («Ben-», «David») keeps it and gets no blank
        const first = str.trimStart()[0]!
        if (/\p{L}- ?$/u.test(text) && /\p{L}/u.test(first)) {
          text = text.replace(/\p{Ll}/u.test(first) ? /- ?$/ : / $/, '')
          item.length = offset.length = text.length
        } else blank()
      } else if (prev && x - prev.x1 > size * 0.15) blank()
    }
    for (let i = 0; i < str.length; i++) {
      const ch = str[i]!
      if (!/\s/.test(ch)) put(foldChar(ch), n, i)
      else if (text && !text.endsWith(' ') && !(i > 0 && ACCENT_RE.test(str[i - 1]!))) put(' ', n, i)
    }
    if (str.trim()) prev = { x1: x + (it.width ?? 0), y, size }
  }
  return { text, item, offset }
}

// ---------- The reference list ----------

/** Who wrote an entry and when, as far as a citation can name it */
export interface Work {
  /** The first author as a citation may write it, folded and lower-cased:
   *  «de chaisemartin» and «chaisemartin» */
  first: string[]
  /** The authors' part of the entry, folded and lower-cased */
  authors: string
  /** One author, two, or more (3); null when the entry does not say plainly */
  count: 1 | 2 | 3 | null
  /** The years it may be cited by, letters included: one, unless the entry
   *  prints several after its title */
  years: string[]
}

export interface ListEntry {
  /** Its identity in the document (card rows, the abstract cache, «Gå til») */
  id: string
  /** Its label in a numbered list */
  n: number | null
  pageIndex: number
  x: number
  y: number
  /** Its lines — over a column or page break too, so a line carries its page */
  lines: { line: TextLine; pageIndex: number }[]
  work: Work | null
}

export interface ReferenceList {
  /** Its entries carry labels */
  numbered: boolean
  /** …and the text cites by them («[12]»). A numbered list cited by author
   *  and year all the same is common (Elsevier's journals did). */
  byLabel: boolean
  entries: ListEntry[]
  /** From its heading … */
  from: { pageIndex: number; y: number; col: number }
  /** … to the page its last entry ends on */
  lastPage: number
}

export interface ListPage {
  lines: TextLine[]
  width: number
}

const HEADING =
  /^(?:(?:\d+|[IVX]+|[A-Z])\.?\s+)?(?:references?(?: and notes| cited)?|bibliography|works cited|literature(?: cited)?|cited literature|referanser|referanseliste|litteratur(?:liste)?|kilder|kildeliste|literaturverzeichnis|bibliographie|referencias|bibliograf[ií]a)\s*[:.]?$/i

const YEAR = '(?:1[6-9]|20)\\d\\d'
const DASHES = '\\u2013\\u2014-'
/** A year standing for itself, with its letter: not an end of «1950–2000»,
 *  not part of a number, a DOI or a path */
const yearRe = (): RegExp => new RegExp(`(?<![\\d./${DASHES}])(${YEAR})([a-z])?(?![\\p{L}\\d]|[:${DASHES}]\\d)`, 'gu')
const AND = '(?:and|AND|&|og|und|y|et|with)'
const PARTICLE = '(?:de|der|den|van|von|la|le|di|da|del|dos|ter|ten|el|al)'

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** An entry's lines as one string, a hyphenated word whole again */
/** The line a heading is (capitalised: «literature.» alone on a line ends a
 *  paragraph), its letters set apart («R E F E R E N C E S») or not */
const isHeading = (text: string): boolean =>
  text.length < 50 && !/^\p{Ll}/u.test(text) && HEADING.test(/^(?:\S ){6,}\S$/.test(text) ? text.replace(/ /g, '') : text.replace(/^[\u25A0\u25AA\u2022\s]+/, ''))

/** A download stamp or a page number, between the entries of every page */
const isFurniture = (text: string): boolean =>
  /^\d{1,4}$|^(?:This content downloaded|All use subject to|Downloaded from|Copyright\s)|about\.jstor\.org/i.test(text)

const entryText = (lines: readonly { line: TextLine }[]): string =>
  lines
    .map((l) => l.line.text)
    .join('\n')
    .replace(/(\p{L})[-‐]\n(?=\p{Ll})/gu, '$1')
    .replace(/\n/g, ' ')

/** A dash, underscores, or the punctuation a DRAWN rule leaves behind: the
 *  same author as the entry above (a scan reads the dash as a hyphen) */
const SAME_AUTHOR =
  /^\s*(?:(?:[\u2014\u2013\u2015]+|[-_\u2010]{2,}|-\s*(?=[,.]\s|and\s))[\s\u2014\u2013\u2015_-]*[,.:;]?\s*|(?=[,.:;]\s))/

/** Reads an entry's authors and year. `above` is the entry before it, whose
 *  author a same-author rule stands for. Null when there is no author or no
 *  sure year to read — such an entry is never linked to. */
export function readWork(text: string, above: Work | null = null): Work | null {
  let t = foldName(text.replace(/^\s*(?:\[\d+\]|\d+\.)\s*/, ''))
  const same = SAME_AUTHOR.exec(t)
  if (same) t = t.slice(same[0].length)
  // The rule and then the year, «——— (2010)» — or a rule that was DRAWN and
  // left no text at all (Econometrica): the same authors again
  const own = new RegExp(`^[\\s,.:;]*\\(?(${YEAR}[a-z]?)(?![\\p{L}\\d])`, 'u').exec(t)
  if (own) return above && { ...above, years: [own[1]!] }
  const quote = t.search(/["“”„«]|''|(?<=[\s,.(])'(?=\p{Lu})/u)
  const years = [...t.matchAll(yearRe())].map((m) => ({ y: m[1]! + (m[2] ?? ''), at: m.index }))
  const head = years[0]
  if (!head) return null
  let cited: string[]
  let end: number
  if ((quote < 0 || head.at < quote) && looksLikeAuthors(same ? withoutAnd(t.slice(0, head.at)) : t.slice(0, head.at))) {
    // «Smith, J. (2010)», «Smith, J., 2010.»: the year right after the authors
    cited = [head.y]
    end = head.at
  } else if (quote >= 0) {
    // «Smith, John, "Title," Journal, 1995»: one of those after the title —
    // a title can hold a year of its own
    const close = t.slice(quote + 1).search(/["”“»]|''/)
    const after = years.filter((y) => y.at > (close < 0 ? quote : quote + 1 + close))
    cited = after.map((y) => y.y)
    end = quote
  } else {
    // «Smith J. Growth since 1990. Journal 2005;12»: sure only when the
    // entry prints one year
    if (new Set(years.map((y) => y.y)).size > 1) return null
    cited = [head.y]
    const stop = /(?<=\p{L}{2}|\p{Lu})\.\s+(?=\p{Lu}[\p{L}-]*\s+\p{Ll})/u.exec(t)
    if (!stop) return null
    end = stop.index
  }
  cited = [...new Set(cited)]
  if (!cited.length) return null
  let authors = t.slice(0, end).replace(/[\s,.:;([]+$/, '')
  if (same) {
    if (!above) return null
    // The rule alone: the same authors. «——— and K. Jones»: the first of
    // them with others
    if (!/\p{L}{2}/u.test(authors)) return { ...above, years: cited }
    const rest = withoutAnd(authors)
    const more = new RegExp(`\\s${AND}\\s|,.*,|;`, 'u').test(rest)
    return { first: above.first, authors: `${above.first.join(' ')} ${rest}`.toLowerCase(), count: more ? 3 : 2, years: cited }
  }
  authors = authors.replace(/,?\s*\(?(?:eds?|red)\.?\)?$/i, '').trim()
  const first = firstAuthor(authors)
  return first.length ? { first, authors: authors.toLowerCase(), count: authorCount(authors), years: cited } : null
}

/** What follows a same-author rule, its «and» off: «——— and K. Jones» */
const withoutAnd = (s: string): string => s.replace(new RegExp(`^\\s*,?\\s*(?:${AND}\\s+)?`, 'iu'), '')

/** Does the text before a year read as names, and not as a title with a year
 *  in it: it opens on a capital or a particle, holds no run of small words and
 *  does not end on one («Growth since 1990») */
function looksLikeAuthors(s: string): boolean {
  if (s.length > 700 || !new RegExp(`^\\s*(?:\\p{Lu}|${PARTICLE}\\s|d')`, 'u').test(s)) return false
  if (/(?<!\p{L})(?!al$|eds$)\p{Ll}{2,}$/u.test(s.trimEnd())) return false
  const rest = s.replace(new RegExp(`(?<![\\p{L}])(?:${AND}|${PARTICLE}|of|the|for|eds?)(?![\\p{L}])`, 'gu'), ',')
  return !/(?<!\p{L})\p{Ll}[\p{Ll}-]+\s+\p{Ll}[\p{Ll}-]+/u.test(rest)
}

const INITIALS = '(?:\\p{Lu}\\p{Ll}?\\.[\\s-]*)'

/** The first author's surname, in the ways a citation may write it */
function firstAuthor(authors: string): string[] {
  const cut = authors.split(new RegExp(`[,;:(]|\\s${AND}\\s|\\set\\s+al(?!\\p{L})`, 'u'))[0]!.trim()
  if (!/\p{L}{2}/u.test(cut)) return []
  const out = new Set<string>()
  // «J. A. Smith»: the surname follows the initials; «Smith JA», «Smith J.»:
  // it stands before them
  const given = new RegExp(`^${INITIALS}{1,4}(?=\\p{L}{2})`, 'u').exec(cut)
  const name = given ? cut.slice(given[0].length) : cut.replace(new RegExp(`\\s+(?:\\p{Lu}{1,3}|${INITIALS}+)$`, 'u'), '')
  out.add(name)
  // «Daron Acemoglu and …»: the given name written out, no comma after it.
  // An institution reads the same («World Bank (2010)») and its last word is
  // then tried too; startsCitation is what keeps «Norges Bank» off it.
  const words = name.split(' ')
  if (!given && authors[cut.length] !== ',' && words.length > 1 && words.length <= 4) out.add(words[words.length - 1]!)
  const bare = name.replace(new RegExp(`^(?:${PARTICLE}\\s+)+`, 'i'), '')
  if (bare !== name) out.add(bare)
  return [...out].map((s) => s.toLowerCase().replace(/[.\s]+$/, '')).filter((s) => s.length > 1)
}

/** One, two, or three and more; null when the commas can be read both ways */
function authorCount(authors: string): 1 | 2 | 3 | null {
  if (/(?<!\p{L})et\s+al(?!\p{L})/u.test(authors)) return 3
  const a = authors.replace(/,?\s+(?:Jr|Sr|II|III|IV)(?!\p{L})\.?/gu, '')
  const parts = a.split(new RegExp(`,?\\s+${AND}\\s+`, 'u'))
  if (parts.length > 2) return 3
  const segs = parts[0]!.split(/[,;]/).map((s) => s.trim()).filter(Boolean)
  const extra = parts.length - 1
  const opensGiven = new RegExp(`^${INITIALS}+\\p{L}{2}|\\p{L}{2}\\s+(?:\\p{Lu}{1,3}|${INITIALS}+)$`, 'u').test(segs[0] ?? '')
  // «J. Smith, K. Jones», «Smith J, Jones K»: a name per comma
  if (opensGiven) return clampCount(segs.length + extra)
  // «Smith, John»
  if (segs.length <= 2) return clampCount(1 + extra)
  // «Smith, J., Jones, K.»: pairs, when every other piece is initials
  const initials = new RegExp(`^(?:${INITIALS}|\\p{Lu}[\\s.-]*)+$`, 'u')
  if (segs.length % 2 === 0 && segs.every((s, i) => i % 2 === 0 || initials.test(s))) return clampCount(segs.length / 2 + extra)
  // «Smith, John, Karen Jones»: a name per comma after the first two
  return clampCount(segs.length - 1 + extra)
}

const clampCount = (n: number): 1 | 2 | 3 => (n >= 3 ? 3 : n === 2 ? 2 : 1)

/** A label standing on its own («[12]», a column of them left of the text)
 *  joined with the line beside it */
function withLabels(lines: readonly TextLine[]): TextLine[] {
  const gone = new Set<TextLine>()
  const out = lines.map((l) => {
    if (!/^(?:\[\d+\]|\d+\.)$/.test(l.text)) return l
    const next = lines
      .filter((m) => m !== l && Math.abs(m.y - l.y) < l.size * 0.5 && m.x0 >= l.x1 - 1 && m.x0 - l.x1 < 60)
      .sort((p, q) => p.x0 - q.x0)[0]
    if (!next) return l
    gone.add(next)
    const at = l.text.length + 1
    return {
      ...l,
      x1: next.x1,
      size: Math.max(l.size, next.size),
      text: `${l.text} ${next.text}`,
      runs: [...(l.runs ?? []), ...(next.runs ?? []).map((r) => ({ ...r, start: r.start + at, end: r.end + at }))]
    }
  })
  return out.filter((l) => !gone.has(l))
}

const median = (xs: readonly number[]): number => [...xs].sort((p, q) => p - q)[Math.floor(xs.length / 2)]!

/** A line that begins as an entry does: a surname and a comma, initials and
 *  a surname, or a dash for the same author */
const opensAsName = (text: string): boolean =>
  new RegExp(
    `^(?:(?:${PARTICLE}\\s+){0,2}\\p{Lu}[\\p{L}'\u2019\u00B4\u00A8-]+(?:\\s\\p{Lu}[\\p{L}'\u2019-]+)?(?:,\\s*\\p{Lu}|\\s\\p{Lu}{1,3}[,.]|\\s\\()|(?:\\p{Lu}\\.[\\s-]*){1,3}\\p{Lu}\\p{L}+|[\u2014\u2013\u2015]|-{2,}|_{2,}|-[,.]\\s)`,
    'iu'
  ).test(text) && /^\P{Ll}/u.test(text.replace(new RegExp(`^(?:${PARTICLE}\\s+)+`), ''))

/** Which of a column's lines open an entry of an author–year list: those set
 *  out to the column's edge over a hanging indent, those set IN over lines
 *  that run from the edge (the AEA's older journals, RAND's) — or, in a list
 *  set flush, those after a gap. */
function opensEntry(col: readonly TextLine[]): Set<TextLine> {
  const opens = new Set<TextLine>()
  if (!col.length) return opens
  const size = median(col.map((l) => l.size))
  // The edge two lines share: one stray line in the margin is not it
  const xs = col.map((l) => l.x0).sort((p, q) => p - q)
  const left = xs.find((x, i) => i + 1 < xs.length && xs[i + 1]! - x < 1.5) ?? xs[0]!
  const inset = col.filter((l) => l.x0 > left + 4 && l.x0 < left + size * 5)
  if (inset.length >= Math.max(1, col.length * 0.15)) {
    const edge = col.filter((l) => Math.abs(l.x0 - left) < 2)
    const share = (ls: readonly TextLine[]): number => ls.filter((l) => opensAsName(l.text)).length / Math.max(1, ls.length)
    if (share(inset) > 0.5 && share(inset) > share(edge) + 0.25) {
      for (const l of inset) opens.add(l)
      return opens
    }
    const indent = median(inset.map((l) => l.x0))
    for (const l of col) {
      if (l.x0 < left - 2) continue
      if (l.x0 < left + 2) opens.add(l)
      else if (l.x0 < left + size * 6) {
        // A drawn same-author rule leaves no text: the line opens on what
        // follows the rule, set in further than the indent
        const further = l.x0 > indent + 2
        if (
          /^[\u2014\u2013\u2015]|^[-_\u2010]{2,}/.test(l.text) ||
          (further && /^(?:[,.:;]\s|\((?:1[6-9]|20)\d\d[a-z]?\)|and\s+\p{Lu})/u.test(l.text))
        )
          opens.add(l)
      }
    }
    return opens
  }
  const pitch = linePitch(col)
  col.forEach((l, i) => {
    const prev = col[i - 1]
    if (!prev) {
      if (opensAsName(l.text)) opens.add(l)
    } else if (prev.y - l.y > pitch * 1.25 || (/[.)\d]$/.test(prev.text) && opensAsName(l.text))) opens.add(l)
  })
  return opens
}

/** The distance between a column's lines inside an entry: the smaller ones,
 *  the gaps between entries left out */
function linePitch(col: readonly TextLine[]): number {
  const size = median(col.map((l) => l.size))
  const gaps = col.slice(1).map((l, i) => col[i]!.y - l.y).filter((g) => g > size * 0.8).sort((p, q) => p - q)
  return gaps[Math.floor(gaps.length * 0.2)] ?? size * 1.2
}

/** The document's reference lists. Two or more are a thesis's chapters, or a
 *  paper and its appendix; which one a page cites from is listFor. A
 *  «References» with no entries under it (a table of contents) is none. */
export function findReferenceLists(pages: readonly ListPage[]): ReferenceList[] {
  const out: ReferenceList[] = []
  pages.forEach((p, pageIndex) => {
    for (const line of p.lines) {
      if (!isHeading(line.text)) continue
      const last = out[out.length - 1]
      // «References» again: the running head of the list's own pages
      if (last && last.from.pageIndex < pageIndex && pageIndex <= last.lastPage) continue
      const list = readList(pages, { pageIndex, line }, out.length)
      if (list) out.push(list)
    }
  })
  // Does the text cite a numbered list by label, or by name all the same?
  for (const l of out) {
    if (!l.numbered) continue
    let labels = 0
    let names = 0
    pages.forEach((p, i) => {
      if (out.some((o) => o.from.pageIndex <= i && o.lastPage >= i)) return
      const text = foldName(p.lines.map((k) => k.text).join(' '))
      labels += numberedCitations(text, l).length
      names += authorYearCitations(text, l).length
    })
    l.byLabel = labels >= names
  }
  return out
}

/** Where a two-column page's right column begins; Infinity on a page of one.
 *  A page only half filled with references has too few full lines for
 *  pageColumns: there, an edge that many lines share in the right half and
 *  next to none cross is a column's. */
function middle(page: ListPage): number {
  const { cols } = pageColumns(page.lines, page.width)
  // Right after the left column: the right one is measured by its full lines,
  // which in a hanging indent are not the ones furthest out
  if (cols.length > 1) return Math.min(cols[0]!.right + 3, (cols[0]!.right + cols[1]!.left) / 2)
  const right = page.lines.filter((l) => l.x0 > page.width * 0.4 && l.x0 < page.width * 0.65 && l.text.length > 15)
  let edge = Infinity
  let most = 3
  for (const l of right) {
    const n = right.filter((m) => Math.abs(m.x0 - l.x0) < 2).length
    if (n > most || (n === most && l.x0 < edge)) {
      most = n
      edge = l.x0
    }
  }
  if (edge === Infinity) return Infinity
  // The column's edge, not its indent: lines a little further out
  edge = Math.min(...right.filter((l) => l.x0 > edge - 25).map((l) => l.x0))
  const longLeft = page.lines.filter((l) => l.x0 < edge - 20 && l.text.length > 15)
  return longLeft.length >= 4 && longLeft.filter((l) => l.x1 > edge + 5).length <= longLeft.length * 0.15 ? edge - 2 : Infinity
}

function readList(pages: readonly ListPage[], head: { pageIndex: number; line: TextLine }, listNo: number): ReferenceList | null {
  const entries: ListEntry[] = []
  let numbered: boolean | null = null
  let cur: ListEntry | null = null
  let lastPage = head.pageIndex
  let headCol = 0
  let ended = false
  for (let pi = head.pageIndex; pi < pages.length && !ended; pi++) {
    const onHead = pi === head.pageIndex
    const page = pages[pi]!
    const mid = middle(page)
    // A heading set across both columns stands over both
    const over = onHead && head.line.x0 < mid && head.line.x1 > mid
    if (onHead) headCol = !over && head.line.x0 >= mid - 2 ? 1 : 0
    const lines = withLabels(page.lines)
      .filter((l) => !isHeading(l.text) && !isFurniture(l.text))
      .map((l) => (/^[\u2022\u25AA\u25CF]\s/.test(l.text) ? { ...l, text: l.text.slice(2), runs: (l.runs ?? []).map((k) => ({ ...k, start: k.start - 2, end: k.end - 2 })) } : l))
    const before = entries.length
    for (let ci = onHead ? headCol : 0; ci < (mid === Infinity ? 1 : 2) && !ended; ci++) {
      const col = lines
        .filter((l) => (l.x0 >= mid - 2 ? 1 : 0) === ci && (!onHead || (ci > headCol && !over) || l.y < head.line.y - 1))
        .sort((p, q) => (Math.abs(p.y - q.y) < 2 ? p.x0 - q.x0 : q.y - p.y))
      // Many lines beginning far into what should be ONE column: two columns
      // the page gave no sign of (a scan sets them overlapping). Read across,
      // every entry would be two entries mixed.
      const usual = col.length ? median(col.map((l) => l.x0)) : 0
      const far = col.filter((l) => l.x0 > usual + page.width * 0.3 && l.text.length > 15).length
      if (far > 3 && far > col.length * 0.3) {
        if (onHead) return null
        // Past the list's own pages it is a table, and the list is over
        ended = true
        break
      }
      if (numbered === null && col.length) {
        numbered = col.slice(0, 6).map((l) => lineLabel(l.text)).find((n) => n !== null) === 1
      }
      const opens = numbered ? null : opensEntry(col)
      const pitch = col.length ? linePitch(col) : 0
      for (const l of col) {
        if (entries.length >= 3 && endsList(l)) {
          ended = true
          break
        }
        const n = numbered ? lineLabel(l.text) : null
        const opening = opens ? opens.has(l) : n === entries.length + 1
        if (opening) {
          cur = {
            id: `#${listNo}.${entries.length}`,
            n,
            pageIndex: pi,
            x: l.x0,
            // Above the line by less than a line (pointByCitation's point)
            y: l.y + l.size * 0.75,
            lines: [{ line: l, pageIndex: pi }],
            work: null
          }
          entries.push(cur)
        } else if (cur && cur.lines.length < 14) {
          // A gap ends the entry; a new column or page carries it on
          const prev = cur.lines[cur.lines.length - 1]!
          const below = prev.pageIndex === pi && prev.line.y > l.y - 2
          if (
            below
              ? prev.line.y - l.y < Math.max(prev.line.size * 2.1, l.size * 2.1, pitch * 1.2)
              : Math.abs(prev.line.size - l.size) < 0.8 && !/[.)]$/.test(prev.line.text)
          )
            cur.lines.push({ line: l, pageIndex: pi })
        }
      }
    }
    // Is this page still the list? Most of its entries carry a year
    const fresh = entries.slice(before)
    const dated = fresh.filter((e) => new RegExp(YEAR).test(entryText(e.lines))).length
    if (dated < Math.max(1, fresh.length * 0.4)) {
      // …its first page may hold only the heading and an entry's beginning
      if (onHead && fresh.length < 4) continue
      entries.length = before
      break
    }
    lastPage = pi
  }
  const from = { pageIndex: head.pageIndex, y: head.line.y, col: headCol }
  let above: Work | null = null
  for (const e of entries) {
    e.work = readWork(entryText(e.lines), above)
    // An entry that cannot be read breaks the chain of same-author rules
    above = e.work
  }
  if (numbered) return entries.length >= 3 ? { numbered, byLabel: true, entries, from, lastPage } : null
  const readable = entries.filter((e) => e.work).length
  if (readable < Math.max(3, entries.length * 0.4)) return null
  return { numbered: false, byLabel: false, entries, from, lastPage }
}

/** The heading of what follows the list */
const endsList = (l: TextLine): boolean =>
  l.text.length < 90 &&
  (isBackMatter(l.text) ||
    /^(?:online\s+appendi|appendi(?:x|ces)\b|(?:[A-Z]\.?\d*\s+)?appendix|(?:tables?|figures?)(?:\s+and\s+(?:tables?|figures?))?$|(?:table|figure)\s+[A-Z]?\d+\b|notes?$|about the authors?)/i.test(
      l.text
    ))

/** The list a page cites from: the first that ends at or after the page (a
 *  thesis's chapters each have their own), else the last there is (an
 *  appendix after the references) */
export function listFor(lists: readonly ReferenceList[], pageIndex: number): ReferenceList | null {
  return lists.find((l) => l.lastPage >= pageIndex) ?? lists[lists.length - 1] ?? null
}

/** Is a glyph run of this page inside a reference list — where a citation
 *  would be an entry naming itself? Undefined on a page with no list. */
export function inLists(
  lists: readonly ReferenceList[],
  pageIndex: number,
  page: ListPage
): ((it: { transform: number[] }) => boolean) | undefined {
  const here = lists.filter((l) => l.from.pageIndex <= pageIndex && l.lastPage >= pageIndex)
  if (!here.length) return undefined
  if (here.some((l) => l.from.pageIndex < pageIndex)) return () => true
  const mid = middle(page)
  return ({ transform }) =>
    here.some((l) => {
      const col = transform[4]! >= mid - 2 ? 1 : 0
      return col > l.from.col || (col === l.from.col && transform[5]! <= l.from.y + 1)
    })
}

// ---------- The citations in a page's text ----------

/** A citation with its entry: where it stands in the stream's text (end
 *  exclusive), the entry a click goes to, and every entry its card shows */
export interface TextCitation {
  start: number
  end: number
  to: ListEntry
  entries: ListEntry[]
  /** «[3, 5–9]» for a bracket of several; null for one work */
  label: string | null
}

export function textCitations(text: string, list: ReferenceList): TextCitation[] {
  return list.byLabel ? numberedCitations(text, list) : authorYearCitations(text, list)
}

function numberedCitations(text: string, list: ReferenceList): TextCitation[] {
  const byLabel = new Map(list.entries.map((e) => [e.n!, e]))
  const out: TextCitation[] = []
  for (const m of text.matchAll(/\[[\s\d,;‐-―−-]{1,80}\]/g)) {
    // «x ∈ [1, 2]», «a = [3]»: mathematics
    if (/[=∈×+*/<>~≤≥^∼≈]\s*$/.test(text.slice(Math.max(0, m.index - 3), m.index))) continue
    const parts = citationBracket(text, m.index, m.index + 1)
    if (!parts) continue
    const per = parts.map((p) => Array.from({ length: p.b - p.a + 1 }, (_, i) => byLabel.get(p.a + i)))
    // One number the list does not have: not a citation of this list
    if (per.some((es) => es.some((e) => !e))) continue
    const entries = [...new Set(per.flat() as ListEntry[])]
    const label =
      entries.length > 1 ? `[${parts.map((p) => (p.a === p.b ? `${p.a}` : `${p.a}–${p.b}`)).join(', ')}]` : null
    // One member takes its bracket along: a lone «7» is a small target
    if (parts.length === 1) out.push({ start: m.index, end: m.index + m[0].length, to: entries[0]!, entries, label })
    else parts.forEach((p, i) => out.push({ start: p.at[0]!.start, end: p.at[p.at.length - 1]!.end, to: per[i]![0]!, entries, label }))
  }
  return out
}

/** Words that stand before a name without being part of it */
const OPENERS = new Set(
  ('see in as the while when following and but since although because by for from like unlike cf also both however thus hence ' +
    'if where whereas after before recently similarly indeed moreover furthermore finally first second third later earlier ' +
    'using given with to on at that this these those our their his her se som i av fra etter hos').split(' ')
)

/** Where the citation's authors begin, when `head` ends on a naming of this
 *  entry's: one author, «A and B», «A et al.», or all of them. −1 otherwise. */
function authorAt(head: string, w: Work): number {
  const low = head.toLowerCase()
  const word = "[\\p{L}][\\p{L}.' -]{1,40}"
  let best = -1
  for (const f of w.first) {
    const name = `(?<![\\p{L}\\d'-])${escapeRe(f)}`
    const forms: [string, Work['count']][] = [
      [`${name}$`, 1],
      [`${name},?\\s+(?:et\\s*al\\.?|(?:and|&)\\s+(?:others|colleagues|co-?authors)|m\\.?\\s?fl\\.?)$`, 3],
      [`${name},?\\s+${AND}\\s+(${word})$`, 2],
      [`${name},\\s+([\\p{L}][\\p{L}.,' -]{2,160}?,?\\s+${AND}\\s+${word})$`, 3]
    ]
    for (const [re, count] of forms) {
      if (w.count !== null && w.count !== count) continue
      const m = new RegExp(re, 'u').exec(low)
      if (!m) continue
      const rest = m[1]
      if (rest !== undefined && !namesIn(head.slice(head.length - rest.length), w)) continue
      // The last word of «Norges Bank» alone: what stands before it must be
      // the rest of that name, also where a sentence begins
      const part = f !== w.first[0] && !new RegExp(`^(?:${PARTICLE}\\s+)+${escapeRe(f)}$`, 'iu').test(w.first[0]!)
      if (!startsCitation(head.slice(0, m.index), w, rest !== undefined, part)) continue
      if (best < 0 || m.index < best) best = m.index
    }
  }
  return best
}

/** Every name written after the first author is one of the entry's, and
 *  nothing but names is */
function namesIn(rest: string, w: Work): boolean {
  const words = rest.split(/[\s,]+/).filter(Boolean)
  const small = new RegExp(`^(?:${AND}|${PARTICLE})$`, 'u')
  if (words.some((s) => /^\p{Ll}/u.test(s) && !small.test(s) && !/^d'/.test(s))) return false
  const names = words.filter((s) => /^\p{L}[\p{L}'-]+$/u.test(s) && !small.test(s))
  return names.length > 0 && names.every((s) => hasName(w.authors, s))
}

const hasName = (authors: string, name: string): boolean =>
  new RegExp(`(?<![\\p{L}'-])${escapeRe(name.toLowerCase())}(?![\\p{L}'-])`, 'u').test(authors)

/** Nothing before the name makes it another: «Norges Bank» for an entry by
 *  Bank, «Smith and Jones» for Jones alone, «Angrist, Jones and Smith» for
 *  Jones and Smith */
function startsCitation(before: string, w: Work, several: boolean, part: boolean): boolean {
  if (new RegExp(`\\p{Lu}[\\p{L}'-]+,?\\s+${AND}\\s+(?:${PARTICLE}\\s+)*$`, 'u').test(before)) return false
  const atStart = (s: string): boolean => /(?:^|[.!?:;]\s|\()$/.test(s)
  const listed = /(\p{Lu}[\p{L}'-]+),\s+$/u.exec(before)
  if (several && listed && !atStart(before.slice(0, listed.index))) return false
  const prev = /(\p{Lu}[\p{L}'.-]*)\s+$/u.exec(before)
  if (!prev) return true
  const word = prev[1]!.toLowerCase().replace(/\.$/, '')
  if (word.length === 1 || OPENERS.has(word) || hasName(w.authors, word)) return true
  return !part && atStart(before.slice(0, prev.index))
}

function authorYearCitations(text: string, list: ReferenceList): TextCitation[] {
  const byYear = new Map<string, ListEntry[]>()
  for (const e of list.entries) for (const y of e.work?.years ?? []) byYear.set(y, [...(byYear.get(y) ?? []), e])
  const out: TextCitation[] = []
  // Years of the same authors before this one: «Smith (2008, 2010a, b)»
  const prior = new RegExp(`(?<![\\d./${DASHES}])${YEAR}[a-z]?(?:\\s*,\\s*[a-z])*\\s*(?:,|;|,?\\s*(?:and|&|og))?\\s*$`, 'u')
  for (const m of text.matchAll(yearRe())) {
    let head = text.slice(Math.max(0, m.index - 260), m.index)
    const shift = m.index - head.length
    let later = false
    for (let p = prior.exec(head); p; p = prior.exec(head)) {
      head = head.slice(0, p.index)
      later = true
    }
    head = head.replace(/(?:'s?)?\s*,?\s*[([]?\s*$/, '')
    const pick = (year: string): { e: ListEntry; at: number } | null => {
      const hits = (byYear.get(year) ?? []).map((e) => ({ e, at: authorAt(head, e.work!) })).filter((h) => h.at >= 0)
      // «Angrist, Imbens, and Rubin» over a «Rubin» of the same year: the
      // longest reading — when only one entry has it
      const at = Math.min(...hits.map((h) => h.at))
      const longest = hits.filter((h) => h.at === at)
      return longest.length === 1 ? longest[0]! : null
    }
    const one = (start: number, end: number, e: ListEntry): void => {
      out.push({ start, end, to: e, entries: [e], label: null })
    }
    let end = m.index + m[0].length
    const hit = pick(m[1]! + (m[2] ?? ''))
    if (hit) one(later ? m.index : shift + hit.at, end, hit.e)
    // «2010a, b»: each letter is a work
    while (m[2]) {
      const k = /^(\s*,\s*)([a-z])(?![\p{L}\d])/u.exec(text.slice(end, end + 8))
      if (!k) break
      const more = pick(m[1]! + k[2]!)
      if (more) one(end + k[1]!.length, end + k[0].length, more.e)
      end += k[0].length
    }
  }
  return out
}

/** Can this page hold a citation at all? Asked before the document is read
 *  for its reference list. */
export const mayCite = (text: string): boolean =>
  /\[\s*\d{1,3}\s*[\],;‐-―−-]/.test(text) || new RegExp(`\\p{L}[^\\d]{0,12}${YEAR}`, 'u').test(text)

// ---------- Reading a document ----------

/** A document past this is not read: the reading would cost more than the
 *  links are worth */
const MAX_PAGES = 400

const listReads = new WeakMap<PDFDocumentProxy, Promise<ReferenceList[]>>()

/** The reference lists of a document that does not link its citations; empty
 *  for one that does, for one without a list, and for one too long to read.
 *  Read once, a page at a time, so a page on screen never waits behind it. */
export function referenceLists(pdf: PDFDocumentProxy): Promise<ReferenceList[]> {
  let hit = listReads.get(pdf)
  if (!hit) {
    hit = readDocument(pdf)
    listReads.set(pdf, hit)
    // A failed read (the document was closed or swapped) is not kept
    hit.catch(() => listReads.delete(pdf))
  }
  return hit
}

/** Keep a document's lists when the viewer swaps in a re-read of the same
 *  file after one of its own writes: only the annotations changed */
export function carryReferenceLists(from: PDFDocumentProxy | null, to: PDFDocumentProxy): void {
  if (!from || from === to || from.numPages !== to.numPages || listReads.has(to)) return
  const hit = listReads.get(from)
  // The old document may be closed with its reading under way
  if (hit) listReads.set(to, hit.catch(() => readDocument(to)))
}

async function readDocument(pdf: PDFDocumentProxy): Promise<ReferenceList[]> {
  if (pdf.numPages > MAX_PAGES) return []
  const dests = await pdf
    .getDestinations()
    .then((d: unknown) => destEntries(d))
    .catch(() => [])
  if (dests.some(([name]) => linkKind(name) === 'citation')) return []
  const pages: ListPage[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    pages.push(listPage(page.view, dedupeTextContent(await page.getTextContent()).items))
  }
  return findReferenceLists(pages)
}

export const listPage = (view: readonly number[], items: readonly unknown[]): ListPage => ({
  lines: textLines(uprightItems(items)),
  width: (view[2] ?? 612) - (view[0] ?? 0)
})

/** A citation's entries as the card shows them, the list's own web links on
 *  their words */
export async function textCardEntries(pdf: PDFDocumentProxy, entries: readonly ListEntry[]): Promise<CardEntry[]> {
  const links = new Map<number, UriLink[]>()
  for (const i of new Set(entries.map((e) => e.pageIndex))) {
    const page = await pdf.getPage(i + 1)
    const annots = (await page.getAnnotations().catch(() => [])) as { subtype?: string; url?: string; rect?: number[] }[]
    links.set(
      i,
      annots
        .filter((a) => a.subtype === 'Link' && typeof a.url === 'string' && Array.isArray(a.rect))
        .map((a) => ({ rect: a.rect!, url: a.url! }))
    )
  }
  return entries.map((e) => ({
    dest: e.id,
    pageIndex: e.pageIndex,
    segments: entrySegments(
      e.lines.map((l) => l.line),
      // An entry carried over to another page: the first page's links are
      // not at the same heights there
      e.lines.every((l) => l.pageIndex === e.pageIndex) ? links.get(e.pageIndex) : []
    ),
    text: e.lines.map((l) => l.line.text).join('\n')
  }))
}

/** An entry as an explicit destination, for the viewer's own link following */
export const entryDest = (e: ListEntry): unknown[] => [e.pageIndex, { name: 'XYZ' }, e.x, e.y + 4, null]
