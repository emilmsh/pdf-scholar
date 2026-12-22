// Round-trip proof for src/renderer/src/rotation.ts — MUST pass before any UI
// is wired to these transforms (a missed conversion = corrupted PDF coords).
// Run: node spike-rotation.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../src/renderer/src/rotation.ts', import.meta.url))

// esbuild strips the type-only import and emits ESM we can import directly
const dir = mkdtempSync(join(tmpdir(), 'rot-spike-'))
const out = join(dir, 'rotation.mjs')
await build({
  entryPoints: [SRC],
  outfile: out,
  format: 'esm',
  bundle: false,
  logLevel: 'silent'
})
const R = await import(pathToFileURL(out).href)

let failures = 0
const EPS = 1e-9
function ok(cond, msg) {
  if (!cond) {
    failures++
    console.error('  ✗ ' + msg)
  }
}
function close(a, b, msg) {
  ok(Math.abs(a - b) < EPS, `${msg} (got ${a}, want ${b})`)
}

const ROTS = [0, 90, 180, 270]
// A few page sizes incl. portrait, landscape and non-integer
const SIZES = [
  { pw: 612, ph: 792 },
  { pw: 800, ph: 600 },
  { pw: 595.32, ph: 841.92 }
]
// Test points as fractions of each page (so they stay inside the page box)
const FRACS = [
  [0, 0],
  [0.02, 0.03],
  [0.5, 0.5],
  [0.999, 0.999]
]

console.log('1) point round-trip: viewPointToPage(pagePointToView(p)) === p')
for (const { pw, ph } of SIZES) {
  for (const rot of ROTS) {
    for (const [fx, fy] of FRACS) {
      const px = fx * pw
      const py = fy * ph
      const [vx, vy] = R.pagePointToView(px, py, pw, ph, rot)
      const [bx, by] = R.viewPointToPage(vx, vy, pw, ph, rot)
      close(bx, px, `pt x rot${rot} size ${pw}x${ph} p(${px},${py})`)
      close(by, py, `pt y rot${rot} size ${pw}x${ph} p(${px},${py})`)
      // view point must lie inside the view box
      const vs = R.viewSize(pw, ph, rot)
      ok(vx >= -EPS && vx <= vs.w + EPS && vy >= -EPS && vy <= vs.h + EPS,
        `view pt in-bounds rot${rot} v(${vx},${vy}) box ${vs.w}x${vs.h}`)
    }
  }
}

console.log('2) rect round-trip: viewRectToPage(pageRectToView(q)) === q')
const RECTS = [
  { x: 0, y: 0, w: 100, h: 40 },
  { x: 50.5, y: 120.25, w: 200, h: 18 },
  { x: 300, y: 700, w: 250, h: 60 }
]
for (const { pw, ph } of SIZES) {
  for (const rot of ROTS) {
    for (const q of RECTS) {
      const v = R.pageRectToView(q, pw, ph, rot)
      const b = R.viewRectToPage(v, pw, ph, rot)
      close(b.x, q.x, `rect x rot${rot} q(${q.x},${q.y})`)
      close(b.y, q.y, `rect y rot${rot} q(${q.x},${q.y})`)
      close(b.w, q.w, `rect w rot${rot} q(${q.x},${q.y})`)
      close(b.h, q.h, `rect h rot${rot} q(${q.x},${q.y})`)
      // width/height swap for 90/270
      if (rot === 90 || rot === 270) {
        close(v.w, q.h, `rect w-swap rot${rot}`)
        close(v.h, q.w, `rect h-swap rot${rot}`)
      } else {
        close(v.w, q.w, `rect w-keep rot${rot}`)
        close(v.h, q.h, `rect h-keep rot${rot}`)
      }
    }
  }
}

