// The colours of every theme: paper and ink per named theme in its light and its
// dark version, what a colour of the reader's own becomes in each, and the
// inline overrides that put them on the page and the chrome. Which theme is
// on is shared/themes.ts. Standard (light and dark) and Black are app.css's own
// blocks: at strength 1 they produce no override at all, so an untouched
// setting renders bit-identically to the CSS. Pure but for applyTheme at the
// foot — unit-tested by scripts/test-theme-tune.mjs.
//
// How a page takes a theme. pdf.js draws black on white; a theme is a pair,
// paper and ink, and a colour matrix carries white to the paper and black to the
// ink with everything between on the line between them (`pageMatrix`). In the
// dark, lightness is turned over first and the hue kept, so a red curve stays
// red. It replaced a `screen` blend for the dark tones, which had been inside
// the page's filter group since highlights moved there: white screened over
// anything is white, so Blue and Green coloured the menus and left the page
// neutral #1c1c1c (measured 2026-12-16). The light tones from before have no
// ink of their own and keep the multiply blend they shipped with.
import { normalizeHex } from '../../shared/custom-colors'
import { isDarkMode, themeFor } from '../../shared/themes'
import type { NamedTheme, Settings, ThemeBase, ThemeChoice } from '../../shared/types'

type Rgb = readonly [number, number, number]

interface Pair {
  paper: string
  ink: string
}

interface ThemeColors {
  /** `keepBlack`: the paper is tinted and the document's black stays black —
   *  the ink is then the chrome's alone */
  light: Pair & { keepBlack?: true }
  dark: Pair
}

/**
 * The named themes. Every pair reads at WCAG AAA (7:1), at every strength —
 * asserted by the test, not just intended.
 *
 * Gruvbox (Pavel Pertsev), Nord (Sven Greb) and Solarized (Ethan Schoonover)
 * are open MIT palettes; the values are from their own repositories:
 * gruvbox light0/dark1 and dark0/light1, nord6/nord0 and nord0/nord4,
 * Solarized base3/base02 and base03/base2. Solarized's usual body text
 * (base00, base0) reads at 4–5:1, under our bar, hence its stronger inks.
 */
export const THEME_COLORS: Record<Exclude<NamedTheme, 'standard' | 'black'>, ThemeColors> = {
  // The classic cream: light is hand-calibrated, see sepiaTuneCss
  sepia: {
    light: { paper: '#f5efe3', ink: '#3d3929', keepBlack: true },
    dark: { paper: '#2b2620', ink: '#e8dcc4' }
  },
  gray: {
    light: { paper: '#ececee', ink: '#252525', keepBlack: true },
    dark: { paper: '#2a2c31', ink: '#dfe1e5' }
  },
  green: {
    light: { paper: '#e7efe4', ink: '#242523', keepBlack: true },
    dark: { paper: '#222e26', ink: '#dbe3d6' }
  },
  blue: {
    light: { paper: '#e7edf5', ink: '#242526', keepBlack: true },
    dark: { paper: '#1f2b42', ink: '#d8e0ec' }
  },
  gruvbox: {
    light: { paper: '#fbf1c7', ink: '#3c3836' },
    dark: { paper: '#282828', ink: '#ebdbb2' }
  },
  nord: {
    light: { paper: '#eceff4', ink: '#2e3440' },
    dark: { paper: '#2e3440', ink: '#d8dee9' }
  },
  solarized: {
    light: { paper: '#fdf6e3', ink: '#073642' },
    dark: { paper: '#002b36', ink: '#eee8d5' }
  }
}

/** The two themes app.css draws, for the menu's tiles — MUST mirror --page-bg
 *  and --text in its blocks */
const CSS_PAIRS = {
  day: { paper: '#ffffff', ink: '#1d1d1f' },
  night: { paper: '#21211f', ink: '#eeece2' },
  nightHc: { paper: '#0a0a0b', ink: '#f5f5f7' }
} as const

/** Slider bounds: light dials the paper's distance from white (0 = plain
 *  white, 2 = double depth), dark the page's brightness either way */
export const TUNE_RANGE = {
  light: { min: 0, max: 2 },
  dark: { min: 0.5, max: 1.5 }
} as const

/** Non-finite or out-of-range input (a stale settings file, NaN from a broken
 *  merge) degrades to the shipped look, never to a broken filter string. */
function clampTune(v: unknown, range: { min: number; max: number }): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 1
  return Math.min(range.max, Math.max(range.min, n))
}

