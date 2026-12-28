// Annotation-tool preferences: colour, stroke width and opacity per drawing
// tool, colour + opacity per text-markup type, and the eraser's scope.
//
// Persisted in localStorage so a chosen tusj tone survives a restart on every
// platform (desktop, extension, plain-web preview) — the same hand-rolled
// pattern as the panel widths and the toolbar pin in PdfViewer. Deliberately
// NOT in the main-process settings store: these are renderer-only view
// preferences with no IPC consumer, and the browser targets have no main
// process to talk to.
//
// DEFAULTS ARE LOAD-BEARING. Every default here reproduces the tone the owner
// approved (MARKER_OPACITY, HIGHLIGHT_FILL_ALPHA, PEN_DEFAULT …) — changing one
// changes how NEW annotations look, and saved ones keep whatever they were
// written with, so a change reintroduces an old-vs-new mismatch on the page.
// The user-facing sliders exist precisely so nobody has to touch these.
import type { PdfStandardFont } from '@embedpdf/models'
import {
  FREETEXT_COLOR,
  FREETEXT_SIZE,
  isTextFont,
  TEXT_FONT_DEFAULT,
  HIGHLIGHT_COLORS,
  HIGHLIGHT_FILL_ALPHA,
  INK_BLACK,
  LEGACY_INK_BLACK,
  MARKER_DEFAULT,
  MARKER_OPACITY,
  PEN_DEFAULT,
  SHAPE_DEFAULT,
  UNDERLINE_COLOR
} from './annotations'
import type { MarkupToolType } from './annotations'
import { clamp } from './clamp'

/** The three freehand tools that carry colour + width + opacity */
export const DRAW_PREF_KEYS = ['pen', 'marker', 'shape'] as const
export type DrawPrefKey = (typeof DRAW_PREF_KEYS)[number]

export interface ToolPref {
  color: [number, number, number]
  width: number
  opacity: number
}

export interface MarkupPref {
  color: [number, number, number]
  opacity: number
}

/** The FreeText tool's look: text colour + font size (no width/opacity —
 *  translucent text reads as a rendering bug, not a style) */
export interface TextPref {
  color: [number, number, number]
  fontSize: number
  /** Which of the Standard-14 faces the box is set in. A real font choice
   *  since v0.37 — it used to be a two-way switch between a printed box and a
   *  handwriting-font one, which was never a font choice at all. See
   *  TEXT_FONT_FAMILIES in annotations.ts for why the list stops at fourteen. */
  font: PdfStandardFont
}

/** What the eraser is allowed to remove. 'draw' (default) keeps it to marks
 *  you drew by hand — the historical behaviour the tooltip promised; 'all'
 *  extends it to highlights, notes and text boxes. */
export type EraserScope = 'draw' | 'all'

/** How touch input meets an armed draw tool. `fingerDraws` on (the default —
 *  the only workable mode on pen-less touch devices) lets a finger draw like
 *  any pointer; off, fingers scroll and zoom while only the pen draws — the
 *  tablet-app convention. The first time a real pen is observed, `penSeen`
 *  flips permanently and `fingerDraws` defaults off; the toggle in the tool
 *  menus overrides either way. */
export interface InputPrefs {
  fingerDraws: boolean
  penSeen: boolean
  /** Pen tool: stylus pressure varies the stroke width (SPEC's
   *  pressure-sensitive preset). Only a real pen produces pressure; mouse,
   *  touch, marker and shapes are untouched by this. */
  penPressure: boolean
  /** Hand tool: Space held is the hand for as long as it is held, and the
   *  tool you had comes back on release. Off as shipped — Space scrolls a
   *  page otherwise, and this takes that away while the document has focus. */
  spaceHand: boolean
}

export interface ToolPrefs {
  tools: Record<DrawPrefKey, ToolPref>
  markup: Record<MarkupToolType, MarkupPref>
  text: TextPref
  eraserScope: EraserScope
  input: InputPrefs
}

/** Upper bound of each tool's width slider. The owner asked for headroom above
 *  the old flat 16 pt without moving any default: a tusj wide enough to band a
 *  whole paragraph (40 pt ≈ three text lines at 100 %), a pen wide enough for
 *  margin scrawl, and shapes left alone — a 40 pt rectangle outline is just a
 *  blob. */
