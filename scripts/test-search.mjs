// Proof for the search query rule in src/renderer/src/search.ts (issue #38):
// a phrase the page breaks across a line is still one match. buildPageText
// writes '\n' after every item with hasEOL, so the page text of
//
//     The tree originated
//     in Asia
//
// is «The tree originated\nin Asia», and a query typed with a space,
// «The tree originated in», found nothing while «The tree originated» did.
// The rule now: every whitespace run in the query matches ANY whitespace run
// on the page; leading and trailing blanks in the query are dropped; the
// match's start/end still address the page text itself (the text-layer
// mapping depends on it); case and whole-word options are unchanged.
//
// Run: node scripts/test-search.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../src/renderer/src/search.ts', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'search-'))
const out = join(dir, 'search.mjs')
await build({
  entryPoints: [SRC],
  outfile: out,
  format: 'esm',
  bundle: true,
  platform: 'neutral',
  external: ['pdfjs-dist'],
  logLevel: 'silent'
})
const { findMatches, matchFrom, pagesInTheWay, queryPattern, dedupeTextContent } = await import(pathToFileURL(out).href)

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  (' + detail + ')' : ''}`)
  if (!cond) failures++
}
const page = (text) => ({ text, runs: [] })
const opts = { matchCase: false, wholeWords: false }
const find = (text, query, o = opts) => findMatches([page(text)], query, o)

const broken = 'The tree originated\nin Asia, and the tree\n\n  spread west.'

const m1 = find(broken, 'The tree originated in')
check('a phrase broken across a line is one match', m1.length === 1 && m1[0].start === 0 && m1[0].end === 22,
  JSON.stringify(m1.map((m) => [m.start, m.end])))
check('the match addresses the page text itself (ends on «in»)', broken.slice(m1[0].start, m1[0].end) === 'The tree originated\nin')
check('the snippet shows the break as a space', m1[0].snippet.startsWith('The tree originated in Asia'))

const m2 = find(broken, 'tree spread')
check('a blank line plus indentation is still one whitespace run', m2.length === 1 && broken.slice(m2[0].start, m2[0].end) === 'tree\n\n  spread')

check('a trailing blank in the query is not a demand for a space', find(broken, 'originated ').length === 1)
check('a leading blank likewise', find(broken, ' Asia').length === 1)
check('two spaces in the query match one on the page', find(broken, 'in  Asia').length === 1)
check('a blank query finds nothing', find(broken, '   ').length === 0 && queryPattern('  ', false) === null)

check('case still folds by default', find(broken, 'the tree').length === 2)
check('match case still distinguishes', find(broken, 'The tree', { matchCase: true, wholeWords: false }).length === 1)
check('whole words still refuses a prefix', find(broken, 'tre', { matchCase: false, wholeWords: true }).length === 0)
check('whole words accepts the word', find(broken, 'tree', { matchCase: false, wholeWords: true }).length === 2)
check('regex characters in the query are literal', find('cost (a+b)*c', '(a+b)*c').length === 1)
check('overlapping occurrences are each found', find('aaa', 'aa').length === 2)

const m3 = find('x\n'.repeat(3) + 'needle', 'needle')
check('a match after several line breaks keeps its offset', m3.length === 1 && m3[0].start === 6)

// ---- Text drawn twice in the same place (Atypon's PDFplus: every line as
// outlines, then filled over them — pdf.js reports both) ----
const item = (str, x, y, extra = {}) => ({
  str,
  dir: 'ltr',
  width: str.length * 5,
  height: 10,
  transform: [10, 0, 0, 10, x, y],
  fontName: 'g_d0_f3',
  hasEOL: false,
  ...extra
})
const content = (items) => ({ items, styles: {}, lang: null })
const strs = (c) => c.items.map((i) => i.str)

const twice = content([
  item('structure–', 66, 290),
  item('structure–', 66, 290, { hasEOL: true }),
  item('conduct–performance', 66, 278, { width: 92.3 }),
  item('conduct–performance', 66, 278, { width: 95.1, hasEOL: true }),
  item('', 0, 0, { hasEOL: true }),
  item('conduct', 300, 278),
  item('conduct', 300, 278.4, { hasEOL: true })
])
const once = dedupeTextContent(twice)
check('a line drawn twice in the same place is read once', JSON.stringify(strs(once)) === JSON.stringify(['structure–', 'conduct–performance', '', 'conduct']), JSON.stringify(strs(once)))
check('the line end on the copy carries to the kept item', once.items[0].hasEOL === true && once.items[1].hasEOL === true && once.items[3].hasEOL === true)
check('the kept item is the first one (the outline copy, its own width)', once.items[1].width === 92.3)
check('a copy a hair off (0.4 pt) still counts as the same place', once.items[3].str === 'conduct' && once.items.length === 4)
check('the input is left untouched', twice.items.length === 7 && twice.items[0].hasEOL === false)

