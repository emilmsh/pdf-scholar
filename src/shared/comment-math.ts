// Math in a comment, written as LaTeX between delimiters (issue #248).
//
// A comment is plain text in the file and stays exactly what the reader typed:
// another PDF app shows «$\beta$», which a reader of papers can read, and this
// app draws it as β wherever a comment is READ. Nothing is replaced while
// typing and nothing is stored beside the text.
//
// Delimiters only — $…$, $$…$$, \(…\), \[…\]. A bare \beta stays as written: a
// file path and a regular expression are full of those. The single dollar is
// also money, so it carries the strict rule below; when in doubt it is text,
// since a formula left as its source is still readable and a price set as a
// formula is not.

export interface MathSpan {
  /** The span's place in the text, delimiters included */
  start: number
  end: number
  tex: string
  /** Set on a line of its own: $$…$$ or \[…\] with nothing beside it */
  display: boolean
}

/** Longest formula looked for: a comment comes from whoever annotated the
 *  file, so an opening mark with no end must not cost a scan of the rest */
const INLINE_MAX = 500
const DISPLAY_MAX = 4000

const BLANK = /[^\S\n]/
const NL = '\n'
const LETTER = /\p{L}/u

/** Is the text between two single dollars math rather than money or prose? */
function dollarMath(tex: string, before: string, after: string): boolean {
  if (!tex || /^\s|\s$/.test(tex)) return false
  // «$5 and $10»: the second dollar opens an amount
  if (/\d/.test(after)) return false
  // «$HOME_DIR/$USER»: a formula glued to the next word is a script (H$_2$O),
  // a command or one letter ($n$th)
  if (LETTER.test(after) && !/^[_^\\]/.test(tex) && [...tex].length > 1) return false
  if (/[\\^_{]/.test(tex)) return true
  // No TeX in it: $x$, $n = 5$, $O(n)$ — not «$5 fee and a US$», not a phrase
  return !/^\d/.test(tex) && !/\p{L}{3}/u.test(tex) && !/[\p{L}\d]/u.test(before)
}

/** The formulas in a text, in order and never overlapping */
export function mathSpans(text: string): MathSpan[] {
  const out: MathSpan[] = []
  const add = (start: number, open: number, close: number, closeLen: number, block: boolean): number => {
    const end = close + closeLen
    // Outward past blanks only: slicing the whole line for every formula on
    // it is quadratic, and a stranger's comment may be one long line
    let from = start - 1
    while (from >= 0 && BLANK.test(text[from])) from--
    let to = end
    while (to < text.length && BLANK.test(text[to])) to++
    const alone = (from < 0 || text[from] === NL) && (to >= text.length || text[to] === NL)
    out.push({ start, end, tex: text.slice(open, close).trim(), display: block && alone })
    return end
  }
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if (c === '\\') {
      const kind = text[i + 1]
      if (kind === '(' || kind === '[') {
        const max = kind === '(' ? INLINE_MAX : DISPLAY_MAX
        const inner = text.slice(i + 2, i + 2 + max)
        const close = inner.indexOf(kind === '(' ? '\\)' : '\\]')
        if (close > 0 && inner.slice(0, close).trim() && !/\n\s*\n/.test(inner.slice(0, close))) {
          i = add(i, i + 2, i + 2 + close, 2, kind === '[')
          continue
        }
      }
      i += 2 // an escaped mark, «\$» among them, opens nothing
      continue
    }
    if (c !== '$') {
      i++
      continue
    }
    if (text[i + 1] === '$') {
      const inner = text.slice(i + 2, i + 2 + DISPLAY_MAX)
      const close = inner.indexOf('$$')
      if (close > 0 && inner.slice(0, close).trim() && !/\n\s*\n/.test(inner.slice(0, close))) {
        i = add(i, i + 2, i + 2 + close, 2, true)
        continue
      }
      i += 2
      continue
    }
    // The next unescaped dollar on the same line closes it, or nothing does
    let close = -1
    for (let j = i + 1; j < text.length && j - i <= INLINE_MAX && text[j] !== '\n'; j++) {
      if (text[j] === '\\') j++
      else if (text[j] === '$') {
        close = j
        break
      }
    }
    if (close > 0 && dollarMath(text.slice(i + 1, close), text[i - 1] ?? '', text[close + 1] ?? '')) {
      i = add(i, i + 1, close, 1, false)
      continue
    }
    i++
  }
  return out
}