console.log('3) svgRotationTransform matches pagePointToView for corners')
function applyMatrix(m, x, y) {
  // "matrix(a b c d e f)" or "" (identity)
  if (!m) return [x, y]
  const [a, b, c, d, e, f] = m.slice(7, -1).split(/\s+/).map(Number)
  return [a * x + c * y + e, b * x + d * y + f]
}
for (const { pw, ph } of SIZES) {
  for (const rot of ROTS) {
    const m = R.svgRotationTransform(pw, ph, rot)
    for (const [px, py] of [[0, 0], [pw, 0], [pw, ph], [0, ph], [pw / 2, ph / 3]]) {
      const [mx, my] = applyMatrix(m, px, py)
      const [vx, vy] = R.pagePointToView(px, py, pw, ph, rot)
      close(mx, vx, `svg x rot${rot} corner(${px},${py})`)
      close(my, vy, `svg y rot${rot} corner(${px},${py})`)
    }
  }
}

console.log('4) viewDeltaToPage matches viewPointToPage difference')
for (const rot of ROTS) {
  const pw = 612, ph = 792
  const base = [30, 40]
  const moved = [30 + 12, 40 + 7] // view-space delta (12, 7)
  const pBase = R.viewPointToPage(base[0], base[1], pw, ph, rot)
  const pMoved = R.viewPointToPage(moved[0], moved[1], pw, ph, rot)
  const d = R.viewDeltaToPage(12, 7, rot)
  close(d.dx, pMoved[0] - pBase[0], `delta dx rot${rot}`)
  close(d.dy, pMoved[1] - pBase[1], `delta dy rot${rot}`)
}

console.log('5) buildRows: single vs spread grouping + totals')
{
  const sizes = [
    { w: 600, h: 800 },
    { w: 600, h: 800 },
    { w: 600, h: 800 }
  ]
  const opts = { containerWidth: 1000, pageGap: 16, padTop: 28, padBottom: 28, sidePad: 64, spreadGap: 24 }
  const single = R.buildRows(sizes, 1, 0, false, opts)
  ok(single.rows.length === 3, `single rows=3 (got ${single.rows.length})`)
  ok(single.rows.every((r) => r.pages.length === 1), 'single: one page per row')
  // total = 28 + 3*800 + 2*16 + 28
  close(single.total, 28 + 3 * 800 + 2 * 16 + 28, 'single total')

  const spread = R.buildRows(sizes, 1, 0, true, opts)
  ok(spread.rows.length === 2, `spread rows=2 (got ${spread.rows.length})`)
  ok(spread.rows[0].pages.length === 2 && spread.rows[1].pages.length === 1, 'spread: [2,1] pages')
  // left page of first row is index 0, right is index 1, centred within contentWidth
  ok(spread.lefts[1] > spread.lefts[0], 'spread: page 2 right of page 1')

  // rotated 90: view width/height swap → row height uses swapped dims
  const rot90 = R.buildRows(sizes, 1, 90, false, opts)
  close(rot90.heights[0], 600, 'rot90 single row page height = pw')
  close(rot90.widths[0], 800, 'rot90 single row page width = ph')
}

