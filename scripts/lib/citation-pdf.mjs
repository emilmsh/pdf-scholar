// Hand-built papers that cite without linking (issue #215), for
// test-text-citations.mjs (the rules, real pdf.js) and
// test-citations-desktop.mjs (the app). Plain text in Times, placed line by
// line the way a typesetter would: running text, then a reference list with a
// hanging indent (or labels).

const esc = (s) => s.replace(/[\\()]/g, (c) => `\\${c}`)
/** WinAnsi for the few characters outside Latin-1 the papers use */
const win = (s) => s.replace(/–/g, '\x96').replace(/—/g, '\x97').replace(/“/g, '\x93').replace(/”/g, '\x94').replace(/’/g, '\x92')

/** pages: [{ lines: [x, y, text][], links?: [{ rect, dest }], landscape? }] → PDF
 *  bytes. A landscape page is a portrait one with /Rotate 90 and its text drawn
 *  turned, as LaTeX does it; its lines are then [from the left, from the top].
 *  A link's `dest` is an explicit destination, [page index, x, y]. */
export function textPdf(pages) {
  const objs = []
  const add = (body) => objs.push(body)
  const first = 4
  const pageNo = []
  let next = first
  for (const p of pages) {
    pageNo.push(next)
    next += 2 + (p.links?.length ?? 0)
  }
  add('<</Type/Catalog/Pages 2 0 R>>')
  add(`<</Type/Pages/Count ${pages.length}/Kids[${pageNo.map((n) => `${n} 0 R`).join(' ')}]>>`)
  add('<</Type/Font/Subtype/Type1/BaseFont/Times-Roman/Encoding/WinAnsiEncoding>>')
  pages.forEach((p, i) => {
    const annots = (p.links ?? []).map((_, k) => `${pageNo[i] + 2 + k} 0 R`).join(' ')
    add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]${p.landscape ? '/Rotate 90' : ''}/Resources<</Font<</F 3 0 R>>>>/Contents ${pageNo[i] + 1} 0 R/Annots[${annots}]>>`)
    const s = p.lines.map(([x, y, t, size = 11]) => `BT /F ${size} Tf ${p.landscape ? `0 1 -1 0 ${y} ${x}` : `1 0 0 1 ${x} ${y}`} Tm (${esc(win(t))}) Tj ET`).join('\n')
    add(`<</Length ${s.length}>>stream\n${s}\nendstream`)
    for (const l of p.links ?? []) {
      add(`<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${l.rect.join(' ')}]/Dest[${pageNo[l.dest[0]]} 0 R/XYZ ${l.dest[1]} ${l.dest[2]} null]>>`)
    }
  })
  let body = '%PDF-1.7\n'
  const at = []
  objs.forEach((o, i) => {
    at.push(body.length)
    body += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = body.length
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`
  body += `trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`
  return new Uint8Array(Buffer.from(body, 'latin1'))
}

/** Lines of running text from a height down */
export const flow = (x, y, lines, step = 14) => lines.map((t, i) => [x, y - i * step, t])

/** A paper that cites by author and year. Page 1 holds the citations — one
 *  broken over a line end, one the file links itself (to page 1, so it is told
 *  from ours by where it goes), one that fits two entries — page 2 only text,
 *  page 3 the list. */
export function authorYearPaper() {
  return textPdf([
    {
      lines: [
        [72, 720, 'A Paper Without Links', 16],
        ...flow(72, 690, [
          'Prices respond to entry, as Bresnahan (1991) first showed for small towns,',
          'and the effect is larger where consumers search (Stigler, 1961; Varian 1980).',
          'A structural treatment is due to Berry, Levinsohn and',
          'Pakes (1995), while Baker et al. (2002) study retail chains.',
          'Two studies by Hart (1995) and one by Nevo (2001) come later.',
          'Nobody in the list wrote Keynes (1936).'
        ])
      ],
      // «Nevo (2001)» is the file's own link: it goes to the top of page 2
      links: [{ rect: [249, 631, 306, 645], dest: [1, 72, 760] }]
    },
    { lines: flow(72, 720, ['The second page has nothing but running text on it,', 'and the year 1990 in passing.']) },
    {
      lines: [
        [72, 720, 'References', 14],
        ...flow(72, 696, ['Baker, J., Smith, K. and Jones, L. (2002). Chains and prices. Journal of']),
        [90, 682, 'Retailing 78, 1–20.'],
        [72, 666, 'Berry, S., Levinsohn, J. and Pakes, A. (1995). Automobile prices in market'],
        [90, 652, 'equilibrium. Econometrica 63, 841–890.'],
        [72, 636, 'Bresnahan, T. (1991). Entry in small towns. Journal of Political Economy 99,'],
        [90, 622, '977–1009.'],
        [72, 606, 'Hart, O. (1995). Firms and contracts. Oxford University Press.'],
        [72, 590, 'Hart, O. (1995). Corporate governance. Economic Journal 105, 678–689.'],
        [72, 574, 'Nevo, A. (2001). Measuring market power in cereal. Econometrica 69, 307–342.'],
        [72, 558, 'Stigler, G. (1961). The economics of information. Journal of Political'],
        [90, 544, 'Economy 69, 213–225.'],
        [72, 528, 'Varian, H. (1980). A model of sales. American Economic Review 70, 651–659.']
      ]
    }
  ])
}

/** A landscape page with a citation on its short middle line and one at the
 *  end, then the list */
export function landscapePaper() {
  return textPdf([
    {
      landscape: true,
      lines: flow(72, 100, [
        'A table set on its side is read across, and its long first line runs nearly the whole width of it.',
        'See Nevo (2001).',
        'The third line is long again, so that a mark over all three has lines of very different length, as Hart (1995) said.'
      ], -20)
    },
    { lines: [[72, 720, 'References', 14], ...flow(72, 696, [
      'Baker, J. (2002). Chains and prices. Journal of Retailing 78, 1–20.',
      'Hart, O. (1995). Firms and contracts. Oxford University Press.',
      'Nevo, A. (2001). Measuring market power in cereal. Econometrica 69, 307–342.',
      'Varian, H. (1980). A model of sales. American Economic Review 70, 651–659.'
    ], 16)] }
  ])
}

/** A paper that cites by number */
export function numberedPaper() {
  const works = [
    '[1] J. Baker. Chains and prices. Retail Journal, 2002.',
    '[2] S. Berry. Automobile prices. Econometrica, 1995.',
    '[3] T. Bresnahan. Entry in small towns. JPE, 1991.',
    '[4] O. Hart. Firms and contracts. Oxford, 1995.',
    '[5] A. Nevo. Measuring market power. Econometrica, 2001.'
  ]
  return textPdf([
    {
      lines: flow(72, 700, [
        'Entry lowers prices [3], and chains price apart from others [1, 4–5].',
        'For x in the interval = [1, 2] nothing is cited, nor by [17].'
      ])
    },
    { lines: [[72, 720, 'References', 14], ...flow(72, 696, works, 16)] }
  ])
}