export const TOOL_WIDTH_MAX: Record<DrawPrefKey, number> = {
  pen: 24,
  marker: 40,
  shape: 16
}
export const TOOL_WIDTH_MIN = 1
export const TOOL_WIDTH_STEP = 0.5

/** Opacity slider bounds. The floor is above 0 on purpose — an invisible tool
 *  reads as a broken tool, and 10 % is already a whisper. */
export const OPACITY_MIN = 0.1
export const OPACITY_MAX = 1
export const OPACITY_STEP = 0.05

/** Font-size slider bounds for the FreeText tool. 8 pt is the smallest that
 *  stays legible on paper; 36 pt covers a shouted margin verdict. */
export const FONT_SIZE_MIN = 8
export const FONT_SIZE_MAX = 36
export const FONT_SIZE_STEP = 1

export const DEFAULT_TOOL_PREFS: ToolPrefs = {
  tools: {
    pen: { ...PEN_DEFAULT, opacity: 1 },
    marker: { ...MARKER_DEFAULT, opacity: MARKER_OPACITY },
    shape: { ...SHAPE_DEFAULT, opacity: 1 }
  },
  markup: {
    highlight: { color: HIGHLIGHT_COLORS[0].rgb, opacity: HIGHLIGHT_FILL_ALPHA },
    underline: { color: UNDERLINE_COLOR, opacity: 1 },
    strikeout: { color: UNDERLINE_COLOR, opacity: 1 },
    squiggly: { color: UNDERLINE_COLOR, opacity: 1 }
  },
  text: { color: FREETEXT_COLOR, fontSize: FREETEXT_SIZE, font: TEXT_FONT_DEFAULT },
  eraserScope: 'draw',
  input: { fingerDraws: true, penSeen: false, penPressure: true, spaceHand: false }
}

const LS_KEY = 'pdfx-tool-prefs'
const COMMENT_COLOR_KEY = 'pdfx-comment-color'

const isRgb = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && n >= 0 && n <= 1)

/** Merge one stored tool entry over its default, dropping anything malformed —
 *  a hand-edited or version-skewed localStorage entry must never be able to
 *  produce an invisible or zero-width tool. */
/** Carry a stored v0.36 off-black forward to the pure black that replaced it.
 *  Only that one triple moves; every other stored colour is the user's own
 *  choice and is left exactly as it is. Applied on READ, so the correction
 *  happens on the first launch and needs no migration step of its own. */
function migrateInk(color: [number, number, number]): [number, number, number] {
  const isLegacy = color.every((v, i) => Math.abs(v - LEGACY_INK_BLACK[i]) < 0.001)
  return isLegacy ? [...INK_BLACK] : color
}

function mergeTool(key: DrawPrefKey, raw: unknown): ToolPref {
  const base = DEFAULT_TOOL_PREFS.tools[key]
  if (!raw || typeof raw !== 'object') return { ...base }
  const r = raw as Partial<ToolPref>
  return {
    color: isRgb(r.color) ? migrateInk(r.color) : base.color,
    width:
      typeof r.width === 'number' && Number.isFinite(r.width)
        ? clamp(r.width, TOOL_WIDTH_MIN, TOOL_WIDTH_MAX[key])
        : base.width,
    opacity:
      typeof r.opacity === 'number' && Number.isFinite(r.opacity)
        ? clamp(r.opacity, OPACITY_MIN, OPACITY_MAX)
        : base.opacity
  }
}

function mergeText(raw: unknown): TextPref {
  const base = DEFAULT_TOOL_PREFS.text
  if (!raw || typeof raw !== 'object') return { ...base }
  const r = raw as Partial<TextPref>
  return {
    color: isRgb(r.color) ? migrateInk(r.color) : base.color,
    fontSize:
      typeof r.fontSize === 'number' && Number.isFinite(r.fontSize)
        ? clamp(Math.round(r.fontSize), FONT_SIZE_MIN, FONT_SIZE_MAX)
        : base.fontSize,
    // A stored 'sans'/'hand' from v0.36 fails isTextFont and lands on the
    // default, which is exactly right for both of them.
    font: isTextFont(r.font) ? r.font : base.font
  }
}