/** CSS numbers without float noise: 0.04 stays "0.04", never "0.040". */
const num = (v: number): string => String(Math.round(v * 1000) / 1000)

const channel = (v: number): number => Math.min(255, Math.max(0, Math.round(v)))

function hex(r: number, g: number, b: number): string {
  const h = (v: number): string => channel(v).toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}`
}

/** WCAG relative luminance of an sRGB colour given as 0–255 channels. */
export function relativeLuminance(r: number, g: number, b: number): number {
  const lin = (v: number): number => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** What a theme puts on the page */
export interface PageCss {
  filter: string
  bg: string
  blend?: 'multiply' | 'normal'
  /** The paper/ink matrix `filter` points at, as feColorMatrix wants it */
  matrix?: string
}

/** Light Sepia at strength t; t=1 is the shipped look. The page becomes sepia
 *  paper by multiplying the canvas onto the cream (white paper → exactly that
 *  cream, figures keep their colour — a sepia() filter alone cannot, its matrix
 *  clips to white). The small sepia() on top only ties figures and ink to the
 *  paper, and stays low on purpose: it lands on the whole composite, and a high
 *  amount clamps red at 255, which made the page read garish yellow. At 1 the
 *  net white page is #f7f1e3, Apple Books' Sepia. Retune the paper, not the
 *  filter: its distance from white carries the strength. */
export function sepiaTuneCss(t: number): PageCss {
  return {
    filter: `sepia(${num(0.04 * t)})`,
    // #f5efe3 = white − (10, 16, 28)
    bg: hex(255 - 10 * t, 255 - 16 * t, 255 - 28 * t)
  }
}

/** The luminance floor for a light paper tone. Below this the page stops
 *  reading as light paper and the ink loses its margin — the slider saturates
 *  here instead of crossing it. */
const CUSTOM_LUMINANCE_FLOOR = 0.75

/** The luminance ceiling for a picked night tint: past it light text stops
 *  holding 7:1 on the menus, a step or two above the paper. */
const NIGHT_LUMINANCE_CEILING = 0.025

/** The largest s in 0…hi that `fits`, which holds at 0 and stops holding once
 *  for good as s grows. A short bisection is exact enough. */
function largestFit(hi: number, fits: (s: number) => boolean): number {
  if (fits(hi)) return hi
  let lo = 0
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (fits(mid)) lo = mid
    else hi = mid
  }
  return lo
}

/** A light colour's channels at strength t, pulled toward white until it is
 *  over the floor. Rounded to the 0–255 channels that actually ship in the hex
 *  string, so the floor is judged on the REAL colour — a clamp measured on
 *  float channels can land a rounding hair below it after quantisation. */
function lightAt([r, g, b]: readonly [number, number, number], t: number): [number, number, number] {
  const at = (s: number): [number, number, number] => [
    channel(255 - (255 - r) * s),
    channel(255 - (255 - g) * s),
    channel(255 - (255 - b) * s)
  ]
  // Luminance falls monotonically with s
  return at(largestFit(t, (s) => relativeLuminance(...at(s)) >= CUSTOM_LUMINANCE_FLOOR))
}

function hexChannels(value: string): [number, number, number] {
  const n = parseInt(value.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function toHex([r, g, b]: Rgb): string {
  return hex(r, g, b)
}

/** HSL saturation of 0–255 channels: how far a colour is from the grey of its
 *  own lightness, 0 for grey, 1 for a pure hue at any lightness. The measure
 *  for the night cap because it is what survives the luminance scaling (every
 *  channel scaled by one factor keeps it) — so the cap and the ceiling cannot
 *  fight each other. */
function hslSaturation([r, g, b]: readonly [number, number, number]): number {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max === min) return 0
  const sum = max + min
  return (max - min) / (sum <= 255 ? sum : 510 - sum)
}

/** A picked colour is muted to this in the dark: the chrome is derived a step
 *  above the paper with the paper's saturation intact, so a pure hue off the
 *  wheel — darkened under the ceiling to a page that is nearly black — framed
 *  the page in a blood-red toolbar (seen 2026-11-09 with #ff0000). */
const NIGHT_SATURATION_CAP = 0.49

/** A picked colour as light paper: pulled toward white to the floor */
export function lightTint(value: string): string {
  return toHex(lightAt(hexChannels(normalizeHex(value) ?? '#ffffff'), 1))
}

/** A picked colour as dark paper: pulled toward its own grey to the cap and
 *  scaled down under the ceiling, in that order (the scaling keeps the
 *  saturation, so both bounds hold on the result and the result is a fixed
 *  point — a stored tint comes back unchanged) */
export function nightTint(value: string): string {
  let [r, g, b] = hexChannels(normalizeHex(value) ?? '#000000')
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const sat = hslSaturation([r, g, b])
  // Judged in channel units with two of slack: a tint stored at the cap is
  // rounded to 0–255, which can put its spread a unit or two over the exact
  // cap, and on a dark colour (a spread over a sum of 60) that reads as 3 %
  // — enough for a second pass to move it again. Two units cover the
  // rounding of both the spread and the sum.
  const spread = max - min
  const capSpread = NIGHT_SATURATION_CAP * (sat === 0 ? 0 : spread / sat)
  if (spread > capSpread + 2) {
    const grey = (max + min) / 2
    const k = capSpread / spread
    ;[r, g, b] = [grey + (r - grey) * k, grey + (g - grey) * k, grey + (b - grey) * k]
  }
  const at = (s: number): [number, number, number] => [channel(r * s), channel(g * s), channel(b * s)]
  return toHex(at(largestFit(1, (s) => relativeLuminance(...at(s)) <= NIGHT_LUMINANCE_CEILING)))
}

/** a → b at k, per channel */
function mix(a: string, b: string, k: number): string {
  const [x, y] = [hexChannels(a), hexChannels(b)]
  return hex(x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k)
}

const scaled = (c: string, k: number): string => {
  const [r, g, b] = hexChannels(c)
  return hex(r * k, g * k, b * k)
}

/** Paper and ink of a theme in one half: what its tile in the menu shows, and
 *  what page and chrome are derived from */
export function themePair(choice: ThemeChoice, dark: boolean): Pair & { keepBlack?: true } {
  if (choice.startsWith('#')) {
    // A picked light paper keeps the document's black, like the tones a tint
    // has always sat beside; a dark one needs an ink, and gets white taken a
    // little toward the paper
    if (!dark) {
      const paper = lightTint(choice)
      return { paper, ink: scaled(paper, 0.155), keepBlack: true }
    }
    const paper = nightTint(choice)
    return { paper, ink: mix(paper, '#ffffff', 0.88) }
  }
  if (choice === 'black' && dark) return CSS_PAIRS.nightHc
  if (choice === 'standard' || choice === 'black') return dark ? CSS_PAIRS.night : CSS_PAIRS.day
  return THEME_COLORS[choice as keyof typeof THEME_COLORS][dark ? 'dark' : 'light']
}

/** CSS hue-rotate(180deg), the matrix from the Filter Effects spec. Its rows
 *  sum to 1, so greys pass through it untouched. */
const HUE_180 = [
  [-0.574, 1.43, 0.144],
  [0.426, 0.43, 0.144],
  [0.426, 1.43, -0.856]
] as const

/**
 * The feColorMatrix that puts a black-on-white page in paper and ink: white
 * lands on the paper, black on the ink, exactly. Light: ink + (paper − ink)·c.
 * Dark: paper + (ink − paper)·c′ with c′ the page inverted and its hues turned
 * back — invert() and hue-rotate() folded into the one matrix.
 */
export function pageMatrix(paper: string, ink: string, dark: boolean): string {
  const p = hexChannels(paper).map((v) => v / 255)
  const i = hexChannels(ink).map((v) => v / 255)
  const rows = [0, 1, 2].map((row) => {
    const span = p[row] - i[row]
    const cols = dark ? HUE_180[row].map((h) => h * span) : [0, 1, 2].map((c) => (c === row ? span : 0))
    // White is the sum of a row and its offset, black the offset: ink either way
    return [...cols, 0, i[row]].map((v) => String(Math.round(v * 10000) / 10000)).join(' ')
  })
  return [...rows, '0 0 0 1 0'].join(' ')
}

/** The filter element applyTheme keeps in the document, by name */
const INK_FILTER_ID = 'pdfx-page-ink'

/** Standard dark at strength t — page/text brightness around the shipped
 *  calibration. invert(0.89) and hue-rotate stay FIXED: they are what makes
 *  night night, and the app.css comment documents how fragile the
 *  contrast/brightness pair is. Only that pair moves, and the tone under the
 *  pages moves with the brightness so the paper never floats on a mismatched
 *  ground. */
export function nightTuneCss(t: number): PageCss {
  const brightness = 1.08 + 0.3 * (t - 1)
  const contrast = 1.02 + 0.1 * (t - 1)
  return {
    filter: `invert(0.89) hue-rotate(180deg) contrast(${num(contrast)}) brightness(${num(brightness)})`,
    bg: scaled(CSS_PAIRS.night.paper, brightness / 1.08)
  }
}

/** The page under a theme, or null when app.css's own block is the answer */
export function pageCss(
  choice: ThemeChoice,
  dark: boolean,
  strength: number,
  whitePage = false
): PageCss | null {
  if (dark) {
    if (whitePage) return { filter: 'none', bg: '#ffffff', blend: 'normal' }
    if (choice === 'black') return null
    const t = clampTune(strength, TUNE_RANGE.dark)
    if (choice === 'standard') return t === 1 ? null : nightTuneCss(t)
    // The same span of brightness Standard has, on paper and ink alike
    const k = 1 + (0.3 / 1.08) * (t - 1)
    const pair = themePair(choice, true)
    const paper = scaled(pair.paper, k)
    return {
      filter: `url(#${INK_FILTER_ID})`,
      bg: paper,
      blend: 'normal',
      matrix: pageMatrix(paper, scaled(pair.ink, k), true)
    }
  }
  if (choice === 'standard' || choice === 'black') return null
  const t = clampTune(strength, TUNE_RANGE.light)
  if (choice === 'sepia') return { ...sepiaTuneCss(t), blend: 'multiply' }
  const pair = themePair(choice, false)
  const paper = toHex(lightAt(hexChannels(pair.paper), t))
  if (pair.keepBlack) return { filter: 'none', bg: paper, blend: 'multiply' }
  return {
    filter: `url(#${INK_FILTER_ID})`,
    bg: paper,
    blend: 'normal',
    matrix: pageMatrix(paper, pair.ink, false)
  }
}