console.log('6) buildRows cover mode: page 1 alone, pairs 2-3, 4-5 …')
{
  const opts = { containerWidth: 1000, pageGap: 16, padTop: 28, padBottom: 28, sidePad: 64, spreadGap: 24 }
  const page = { w: 600, h: 800 }
  const mk = (n) => Array.from({ length: n }, () => page)

  // 5 pages → [1], [2,3], [4,5]
  const five = R.buildRows(mk(5), 1, 0, true, opts, true)
  ok(five.rows.length === 3, `cover 5p rows=3 (got ${five.rows.length})`)
  ok(
    five.rows.map((r) => r.pages.length).join(',') === '1,2,2',
    'cover 5p: [1,2,2] pages per row'
  )
  ok(
    five.rows[1].pages[0].index === 1 && five.rows[1].pages[1].index === 2,
    'cover 5p: second row is pages 2-3'
  )
  // the lone cover centres in the content column like any single-page row
  close(five.lefts[0], (five.contentWidth - five.widths[0]) / 2, 'cover page centred')

  // 4 pages → [1], [2,3], [4]: a trailing odd page stays alone
  const four = R.buildRows(mk(4), 1, 0, true, opts, true)
  ok(
    four.rows.map((r) => r.pages.length).join(',') === '1,2,1',
    'cover 4p: [1,2,1] pages per row'
  )

  // degenerate sizes never break the grouping
  ok(R.buildRows(mk(1), 1, 0, true, opts, true).rows.length === 1, 'cover 1p: one row')
  ok(
    R.buildRows(mk(2), 1, 0, true, opts, true).rows.map((r) => r.pages.length).join(',') === '1,1',
    'cover 2p: two single rows'
  )

  // cover=false keeps the strict 1-2, 3-4 pairing untouched
  const plain = R.buildRows(mk(4), 1, 0, true, opts, false)
  ok(
    plain.rows.map((r) => r.pages.length).join(',') === '2,2',
    'no cover: strict pairs unchanged'
  )

  // spreadRow (the shared grouping rule) agrees with the layout for every page
  for (const n of [1, 2, 3, 4, 5, 6]) {
    for (const cover of [false, true]) {
      const lay = R.buildRows(mk(n), 1, 0, true, opts, cover)
      for (let i = 0; i < n; i++) {
        const row = lay.rows.find((r) => r.pages.some((p) => p.index === i))
        const expect = row.pages.map((p) => p.index).join(',')
        const got = R.spreadRow(i, n, cover).join(',')
        ok(got === expect, `spreadRow(${i}, n=${n}, cover=${cover}) = [${expect}] (got [${got}])`)
      }
    }
  }
}

console.log('7) flipTarget: page turns move one layout row, never rewrap, never wrap around')
{
  const opts = { containerWidth: 1000, pageGap: 16, padTop: 28, padBottom: 28, sidePad: 64, spreadGap: 24 }
  const page = { w: 600, h: 800 }
  const mk = (n) => Array.from({ length: n }, () => page)

  // Single mode: plain ±1, null at the ends
  ok(R.flipTarget(2, 1, 10, false, false) === 3, 'single: 3 → 4')
  ok(R.flipTarget(2, -1, 10, false, false) === 1, 'single: 3 → 2')
  ok(R.flipTarget(0, -1, 10, false, false) === null, 'single: no turn before page 1')
  ok(R.flipTarget(9, 1, 10, false, false) === null, 'single: no turn past the last page')
  ok(R.flipTarget(0, 1, 0, false, false) === null, 'empty document: no turn')

  // Spread, no cover (rows 0-1, 2-3, 4): a turn moves a whole spread and lands
  // on the row's FIRST page, from either page of the current row
  ok(R.flipTarget(0, 1, 5, true, false) === 2, 'spread: row 1-2 → row 3-4')
  ok(R.flipTarget(1, 1, 5, true, false) === 2, 'spread: right page turns the same spread')
  ok(R.flipTarget(2, -1, 5, true, false) === 0, 'spread: row 3-4 → row 1-2')
  ok(R.flipTarget(4, -1, 5, true, false) === 2, 'spread: lone last page → row 3-4')
  ok(R.flipTarget(4, 1, 5, true, false) === null, 'spread: no turn past the last row')
  ok(R.flipTarget(1, -1, 5, true, false) === null, 'spread: no turn before the first row')

  // Cover mode (rows 1 | 2-3 | 4-5): the pairing survives every turn
  ok(R.flipTarget(0, 1, 5, true, true) === 1, 'cover: cover → row 2-3')
  ok(R.flipTarget(1, 1, 5, true, true) === 3, 'cover: row 2-3 → row 4-5')
  ok(R.flipTarget(2, 1, 5, true, true) === 3, 'cover: from page 3 too')
  ok(R.flipTarget(3, -1, 5, true, true) === 1, 'cover: row 4-5 → row 2-3')
  ok(R.flipTarget(1, -1, 5, true, true) === 0, 'cover: row 2-3 → cover')
  ok(R.flipTarget(3, 1, 5, true, true) === null, 'cover: no turn past the last row')

  // Against the layout itself: for every document shape, turning forward walks
  // the rows buildRows draws, first page by first page — and next-then-prev
  // always returns to the same row start (turns are involutive at row level)
  for (const n of [1, 2, 3, 4, 5, 6, 7]) {
    for (const spread of [false, true]) {
      for (const cover of spread ? [false, true] : [false]) {
        const lay = R.buildRows(mk(n), 1, 0, spread, opts, cover)
        const starts = lay.rows.map((r) => r.pages[0].index)
        for (let r = 0; r < starts.length; r++) {
          const fwd = R.flipTarget(starts[r], 1, n, spread, cover)
          const want = r + 1 < starts.length ? starts[r + 1] : null
          ok(fwd === want, `walk n=${n} spread=${spread} cover=${cover} row ${r}: fwd ${fwd} want ${want}`)
          if (fwd !== null) {
            const back = R.flipTarget(fwd, -1, n, spread, cover)
            ok(back === starts[r], `roundtrip n=${n} spread=${spread} cover=${cover} row ${r}`)
          }
        }
      }
    }
  }
}