const apart = content([item('0.00', 100, 500), item('0.00', 140, 500), item('0.00', 100, 488)])
check('the same string elsewhere on the line or on another line is kept', dedupeTextContent(apart) === apart)
const sized = content([item('A', 66, 700, { transform: [24, 0, 0, 24, 66, 700] }), item('A', 66, 700)])
check('the same string at another size in the same place is kept', dedupeTextContent(sized) === sized)
const turned = content([item('1', 66, 700), item('1', 66, 700, { transform: [0, 10, -10, 0, 66, 700] })])
check('the same string turned 90° from the same origin is two', dedupeTextContent(turned) === turned)
// LaTeX's \pmb: three copies of a symbol 0.04 em apart (Cardoso 2020, p. 11)
const pmb = content([item('M C', 404.41, 515.84, { transform: [9.01, 0, 0, 9.01, 404.41, 515.84] }), item('M C', 404.65, 516.13, { transform: [9.01, 0, 0, 9.01, 404.65, 516.13] }), item('M C', 404.88, 515.84, { transform: [9.01, 0, 0, 9.01, 404.88, 515.84] })])
check('a poor man\'s bold (three copies a hair apart) is one', dedupeTextContent(pmb).items.length === 1)
const tiny = content([item('a', 100, 700, { transform: [3, 0, 0, 3, 100, 700] }), item('a', 100.4, 700, { transform: [3, 0, 0, 3, 100.4, 700] })])
check('at 3 pt, 0.4 pt apart is another place (the tolerance follows the size)', dedupeTextContent(tiny) === tiny)
// The outline copy of a line brings its own space items; left in, every
// line's copy of a space opened the next line («useful\n instrumental»)
const blanks = content([item('fi', 66, 700), item(' ', 76, 700), item('rm', 80, 700), item('fi', 66, 700), item(' ', 76, 700), item('rm', 80, 700, { hasEOL: true })])
check('a space drawn twice in the same place goes with its line', JSON.stringify(strs(dedupeTextContent(blanks))) === JSON.stringify(['fi', ' ', 'rm']))
// The AEA's footnote markers: «2» (outline) then «2 » (filled, with the blank
// before the next word) — read as «22» while the strings were compared whole
const marker = content([item('2', 138.21, 243, { width: 3.12 }), item('2 ', 138.21, 243, { width: 5.7 }), item('as well', 143.91, 239)])
const markerOut = dedupeTextContent(marker)
check('a copy that differs only by a trailing blank is the same text, and the blank is kept', JSON.stringify(strs(markerOut)) === JSON.stringify(['2 ', 'as well']) && markerOut.items[0].width === 5.7, JSON.stringify(strs(markerOut)))
const markerEol = dedupeTextContent(content([item('2 ', 66, 700), item('2', 66, 700, { hasEOL: true })]))
check('…either order, and the line end carries', JSON.stringify(strs(markerEol)) === JSON.stringify(['2 ']) && markerEol.items[0].hasEOL === true)
const breaks = content([item('', 0, 0, { hasEOL: true }), item('', 0, 0, { hasEOL: true }), item('x', 70, 700)])
check('the empty items that mark a paragraph break are never deduplicated', dedupeTextContent(breaks) === breaks)
const xfaItems = { items: [{ str: 'Name', dir: 'ltr', width: 0, height: 0, transform: null, fontName: '', hasEOL: false }, { str: 'Name', dir: 'ltr', width: 0, height: 0, transform: null, fontName: '', hasEOL: false }], styles: {}, lang: null }
check('items with no position (an XFA form) are left alone', dedupeTextContent(xfaItems) === xfaItems)
const noTransform = { items: [{ str: 'a', dir: 'ltr', width: 0, height: 0, hasEOL: false }, { str: 'a', dir: 'ltr', width: 0, height: 0, hasEOL: false }], styles: {}, lang: null }
check('items with no transform at all do not throw', dedupeTextContent(noTransform) === noTransform)
const clean = content([item('one', 66, 700), item('two', 90, 700, { hasEOL: true }), item('one', 66, 688)])
check('a clean page comes back as the same object', dedupeTextContent(clean) === clean)
const far = content([item('one', 66, 700), item('one', 66, 700), item('one', 66, 698)])
const farOut = dedupeTextContent(far)
check('a non-consecutive copy is still found, a line below is not', farOut.items.length === 2 && farOut.items[1].transform[5] === 698)