/** The chrome variables a theme sets along with the paper (Emil, 2026-09-02:
 *  the UI should follow the colour choice). Strength deliberately does NOT
 *  move the chrome; the slider is about the paper. Null = app.css's block. */
export type ChromeCss = Record<string, string>

export function chromeCss(choice: ThemeChoice, dark: boolean): ChromeCss | null {
  if (choice === 'standard' || choice === 'black') return null
  if (choice === 'sepia' && !dark) {
    // Hand-calibrated: Claude's warm ivory — cream chrome, warm ink
    return {
      '--bg-chrome': '#f0eee6',
      '--bg-canvas': '#eae8dd',
      '--bg-elevated': '#faf9f5',
      '--bg-titlebar': '#e9e6db',
      '--text': '#3d3929',
      '--text-secondary': '#838072',
      '--border': 'rgba(61, 57, 41, 0.14)',
      '--hover': 'rgba(61, 57, 41, 0.06)',
      '--active': 'rgba(61, 57, 41, 0.11)'
    }
  }
  const { paper, ink, keepBlack } = themePair(choice, dark)
  if (dark) {
    // The ratios of app.css's night block: chrome a step above the paper,
    // canvas below it, elevated another step up, titlebar = the paper
    return {
      '--bg-chrome': scaled(paper, 1.12),
      '--bg-canvas': scaled(paper, 0.82),
      '--bg-elevated': scaled(paper, 1.35),
      '--bg-titlebar': paper,
      '--text': ink,
      '--text-secondary': mix(ink, paper, 0.22),
      '--border': 'rgba(255, 255, 255, 0.1)',
      '--hover': 'rgba(255, 255, 255, 0.07)',
      '--active': 'rgba(255, 255, 255, 0.12)'
    }
  }
  // Ratios read off the day and sepia looks: chrome slightly darker than the
  // paper, canvas darker again, titlebar darkest, elevated toward white
  const inkRgba = (a: number): string => `rgba(${hexChannels(ink).join(', ')}, ${a})`
  return {
    '--bg-chrome': scaled(paper, 0.975),
    '--bg-canvas': scaled(paper, 0.945),
    '--bg-elevated': mix(paper, '#ffffff', 0.6),
    '--bg-titlebar': scaled(paper, 0.935),
    '--text': ink,
    '--text-secondary': keepBlack ? scaled(paper, 0.44) : mix(ink, paper, 0.22),
    '--border': inkRgba(0.12),
    '--hover': inkRgba(0.06),
    '--active': inkRgba(0.11)
  }
}

