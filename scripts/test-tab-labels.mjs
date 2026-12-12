// What a tab shows when its name does not tell it apart (src/shared/tab-labels.ts,
// Emil 2026-10-28: a full strip read «Hortacs…», «Hortacs…», «Handb…»).
//
// Names that begin alike are split where they part, so the strip can give way
// at the head and keep what differs; head + tail is always the whole name. The
// same name on two paths carries the fewest trailing folders that tell them
// apart. Names are shown without «.pdf». And the «Alle faner» search: every
// word, name or path, case-folded.
// Run: node scripts/test-tab-labels.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../src/shared/tab-labels.ts', import.meta.url))

const dir = mkdtempSync(join(tmpdir(), 'tab-labels-'))
const out = join(dir, 'tab-labels.mjs')
await build({ entryPoints: [SRC], outfile: out, format: 'esm', bundle: true, logLevel: 'silent' })
const L = await import(pathToFileURL(out).href)

let failures = 0
function eq(got, want, msg) {
  const g = JSON.stringify(got)
  const w = JSON.stringify(want)
  if (g !== w) {
    failures++
    console.error(`  ✗ ${msg}\n      got  ${g}\n      want ${w}`)
  }
}

const tab = (path) => ({ name: path.split(/[\\/]/).pop(), path })
const labels = (...paths) => L.tabLabels(paths.map(tab))

// --- Nothing shared: names stand whole ----------------------------------------
eq(
  labels('C:\\a\\Davis and Hall.pdf', 'C:\\a\\Einav et al.pdf'),
  [
    { head: 'Davis and Hall', tail: '', dir: null },
    { head: 'Einav et al', tail: '', dir: null }
  ],
  'unrelated names are left whole'
)
eq(labels('C:\\a\\only.pdf'), [{ head: 'only', tail: '', dir: null }], 'a single tab is left whole')
eq(L.tabLabels([]), [], 'no tabs, no labels')

// --- Shown without «.pdf» --------------------------------------------------------
eq(L.shownName('Paper.PDF'), 'Paper', 'the extension goes in any case')
eq(L.shownName('.pdf'), '.pdf', 'a name that is only the extension stays')
eq(L.shownName('jep.29.4.89'), 'jep.29.4.89', 'a name without it is untouched')
eq(L.shownName('notes.pdf.pdf'), 'notes.pdf', 'only the last one')
{
  // Identity still compares the whole name: «x.pdf» and «x» are two names
  const [a, b] = L.tabLabels([
    { name: 'x.pdf', path: 'C:\\a\\x.pdf' },
    { name: 'x', path: 'C:\\b\\x' }
  ])
  eq([a.dir, b.dir], [null, null], 'names that only look alike once shown get no folder')
}

// --- Names that begin alike ----------------------------------------------------
{
  const [a, b] = labels('C:\\p\\Hortacsu Syverson 2015.pdf', 'C:\\p\\Hortacsu Puller 2008.pdf')
  eq([a.head, a.tail], ['Hortacsu ', 'Syverson 2015'], 'split at the word where they part')
  eq([b.head, b.tail], ['Hortacsu ', 'Puller 2008'], 'both sides are split')
  eq(a.head + a.tail, 'Hortacsu Syverson 2015', 'head + tail is the whole name')
}
{
  // Parting mid-word goes back to that word's start
  const [a, b] = labels('C:\\p\\Handbook of IO vol3.pdf', 'C:\\p\\Handbook of IO vol4.pdf')
  eq([a.head, a.tail], ['Handbook of IO ', 'vol3'], 'mid-word parting backs up to the word start')
  eq([b.head, b.tail], ['Handbook of IO ', 'vol4'], 'and the same for the other')
}
{
  // Parting AT a break cuts there
  const [a, b] = labels('C:\\p\\Handbook of IO.pdf', 'C:\\p\\Handbook of IO vol 2.pdf')
  eq([a.head, a.tail], ['Handbook of IO', ''], 'a name that is all of its neighbour’s beginning stays whole')
  eq([b.head, b.tail], ['Handbook of IO', ' vol 2'], 'parting at a space cuts there (space kept)')
}
{
  // Underscores and hyphens are word breaks, as file names use them
  const [a] = labels('C:\\p\\Aguirre_Reguant_2024.pdf', 'C:\\p\\Aguirre_Reguant_2019.pdf')
  eq([a.head, a.tail], ['Aguirre_Reguant_', '2024'], 'underscores break words')
}
{
  // A long word parting deep inside keeps a few characters before the difference
  const [a] = labels('C:\\p\\Supercalifragilisticexpialidocious-A.pdf', 'C:\\p\\Supercalifragilisticexpialidocious-B.pdf')
  eq(a.tail.startsWith('-A') || a.tail.length <= 6, true, 'a long shared word is not backed up to its start')
  eq(a.head + a.tail, 'Supercalifragilisticexpialidocious-A', 'still the whole name')
}
{
  // A short shared beginning survives an end ellipsis by itself
  const [a] = labels('C:\\p\\Hort a.pdf', 'C:\\p\\Hort b.pdf')
  eq(a.tail, '', 'under MIN_SHARED nothing is split')
}
{
  // Case does not hide a shared beginning
  const [a] = labels('C:\\p\\hortacsu syverson.pdf', 'C:\\p\\Hortacsu Puller.pdf')
  eq(a.tail, 'syverson', 'prefix compared case-folded')
}
{
  // The closest neighbour decides: three names, one shares more with one of them
  const [a, b, c] = labels('C:\\p\\Report_2024_final.pdf', 'C:\\p\\Report_2024_draft.pdf', 'C:\\p\\Report_2019.pdf')
  eq(a.tail, 'final', 'the longest shared beginning wins')
  eq(b.tail, 'draft', 'for both sharers')
  eq(c.tail, '2019', 'the third parts earlier')
}

