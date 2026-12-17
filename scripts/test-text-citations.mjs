// Proof for src/renderer/src/text-citations.ts — citations read from the TEXT
// of a PDF that links none of them (issue #215). Nothing tells the reader such
// a link was inferred, so most of what is held here is what must NOT be linked.
//   1) An entry of the list: who wrote it and when, in the styles journals use
//      — and null where that is not plain.
//   2) Citations in a line of text against a list: the forms, and the refusals.
//   3) Real pdf.js on hand-built papers (scripts/lib/citation-pdf.mjs): the
//      list found and cut into entries, the citations of a page, the card's
//      text; and sample.pdf, which has no list, giving nothing.
// How often the rules are right on real papers is measured, not tested here:
// docs/agent-notes/siteringer-uten-lenker.md.
// Run: node scripts/test-text-citations.mjs
import { build } from 'esbuild'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { authorYearPaper, landscapePaper, numberedPaper, textPdf, flow } from './lib/citation-pdf.mjs'

const SRC = fileURLToPath(new URL('../src/renderer/src/text-citations.ts', import.meta.url))
const SAMPLE = fileURLToPath(new URL('../src/renderer/public/sample.pdf', import.meta.url))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'text-citations-'))
const out = path.join(dir, 'text-citations.mjs')
// search.ts reaches the OCR engine's worker and models, which Node has no use for
const assets = {
  name: 'assets',
  setup(b) {
    b.onResolve({ filter: /\?(url|worker|raw)/ }, (a) => ({ path: a.path, namespace: 'asset' }))
    b.onLoad({ filter: /.*/, namespace: 'asset' }, () => ({ contents: 'export default ""' }))
  }
}
await build({ entryPoints: [SRC], outfile: out, format: 'esm', bundle: true, platform: 'node', logLevel: 'error', plugins: [assets], absWorkingDir: path.dirname(path.dirname(SRC)) })
const M = await import(pathToFileURL(out).href)

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && detail ? '  (' + detail + ')' : ''}`)
  if (!cond) failures++
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ------------------------------------------------------------ 1: an entry
{
  const w = (text, above) => {
    const r = M.readWork(text, above ?? null)
    return r && [r.first, r.count, r.years]
  }
  const cases = [
    ['APA', 'Smith, J. (2010). On prices. Journal 5, 1–20.', [['smith'], 1, ['2010']]],
    ['two authors', 'Smith, J., & Jones, K. (2010a). On prices.', [['smith'], 2, ['2010a']]],
    ['Elsevier', 'Smith, J., Jones, K., Brown, L., 2010. On prices.', [['smith'], 3, ['2010']]],
    ['Chicago, names written out', 'Acemoglu, Daron, and James Robinson. 2001. “Origins.” AER 91.', [['acemoglu'], 2, ['2001']]],
    ['Econometrica capitals', 'DUBIN, J. A., AND D. MCFADDEN (1984): “An Analysis,” Econometrica, 52, 345–362.', [['dubin'], 2, ['1984']]],
    ['initials first', 'A. B. Atkinson and J. E. Stiglitz, “Taxation,” J. Publ. Econ., Apr. 1972, 1, 97–119.', [['atkinson'], 2, ['1972']]],
    ['a year in the title is not the year', 'Bain, Joe, “Industry, 1936–1940,” Quarterly Journal, 1951.', [['bain'], 1, ['1951']]],
    ['a particle may be left out', 'de Chaisemartin, C. and D’Haultfoeuille, X. (2020). Two-way effects.', [['de chaisemartin', 'chaisemartin'], 2, ['2020']]],
    ['an institution', 'World Bank (2010). World Development Report.', [['world bank', 'bank'], 1, ['2010']]],
    ['several years and no sure one: none', 'Smith J. Growth since 1990. Journal 2005;12', null],
    ['no year: none', 'Smith, J. On prices. Mimeo.', null]
  ]
  for (const [name, text, want] of cases) check(`entry — ${name}`, eq(w(text), want), JSON.stringify(w(text)))
  const above = M.readWork('Beck, N. (2001). A title.')
  check('entry — a dash is the author above', eq(w('———. 2005. A later title.', above), [['beck'], 1, ['2005']]))
  check('entry — a drawn rule leaves only the year', eq(w('(2005): “A later title,” Journal.', above), [['beck'], 1, ['2005']]))
  check('entry — a dash and others', eq(w('——— and Katz, J. (2007). Coefficients.', above), [['beck'], 2, ['2007']]), JSON.stringify(w('——— and Katz, J. (2007). Coefficients.', above)))
  check('entry — a dash under an entry that could not be read: none', w('——— (2005). A later title.') === null)
}

// ------------------------------------------------------- 2: citations in text
const listOf = (works) => ({
  numbered: false,
  byLabel: false,
  lastPage: 9,
  from: { pageIndex: 9, y: 700, col: 0 },
  entries: works.map((text, i) => ({ id: `#0.${i}`, n: null, pageIndex: 9, x: 72, y: 600 - i * 12, lines: [], work: M.readWork(text) }))
})
const cites = (text, list) => M.textCitations(text, list).map((c) => `${text.slice(c.start, c.end)}→${c.to.id.slice(3)}`)
{
  const L = listOf([
    'Smith, J. (2010). One.', // 0
    'Smith, J., and Jones, K. (2010). Two.', // 1
    'Smith, J., Jones, K., and Brown, L. (2010). Three.', // 2
    'Hart, O. (1995a). Firms.', // 3
    'Hart, O. (1995b). Governance.', // 4
    'Tie, A. (1999). First.', // 5
    'Tie, B. (1999). Second.', // 6
    'Norges Bank (2012). Report.', // 7
    'Rubin, D. (1996). Alone.', // 8
    'Angrist, J., Imbens, G., and Rubin, D. (1996). Together.', // 9
    'de Chaisemartin, C., and D’Haultfoeuille, X. (2020). Two-way.', // 10
    'Hortaçsu, A. (2002). Auctions.', // 11
    'Smith, J. (2008). Earlier.' // 12
  ])
  const yes = [
    ['as Smith (2010) shows', ['Smith (2010→0']],
    ['(Smith, 2010)', ['Smith, 2010→0']],
    ['Smith’s (2010) model', null],
    ['Smith and Jones (2010)', ['Smith and Jones (2010→1']],
    ['(see Smith & Jones 2010)', ['Smith & Jones 2010→1']],
    ['Smith et al. (2010)', ['Smith et al. (2010→2']],
    ['Smith, Jones, and Brown (2010)', ['Smith, Jones, and Brown (2010→2']],
    ['Hart (1995a, b)', ['Hart (1995a→3', 'b→4']],
    ['Smith (2008, 2010)', ['Smith (2008→12', '2010→0']],
    ['(Rubin 1996)', ['Rubin 1996→8']],
    ['Angrist, Imbens, and Rubin (1996)', ['Angrist, Imbens, and Rubin (1996→9']],
    ['de Chaisemartin and D’Haultfoeuille (2020)', ['de Chaisemartin and D’Haultfoeuille (2020→10']],
    ['Hortaçsu (2002)', ['Hortacsu (2002→11']]
  ]
  for (const [text, want] of yes) {
    if (!want) continue
    const t = M.foldName(text)
    const got = cites(t, L)
    check(`cited — «${text}»`, eq(got, want.map((s) => M.foldName(s))), JSON.stringify(got))
  }
  const no = [
    ['two entries fit', 'Tie (1999)'],
    ['a letter is missing: 1995a or 1995b?', 'Hart (1995)'],
    ['a letter the list does not have', 'Smith (2010c)'],
    ['a second author the entry does not have', 'Smith and Wilson (2010)'],
    ['another year', 'Smith (2011)'],
    ['not in the list', 'Keynes (1936)'],
    ['another bank', 'Central Bank (2012)'],
    ['part of another name', 'Goldsmith (2010)'],
    ['the last of two others', 'Wilson and Smith (2010)'],
    ['a span of years', 'data by Smith 2010–2015'],
    ['a report number', 'Smith 2010:4'],
    ['a year in running text', 'Since 2010 prices have risen']
  ]
  for (const [why, text] of no) check(`refused — ${why}: «${text}»`, cites(M.foldName(text), L).length === 0, JSON.stringify(cites(M.foldName(text), L)))

  const N = { ...L, numbered: true, byLabel: true, entries: L.entries.slice(0, 9).map((e, i) => ({ ...e, n: i + 1 })) }
  const one = M.textCitations('shown in [3].', N)
  check('numbered — «[3]», its brackets along', one.length === 1 && one[0].to.n === 3 && one[0].end - one[0].start === 3)
  const many = M.textCitations('see [2, 5–7].', N)
  check('numbered — «[2, 5–7]»: a link per member, every entry on the card',
    many.length === 2 && eq(many[0].entries.map((e) => e.n), [2, 5, 6, 7]) && many[1].to.n === 5 && many[0].label === '[2, 5–7]', JSON.stringify(many.map((c) => [c.to.n, c.label])))
  for (const [why, text] of [
    ['an interval', 'x ∈ [1, 2]'],
    ['a value', 'a = [3]'],
    ['one number the list lacks', 'see [2, 17]'],
    ['a year', 'in [2010]'],
    ['an equation number', 'by (3) and (4)']
  ]) check(`numbered, refused — ${why}: «${text}»`, M.textCitations(text, N).length === 0)
}
check('mayCite — prose with neither is not worth reading a document for', !M.mayCite('Nothing here, 42 of them.') && M.mayCite('(Smith, 2010)') && M.mayCite('in [3]'))