/** The native window-controls pair of app.css's blocks — MUST mirror their
 *  --bg-titlebar / --text. 'custom' is never shown without its own chrome. */
const TITLE_BARS: Record<ThemeBase, [string, string]> = {
  day: ['#ededf0', '#1d1d1f'],
  custom: ['#ededf0', '#1d1d1f'],
  night: ['#21211f', '#eeece2'],
  nightHc: ['#111113', '#f5f5f7']
}

/** The theme on screen, worked out once per window from the settings */
export interface ThemeLook {
  choice: ThemeChoice
  dark: boolean
  /** The app.css block it sits on (`<html data-theme>`) */
  base: ThemeBase
  page: PageCss | null
  chrome: ChromeCss | null
  titleBar: [string, string]
  /** The page raster is turned over for this theme — what «Behold bildefarger»
   *  and the brightness slider act on. Never in the light half, nor with the
   *  white page. */
  inverted: boolean
}

export function themeLook(
  settings: Pick<Settings, 'themeMode' | 'lightTheme' | 'darkTheme' | 'whitePage' | 'themeTune'>,
  systemDark: boolean
): ThemeLook {
  const dark = isDarkMode(settings.themeMode, systemDark)
  const choice = themeFor(settings, dark)
  const base: ThemeBase = dark
    ? choice === 'black'
      ? 'nightHc'
      : 'night'
    : choice === 'standard'
      ? 'day'
      : 'custom'
  const chrome = chromeCss(choice, dark)
  return {
    choice,
    dark,
    base,
    page: pageCss(choice, dark, dark ? settings.themeTune.dark : settings.themeTune.light, settings.whitePage),
    chrome,
    titleBar: chrome ? [chrome['--bg-titlebar'], chrome['--text']] : TITLE_BARS[base],
    inverted: dark && !settings.whitePage
  }
}