// ---------- Where a search takes the reader (matchFrom; Emil, 2026-12-28) ----------
// The nearest match, up or down, from what stands in the middle of the window.
// 20 pages of ten 10-character lines, «hit» on the lines named
const book = (hits, blank = []) =>
  Array.from({ length: 20 }, (_, p) => {
    if (blank.includes(p + 1)) return { text: '', runs: [] }
    const lines = Array.from({ length: 10 }, (_, l) => (hits.some(([hp, hl]) => hp === p + 1 && hl === l) ? 'a hit here' : 'plain text'))
    return { text: lines.join('\n'), runs: lines.map((t, l) => ({ start: l * 11, length: t.length })) }
  })
const go = (hits, place, pending, blank) => {
  const pages = book(hits, blank)
  const found = findMatches(pages, 'hit', opts, place[0].page)
  const i = matchFrom(found, pages, place, pending)
  return i < 0 ? null : [found[i].pageNumber, (found[i].start - 2) / 11]
}
const goes = (label, got, want) => check(label, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got))
const at10 = [{ page: 10, span: 5 }]
goes('the nearest match below', go([[10, 1], [10, 7]], at10), [10, 7])
goes('the nearest match above', go([[10, 3], [10, 9]], at10), [10, 3])
goes('two columns or pages side by side: the nearest to either', go([[10, 1], [11, 6]], [...at10, { page: 11, span: 5 }]), [11, 6])
goes('pages away, below', go([[1, 0], [6, 0], [13, 2], [14, 0]], at10), [13, 2])
goes('…and above', go([[1, 0], [8, 0], [14, 2], [15, 0]], at10), [8, 0])
goes('with nothing below, the last one above', go([[2, 3], [5, 0]], at10), [5, 0])
goes('from the first page it is the first match', go([[1, 2], [4, 0]], [{ page: 1, span: 6 }]), [1, 2])
goes('a window filled by a figure searches from there', go([[2, 0], [10, 9]], [{ page: 10, down: 0.5 }]), [10, 9])
goes('the marked word itself, not its twin above', go([[10, 2], [10, 5]], [{ page: 10, span: 5, offset: 2 }]), [10, 5])
goes('a match stepped to holds when the query is changed', go([[10, 2], [10, 5]], [{ page: 10, start: 57 }]), [10, 5])
goes('no match, nowhere to go', go([], at10), null)
goes('a page still being read nearer than the match is waited for', go([[14, 0]], at10, new Set([12]), [12]), null)
goes('…one farther off is not', go([[14, 0]], at10, new Set([3, 16]), [3, 16]), [14, 0])
goes('…and a match on the page itself waits for none beside it', go([[10, 4]], at10, new Set([9, 11]), [9, 11]), [10, 4])

// ---------- Stepping while a scan is still being read (pagesInTheWay) ----------
const list = [3, 10, 10, 15].map((pageNumber) => ({ pageNumber }))
const way = (label, i, d, pending, want) => {
  const got = pagesInTheWay(list, i, d, new Set(pending))
  check(label, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got))
}
way('back past a page not read yet waits for it', 1, -1, [2, 7, 12], [7])
way('forward likewise', 2, 1, [2, 7, 12], [12])
way('two matches on one page have nothing between them', 1, 1, [2, 7, 12], [])
way('back from the first goes round only when all in front and behind the last is read', 0, -1, [2, 7, 16], [2, 16])
way('forward from the last likewise', 3, 1, [2, 7, 16], [2, 16])
way('with everything read nothing is', 0, -1, [], [])
check('the only match there is: round to itself takes every page', JSON.stringify(pagesInTheWay([{ pageNumber: 5 }], 0, -1, new Set([1, 9]))) === '[1,9]')

const common = Array.from({ length: 40 }, () => ({ text: 'the '.repeat(50), runs: [] }))
const cut = findMatches(common, 'the', opts, 30)
check('a list cut at its cap keeps the matches around the reader', cut.length === 500 && cut.some((m) => m.pageNumber === 30) && cut[0].pageNumber > 20 && cut.at(-1).pageNumber > 30, `${cut[0].pageNumber}–${cut.at(-1).pageNumber}`)
check('…in document order', cut.every((m, i) => i === 0 || m.pageNumber > cut[i - 1].pageNumber || (m.pageNumber === cut[i - 1].pageNumber && m.start > cut[i - 1].start)))

console.log(failures === 0 ? '\nAll search checks passed' : `\n${failures} search check(s) FAILED`)
process.exit(failures === 0 ? 0 : 1)
