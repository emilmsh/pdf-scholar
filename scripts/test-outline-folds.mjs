// Proof for the table of contents' rules (src/shared/outline-folds.ts): which
// entry a place in the document belongs to, and the folds, one at a time and all
// at once.
//
// Run: node scripts/test-outline-folds.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../src/shared/outline-folds.ts', import.meta.url))
const out = join(mkdtempSync(join(tmpdir(), 'outline-')), 'outline.mjs')
await build({ entryPoints: [SRC], outfile: out, format: 'esm', bundle: false, logLevel: 'silent' })
const M = await import(pathToFileURL(out).href)

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  (' + detail + ')' : ''}`)
  if (!cond) failures++
}

// ---- which entry
{
  const spots = [
    { id: '0', top: 100 },
    { id: '1', top: 900 },
    { id: '1.0', top: 900 },
    { id: '1.1', top: 1400 },
    { id: '2', top: 2000 }
  ]
  check('above the first heading: none', M.sectionAt(spots, 99) === null)
  check('at a heading: that one', M.sectionAt(spots, 100) === '0')
  check('between two: the one passed', M.sectionAt(spots, 1999) === '1.1')
  check('a chapter and its first section at one place: the section', M.sectionAt(spots, 950) === '1.0')
  check('past the last: the last', M.sectionAt(spots, 1e6) === '2')
  check('an outline out of page order goes by place, not by order', M.sectionAt([{ id: '0', top: 500 }, { id: '1', top: 50 }], 600) === '0')
  check('no entries: none', M.sectionAt([], 10) === null)
}

// ---- folds
{
  const leaf = { items: [] }
  const nodes = [{ items: [leaf] }, leaf, { items: [leaf, { items: [leaf] }] }]
  const list = (f) => [...f].join(' ')
  const none = new Set()
  check('the entries with something under them, every level', M.outlineBranches(nodes).join(' ') === '0 2 2.1')
  const all = M.toggleAll(nodes, none)
  check('all folded: the button opens every level', list(all) === '0 2 2.1')
  check('…and again folds them all', M.toggleAll(nodes, all).size === 0)
  check('one chapter open: the button folds', M.toggleAll(nodes, new Set(['2'])).size === 0)
  check('a branch open inside a folded chapter is not open on screen', !M.anyUnfolded(nodes, new Set(['2.1'])) && M.toggleAll(nodes, new Set(['2.1'])).size === 3)
  check('one opened, one folded', list(M.withFold(none, '2', true)) === '2' && list(M.withFold(all, '0', false)) === '2 2.1')
  check('asked for what it already is: the same object', M.withFold(all, '0', true) === all)
}

console.log(failures ? `\n${failures} failed` : '\nall passed')
process.exit(failures ? 1 : 0)