// --- The same name on different paths: folders --------------------------------
{
  const [a, b] = labels('C:\\x\\Downloads\\main.pdf', 'C:\\x\\Papers\\main.pdf')
  eq([a.head, a.tail, a.dir], ['main', '', 'Downloads'], 'identical names carry their folder')
  eq(b.dir, 'Papers', 'both of them')
}
{
  // The parent folders are alike too: as many as it takes
  const [a, b] = labels('C:\\one\\proj\\main.pdf', 'C:\\two\\proj\\main.pdf')
  eq([a.dir, b.dir], ['one\\proj', 'two\\proj'], 'two folders when one is not enough, in the path\'s own separator')
}
{
  const [a, b] = labels('/home/e/a/x.pdf', '/home/e/b/x.pdf')
  eq([a.dir, b.dir], ['a', 'b'], 'forward slashes')
}
{
  // A tab duplicated on ONE path is the same document — nothing to add
  const [a, b] = L.tabLabels([tab('C:\\p\\paper.pdf'), tab('C:\\p\\paper.pdf')])
  eq([a.dir, b.dir, a.tail], [null, null, ''], 'a duplicate on the same path gets no folder and no split')
}
{
  // Identical names in different case are still identical names
  const [a, b] = L.tabLabels([
    { name: 'Paper.pdf', path: 'C:\\a\\Paper.pdf' },
    { name: 'paper.pdf', path: 'C:\\b\\paper.pdf' }
  ])
  eq([a.dir, b.dir, a.tail, b.tail], ['a', 'b', '', ''], 'case-folded identity, and no prefix split between them')
}
{
  // An identical pair beside a third that only begins alike
  const [a, b, c] = labels('C:\\a\\Smith 2020.pdf', 'C:\\b\\Smith 2020.pdf', 'C:\\a\\Smith 2021.pdf')
  eq([a.dir, b.dir], ['a', 'b'], 'the twins get folders')
  eq([a.tail, c.tail], ['2020', '2021'], 'and the near-twin still splits against them')
}
{
  // URLs: the host is the outermost folder, query and fragment are not folders
  const [a, b] = L.tabLabels([
    { name: 'paper.pdf', path: 'https://one.org/files/paper.pdf?x=1' },
    { name: 'paper.pdf', path: 'https://two.org/files/paper.pdf#p=2' }
  ])
  eq([a.dir, b.dir], ['one.org/files', 'two.org/files'], 'URLs walk up to the host')
}

// --- folderOf / folderSegments --------------------------------------------------
eq(L.folderOf('C:\\Users\\e\\Zotero\\storage\\ABCD1234\\x.pdf'), 'ABCD1234', 'the folder a file lies in')
eq(L.folderOf('/tmp/x.pdf'), 'tmp', 'posix')
eq(L.folderOf('x.pdf'), '', 'no folder')
eq(L.folderOf('https://pubs.aeaweb.org/doi/pdfplus/10.1257/jep.29.4.89'), '10.1257', 'a URL\'s last folder')
eq(L.folderSegments('\\\\server\\share\\dir\\x.pdf'), ['server', 'share', 'dir'], 'UNC paths')