/** Every variable applyTheme may set inline — cleared as a set, so leaving a
 *  tinted theme can never strand a tinted border on Standard. */
const THEME_VARS = [
  '--page-filter',
  '--page-bg',
  '--page-under',
  '--page-blend',
  '--bg-chrome',
  '--bg-canvas',
  '--bg-elevated',
  '--bg-titlebar',
  '--text',
  '--text-secondary',
  '--border',
  '--hover',
  '--active'
] as const

/** Set the matrix of the one filter element `url(#pdfx-page-ink)` names,
 *  making it on first use. Sized 0 rather than display: none, which would
 *  take the filter with it. */
function setInkMatrix(values: string): void {
  const SVG = 'http://www.w3.org/2000/svg'
  let matrix = document.querySelector(`#${INK_FILTER_ID} feColorMatrix`)
  if (!matrix) {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('width', '0')
    svg.setAttribute('height', '0')
    svg.setAttribute('aria-hidden', 'true')
    svg.style.position = 'absolute'
    const filter = document.createElementNS(SVG, 'filter')
    filter.id = INK_FILTER_ID
    // The colours are sRGB values; the default works in linear light
    filter.setAttribute('color-interpolation-filters', 'sRGB')
    matrix = document.createElementNS(SVG, 'feColorMatrix')
    filter.append(matrix)
    svg.append(filter)
    document.body.append(svg)
  }
  matrix.setAttribute('values', values)
}

/** Put a theme on <html>. The one applier every host (App, AssistantApp,
 *  ExtensionApp) and the slider's live preview share, so the cascade story
 *  stays in one place: inline beats the theme block; absent inline = the
 *  shipped CSS, bit-identical. */
export function applyTheme(look: ThemeLook): void {
  const root = document.documentElement
  root.dataset.theme = look.base
  for (const v of THEME_VARS) root.style.removeProperty(v)
  const { page, chrome } = look
  if (page) {
    if (page.matrix) {
      setInkMatrix(page.matrix)
      // What lies under the canvas INSIDE the filtered group goes through the
      // matrix too: white there is the paper on screen
      root.style.setProperty('--page-under', '#ffffff')
    }
    root.style.setProperty('--page-filter', page.filter)
    root.style.setProperty('--page-bg', page.bg)
    if (page.blend) root.style.setProperty('--page-blend', page.blend)
  }
  for (const [name, value] of Object.entries(chrome ?? {})) root.style.setProperty(name, value)
}