console.log('8) buildRows paged: every row in a slot of its own, a viewport apart')
{
  const opts = { containerWidth: 1000, pageGap: 16, padTop: 10, padBottom: 10, sidePad: 8, spreadGap: 24 }
  const VH = 900
  const page = { w: 600, h: 800 }
  const land = { w: 800, h: 600 }
  const mk = (n) => Array.from({ length: n }, () => page)

  // The continuous layout is untouched by the option's absence
  const plain = R.buildRows(mk(3), 1, 0, false, opts)
  const zero = R.buildRows(mk(3), 1, 0, false, { ...opts, pagedHeight: 0 })
  ok(JSON.stringify(plain) === JSON.stringify(zero), 'pagedHeight 0 = the continuous layout, exactly')

  for (const spread of [false, true]) {
    for (const cover of spread ? [false, true] : [false]) {
      const sizes = [page, land, page, page, land]
      const lay = R.buildRows(sizes, 1, 0, spread, { ...opts, pagedHeight: VH }, cover)
      const tag = `spread=${spread} cover=${cover}`
      close(lay.rows[0].top, 0, `${tag}: the first slot starts at the top`)
      for (let r = 0; r < lay.rows.length; r++) {
        const row = lay.rows[r]
        ok(row.height >= VH, `${tag} row ${r}: slot at least a viewport tall (got ${row.height})`)
        if (r > 0) close(row.top, lay.rows[r - 1].top + lay.rows[r - 1].height, `${tag} row ${r}: slots touch`)
        for (const p of row.pages) {
          // centred in the slot, inside its margins
          close(p.top - row.top, (row.height - p.height) / 2, `${tag} page ${p.index + 1}: centred in its slot`)
          ok(p.top >= row.top + 10 - 1e-9 && p.top + p.height <= row.top + row.height - 10 + 1e-9,
            `${tag} page ${p.index + 1}: keeps the margin`)
        }
      }
      const last = lay.rows[lay.rows.length - 1]
      close(lay.total, last.top + last.height, `${tag}: total is the slots and nothing else`)
      // A neighbour never shows: a viewport-tall window starting at a slot's
      // top holds pages of that slot only
      for (const row of lay.rows) {
        const seen = lay.tops
          .map((t, i) => ({ i, t, b: t + lay.heights[i] }))
          .filter((p) => p.b > row.top && p.t < row.top + VH)
          .map((p) => p.i)
        const own = row.pages.map((p) => p.index)
        ok(seen.every((i) => own.includes(i)), `${tag}: the slot at ${row.top} shows only its own pages (${seen})`)
      }
    }
  }

  // Zoomed in: a row taller than the viewport gets its height plus the margins
  const big = R.buildRows(mk(2), 2, 0, false, { ...opts, pagedHeight: VH })
  close(big.rows[0].height, 1600 + 20, 'zoomed in: the slot is the page plus its margins')
  close(big.tops[1], big.rows[1].top + 10, 'zoomed in: the next page starts a margin into its own slot')

  // A fitted page (rounding a hair over the viewport) takes exactly the viewport
  const fit = (VH - 20) / 800 + 1e-7
  const fitted = R.buildRows(mk(2), fit, 0, false, { ...opts, pagedHeight: VH })
  close(fitted.rows[0].height, VH, 'a page fitted to a hair over still gets exactly one viewport')

  // The page turn walks slot by slot just as it walks rows
  const lay = R.buildRows(mk(5), 1, 0, true, { ...opts, pagedHeight: VH }, true)
  const starts = lay.rows.map((r) => r.pages[0].index)
  ok(starts.join(',') === '0,1,3', `paged cover spread rows ${starts}`)
  ok(R.flipTarget(1, 1, 5, true, true) === 3, 'paged: flipTarget unchanged')
}