function mergeMarkup(type: MarkupToolType, raw: unknown): MarkupPref {
  const base = DEFAULT_TOOL_PREFS.markup[type]
  if (!raw || typeof raw !== 'object') return { ...base }
  const r = raw as Partial<MarkupPref>
  return {
    color: isRgb(r.color) ? r.color : base.color,
    opacity:
      typeof r.opacity === 'number' && Number.isFinite(r.opacity)
        ? clamp(r.opacity, OPACITY_MIN, OPACITY_MAX)
        : base.opacity
  }
}

export function loadToolPrefs(): ToolPrefs {
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_KEY) ?? '{}')
    return {
      tools: {
        pen: mergeTool('pen', parsed?.tools?.pen),
        marker: mergeTool('marker', parsed?.tools?.marker),
        shape: mergeTool('shape', parsed?.tools?.shape)
      },
      markup: {
        highlight: mergeMarkup('highlight', parsed?.markup?.highlight),
        underline: mergeMarkup('underline', parsed?.markup?.underline),
        strikeout: mergeMarkup('strikeout', parsed?.markup?.strikeout),
        squiggly: mergeMarkup('squiggly', parsed?.markup?.squiggly)
      },
      text: mergeText(parsed?.text),
      eraserScope: parsed?.eraserScope === 'all' ? 'all' : 'draw',
      input: {
        fingerDraws:
          typeof parsed?.input?.fingerDraws === 'boolean'
            ? parsed.input.fingerDraws
            : !(parsed?.input?.penSeen === true),
        penSeen: parsed?.input?.penSeen === true,
        penPressure: parsed?.input?.penPressure !== false,
        spaceHand: parsed?.input?.spaceHand === true
      }
    }
  } catch {
    return structuredClone(DEFAULT_TOOL_PREFS)
  }
}

export function saveToolPrefs(prefs: ToolPrefs): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(prefs))
  } catch {
    /* remembering tool settings is a convenience, never a hard requirement */
  }
}

/** The colour a comment on selected text starts in: the last one chosen for a
 *  highlight — in the selection menu, the toolbar or a mark's own bubble —
 *  and yellow before that. Not the toolbar highlighter's colour: only the
 *  toolbar moves that one, so a grey picked there once came back on every
 *  comment, whatever was used since (Emil, 2026-12-28). Read at the moment of
 *  use, not held in state: every tab has a viewer of its own. */
export function loadCommentColor(): [number, number, number] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(COMMENT_COLOR_KEY) ?? 'null')
    if (isRgb(stored)) return stored
  } catch {
    /* unreadable: the default */
  }
  return DEFAULT_TOOL_PREFS.markup.highlight.color
}

export function rememberCommentColor(color: [number, number, number]): void {
  try {
    localStorage.setItem(COMMENT_COLOR_KEY, JSON.stringify(color))
  } catch {
    /* remembering a colour is a convenience */
  }
}

/** Forget every stored tool preference (app-wide reset to defaults) */
export function clearToolPrefs(): void {
  try {
    localStorage.removeItem(LS_KEY)
    localStorage.removeItem(COMMENT_COLOR_KEY)
  } catch {
    /* nothing to forget */
  }
}

const sameRgb = (a: [number, number, number], b: [number, number, number]): boolean =>
  a[0] === b[0] && a[1] === b[1] && a[2] === b[2]

/** True when a tool sits exactly on its shipped default — drives whether the
 *  popover's «Nullstill» link is offered at all (it stays hidden when there is
 *  nothing to undo, so the option never becomes visual noise). */
export function toolPrefIsDefault(key: DrawPrefKey, pref: ToolPref): boolean {
  const d = DEFAULT_TOOL_PREFS.tools[key]
  return sameRgb(pref.color, d.color) && pref.width === d.width && pref.opacity === d.opacity
}

export function markupPrefIsDefault(type: MarkupToolType, pref: MarkupPref): boolean {
  const d = DEFAULT_TOOL_PREFS.markup[type]
  return sameRgb(pref.color, d.color) && pref.opacity === d.opacity
}

export function textPrefIsDefault(pref: TextPref): boolean {
  const d = DEFAULT_TOOL_PREFS.text
  return sameRgb(pref.color, d.color) && pref.fontSize === d.fontSize && pref.font === d.font
}

