// The command palette's search and its memory — src/shared/palette.ts.
//
// What a reader types is a guess at a name, so the order is most of what is
// held here: the name before a synonym, a beginning before a middle, what was
// run last first among equals — and a hit whose reason cannot be seen must at
// least be the beginning of a word.
// Run: node scripts/test-palette.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../src/shared/palette.ts', import.meta.url))
const out = join(mkdtempSync(join(tmpdir(), 'palette-')), 'palette.mjs')
await build({ entryPoints: [SRC], outfile: out, format: 'esm', bundle: true, logLevel: 'silent' })
const P = await import(pathToFileURL(out).href)

let failures = 0
function eq(got, want, msg) {
  const g = JSON.stringify(got)
  const w = JSON.stringify(want)
  if (g !== w) {
    failures++
    console.error(`  ✗ ${msg}\n      got  ${g}\n      want ${w}`)
  }
}

const items = [
  { id: 'print', group: 'Fil', label: 'Skriv ut', aliases: 'Print utskrift' },
  { id: 'margin', group: 'Visning', label: 'Vis kommentarer i margen', aliases: 'Show comments in the margin' },
  { id: 'hide', group: 'Visning', label: 'Vis eller skjul merknadene', aliases: 'Show or hide annotations' },
  { id: 'cycle', group: 'Visning', label: 'Bytt mellom lys og mørk', aliases: 'Switch between light and dark' },
  { id: 'mode', group: 'Innstilling', label: 'Lys eller mørk', aliases: 'Light or dark tema system' },
  { id: 'pen', group: 'Verktøy', label: 'Penn', aliases: 'Pen tegne' },
  { id: 'open', group: 'Fil', label: 'Åpne PDF', aliases: 'Open PDF' }
]
const ids = (q, recent = []) => P.searchPalette(items, q, recent).map((h) => h.item.id)
const marks = (q, id) => {
  const h = P.searchPalette(items, q, []).find((x) => x.item.id === id)
  return h?.marks.map(([a, b]) => h.item.label.slice(a, b))
}

// Nothing typed: everything, what was run last on top in the order it was run
eq(ids(''), items.map((i) => i.id), 'nothing typed gives everything in its own order')
eq(ids('  ', ['pen', 'print']).slice(0, 4), ['pen', 'print', 'margin', 'hide'], 'last run stands on top')
eq(ids('', ['gone', 'pen'])[0], 'pen', 'a remembered command that is not offered now is passed over')

// Where in the name
eq(ids('lys'), ['mode', 'cycle'], 'the name that begins with it comes first')
eq(ids('lys', ['cycle']), ['mode', 'cycle'], 'having run another does not outrank a better hit')
eq(ids('vis', ['hide']), ['hide', 'margin', 'cycle'], 'among equals the last run comes first; a hit in the group alone stands last')
eq(ids('margen vis'), ['margin'], 'words in any order')
eq(ids('mørk lys'), ['cycle', 'mode'], 'every word must be there')
eq(ids('lys xyz'), [], 'one word that is nowhere is no hit')
eq(ids('ÅPNE'), ['open'], 'case is folded, æøå too')
eq(ids('apne'), [], '«å» is not «a»')
eq(ids('nn'), ['pen'], 'a middle of the name is found')

// Initials, as in VS Code
eq(ids('vkm'), ['margin'], 'the first letters of the words of the name')
eq(marks('vkm', 'margin'), ['V', 'k', 'm'], 'and those letters are marked')
eq(ids('vesm'), ['hide'], 'the first letters of every word')
eq(ids('mkv'), [], 'initials in their order only')

// The other names
eq(ids('utskrift'), ['print'], 'a synonym')
eq(ids('annotations'), ['hide'], 'the English name')
eq(ids('system'), ['mode'], 'a word for what it does')
eq(ids('nnotations'), [], 'a middle of a word nobody sees is no hit')
eq(ids('pen'), ['pen'], 'pen')
eq(ids('open')[0], 'open', 'English for a Norwegian name')
eq(ids('visning margen'), ['margin'], 'the group beside the name counts')
eq(marks('visning margen', 'margin'), ['margen'], 'and only what stands in the name is marked')

// Marks
eq(marks('margen vis', 'margin'), ['Vis', 'margen'], 'marked in the order they stand')
eq(P.searchPalette([{ id: 'x', group: '', label: 'ﬁl åpen' }], 'fil', [])[0].marks, [], 'a name folding makes longer is found and not marked')
eq(ids('.*('), [], 'signs are literal')

// Memory
eq(P.rememberRun(['a', 'b'], 'b'), ['b', 'a'], 'run again moves to the front')
eq(P.rememberRun(['a', 'b', 'c', 'd', 'e', 'f'], 'g'), ['g', 'a', 'b', 'c', 'd', 'e'], 'the oldest goes')
eq(P.recentRuns(['a', 'a', 1, null, '', 'x'.repeat(200), 'b']), ['a', 'b'], 'junk in the store')
eq(P.recentRuns({ a: 1 }), [], 'not a list')

if (failures) {
  console.error(`\n${failures} check(s) failed`)
  process.exit(1)
}
console.log('palette: all good')
