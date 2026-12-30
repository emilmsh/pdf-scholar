// Proof for the table of contents following the reader
// (src/shared/outline-follow.ts): which entry a place in the document belongs
// to, the branch being read opening and the one left folding, a fold made by
// hand holding against that until the reading has been through it, and nothing
// folding while the pointer is among the rows.
//
// Run: node scripts/test-outline-follow.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../src/shared/outline-follow.ts', import.meta.url))
const out = join(mkdtempSync(join(tmpdir(), 'outline-')), 'outline.mjs')
await build({ entryPoints: [SRC], outfile: out, format: 'esm', bundle: false, logLevel: 'silent' })
const M = await import(pathToFileURL(out).href)

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  (' + detail + ')' : ''}`)
  if (!cond) failures++
}
const open = (f, ids) => ids.filter((id) => M.isUnfolded(f, id)).join(' ')
const ALL = ['0', '0.0', '1', '1.0', '1.1', '1.1.0', '2']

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
  check('the way down to an entry', M.outlineTrail('2.0.11').join(' ') === '2 2.0 2.0.11' && M.outlineTrail(null).length === 0)
}

// ---- following
{
  let f = M.followReading(M.NO_FOLDS, '1.1.0', false)
  check('the branch being read is open, all the way down', open(f, ALL) === '1 1.1 1.1.0')
  check('the same place again changes nothing (same object)', M.followReading(f, '1.1.0', false) === f)
  f = M.followReading(f, '2', false)
  check('moved on: the old branch folds, the new one opens', open(f, ALL) === '2')
  check('above the first heading: all folded', open(M.followReading(f, null, false), ALL) === '')
}

// ---- a pointer among the rows
{
  let f = M.followReading(M.NO_FOLDS, '0.0', false)
  f = M.followReading(f, '1.0', true)
  check('pointer in the list: the new branch opens, nothing folds', open(f, ALL) === '0 0.0 1 1.0')
  check('pointer gone: now it folds', open(M.followReading(f, '1.0', false), ALL) === '1 1.0')
}

// ---- by hand
{
  let f = M.followReading(M.NO_FOLDS, '0', false)
  f = M.foldByHand(f, '1', true)
  f = M.followReading(f, '2', false)
  check('opened by hand elsewhere: stays open as the reading moves', open(f, ALL) === '1 2')
  f = M.followReading(f, '1.0', false)
  f = M.followReading(f, '2', false)
  check('…until the reading has been through it', open(f, ALL) === '2')

  f = M.followReading(M.NO_FOLDS, '1.0', false)
  f = M.foldByHand(f, '1', false)
  check('shut by hand where one reads: shut', !M.isUnfolded(f, '1'))
  f = M.followReading(f, '1.1', false)
  check('…also in the branch\'s next section', !M.isUnfolded(f, '1'))
  f = M.followReading(M.followReading(f, '2', false), '1.0', false)
  check('…and open again on the next visit', M.isUnfolded(f, '1'))

  f = M.followReading(M.NO_FOLDS, '1', false)
  const back = M.foldByHand(M.foldByHand(f, '1', false), '1', true)
  check('shut and opened again leaves nothing behind', back.byHand.size === 0 && M.isUnfolded(back, '1'))
  check('asked for what it already is: the same object', M.foldByHand(f, '1', true) === f)
}

console.log(failures ? `\n${failures} failed` : '\nall passed')
process.exit(failures ? 1 : 0)
