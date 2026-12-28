// Page text under a theme that turns the page over (light ink on dark paper).
//
// pdf.js draws black on white and the theme's filter turns the result, which is
// right for every solid colour and wrong for the edge pixels of a letter, in
// two ways, both measured on a Windows laptop at 125 % (2026-12-28):
//
// - pdf.js asks for an opaque canvas, and there Chromium draws ClearType: each
//   colour channel carries its own third of the pixel. The theme's hue turn
//   mixes the channels, so the thirds end up in the wrong places — further from
//   the letter's shape than plain grey edges are. A canvas with alpha gets grey
//   edges from the start.
// - A half-covered pixel is worth 79 % ink as grey on white and 21 % as grey on
//   black (light adds up linearly, sRGB values do not), so the same letters
//   came out at about half the stroke weight of the light page. Drawing a glyph
//   again over itself lifts exactly the partly covered pixels: n more passes
//   turn a coverage c into 1 − (1 − c)^(n + 1), and leave paper and solid ink
//   as they are.
//
// Done on the glyphs and not as a curve in the theme's filter, because a filter
// would lighten figures, photos, shaded tables and the grain of a scan too.
// Light pages, and the white page in the dark, are drawn as before.

/** More passes over each glyph. 2 gives the light page's stroke weight on
 *  Windows, within some 6 % at every density and in every dark theme measured
 *  (1 leaves it at about 80 %). */
export const DARK_TEXT_PASSES = 2

type TextContext = Pick<
  CanvasRenderingContext2D,
  'fillText' | 'fillStyle' | 'globalAlpha' | 'globalCompositeOperation'
>

/** Dark, opaque ink is what becomes light text. White text on a dark box turns
 *  into dark on light, which is heavy enough already; a pattern fill and
 *  see-through text would change colour with every pass. */
export function thickens(ctx: Omit<TextContext, 'fillText'>): boolean {
  const { fillStyle } = ctx
  if (ctx.globalAlpha !== 1 || ctx.globalCompositeOperation !== 'source-over') return false
  // A canvas reads an opaque colour back as #rrggbb, one with alpha as rgba()
  if (typeof fillStyle !== 'string' || !/^#[0-9a-f]{6}$/i.test(fillStyle)) return false
  const n = parseInt(fillStyle.slice(1), 16)
  return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 128
}

/** Give a context's own fillText the extra passes */
export function thickenText(ctx: TextContext): void {
  const fillText = ctx.fillText
  ctx.fillText = function (this: TextContext, ...args: Parameters<TextContext['fillText']>): void {
    const passes = thickens(this) ? DARK_TEXT_PASSES : 0
    for (let i = 0; i <= passes; i++) fillText.apply(this as CanvasRenderingContext2D, args)
  }
}

const prepared = new WeakSet<HTMLCanvasElement>()

/** Make a fresh canvas ready for a page that will be turned over. Call before
 *  handing it to pdf.js: a canvas has one 2D context for life, so pdf.js's own
 *  getContext, asking for an opaque one, is given this one. Asking twice for
 *  the same canvas does nothing more. */
export function prepareDarkText(canvas: HTMLCanvasElement): void {
  if (prepared.has(canvas)) return
  prepared.add(canvas)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (ctx) thickenText(ctx)
}
