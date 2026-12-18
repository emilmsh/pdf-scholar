// Locked scrolling between the split columns (src/renderer/src/scroll-sync.ts,
// issue #221): a column's place as a continuous document position and back,
// on layouts the viewer itself builds (rotation.ts's buildRows) — continuous,
// spread, cover page, paged, different zooms and page counts.
// Run: node scripts/test-scroll-sync.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'scroll-sync-'))
async function load(rel, name) {
  const out = join(dir, `${name}.mjs`)
  await build({
    entryPoints: [fileURLToPath(new URL(rel, import.meta.url))],
    outfile: out,
    format: 'esm',
    bundle: true,
    platform: 'neutral',
    logLevel: 'silent'
  })
  return import(pathToFileURL(out).href)
}
const S = await load('../src/renderer/src/scroll-sync.ts', 'scroll-sync')
const R = await load('../src/renderer/src/rotation.ts', 'rotation')

let failures = 0
function ok(cond, msg) {
  if (!cond) {
    failures++
    console.error(`  ✗ ${msg}`)
  }
}
const near = (a, b, eps = 1e-6) => a !== null && b !== null && Math.abs(a - b) <= eps

const A4 = { w: 595, h: 842 }
const LETTER = { w: 612, h: 792 }
const opts = { containerWidth: 900, pageGap: 12, padTop: 16, padBottom: 40, sidePad: 24, spreadGap: 8 }
const lay = (sizes, scale, spread = false, extra = {}, cover = false) =>
  R.buildRows(sizes, scale, 0, spread, { ...opts, ...extra }, cover)
const pos = (l, y) => S.docPosition(l.rows, l.total, y)
const top = (l, p, whole) => S.scrollTopFor(l.rows, l.total, p, whole)

// 1. Empty layouts give nothing
ok(S.docPosition([], 0, 0) === null, 'empty layout has no position')
ok(S.scrollTopFor([], 0, 1) === null, 'empty layout has no scrollTop')

// 2. Continuous, monotonic, 0 at the top, the page count at the end
{
  const l = lay(Array(10).fill(A4), 1.2)
  ok(pos(l, 0) === 0, 'the very top is position 0')
  ok(near(pos(l, l.tops[3]), 3), 'a page top is its index')
  ok(near(pos(l, l.total), 10), 'the end is the page count')
  let prev = -1
  let maxStep = 0
  for (let y = 0; y <= l.total; y += 3) {
    const p = pos(l, y)
    ok(p >= prev, `monotonic at y=${y}`)
    if (prev >= 0) maxStep = Math.max(maxStep, p - prev)
    prev = p
  }
  // No jump anywhere: 3 px never moves more than 3 px' worth of a page
  ok(maxStep < 3 / (l.heights[0] * 0.9), `continuous (largest step ${maxStep})`)
  // Inverse
  for (let y = 0; y <= l.total; y += 37) ok(near(top(l, pos(l, y)), y, 1e-6), `round trip at y=${y}`)
  // Clamped at both ends
  ok(top(l, -5) === 0, 'a negative position is the top')
  ok(near(top(l, 99), l.total), 'past the end is the end')
  ok(pos(l, -40) === 0, 'a negative scrollTop is the top')
}

// 3. The same position means the same place at two zooms and page sizes
{
  const a = lay(Array(12).fill(A4), 1.6)
  const b = lay(Array(12).fill(LETTER), 0.7)
  for (const p of [0, 0.5, 3, 4.25, 11.9]) {
    const ya = top(a, p)
    const yb = top(b, p)
    ok(near(pos(a, ya), p) && near(pos(b, yb), p), `position ${p} in both columns`)
  }
  // A page top lands on that page's top in the other column too
  ok(near(top(b, pos(a, a.tops[5])), b.tops[5]), 'page 6 top ↔ page 6 top')
}

// 4. Spread and cover page: a row of two pages spans two positions
{
  const l = lay(Array(9).fill(A4), 0.6, true, {}, true)
  ok(l.rows[1].pages.length === 2, 'fixture: the second row is a pair')
  ok(near(pos(l, l.rows[1].top), 1), 'the pair 2–3 starts at index 1')
  ok(near(pos(l, l.rows[2].top), 3), 'the next pair starts at index 3')
  // A single-page column following a spread column lands on the left page
  const single = lay(Array(9).fill(A4), 1)
  ok(near(top(single, pos(l, l.rows[2].top)), single.tops[3]), 'spread → single: same left page')
  for (let y = 0; y <= l.total; y += 41) ok(near(top(l, pos(l, y)), y, 1e-6), `spread round trip at y=${y}`)
}

// 5. Paged: `whole` lands on slot tops only
{
  const l = lay(Array(6).fill(A4), 0.8, false, { pagedHeight: 900 })
  const slots = new Set(l.rows.map((r, i) => (i === 0 ? 0 : r.top)))
  for (const p of [0, 0.4, 0.6, 2.49, 2.51, 5.9, 7]) {
    const y = top(l, p, true)
    ok(slots.has(y), `paged: position ${p} lands on a slot top (got ${y})`)
  }
  ok(top(l, 2.51, true) === l.rows[3].top, 'paged: rounds to the nearest page')
  ok(top(l, 7, true) === l.rows[5].top, 'paged: past the end is the last slot, not past it')
  ok(near(pos(l, l.rows[4].top), 4), 'paged: a slot top is a whole number')
}

// 6. Different page counts: the lock's difference survives, the end clamps
{
  const a = lay(Array(20).fill(A4), 1)
  const b = lay(Array(8).fill(A4), 1)
  const delta = 1 // b has a cover page more
  const yb = top(b, pos(a, a.tops[2]) + delta)
  ok(near(yb, b.tops[3]), 'a delta of one page puts page 4 beside page 3')
  ok(near(top(b, pos(a, a.tops[15]) + delta), b.total), 'the shorter column stops at its end')
}

if (failures) {
  console.error(`\n${failures} failure(s)`)
  process.exit(1)
}
console.log('scroll-sync: all checks passed')