// --- The list's search ------------------------------------------------------------
const t1 = { name: 'Hortacsu Syverson 2015.pdf', path: 'C:\\Papers\\IO\\Hortacsu Syverson 2015.pdf' }
eq(L.matchesTabQuery(t1, ''), true, 'an empty query keeps every tab')
eq(L.matchesTabQuery(t1, '   '), true, 'blanks are an empty query')
eq(L.matchesTabQuery(t1, 'syv'), true, 'a fragment of the name')
eq(L.matchesTabQuery(t1, 'SYV 2015'), true, 'every word, case-folded')
eq(L.matchesTabQuery(t1, 'syv 2016'), false, 'every word must occur')
eq(L.matchesTabQuery(t1, 'io'), true, 'the folder counts')
eq(L.matchesTabQuery({ name: 'Økonomi.pdf', path: 'C:\\Økonomi.pdf' }, 'øko'), true, 'æøå fold')
eq(
  L.matchesTabQuery({ name: 'İÇİNDEKİLER.pdf', path: 'C:\\Kitaplar\\İÇİNDEKİLER.pdf' }, 'içindekiler'),
  true,
  'İ/ı fold: a Turkish capital matches a lower-case query'
)
eq(L.matchesTabQuery(t1, '.*'), false, 'regex characters are literal')

// --- The same on every machine, in every Unicode form (src/shared/text-fold.ts)
// A Turkish system lower-cases «I» to «ı» in toLocaleLowerCase: the search must
// not follow the machine's locale. The locale is stood in for by patching
// toLocaleLowerCase itself, which is the call the old rule made.
{
  const own = String.prototype.toLocaleLowerCase
  String.prototype.toLocaleLowerCase = function () {
    return own.call(this, 'tr')
  }
  try {
    eq(L.matchesTabQuery(t1, 'io'), true, 'a Turkish system still finds «IO» by «io»')
    eq(L.matchesTabQuery(t1, 'IO hort'), true, 'and by «IO»')
  } finally {
    String.prototype.toLocaleLowerCase = own
  }
}
const tr = { name: 'İçindekiler.pdf', path: 'C:\\Belgeler\\İçindekiler.pdf' }
eq(L.matchesTabQuery(tr, 'içindekiler'), true, '«İ» is found by «i» (no stray combining dot)')
eq(L.matchesTabQuery(tr, 'İÇİNDE'), true, 'and by itself')
const nfd = 'A\u030Arsrapport 2025.pdf'
eq(L.matchesTabQuery({ name: nfd, path: 'C:\\' + nfd }, 'årsrapport'), true, '«Å» stored as A + ring is found by «å»')
eq(L.matchesTabQuery({ name: 'Årsrapport.pdf', path: 'C:\\Årsrapport.pdf' }, 'a\u030Ars'), true, 'and the other way round')
eq(L.matchesTabQuery({ name: 'Cafe\u0301 study.pdf', path: 'C:\\x.pdf' }, 'café'), true, '«é» in either form')
eq(L.matchesTabQuery({ name: '\uFB01nance.pdf', path: 'C:\\x.pdf' }, 'finance'), true, 'a «ﬁ» ligature reads as «fi»')
eq(L.matchesTabQuery({ name: '\uFF30\uFF24\uFF26 guide.pdf', path: 'C:\\x.pdf' }, 'pdf guide'), true, 'full-width letters read as plain')
eq(L.matchesTabQuery({ name: 'Årsrapport.pdf', path: 'C:\\Årsrapport.pdf' }, 'arsrapport'), false, '«å» is not «a»: accents are not folded')
eq(L.matchesTabQuery({ name: 'résumé.pdf', path: 'C:\\résumé.pdf' }, 'resume'), false, 'nor «é» to «e»')

// The split between names that begin alike still cuts the NAME where they
// part, also when a folded character is longer than the original («İ» is two
// code units folded, «ﬁ» two letters)
{
  const [a, b] = labels('C:\\a\\İstanbul İktisat Dergisi 2019.pdf', 'C:\\a\\İstanbul İktisat Dergisi 2021.pdf')
  eq([a.head + a.tail, b.head + b.tail], ['İstanbul İktisat Dergisi 2019', 'İstanbul İktisat Dergisi 2021'], 'head + tail is still the whole name')
  eq([a.tail, b.tail], ['2019', '2021'], 'and the cut falls where they part')
}
{
  const [a] = labels('C:\\a\\\uFB01nance and growth 2019.pdf', 'C:\\a\\\uFB01nance and growth 2021.pdf')
  eq(a.tail, '2019', 'a ligature in the shared part does not move the cut')
}

if (failures > 0) {
  console.error(`\n${failures} failure(s)`)
  process.exit(1)
}
console.log('tab-labels: all checks passed')