// ---------------------------------------------------------- 3: real pdf.js
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
const open = (data) => pdfjs.getDocument({ data, verbosity: 0 }).promise
const pageCites = async (doc, n) => {
  const lists = await M.referenceLists(doc)
  const page = await doc.getPage(n)
  const items = (await page.getTextContent()).items
  const list = M.listFor(lists, n - 1)
  if (!list) return []
  const s = M.pageStream(items, M.inLists(lists, n - 1, M.listPage(page.view, items)))
  return M.textCitations(s.text, list).map((c) => ({ ...c, text: s.text.slice(c.start, c.end), stream: s, items }))
}
{
  const doc = await open(authorYearPaper())
  const lists = await M.referenceLists(doc)
  check('paper — one list of eight entries on page 3', lists.length === 1 && lists[0].entries.length === 8 && lists[0].lastPage === 2, JSON.stringify(lists.map((l) => l.entries.length)))
  const got = await pageCites(doc, 1)
  check('paper — the citations that name one entry, one broken over a line among them',
    eq(got.map((c) => c.text), ['Bresnahan (1991', 'Stigler, 1961', 'Varian 1980', 'Berry, Levinsohn and Pakes (1995', 'Baker et al. (2002', 'Nevo (2001']), JSON.stringify(got.map((c) => c.text)))
  const blp = got.find((c) => c.text.startsWith('Berry'))
  const items = blp.items.filter((i) => i.str !== '')
  const from = blp.stream.item[blp.start]
  const to = blp.stream.item[blp.end - 1]
  check('paper — the stream addresses the page\'s own runs', items[from].str.slice(blp.stream.offset[blp.start]).startsWith('Berry') && to > from && items[to].str.slice(0, blp.stream.offset[blp.end - 1] + 1) === 'Pakes (1995')
  check('paper — nothing in the list cites itself', (await pageCites(doc, 3)).length === 0)
  const card = await M.textCardEntries(doc, blp.entries)
  check('paper — the card holds the whole entry and nothing of its neighbours',
    card.length === 1 && card[0].segments.map((s) => s.text).join('') === 'Berry, S., Levinsohn, J. and Pakes, A. (1995). Automobile prices in market equilibrium. Econometrica 63, 841–890.', JSON.stringify(card[0]?.segments))
  const d = M.entryDest(blp.to)
  check('paper — a click goes to the entry\'s line', d[0] === 2 && d[1].name === 'XYZ' && d[3] > 666 && d[3] < 690, JSON.stringify(d))
  // After a save the viewer holds another pdf.js document of the same file
  const again = await open(authorYearPaper())
  M.carryReferenceLists(doc, again)
  check('paper — the list is carried over a save, not read again', (await M.referenceLists(again)) === lists)
}
{
  const doc = await open(numberedPaper())
  const got = await pageCites(doc, 1)
  check('numbered paper — «[3]» and the group, not the interval and not «[17]»', eq(got.map((c) => c.to.n), [3, 1, 4]) && eq(got[1].entries.map((e) => e.n), [1, 4, 5]), JSON.stringify(got.map((c) => [c.text, c.to.n])))
}
{
  const doc = await open(landscapePaper())
  const got = await pageCites(doc, 1)
  check('a landscape page is read the way its text runs', eq(got.map((c) => c.text), ['Nevo (2001', 'Hart (1995']), JSON.stringify(got.map((c) => c.text)))
}
{
  // «References» in a table of contents, and a page of prose under a heading
  const doc = await open(textPdf([
    { lines: [...flow(72, 700, ['Contents', 'Introduction', 'References']), ...flow(72, 600, ['As Smith (2010) shows, prices rise.'])] },
    { lines: flow(72, 700, ['The end of the paper, with no list in it.', 'Nothing more is said.']) }
  ]))
  check('a «References» with no entries under it is no list', (await M.referenceLists(doc)).length === 0)
  const sample = await open(new Uint8Array(fs.readFileSync(SAMPLE)))
  check('sample.pdf has no reference list: nothing is linked', (await M.referenceLists(sample)).length === 0)
}

fs.rmSync(dir, { recursive: true, force: true })
console.log(failures ? `\n${failures} failed` : '\nall passed')
process.exit(failures ? 1 : 0)