console.log('9) buildRows on whole device pixels (issue #53: fuzzy text at most zoom levels)')
{
  // An A4 page at 100 % on a 1.5× screen: 595.28 CSS px is 892.92 device
  // pixels, and centred in a 1000 px column its left edge is 202.36 CSS px =
  // 303.54 device pixels. Unsnapped, the canvas bitmap (an integer) is
  // stretched over a fractional box and every glyph is resampled.
  const a4 = [{ w: 595.28, h: 841.89 }, { w: 595.28, h: 841.89 }, { w: 595.28, h: 841.89 }]
  const opts = { containerWidth: 1000, pageGap: 10, padTop: 10, padBottom: 10, sidePad: 64, spreadGap: 24 }
  const onGrid = (v, dpr) => Math.abs(v * dpr - Math.round(v * dpr)) < 1e-6
  const unsnapped = R.buildRows(a4, 1, 0, false, opts)
  ok(!onGrid(unsnapped.lefts[0], 1.5), `without the ratio the left edge is fractional (${unsnapped.lefts[0] * 1.5} device px)`)
  ok(!onGrid(unsnapped.widths[0], 1.5), 'without the ratio the width is fractional')
  for (const dpr of [1, 1.25, 1.5, 1.75, 2]) {
    for (const spread of [false, true]) {
      for (const paged of [0, 700.4]) {
        const lay = R.buildRows(a4, 1.137, 0, spread, { ...opts, devicePixelRatio: dpr, ...(paged ? { pagedHeight: paged } : {}) })
        const tag = `dpr ${dpr}${spread ? ' spread' : ''}${paged ? ' paged' : ''}`
        ok(lay.lefts.every((v) => onGrid(v, dpr)), `${tag}: every left on a device pixel`)
        ok(lay.tops.every((v) => onGrid(v, dpr)), `${tag}: every top on a device pixel`)
        ok(lay.widths.every((v) => onGrid(v, dpr)), `${tag}: every width on a device pixel`)
        ok(lay.heights.every((v) => onGrid(v, dpr)), `${tag}: every height on a device pixel`)
        ok(lay.rows.every((r) => onGrid(r.top, dpr) && onGrid(r.height, dpr)), `${tag}: every slot on a device pixel`)
        ok(onGrid(lay.total, dpr), `${tag}: the total on a device pixel`)
        // Snapping moves nothing further than one device pixel: a size by
        // half of one, and an edge that depends on a snapped size (the centred
        // left, the right page of a spread) by half of one more
        const ref = R.buildRows(a4, 1.137, 0, spread, { ...opts, ...(paged ? { pagedHeight: paged } : {}) })
        const drift = Math.max(
          ...lay.lefts.map((v, i) => Math.abs(v - ref.lefts[i])),
          ...lay.widths.map((v, i) => Math.abs(v - ref.widths[i])),
          ...lay.heights.map((v, i) => Math.abs(v - ref.heights[i]))
        )
        ok(drift <= 1 / dpr + 1e-9, `${tag}: no edge moved more than one device pixel (${drift.toFixed(4)})`)
        if (paged) {
          // The slots still touch and still hold their pages
          ok(lay.rows.every((r, i) => i === 0 || Math.abs(lay.rows[i - 1].top + lay.rows[i - 1].height - r.top) < 1e-6), `${tag}: slots touch`)
          ok(lay.rows.every((r) => r.pages.every((p) => p.top >= r.top - 1e-6 && p.top + p.height <= r.top + r.height + 1e-6)), `${tag}: pages inside their slots`)
        }
      }
    }
  }
  // A ratio of 1 is the unsnapped layout rounded to whole CSS pixels — and a
  // layout at 1 with integer page sizes is byte-identical to the unsnapped one
  const ints = [{ w: 600, h: 800 }, { w: 600, h: 800 }]
  const plain = R.buildRows(ints, 1, 0, false, opts)
  const one = R.buildRows(ints, 1, 0, false, { ...opts, devicePixelRatio: 1 })
  ok(JSON.stringify(plain) === JSON.stringify(one), 'dpr 1 with whole-pixel pages changes nothing')
  // The margin gutter shift is snapped too (322 CSS px is 402.5 device px at 1.25×)
  const shifted = R.shiftLayoutX(R.buildRows(a4, 1, 0, false, { ...opts, devicePixelRatio: 1.25 }), 322, 1.25)
  ok(shifted.lefts.every((v) => onGrid(v, 1.25)), 'a shifted layout stays on the grid')
  ok(Math.abs(R.snapToDevicePixels(213.86, 1.5) * 1.5 - 321) < 1e-9, 'snapToDevicePixels: 213.86 CSS px at 1.5× → 321 device px')
  ok(R.snapToDevicePixels(213.86, undefined) === 213.86, 'snapToDevicePixels without a ratio is the identity')
}

console.log('10) the column reaches sideways only for the rows in view (issue #225)')
{
  // Four portrait pages and one landscape sheet among them, in a 1000 px
  // window. The sheet makes the column 1692 px wide for every page: the
  // portrait pages, which fit the window twice over, sat 346 px off centre
  // and could be scrolled out of view.
  const A4 = { w: 595, h: 842 }
  const A3L = { w: 1684, h: 1191 }
  const CW = 1000
  const PAD = 8
  const opts = { containerWidth: CW, pageGap: 16, padTop: 10, padBottom: 10, sidePad: PAD, spreadGap: 4 }
  const mixedSizes = [A4, A4, A3L, A4, A4]
  // Does a row in the band [top, top + h) make the column wider than the window?
  const wideInView = (l, top, h, cw) => R.columnReach(l, R.widestInView(l, top, h), cw, PAD) > cw
  const lay = R.buildRows(mixedSizes, 1, 0, false, opts)
  ok(lay.contentWidth === A3L.w + PAD, 'the whole column is as wide as its widest row')
  ok(R.columnIsMixed(lay, CW, PAD), 'some rows are narrower than the column: the reach depends on what is in view')

  // What is in view
  const wideTop = lay.tops[2]
  const VH = 700
  ok(!wideInView(lay, 0, VH, CW), 'at the top only pages that fit are in view')
  ok(!wideInView(lay, wideTop - VH, VH, CW), 'a wide page touching the lower edge is not in view yet')
  ok(wideInView(lay, wideTop - VH + 1, VH, CW), '… one pixel of it is')
  ok(wideInView(lay, wideTop + 300, VH, CW), 'in the middle of the wide page')
  ok(wideInView(lay, wideTop + A3L.h - 1, VH, CW), 'its last pixel still counts')
  ok(!wideInView(lay, wideTop + A3L.h, VH, CW), 'gone from view, it no longer does')
  ok(!wideInView(lay, lay.total, VH, CW), 'past the end nothing is in view')

  // The cut column
  const cut = R.cutColumn(lay, CW)
  const shift = R.columnShift(lay, CW)
  ok(cut.contentWidth === CW, 'the cut column is the window: nothing to scroll sideways')
  close(shift, (A3L.w + PAD - CW) / 2, 'the shift is half of what the column loses')
  for (const i of [0, 1, 3, 4]) {
    close(cut.lefts[i] + A4.w / 2, CW / 2, `page ${i + 1}, which fits, is centred in the window`)
  }
  ok(cut.lefts[2] < 0 && cut.lefts[2] + A3L.w > CW, 'the wide page hangs over both edges of the cut column')
  ok(
    lay.lefts.every((l, i) => Math.abs(l - shift - cut.lefts[i]) < EPS),
    'every row moved by the shift alone — scrollLeft answers the swap and nothing moves on screen'
  )
  ok(
    cut.rows.every((r, i) => r.pages.every((p, k) => Math.abs(p.left - (lay.rows[i].pages[k].left - shift)) < EPS)),
    'the row boxes moved with the page lefts'
  )
  ok(JSON.stringify(cut.tops) === JSON.stringify(lay.tops) && cut.total === lay.total, 'nothing moved up or down')

  // Zoomed until NO page fits: each page still gets the reach of its own width
  // and never the sheet's (the report that followed v0.95.1: a scanned book of
  // 393 pt pages with one 730 pt plate 350 pages on — a page a hair wider than
  // the window could be dragged clean out of it)
  const near = R.buildRows(mixedSizes, (CW + 4) / A4.w, 0, false, opts)
  ok(R.columnIsMixed(near, CW, PAD), 'no page fits, one is wider than the rest: still mixed')
  const nearReach = R.columnReach(near, R.widestInView(near, 0, VH), CW, PAD)
  close(nearReach, CW + 4 + PAD, 'a page 4 px wider than the window reaches 4 px and the padding')
  const nearCut = R.cutColumn(near, nearReach)
  ok(nearCut.contentWidth === nearReach, 'the cut column is that wide')
  ok(nearCut.lefts[0] >= 0 && nearCut.lefts[0] <= PAD, 'scrolled to the left the page starts at the edge')
  ok(nearCut.lefts[0] + near.widths[0] - (nearReach - CW) >= CW - PAD, 'scrolled to the right it still fills the window')
  ok(
    R.columnReach(near, R.widestInView(near, near.tops[2], VH), CW, PAD) === near.contentWidth,
    'the sheet in view gets the whole column'
  )
  ok(R.cutColumn(near, near.contentWidth) === near, '… which is the very same layout')
  ok(R.widestInView(near, near.tops[2] - 100, VH) === 2, 'with a page and the sheet both in view the sheet decides')
  ok(R.widestInView(near, near.total, VH) === -1 && R.columnReach(near, -1, CW, PAD) === CW, 'no row in view: the window')

  // The documents that have one form only, and stay exactly as they were
  const uniform = [A4, A4, A4]
  const fits = R.buildRows(uniform, 1, 0, false, opts)
  ok(!R.columnIsMixed(fits, CW, PAD), 'every page fits: not mixed')
  ok(R.cutColumn(fits, CW) === fits, '… and the cut column is the very same layout')
  const zoomed = R.buildRows(uniform, 2, 0, false, opts)
  ok(zoomed.contentWidth > CW && !R.columnIsMixed(zoomed, CW, PAD), 'every page too wide (zoomed in): not mixed')
  ok(R.columnReach(zoomed, 0, CW, PAD) === zoomed.contentWidth, '… and any page of it has the whole column')
  // A page within sidePad of the window counts as not fitting — the rule
  // buildRows widens the column by — but for a pixel of slack: a page FITTED
  // to the width is snapped to device pixels afterwards and can come out a
  // fraction wide of the fit (the first real run of this, at 1.25×: 631.2 px
  // + 8 in a 639 px split column, and the fitted page counted as too wide)
  const nearly = R.buildRows([{ w: CW - PAD + 2, h: 800 }, A4], 1, 0, false, opts)
  ok(nearly.contentWidth === CW + 2 && R.columnIsMixed(nearly, CW, PAD), 'a page two pixels into the side padding does not fit')
  ok(wideInView(nearly, 0, VH, CW), '… and is a wide row')
  const just = R.buildRows([{ w: CW - PAD, h: 800 }, A4], 1, 0, false, opts)
  ok(just.contentWidth === CW && !R.columnIsMixed(just, CW, PAD), 'a page that exactly fills the window less the padding fits')
  const fitted = R.buildRows([A4, A4, A3L, A4], (639 - PAD) / A4.w, 0, false, { ...opts, containerWidth: 639, devicePixelRatio: 1.25 })
  ok(fitted.widths[0] + PAD > 639, `a page fitted to a 639 px column at 1.25× is snapped a fraction wide of it (${fitted.widths[0]} px)`)
  ok(R.columnIsMixed(fitted, 639, PAD) && !wideInView(fitted, 0, VH, 639), '… and still fits: only the sheet is a wide row')
  const fittedCut = R.cutColumn(fitted, 639, 1.25)
  ok(fittedCut.lefts[0] >= 0 && fittedCut.lefts[0] + fittedCut.widths[0] <= 639, 'the fitted page lies inside the cut column')
  const allFitted = R.buildRows([A4, A4], (639 - PAD) / A4.w, 0, false, { ...opts, containerWidth: 639, devicePixelRatio: 1.25 })
  ok(!R.columnIsMixed(allFitted, 639, PAD), 'a document of fitted pages alone is not mixed')

  // Two pages side by side: a lone last page fits where the pairs do not
  const pairs = R.buildRows([A4, A4, A4], 1, 0, true, opts)
  ok(R.columnIsMixed(pairs, CW, PAD), 'spread: the pair is too wide, the lone page fits')
  ok(wideInView(pairs, 0, VH, CW), 'the pair is in view at the top')
  ok(!wideInView(pairs, pairs.tops[2], VH, CW), 'the lone page alone is not a wide row')
  const pairsCut = R.cutColumn(pairs, CW)
  close(pairsCut.lefts[2] + A4.w / 2, CW / 2, 'the lone page is centred in the window')
  close(pairsCut.lefts[1] - pairsCut.lefts[0], pairs.lefts[1] - pairs.lefts[0], 'the pair keeps its gap')

  // The paged view: a row is in view by its SLOT
  const slots = R.buildRows(mixedSizes, 1, 0, false, { ...opts, pagedHeight: VH })
  ok(!wideInView(slots, slots.rows[1].top, VH, CW), 'paged: the slot before the wide page shows no wide row')
  ok(wideInView(slots, slots.rows[2].top, VH, CW), 'paged: the wide page’s own slot does')

  // On whole device pixels: the shift, and so every left in both forms
  const onGrid = (v, dpr) => Math.abs(v * dpr - Math.round(v * dpr)) < 1e-6
  for (const dpr of [1, 1.25, 1.5, 1.75, 2]) {
    const snapped = R.buildRows(mixedSizes, 1.137, 0, false, { ...opts, containerWidth: 1022, devicePixelRatio: dpr })
    const s = R.columnShift(snapped, 1022, dpr)
    const c = R.cutColumn(snapped, 1022, dpr)
    ok(onGrid(s, dpr), `dpr ${dpr}: the shift is on a device pixel`)
    ok(c.lefts.every((v) => onGrid(v, dpr)), `dpr ${dpr}: every left of the cut column is too`)
    ok(snapped.lefts.every((l, i) => Math.abs(l - s - c.lefts[i]) < 1e-6), `dpr ${dpr}: the two forms differ by the shift alone`)
    // Centred to within the one device pixel snapping costs
    ok(Math.abs(c.lefts[0] + c.widths[0] / 2 - 1022 / 2) <= 1 / dpr + 1e-9, `dpr ${dpr}: a page that fits is centred in the window`)
  }

  // With the margin view's cards on the LEFT the pages start a gutter in:
  // the rule reads row widths, so the gutter changes nothing
  const gutter = R.shiftLayoutX(lay, 300)
  ok(R.columnIsMixed(gutter, CW, PAD) && !wideInView(gutter, 0, VH, CW), 'a left-hand gutter does not make a page wide')
  close(R.cutColumn(gutter, CW).lefts[0], cut.lefts[0] + 300, 'the cut column keeps the gutter')
}

if (failures === 0) {
  console.log('\nALL ROTATION ROUND-TRIPS PASS ✓')
  process.exit(0)
} else {
  console.error(`\n${failures} ASSERTION(S) FAILED ✗`)
  process.exit(1)
}
