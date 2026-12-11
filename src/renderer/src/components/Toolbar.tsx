import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  CitedItem,
  CustomTone,
  CustomToneChoice,
  DoiInfo,
  FileError,
  NightTone,
  NightToneChoice,
  LanguagePreference,
  Settings,
  ThemeName,
  ThemePreference,
  UpdateCheckOutcome,
  UpdateUnsupportedReason,
  ZoteroInfo
} from '../../../shared/types'
import { zoteroKeyFromPath } from '../../../shared/zotero'
import {
  FILE_ICON_CHOICES,
  isFileIconVariant,
  splitVariant,
  variantFor,
  type FileIconChoice,
  type FileIconColouring
} from '../../../shared/file-icon'
import previewDocument from '../assets/file-icons/document.png'
import previewDocumentPlain from '../assets/file-icons/document-plain.png'
import previewDocumentLines from '../assets/file-icons/document-lines.png'
import previewDocumentLinesPlain from '../assets/file-icons/document-lines-plain.png'
import previewDocumentQuiet from '../assets/file-icons/document-quiet.png'
import previewDocumentQuietPlain from '../assets/file-icons/document-quiet-plain.png'
import previewApp from '../assets/file-icons/app.png'
import { pickTabIconFile, readTabIconFile } from '../tab-icon'
import {
  READING_FONT_MAX_LEN,
  READING_FONT_X_HEIGHT,
  applyReadingFont,
  filterFamilies,
  isFontInstalled,
  loadReadingFont,
  localFontsAvailable,
  normalizeReadingFont,
  orderFamilies,
  readingFontStack,
  listInstalledFonts,
  matchFontNames,
  saveReadingFont,
} from '../reading-font'
import type { InstalledFonts } from '../reading-font'
import { CITATION_STYLES } from '../../../shared/citation-style'
import type { CitationStyleId } from '../../../shared/citation-style'
import {
  applyPageTune,
  CUSTOM_TONE_ORDER,
  customToneCss,
  isPageInverted,
  lightTint,
  nightTint,
  NIGHT_TONE_ORDER,
  NIGHT_TONES,
  TUNE_RANGE
} from '../theme-tune'
import { bridge, isElectron, isExtension } from '../bridge'
import { setWebTakeover, webTakeoverEnabled } from '../extension-takeover'
import {
  addCustomColor,
  annotTypeLabel,
  colorLabel,
  FREETEXT_COLORS,
  hexToRgb,
  HIGHLIGHT_COLORS,
  MARKUP_TOOL_TYPES,
  PEN_COLORS,
  SHAPE_TOOL_TYPES,
  TEXT_FONT_FAMILIES,
  textFontCss,
  textFontOf,
  textFontParts,
  UNDERLINE_COLORS
} from '../annotations'
import type { DrawToolType, MarkupToolType, ShapeToolType } from '../annotations'
import { CustomSwatch, renderSwatches, useCustomColors, withCustomColors } from './ColorSwatches'
import { CustomColorPicker } from './SelectionMenu'
import { cleanCustomColors, forgetColor, rememberColor } from '../../../shared/custom-colors'
import {
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  FONT_SIZE_STEP,
  markupPrefIsDefault,
  OPACITY_MAX,
  OPACITY_MIN,
  OPACITY_STEP,
  textPrefIsDefault,
  TOOL_WIDTH_MAX,
  TOOL_WIDTH_MIN,
  TOOL_WIDTH_STEP,
  toolPrefIsDefault
} from '../tool-prefs'
import type { DrawPrefKey, EraserScope, MarkupPref, TextPref, ToolPref } from '../tool-prefs'
import { errorText, t, useLang } from '../i18n'
import type { MsgKey } from '../i18n'
import type { SavedSignature } from '../signatures'
import { READ_ALOUD } from '../flags'
import { useDismissable } from '../useDismissable'
import { updateOutcomeText } from './Welcome'
import ShortcutsDialog from './ShortcutsDialog'
import { openAiTools } from './AiToolsDialog'
import {
  bubblesWhileTyping,
  commandForEvent,
  isKeyboardCaptured,
  shortcutLabel,
  withShortcut,
  withShortcuts
} from '../keymap'
import {
  IconArrowLeft,
  IconArrowRight,
  IconBook,
  IconChevronDown,
  IconCopy,
  IconEraser,
  IconEye,
  IconEyeOff,
  IconFitPage,
  IconFitWidth,
  IconFullscreen,
  IconHand,
  IconGear,
  IconComment,
  IconHeart,
  IconKeyboard,
  IconMarginNotes,
  IconMarker,
  IconMarkupHighlight,
  IconMarkupSquiggly,
  IconMarkupStrikeout,
  IconMarkupUnderline,
  IconMinus,
  IconMore,
  IconPen,
  IconPin,
  IconPinOff,
  IconPlus,
  IconPresent,
  IconImageGrab,
  IconPrint,
  IconRedo,
  IconReload,
  IconReset,
  IconSaveAs,
  IconRotateCcw,
  IconRotateCw,
  IconSave,
  IconUndo,
  IconSearch,
  IconSpeaker,
  IconCoverPage,
  IconPaged,
  IconSpread,
  IconTextMarkup,
  IconShapeArrow,
  IconShapeCircle,
  IconShapeLine,
  IconShapeSquare,
  IconShapes,
  IconChevronLeft,
  IconSidebar,
  IconSignature,
  IconSparkle,
  IconSplit,
  IconFolderOpen,
  IconSwapPanes,
  IconNote,
  IconText,
  IconTrash,
  IconTextSettings,
  IconView
} from './icons'

export type ToolName = DrawToolType

/** «Halseth & Wu (2026) — Title», from whatever fields the cited item actually
 *  has (a Zotero record or a DOI's metadata); falls back to the formatted
 *  citation for a bare item. */
function citedLine(info: CitedItem, requestedStyle: CitationStyleId): string {
  const names =
    info.creators.length > 2
      ? `${info.creators[0]} ${t('zotero.etAl')}`
      : info.creators.join(' & ')
  const head = [names, info.year ? `(${info.year})` : ''].filter(Boolean).join(' ')
  const line = [head, info.title].filter(Boolean).join(' — ') || info.citation
  // The source answered in another style than asked (Zotero without that
  // style installed): say so, or the copied reference silently disagrees
  // with the picker.
  return info.style === requestedStyle ? line : `${line} · ${t('cite.styleFallback')}`
}

const SHAPE_ICONS: Record<ShapeToolType, (p: { size?: number }) => React.JSX.Element> = {
  square: IconShapeSquare,
  circle: IconShapeCircle,
  line: IconShapeLine,
  arrow: IconShapeArrow
}

const MARKUP_ICONS: Record<MarkupToolType, (p: { size?: number }) => React.JSX.Element> = {
  highlight: IconMarkupHighlight,
  underline: IconMarkupUnderline,
  strikeout: IconMarkupStrikeout,
  squiggly: IconMarkupSquiggly
}

const SHAPE_LABEL_KEYS: Record<ShapeToolType, MsgKey> = {
  square: 'shape.square',
  circle: 'shape.circle',
  line: 'shape.line',
  arrow: 'shape.arrow'
}

/** Zoom steps offered in the Visning menu. 100 % is in the row rather than
 *  only as a separate "actual size" action — the two are the same thing, and
 *  Ctrl+0 plus the typed zoom field already cover it. */
const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200, 400] as const

/** Any touch digitizer at all — gates the finger-routing option so it never
 *  shows on a plain desktop. maxTouchPoints, not (pointer: coarse): a Surface
 *  with its keyboard attached has a fine primary pointer AND a touch screen. */
const HAS_TOUCH = navigator.maxTouchPoints > 0

interface Props {
  page: number
  pageCount: number
  zoomPercent: number
  settings: Settings
  /** What 'auto' resolves to right now — the tune slider follows the theme the
   *  reader actually SEES, not the stored preference. */
  resolvedTheme: ThemeName
  sidebarOpen: boolean
  canNavBack: boolean
  canNavForward: boolean
  /** Hand tool (issue #44): a mouse drag moves the page instead of
   *  selecting. A toggle beside back/forward — it is navigation, not
   *  marking, so it lives outside the tool fieldset and its lock. */
  handTool: boolean
  onToggleHand(): void
  /** The hand's one option: Space held is the hand while held */
  spaceHand: boolean
  onSpaceHandChange(on: boolean): void
  activeTool: ToolName | null
  toolPrefs: Record<DrawPrefKey, ToolPref>
  onToolSelect(tool: ToolName | null): void
  /** Text-anchored markup tool (highlight/underline/strikeout/squiggly) — a
   *  persistent tool that marks up the text selection, distinct from freehand */
  activeMarkup: MarkupToolType | null
  markupPrefs: Record<MarkupToolType, MarkupPref>
  onMarkupSelect(type: MarkupToolType | null): void
  onMarkupPrefChange(type: MarkupToolType, patch: Partial<MarkupPref>): void
  onMarkupPrefReset(type: MarkupToolType): void
  /** What the eraser removes: hand-drawn marks only, or every annotation */
  eraserScope: EraserScope
  onEraserScopeChange(scope: EraserScope): void
  /** Touch routing while a tool is armed: finger draws vs finger navigates
   *  (pen-only drawing). Offered only on devices that have touch at all. */
  fingerDraws: boolean
  onFingerDrawsChange(fingerDraws: boolean): void
  /** Pen tool: pressure-sensitive vs fixed width — offered once a pen exists */
  penSeen: boolean
  penPressure: boolean
  onPenPressureChange(penPressure: boolean): void
  /** View rotation + two-page spread (live in the Visning menu) */
  spread: boolean
  /** Spread sub-option: page 1 alone, pairs 2-3, 4-5 … (only while spread is on) */
  coverPage: boolean
  onRotate(dir: 1 | -1): void
  onToggleSpread(): void
  onToggleCoverPage(): void
  /** «Bla side for side» (issue #29): a preference for every document */
  paged: boolean
  onTogglePaged(): void
  onToolPrefChange(tool: DrawPrefKey, patch: Partial<ToolPref>): void
  onToolPrefReset(tool: DrawPrefKey): void
  /** FreeText tool look (text colour + font size) */
  textPref: TextPref
  onTextPrefChange(patch: Partial<TextPref>): void
  onTextPrefReset(): void
  onNavBack(): void
  onNavForward(): void
  onToggleSidebar(): void
  /** Go to the library. Closes nothing — the documents stay open behind it,
   *  in the tab strip, and this one is exactly where you left it when you come
   *  back to it. */
  onLeaveDocument(): void
  onGoToPage(page: number): void
  onZoomIn(): void
  onZoomOut(): void
  onZoomTo(percent: number): void
  onFitWidth(): void
  onFitPage(): void
  /** Current fit mode, so the fit control can be highlighted */
  fitMode: 'width' | 'page' | 'custom'
  /** Which fit the single inline fit button switches to next (mirrors the W
   *  shortcut) — the toolbar shows ONE fit toggle instead of two buttons */
  fitTarget: 'width' | 'page'
  onSettingsChange(patch: Partial<Settings>): void
  onToggleSearch(): void
  /** Absolute path/URL of the open document. Feeds the save menu's Zotero
   *  section, whose existence is a pure path check (shared/zotero.ts) — no
   *  IPC or network unless the menu opens over a detected file. */
  filePath: string
  /** The document's own DOI as read from its metadata/first pages, or null.
   *  Feeds the save menu's reference reserve — shown only when no Zotero
   *  record was resolved for the file (the library's own metadata wins). */
  doi: string | null
  /** Unsaved annotation changes exist (enables the save button) */
  dirty: boolean
  onSave(): void
  /** Save a copy of the document to a user-chosen location */
  onSaveAs(): void
  /** Platform can write annotation changes back to the file in place (Electron).
   *  When false the in-place Save button is hidden — Save-to-disk is the save. */
  canSaveInPlace: boolean
  /** All annotations temporarily hidden (clean reading view) */
  annotsHidden: boolean
  onToggleAnnots(): void
  /** The margin view (comments as cards beside the page): a switch in the view
   *  menu under «Skjul merknader», with the side choice folding out when on.
   *  The notes tab keeps the same controls — that is the home for everything
   *  comment-related — but reaching it took three steps, more with the toolbar
   *  hidden, and the view menu is where the reading surface is shaped
   *  (Emil, 2026-10-27; the toolbar's own button came out on 2026-08-09 and
   *  stays out — no new icon in the strip). */
  marginOn: boolean
  marginSide: 'left' | 'right'
  onToggleMargin(): void
  onMarginSideChange(side: 'left' | 'right'): void
  /** Annotation undo/redo (mirrors Ctrl+Z/Y — needed for pen/touch use) */
  canUndo: boolean
  canRedo: boolean
  onUndo(): void
  onRedo(): void
  /** Print — reached from the Save button's chevron menu, not an icon of its own */
  onPrint(): void
  /** «Kopier bilde …» — arm the marquee that takes a picture out of the page.
   *  Same home as print: everything that sends content OUT of the app lives
   *  under the Save chevron, and this is an export like the others. It also
   *  sits in the page's right-click menu, where the gesture starts anyway. */
  onGrabImage(): void
  readAloudOpen: boolean
  onToggleReadAloud(): void
  aiOpen: boolean
  onToggleAi(): void
  /* No snipActive/onToggleSnip: snip-to-explain is armed from the assistant
     composer and from right-click on the page, not from the toolbar. */
  /** Note placement: armed = click-to-place overlay is up */
  noteActive: boolean
  onToggleNote(): void
  /** A signature is armed and waiting for a click on the page */
  signatureActive: boolean
  /** Saved signatures, newest first — the menu lists them as pictures */
  signatures: SavedSignature[]
  /** Main button: arm the only signature, or open the pad when there are none */
  onSignaturePrimary(): void
  /** Arm this saved signature for placement (null disarms) */
  onSignaturePick(id: string | null): void
  onSignatureDraw(): void
  onSignatureDelete(id: string): void
  /** The «Signert»-indicator, when the document carries digital signatures.
   *  Passed in rather than built here: it is about the DOCUMENT, and the
   *  toolbar has no business reading the file. */
  signatureInfo?: React.ReactNode
  /** The document takes no marks (an XFA form, src/renderer/src/xfa.ts): the
   *  whole annotation-tool group is disabled, with the reason as its tooltip.
   *  Navigation, zoom, search, themes and the assistant stay live. */
  toolsLocked?: boolean
  /** Open the assistant panel showing its key settings (gear-menu shortcut) */
  onOpenAiSettings(): void
  /** Toolbar auto-hide: pinned = always shown, unpinned = reveals on hover */
  toolbarPinned: boolean
  onTogglePin(): void
  /** The page field was focused by its shortcut: the viewer peeks a tucked
   *  toolbar so the field is SEEN (issue #61 — Ctrl+G with the toolbar hidden
   *  used to put the caret in a field with opacity 0, and every digit typed
   *  went somewhere the reader could not look) */
  onPageFieldShortcut(): void
  onPresent(): void
  onToggleFullscreen(): void
  /** Split view: a second pages column, equal in every way except that page and
   *  zoom are its own — so the toolbar's centre gains a column switcher, and its
   *  one cluster drives whichever column that switcher points at. */
  splitOpen: boolean
  onSwapPanes(): void
  onToggleSplit(): void
  /** Desktop: the OTHER documents open in this window, offered under «Åpne i
   *  delt visning» in the view menu together with a file picker — the visible
   *  home of the two-document split (the tab menu and dragging a tab into a
   *  column are the fast paths). Undefined where the platform has no tabs. */
  splitCandidates?:
    | { docs: { name: string; path: string }[]; onOpen(path: string): void; onOpenOther(): void }
    | undefined
  activePane: 'a' | 'b'
  onActivatePane(pane: 'a' | 'b'): void
  /** Close one named column, keeping the other's content */
  onClosePane(pane: 'a' | 'b'): void
  panePage: number
  /** Pane B's page count when it shows a DIFFERENT document (two-file split);
   *  undefined = same document, the shared pageCount applies (`| undefined`:
   *  forwarded unconditionally under exactOptionalPropertyTypes) */
  panePageCount?: number | undefined
  paneZoomPercent: number
  paneFitMode: 'width' | 'page' | 'custom'
  paneFitTarget: 'width' | 'page'
  onPaneGoToPage(page: number): void
  onPaneZoomTo(percent: number): void
  onPaneZoomIn(): void
  onPaneZoomOut(): void
  onPaneFitWidth(): void
  onPaneFitPage(): void
  /** Restore every preference to its shipped default (gear menu, confirmed) */
  onResetApp(): void
  /** Bumped to open the gear menu with «Navn på merknader» focused and
   *  selected — the author's name in a comment popup leads here. 0 = never. */
  authorFieldAsk?: number
}

// No standalone Sepia button: sepia is one of the light paper tones under
// «Farge» (Emil, 2026-09-02). The ThemeName 'sepia' survives for stored
// settings and the auto-mode light choice; the picker maps it onto «Farge».
const THEMES: { id: ThemePreference; labelKey: MsgKey }[] = [
  { id: 'day', labelKey: 'tb.themeDay' },
  { id: 'custom', labelKey: 'tb.themeCustom' },
  { id: 'night', labelKey: 'tb.themeNight' },
  { id: 'nightHc', labelKey: 'tb.themeNightHc' },
  { id: 'auto', labelKey: 'tb.themeAuto' }
]

const TONE_LABELS: Record<CustomTone, MsgKey> = {
  sepia: 'tb.themeSepia',
  gray: 'tb.toneGray',
  green: 'tb.toneGreen',
  blue: 'tb.toneBlue',
  sand: 'tb.toneSand'
}

/** The Explorer file-icon picker (issue #26): what each chip shows and says.
 *  The previews are the real 48 px renders (scripts/render-file-icon.cjs),
 *  so the row shows exactly what Explorer will. */
const FILE_ICON_PREVIEWS: Record<FileIconChoice, string | null> = {
  document: previewDocument,
  'document-plain': previewDocumentPlain,
  'document-lines': previewDocumentLines,
  'document-lines-plain': previewDocumentLinesPlain,
  'document-quiet': previewDocumentQuiet,
  'document-quiet-plain': previewDocumentQuietPlain,
  app: previewApp,
  custom: null
}
const FILE_ICON_LABELS: Record<FileIconColouring | 'app' | 'custom', MsgKey> = {
  document: 'settings.fileIconDocument',
  'document-lines': 'settings.fileIconLines',
  'document-quiet': 'settings.fileIconQuiet',
  app: 'settings.fileIconApp',
  custom: 'settings.fileIconCustom'
}
const FILE_ICON_TIPS: Record<FileIconColouring | 'app' | 'custom', MsgKey> = {
  document: 'settings.fileIconDocumentTip',
  'document-lines': 'settings.fileIconLinesTip',
  'document-quiet': 'settings.fileIconQuietTip',
  app: 'settings.fileIconAppTip',
  custom: 'settings.fileIconCustomTip'
}

const NIGHT_TONE_LABELS: Record<NightTone, MsgKey> = {
  warm: 'tb.toneWarm',
  gray: 'tb.toneGray',
  blue: 'tb.toneBlue',
  green: 'tb.toneGreen',
  paper: 'tb.tonePaper'
}

const LANGUAGES: { id: LanguagePreference; label: string }[] = [
  // Language names stay in their own language — standard for language pickers
  { id: 'nb', label: 'Norsk' },
  { id: 'en', label: 'English' },
  // «简体中文», not «中文（简体）»: the same name, short enough to share one
  // row of the gear menu with the others
  { id: 'zh', label: '简体中文' },
  { id: 'tr', label: 'Türkçe' },
  { id: 'auto', label: 'Auto' }
]

/** Percent readout for the opacity sliders (0.45 → «45 %») */
const pct = (v: number): string => `${Math.round(v * 100)} %`

/** The fit button's tooltip. The «W veksler …» clause is not appended with
 *  withShortcut because it is a sentence about the key rather than a suffix —
 *  and it has to vanish entirely if the reader unbound the toggle. */
const fitTip = (whole: boolean): string => {
  const base = t(whole ? 'tb.fitPageTip' : 'tb.fitWidthTip')
  const keys = shortcutLabel('zoom.fitToggle')
  return keys ? `${base} (${t('tb.fitToggleHint', { keys })})` : base
}

/** The one shared shape of an option popover's reset affordance: a quiet text
 *  link that only exists while there is something to undo, so an untouched tool
 *  shows no extra chrome at all. */
function ResetLink({ hidden, onClick }: { hidden: boolean; onClick(): void }): React.JSX.Element | null {
  if (hidden) return null
  return (
    <button className="tool-reset" onClick={onClick} title={t('tb.resetToolTip')}>
      <IconReset size={12} />
      {t('tb.resetTool')}
    </button>
  )
}

/** Every toolbar menu opts out of useDismissable's own Escape: the consolidated
 *  keydown effect below owns Escape for all of them, because it has to close the
 *  reset confirmation before the menu that contains it. */
const NO_ESCAPE = { escape: false } as const

export default function Toolbar({
  authorFieldAsk = 0,
  page,
  pageCount,
  zoomPercent,
  settings,
  resolvedTheme,
  sidebarOpen,
  canNavBack,
  canNavForward,
  handTool,
  onToggleHand,
  spaceHand,
  onSpaceHandChange,
  activeTool,
  toolPrefs,
  onToolSelect,
  activeMarkup,
  markupPrefs,
  onMarkupSelect,
  onMarkupPrefChange,
  onMarkupPrefReset,
  eraserScope,
  onEraserScopeChange,
  fingerDraws,
  onFingerDrawsChange,
  penSeen,
  penPressure,
  onPenPressureChange,
  spread,
  coverPage,
  onRotate,
  onToggleSpread,
  onToggleCoverPage,
  paged,
  onTogglePaged,
  onToolPrefChange,
  onToolPrefReset,
  textPref,
  onTextPrefChange,
  onTextPrefReset,
  onNavBack,
  onNavForward,
  onToggleSidebar,
  onLeaveDocument,
  onGoToPage,
  onZoomIn,
  onZoomOut,
  onZoomTo,
  onFitWidth,
  onFitPage,
  fitMode,
  fitTarget,
  onSettingsChange,
  onToggleSearch,
  filePath,
  doi,
  dirty,
  onSave,
  onSaveAs,
  canSaveInPlace,
  annotsHidden,
  onToggleAnnots,
  marginOn,
  marginSide,
  onToggleMargin,
  onMarginSideChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onPrint,
  onGrabImage,
  readAloudOpen,
  onToggleReadAloud,
  aiOpen,
  onToggleAi,
  noteActive,
  onToggleNote,
  signatureActive,
  signatures,
  onSignaturePrimary,
  onSignaturePick,
  onSignatureDraw,
  onSignatureDelete,
  signatureInfo,
  toolsLocked = false,
  onOpenAiSettings,
  toolbarPinned,
  onTogglePin,
  onPageFieldShortcut,
  onPresent,
  onToggleFullscreen,
  splitOpen,
  onSwapPanes,
  onToggleSplit,
  splitCandidates,
  activePane,
  onActivatePane,
  onClosePane,
  panePage,
  panePageCount,
  paneZoomPercent,
  paneFitMode,
  paneFitTarget,
  onPaneGoToPage,
  onPaneZoomTo,
  onPaneZoomIn,
  onPaneZoomOut,
  onPaneFitWidth,
  onPaneFitPage,
  onResetApp
}: Props): React.JSX.Element {
  useLang()
  const [pageInput, setPageInput] = useState(String(page))
  const [panePageInput, setPanePageInput] = useState(String(panePage))
  /** Which column's zoom readout is being typed into (null = neither) */
  const [zoomEditing, setZoomEditing] = useState<'a' | 'b' | null>(null)
  const [zoomInput, setZoomInput] = useState('')
  /** The remembered colour-wheel picks, after the fixed palette in the
   *  marker and markup menus — the same swatches the selection menu offers,
   *  so a colour picked there is a colour the tools can use (issue #50) */
  const customColors = useCustomColors()
  // Reading-mode menu (themes) and the Visning menu (zoom, page layout,
  // screen, windows) are separate surfaces: one is about how the PAPER looks,
  // the other about how it is laid out in the window.
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  /** Intensity slider mid-drag: previewed live via applyPageTune, but only
   *  COMMITTED to settings on release — settings:set is a synchronous file
   *  write per call, and a drag emits dozens of ticks. null = not dragging. */
  const [tuneDraft, setTuneDraft] = useState<{ key: 'sepia' | 'night' | 'custom'; value: number } | null>(null)
  // The reading font (docs/TYPOGRAPHY.md § 6). The field's draft follows the
  // keystrokes and feeds the sample line; the face itself is committed on
  // Enter or on leaving the field, so the reading surfaces never flicker
  // through every prefix of a name. Re-read whenever the menu opens, since
  // the app-wide reset (PdfViewer) clears the store behind this component.
  const [readingFont, setReadingFont] = useState(loadReadingFont)
  const [fontDraft, setFontDraft] = useState(readingFont)
  useEffect(() => {
    if (!themeMenuOpen) return
    const stored = loadReadingFont()
    setReadingFont(stored)
    setFontDraft(stored)
    setFontPicker((p) => (p === 'gone' ? p : 'idle'))
    setFontHover(null)
  }, [themeMenuOpen])
  const commitReadingFont = (raw: string): void => {
    const name = normalizeReadingFont(raw)
    setFontDraft(name)
    if (name === readingFont) return
    setReadingFont(name)
    saveReadingFont(name)
    applyReadingFont(name)
  }
  const fontDraftName = normalizeReadingFont(fontDraft)
  const fontInstalled = useMemo(() => isFontInstalled(fontDraftName), [fontDraftName])
  // The machine's faces, ONE list behind two offers (TYPOGRAPHY.md § 5–6):
  // chips under the field as the name is typed, and the whole list behind
  // «Velg …». The list is asked for on the first keystroke WITHOUT a prompt
  // (Chromium's where the state already reads granted — the desktop — else
  // the common faces that measure as installed) and again, the browser's one
  // prompt allowed, on the «Velg …» click. A Block in the extension comes
  // back as an empty list, read through the permission state; the measured
  // list then stands in and the open list says so. Either way a pick fills
  // the same field through commitReadingFont, so the typed name stays the
  // baseline and the sample, the missing-hint and the reset are untouched.
  const [fontFaces, setFontFaces] = useState<InstalledFonts | null>(null)
  const [fontPicker, setFontPicker] = useState<'idle' | 'busy' | 'open' | 'gone'>(() =>
    localFontsAvailable() ? 'idle' : 'gone'
  )
  const [fontActive, setFontActive] = useState(-1)
  const [fontHover, setFontHover] = useState<string | null>(null)
  const fontInputRef = useRef<HTMLInputElement>(null)
  const fontListRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!fontDraftName || fontFaces !== null) return
    let live = true
    void listInstalledFonts(false).then((faces) => {
      if (live) setFontFaces(faces)
    })
    return () => {
      live = false
    }
  }, [fontDraftName, fontFaces])
  const closeFontList = (): void => {
    setFontPicker((p) => (p === 'open' ? 'idle' : p))
    setFontHover(null)
  }
  const openFontPicker = async (): Promise<void> => {
    setFontPicker('busy')
    const faces = await listInstalledFonts(true)
    setFontFaces(faces)
    setFontActive(-1)
    setFontPicker('open')
    fontInputRef.current?.focus()
  }
  const pickFont = (name: string): void => {
    commitReadingFont(name)
    closeFontList()
  }
  // With the committed name in the field the whole list shows, the current
  // face first; anything else typed narrows it
  const fontChoices = useMemo(() => {
    if (fontPicker !== 'open' || !fontFaces) return []
    const query = fontDraftName === readingFont ? '' : fontDraft
    return filterFamilies(orderFamilies(fontFaces.families, readingFont), query)
  }, [fontPicker, fontFaces, readingFont, fontDraft, fontDraftName])
  // The chips as the name is typed; the open list narrows itself instead
  const fontSuggestions = useMemo(
    () =>
      fontFaces && fontDraftName && fontPicker !== 'open' ? matchFontNames(fontDraftName, fontFaces.families) : [],
    [fontFaces, fontDraftName, fontPicker]
  )
  useEffect(() => {
    if (fontActive < 0) return
    const item = fontListRef.current?.children[fontActive]
    if (item instanceof HTMLElement) item.scrollIntoView({ block: 'nearest' })
  }, [fontActive])
  // The sample follows the hovered row while the list is open
  const fontSampleName = fontHover ?? fontDraftName
  const [viewMenuOpen, setViewMenuOpen] = useState(false)
  // Save is a split button: the frequent action (write changes back to the
  // file) stays one click, the rare one (save a copy) moves behind the
  // chevron — one glyph less in a row of three disk-like icons.
  const [saveMenuOpen, setSaveMenuOpen] = useState(false)
  // The Zotero section of that menu. A storage-layout path is Zotero's by
  // construction (instant badge, pure path check); a LINKED attachment's path
  // says nothing, so the platform is asked once per document — it matches the
  // filename against the library's attachment list, cached platform-side. The
  // section shows on a resolved item, or on a named failure for a storage path
  // (the path itself is the proof there). Failures are never cached, so opening
  // the menu re-asks — the user may have started Zotero since.
  const zoteroKey = zoteroKeyFromPath(filePath)
  const [zoteroFetch, setZoteroFetch] = useState<{
    loading: boolean
    result: ZoteroInfo | FileError | null
  }>({ loading: false, result: null })
  // One «Kopiert» flash for both citation sections, keyed by section + row,
  // so a copy in the DOI reserve never lights the Zotero row of the same kind.
  const [copiedRow, setCopiedRow] = useState<string | null>(null)
  const copyRow = (key: string, text: string): void => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedRow(key)
      window.setTimeout(() => setCopiedRow((c) => (c === key ? null : c)), 1500)
    })
  }
  const zoteroResolved = zoteroFetch.result !== null && !('error' in zoteroFetch.result)
  const zoteroHit = zoteroKey !== null || zoteroFetch.result !== null
  // The style is one setting for both sections; a change re-asks (the
  // platform caches per style, so switching back is instant).
  const citationStyle = settings.citationStyle
  const askZotero = useCallback(() => {
    let stale = false
    setZoteroFetch((z) => ({ loading: true, result: z.result }))
    void bridge.zoteroInfo(filePath, citationStyle).then((result) => {
      if (!stale) setZoteroFetch({ loading: false, result })
    })
    return () => {
      stale = true
    }
  }, [filePath, citationStyle])
  useEffect(() => {
    setZoteroFetch({ loading: false, result: null })
    setCopiedRow(null)
    return askZotero()
  }, [askZotero])
  useEffect(() => {
    if (!saveMenuOpen || zoteroResolved) return undefined
    setCopiedRow(null)
    return askZotero()
  }, [saveMenuOpen, zoteroResolved, askZotero])
  // The DOI reserve of the same menu: for a document with a DOI and no
  // resolved Zotero record. Nothing is fetched until the row is clicked — the
  // lookup leaves the machine (doi.org), and the row says so. Per document:
  // a new file starts over; the platform caches successes for the session, so
  // a second click for a document seen before is instant.
  const [doiFetch, setDoiFetch] = useState<{
    loading: boolean
    result: DoiInfo | FileError | null
  }>({ loading: false, result: null })
  const askDoi = useCallback((): void => {
    if (!doi) return
    setDoiFetch((d) => ({ loading: true, result: d.result }))
    void bridge.doiCite(doi, citationStyle).then((result) => {
      // A stale answer (the document changed mid-flight) must not land on the
      // new document: the effect below reset the state, so only accept when
      // the lookup shown is still the one in flight.
      setDoiFetch((d) => (d.loading ? { loading: false, result } : d))
    })
  }, [doi, citationStyle])
  /** Whether the user has clicked the lookup for THIS document — a style
   *  change then re-asks on its own (the click was the consent), while a new
   *  document starts over behind the row again. */
  const doiAsked = useRef(false)
  useEffect(() => {
    doiAsked.current = false
    setDoiFetch({ loading: false, result: null })
  }, [doi])
  useEffect(() => {
    if (doiAsked.current) askDoi()
  }, [askDoi])
  const askDoiClick = (): void => {
    doiAsked.current = true
    askDoi()
  }
  // The gear menu: the app's technical surface (language, annotation
  // visibility, AI setup, update check, reset, version/about)
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false)
  /** The gear menu's file/tab-icon picker, folded to one row until opened */
  const [iconPickerOpen, setIconPickerOpen] = useState(false)
  const [resetAsk, setResetAsk] = useState(false)
  /** The keyboard map, opened from the gear menu */
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  /** Extension only: whether http(s) PDFs open here (extension-takeover.ts).
   *  Read when the gear menu opens — the flag lives in the extension's own
   *  storage, not in Settings, since no other platform has the switch. */
  const [webTakeover, setWebTakeoverState] = useState(true)
  useEffect(() => {
    if (!settingsMenuOpen || !isExtension) return
    void webTakeoverEnabled().then(setWebTakeoverState)
  }, [settingsMenuOpen])
  const [appVersion, setAppVersion] = useState('')
  const [updChecking, setUpdChecking] = useState(false)
  const [updOutcome, setUpdOutcome] = useState<UpdateCheckOutcome | null>(null)
  // undefined until probed; 'store' hides the check (Store owns updates there)
  const [updSupport, setUpdSupport] = useState<UpdateUnsupportedReason | null | undefined>(undefined)
  // The Explorer file icon: offered only where main says it can be changed
  // (an installed Windows build); the note under it reports the outcome
  const [fileIconOk, setFileIconOk] = useState<boolean | undefined>(undefined)
  const [fileIconNote, setFileIconNote] = useState<string | null>(null)
  // «Med S-merke»: follows the selected variant while one is selected, and
  // remembers the last position otherwise, so the row's three chips show the
  // badged or the plain set accordingly
  const [badgePref, setBadgePref] = useState(true)
  // Which icon the row picks: Explorer's where main can write it, the browser
  // tab's in the extension (and the web preview, which is a tab too), and
  // none in a desktop build that cannot change the file icon
  const iconTarget: 'file' | 'tab' | null = fileIconOk ? 'file' : !isElectron ? 'tab' : null
  const iconChoice = iconTarget === 'tab' ? settings.tabIcon : settings.fileIcon
  const fileIconBadge = isFileIconVariant(iconChoice) ? splitVariant(iconChoice).badge : badgePref
  const chooseFileIcon = async (choice: FileIconChoice): Promise<void> => {
    const r = await bridge.setFileIcon(choice)
    if (r.ok) {
      onSettingsChange({ fileIcon: r.fileIcon, fileIconPath: r.fileIconPath })
      setFileIconNote(t('settings.fileIconApplied'))
    } else if (!r.cancelled) {
      setFileIconNote(errorText({ error: r.error, code: r.code }))
    }
  }
  // The tab icon changes the moment the setting does (ExtensionApp applies
  // it), so there is no «may take a moment» note — only a refusal gets one
  const chooseTabIcon = async (choice: FileIconChoice): Promise<void> => {
    if (choice !== 'custom') {
      onSettingsChange({ tabIcon: choice })
      setFileIconNote(null)
      return
    }
    const file = await pickTabIconFile()
    if (!file) return
    const r = await readTabIconFile(file)
    if (r.ok) {
      onSettingsChange({ tabIcon: 'custom', tabIconImage: r.image })
      setFileIconNote(null)
    } else {
      setFileIconNote(t(`iconerr.${r.code}`))
    }
  }
  const chooseIcon = iconTarget === 'tab' ? chooseTabIcon : chooseFileIcon
  // Outside-click closers listen for pointerdown in the capture phase:
  // pointerdown always fires (page overlays may suppress the compat
  // mousedown via preventDefault) and capture beats stopPropagation.
  /** Which tool has its option menu open. Named, because the overflow rows
   *  refer to it too now — a folded tool opens the same menu its inline
   *  chevron would. */
  type ToolMenuKey = DrawPrefKey | 'markup' | 'eraser' | 'text' | 'signature' | 'hand'
  const [toolMenu, setToolMenu] = useState<ToolMenuKey | null>(null)
  // Last markup type the user activated, so the split button's main click
  // re-arms that type rather than always defaulting to highlight
  const [markupType, setMarkupType] = useState<MarkupToolType>('highlight')
  const themeMenuRef = useRef<HTMLDivElement>(null)
  const viewMenuRef = useRef<HTMLDivElement>(null)
  const saveMenuRef = useRef<HTMLDivElement>(null)
  const toolMenuRef = useRef<HTMLDivElement>(null)
  const settingsMenuRef = useRef<HTMLDivElement>(null)
  /** The page field, so the Gå-til-side command can focus it. Only ever one is
   *  rendered — the single cluster drives whichever column is active. */
  const pageInputRef = useRef<HTMLInputElement>(null)
  /** Read through a ref by the once-mounted shortcut listener below */
  const onPageFieldShortcutRef = useRef(onPageFieldShortcut)
  onPageFieldShortcutRef.current = onPageFieldShortcut
  // Responsive overflow: secondary buttons fold into a "…" menu (left of the
  // protected Assistant button) when the toolbar is too narrow for them all.
  const toolbarRef = useRef<HTMLDivElement>(null)
  const spacerRef = useRef<HTMLDivElement>(null)
  const overflowMenuRef = useRef<HTMLDivElement>(null)
  const [hiddenCount, setHiddenCount] = useState(0)
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false)

  // Stable closers so the shared hook does not re-bind its listeners each render
  const closeToolMenu = useCallback(() => setToolMenu(null), [])
  const closeThemeMenu = useCallback(() => setThemeMenuOpen(false), [])
  const closeViewMenu = useCallback(() => setViewMenuOpen(false), [])
  const closeSaveMenu = useCallback(() => setSaveMenuOpen(false), [])
  const closeSettingsMenu = useCallback(() => setSettingsMenuOpen(false), [])

  // The author's name in a comment popup asks for the ONE place a name is set:
  // the gear menu, every other menu closed, the field focused with its text
  // selected so typing replaces it
  const authorInputRef = useRef<HTMLInputElement>(null)
  const authorFocusPending = useRef(false)
  useEffect(() => {
    if (!authorFieldAsk) return
    setThemeMenuOpen(false)
    setViewMenuOpen(false)
    setSaveMenuOpen(false)
    setOverflowMenuOpen(false)
    setToolMenu(null)
    setSettingsMenuOpen(true)
    authorFocusPending.current = true
  }, [authorFieldAsk])
  useEffect(() => {
    if (!settingsMenuOpen || !authorFocusPending.current) return
    authorFocusPending.current = false
    const input = authorInputRef.current
    if (!input) return
    input.focus()
    input.select()
  }, [settingsMenuOpen, authorFieldAsk])
  const closeOverflowMenu = useCallback(() => setOverflowMenuOpen(false), [])

  // Escape for all five toolbar menus is owned by the consolidated handler
  // below, which has to close the reset confirmation first — hence escape: false.
  useDismissable(toolMenuRef, toolMenu !== null, closeToolMenu, NO_ESCAPE)

  // 'shape' is not a draw tool of its own (the four shapes are) — its options
  // popover is opened straight from the Former button, not through here.
  const selectTool = (tool: 'pen' | 'marker' | 'eraser'): void => {
    if (activeTool === tool) {
      if (tool === 'eraser') {
        // The eraser is toggled off far more often than it is reconfigured —
        // its options live behind the chevron, not behind a second click.
        onToolSelect(null)
      } else {
        // Second click on the active tool opens its options; third closes tool
        if (toolMenu === tool) {
          setToolMenu(null)
          onToolSelect(null)
        } else {
          setToolMenu(tool)
        }
      }
    } else {
      onToolSelect(tool)
      setToolMenu(null)
    }
  }

  const shapeActive = (SHAPE_TOOL_TYPES as readonly string[]).includes(activeTool ?? '')

  useEffect(() => {
    setPageInput(String(page))
  }, [page])

  useEffect(() => {
    setPanePageInput(String(panePage))
  }, [panePage])

  useDismissable(themeMenuRef, themeMenuOpen, closeThemeMenu, NO_ESCAPE)

  useDismissable(viewMenuRef, viewMenuOpen, closeViewMenu, NO_ESCAPE)

  useDismissable(saveMenuRef, saveMenuOpen, closeSaveMenu, NO_ESCAPE)

  useDismissable(settingsMenuRef, settingsMenuOpen, closeSettingsMenu, NO_ESCAPE)

  // Esc closes any open toolbar menu (and the reset confirmation) before the
  // viewer's own Esc chain gets a look in — a menu must never trap the user.
  useEffect(() => {
    if (
      !themeMenuOpen &&
      !viewMenuOpen &&
      !saveMenuOpen &&
      !settingsMenuOpen &&
      !overflowMenuOpen &&
      !toolMenu &&
      !resetAsk
    )
      return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      if (resetAsk) {
        setResetAsk(false)
        return
      }
      // The font list closes before the menu that holds it
      if (fontPicker === 'open') {
        setFontPicker('idle')
        setFontHover(null)
        return
      }
      setThemeMenuOpen(false)
      setViewMenuOpen(false)
      setSaveMenuOpen(false)
      setSettingsMenuOpen(false)
      setOverflowMenuOpen(false)
      setToolMenu(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [themeMenuOpen, viewMenuOpen, saveMenuOpen, settingsMenuOpen, overflowMenuOpen, toolMenu, resetAsk, fontPicker])

  // «Gå til side» is the toolbar's own shortcut: the command focuses the page
  // field, which lives here, so the listener does too rather than routing a
  // callback down from the viewer for one keypress. Capture phase + a swallowed
  // event so the browser's own Ctrl+G (find-again in the web target) stays shut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (isKeyboardCaptured()) return
      const tag = (e.target as HTMLElement | null)?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA'
      if (commandForEvent(e, typing) !== 'nav.gotoPage') return
      const el = pageInputRef.current
      if (!el) return // the cluster is folded away — nothing to focus
      e.preventDefault()
      e.stopPropagation()
      // A tucked toolbar is translated away at opacity 0, which focus() does
      // not mind — so the viewer is told first, and peeks it, before the caret
      // lands (issue #61)
      onPageFieldShortcutRef.current()
      el.focus()
      // …and select explicitly. The field's own onFocus does this for a CLICK,
      // but a programmatic focus lets the caret land at the end instead, and
      // then typing 5 on page 1 asks for page 15.
      el.select()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Version + update capability are static — fetch once, the first time the
  // gear menu opens.
  useEffect(() => {
    if (settingsMenuOpen && !appVersion) void bridge.getVersion().then(setAppVersion)
    if (settingsMenuOpen && updSupport === undefined) void bridge.updateSupport().then(setUpdSupport)
    if (settingsMenuOpen && fileIconOk === undefined) void bridge.fileIconSupported().then(setFileIconOk)
    if (!settingsMenuOpen) setFileIconNote(null)
  }, [settingsMenuOpen, appVersion, updSupport, fileIconOk])

  const checkForUpdates = (): void => {
    if (updChecking) return
    setUpdChecking(true)
    setUpdOutcome(null)
    void bridge
      .updateCheck()
      .then(setUpdOutcome)
      .catch(() => setUpdOutcome({ status: 'error', current: '' }))
      .finally(() => setUpdChecking(false))
  }

  const commitPage = (): void => {
    const n = parseInt(pageInput, 10)
    if (!Number.isNaN(n)) onGoToPage(n)
    else setPageInput(String(page))
  }

  const commitPanePage = (): void => {
    const n = parseInt(panePageInput, 10)
    if (!Number.isNaN(n)) onPaneGoToPage(n)
    else setPanePageInput(String(panePage))
  }

  /** Zoom actions reachable from OUTSIDE a cluster (the Vis menu, the "…"
   *  overflow, the W shortcut's twin) act on the column the user is working
   *  in — which the column switcher makes visible. */
  const inPaneB = splitOpen && activePane === 'b'
  const activeZoom = {
    percent: inPaneB ? paneZoomPercent : zoomPercent,
    fitMode: inPaneB ? paneFitMode : fitMode,
    fitTarget: inPaneB ? paneFitTarget : fitTarget,
    zoomTo: inPaneB ? onPaneZoomTo : onZoomTo,
    fitWidth: inPaneB ? onPaneFitWidth : onFitWidth,
    fitPage: inPaneB ? onPaneFitPage : onFitPage
  }

  const toggleFit = (): void => {
    if (activeZoom.fitTarget === 'page') activeZoom.fitPage()
    else activeZoom.fitWidth()
  }

  /** The column switcher, left of the cluster in split view. It does three jobs
   *  in the width one icon used to take: it says which column the cluster is
   *  driving, it shows the OTHER column's page (the one thing a single cluster
   *  would otherwise hide), and it is the only pointer-free way to change
   *  columns — until now you had to click into the page itself, which is no
   *  help on a touch screen when the column you want is scrolled to a figure. */
  const paneSwitch = (
    <div className="pane-switch">
      {(['a', 'b'] as const).map((p) => (
        <button
          key={p}
          className={`pane-switch-btn${activePane === p ? ' is-active' : ''}`}
          title={t(p === 'b' ? 'tb.paneRight' : 'tb.paneLeft')}
          aria-label={t(p === 'b' ? 'tb.paneRight' : 'tb.paneLeft')}
          aria-pressed={activePane === p}
          onClick={() => onActivatePane(p)}
        >
          {p === 'b' ? panePage : page}
        </button>
      ))}
    </div>
  )

  /** One page+zoom cluster. In split view it drives the ACTIVE column, exactly
   *  like everything else in the toolbar already does (the Vis menu's zoom
   *  steps, the "…" overflow's fit, the keyboard shortcuts) — two clusters were
   *  the odd one out, and they cost ~127 px of centre, which on a 14" laptop is
   *  two buttons folded into "…". Which column it is driving is said by the
   *  switcher above and, on the page itself, by the pulse when focus moves. */
  const centerCluster = (pane: 'a' | 'b'): React.JSX.Element => {
    const isB = pane === 'b'
    const value = isB ? panePageInput : pageInput
    const setValue = isB ? setPanePageInput : setPageInput
    const commit = isB ? commitPanePage : commitPage
    const percent = isB ? paneZoomPercent : zoomPercent
    const mode = isB ? paneFitMode : fitMode
    const target = isB ? paneFitTarget : fitTarget
    return (
      <div className={`center-cluster${splitOpen ? ' is-split' : ''}`}>
        <div className="page-indicator">
          <input
            ref={pageInputRef}
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^0-9]/g, ''))}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={commit}
            onKeyDown={(e) => {
              // App shortcuts still reach the window handler from in here — a
              // caret parked in the page field must not disable Ctrl+S
              if (bubblesWhileTyping(e)) return
              e.stopPropagation()
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            }}
            aria-label={t('tb.goToPage')}
            title={withShortcut(t('tb.goToPage'), 'nav.gotoPage')}
          />
          <span>/ {(isB ? (panePageCount ?? pageCount) : pageCount) || '–'}</span>
        </div>

        <div className="toolbar-sep" />

        <button
          className="tb-btn"
          onClick={() => (isB ? onPaneZoomOut() : onZoomOut())}
          title={withShortcut(t('tb.zoomOutTip'), 'zoom.out')}
        >
          <IconMinus />
        </button>
        {zoomEditing === pane ? (
          <input
            className="zoom-input"
            autoFocus
            value={zoomInput}
            onChange={(e) => setZoomInput(e.target.value.replace(/[^0-9]/g, ''))}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => setZoomEditing(null)}
            onKeyDown={(e) => {
              // Ctrl+0 / Ctrl+± mean the same thing while typing a zoom value
              if (bubblesWhileTyping(e)) return
              e.stopPropagation()
              if (e.key === 'Enter') {
                const n = parseInt(zoomInput, 10)
                if (!Number.isNaN(n)) (isB ? onPaneZoomTo : onZoomTo)(n)
                setZoomEditing(null)
              }
              if (e.key === 'Escape') setZoomEditing(null)
            }}
            aria-label={t('tb.zoomExactTip')}
          />
        ) : (
          <button
            className="zoom-label"
            title={t('tb.zoomExactTip')}
            onClick={() => {
              setZoomInput(String(percent))
              setZoomEditing(pane)
            }}
          >
            {percent}%
          </button>
        )}
        <button
          className="tb-btn"
          onClick={() => (isB ? onPaneZoomIn() : onZoomIn())}
          title={withShortcut(t('tb.zoomInTip'), 'zoom.in')}
        >
          <IconPlus />
        </button>
        {inline('fit') && (
          <>
            <div className="toolbar-sep" />
            {/* ONE fit control instead of two: it shows (and does) whichever
                fit this column is not already in, like the W shortcut. */}
            <button
              className={`tb-btn${mode !== 'custom' ? ' is-active' : ''}`}
              onClick={() => (isB ? (target === 'page' ? onPaneFitPage() : onPaneFitWidth()) : target === 'page' ? onFitPage() : onFitWidth())}
              title={fitTip(target === 'page')}
            >
              {target === 'page' ? <IconFitPage /> : <IconFitWidth />}
            </button>
          </>
        )}
        {/* Closes the column the cluster is driving — the same rule as every
            other control here, and the tooltip names it outright. The other
            column keeps its content and takes the full width. */}
        {splitOpen && (
          <button
            className="cluster-close"
            title={t(isB ? 'tb.closePaneRight' : 'tb.closePaneLeft')}
            aria-label={t(isB ? 'tb.closePaneRight' : 'tb.closePaneLeft')}
            onClick={() => onClosePane(pane)}
          >
            ✕
          </button>
        )}
      </div>
    )
  }

  // --- Responsive overflow ("…" menu) ---
  // One priority-ordered list of EVERY collapsible button: index 0 folds away
  // FIRST (least important), so a shrinking window keeps stacking icons into the
  // "…" menu — down to the Assistant last — instead of clipping buttons off the
  // edge. Only the genuinely-complex controls (the annotation-tool cluster with
  // its option popovers, the page/zoom inputs, the three menus, Save, and the
  // sidebar toggle) stay inline as the irreducible core. Anything that has a
  // permanent home in the zoom/layout or gear menu is NOT listed here — folding
  // a duplicate into "…" would only pad the menu.
  //
  // The order was inverted until 2026-08-09: presentation and fullscreen sat at
  // indices 0 and 2, so they were the FIRST things to disappear — and at the
  // shoot's 1440 px they always had. Emil's call: those two change how the
  // content is displayed, dynamically, mid-work, and nobody wants to open a menu
  // to do that. They now fold near-last, after the marking tools. Marking tools
  // folding first is not a demotion either — the selection menu is the primary
  // way to mark a passage (MESSAGING pillar 3), and the toolbar copies exist for
  // marking several in a row, which a narrow window is the worst case for. The
  // first three out are the ones that are pointless or duplicated when narrow:
  // split (two columns in a narrow window), pin, and fit (also in the Vis menu,
  // and on W).
  const overflowActions: {
    key: string
    icon: React.JSX.Element
    label: string
    onClick(): void
    active?: boolean
    disabled?: boolean
    /** Tool-menu key this row's chevron opens, for a tool that has options */
    opts?: ToolMenuKey
  }[] = [
    ...(READ_ALOUD
      ? [
          {
            key: 'readaloud',
            icon: <IconSpeaker size={15} />,
            label: t('tb.readAloud'),
            onClick: onToggleReadAloud,
            active: readAloudOpen
          }
        ]
      : []),
    { key: 'split', icon: <IconSplit size={15} />, label: t('tb.split'), onClick: onToggleSplit, active: splitOpen },
    {
      key: 'pin',
      icon: toolbarPinned ? <IconPin size={15} /> : <IconPinOff size={15} />,
      label: toolbarPinned ? t('tb.unpin') : t('tb.pin'),
      onClick: onTogglePin,
      active: !toolbarPinned
    },
    {
      key: 'fit',
      icon: activeZoom.fitTarget === 'page' ? <IconFitPage size={15} /> : <IconFitWidth size={15} />,
      label: activeZoom.fitTarget === 'page' ? t('tb.fitPage') : t('tb.fitWidth'),
      onClick: toggleFit,
      active: activeZoom.fitMode !== 'custom'
    },
    // Annotation tools keep their options when they fold. `opts` names the
    // tool-menu key the row should open — the same menu the inline chevron
    // opens — and the row grows a chevron of its own to match. A row without
    // `opts` is a plain toggle, exactly as its inline button is.
    //
    // «Figurer» is the one that was actively wrong rather than merely reduced:
    // its inline button IS its menu (there is no separate shape tool), so the
    // folded row calling onToolSelect('square') drew a rectangle while the
    // label still said Shapes, and circle, line and arrow became unreachable.
    // It opens the picker now, like the button does.
    // (`disabled: toolsLocked` mirrors the inline group's fieldset — folded
    // rows must refuse exactly what the buttons refuse)
    { key: 'signature', icon: <IconSignature size={15} />, label: t('tb.signature'), onClick: onSignaturePrimary, active: signatureActive, opts: 'signature', disabled: toolsLocked },
    { key: 'note', icon: <IconNote size={15} />, label: t('tb.note'), onClick: onToggleNote, active: noteActive, disabled: toolsLocked },
    { key: 'shapes', icon: <IconShapes size={15} />, label: t('tb.shapes'), onClick: () => setToolMenu((m) => (m === 'shape' ? null : 'shape')), active: shapeActive, opts: 'shape', disabled: toolsLocked },
    { key: 'text', icon: <IconText size={15} />, label: t('tb.textTool'), onClick: () => onToolSelect(activeTool === 'text' ? null : 'text'), active: activeTool === 'text', opts: 'text', disabled: toolsLocked },
    { key: 'eraser', icon: <IconEraser size={15} />, label: t('tb.eraser'), onClick: () => onToolSelect('eraser'), active: activeTool === 'eraser', opts: 'eraser', disabled: toolsLocked },
    { key: 'markup', icon: <IconTextMarkup size={15} />, label: t('tb.markup'), onClick: () => onMarkupSelect(activeMarkup ? null : markupType), active: !!activeMarkup, opts: 'markup', disabled: toolsLocked },
    { key: 'marker', icon: <IconMarker size={15} />, label: t('tb.marker'), onClick: () => onToolSelect(activeTool === 'marker' ? null : 'marker'), active: activeTool === 'marker', opts: 'marker', disabled: toolsLocked },
    { key: 'pen', icon: <IconPen size={15} />, label: t('tb.pen'), onClick: () => onToolSelect(activeTool === 'pen' ? null : 'pen'), active: activeTool === 'pen', opts: 'pen', disabled: toolsLocked },
    { key: 'hand', icon: <IconHand size={15} />, label: t('tb.hand'), onClick: onToggleHand, active: handTool, opts: 'hand' },
    { key: 'present', icon: <IconPresent size={15} />, label: t('tb.present'), onClick: onPresent },
    { key: 'fullscreen', icon: <IconFullscreen size={15} />, label: t('tb.fullscreen'), onClick: onToggleFullscreen },
    { key: 'redo', icon: <IconRedo size={15} />, label: t('tb.redo'), onClick: onRedo, disabled: !canRedo },
    { key: 'undo', icon: <IconUndo size={15} />, label: t('tb.undo'), onClick: onUndo, disabled: !canUndo },
    { key: 'forward', icon: <IconArrowRight size={15} />, label: t('tb.forward'), onClick: onNavForward, disabled: !canNavForward },
    { key: 'back', icon: <IconArrowLeft size={15} />, label: t('tb.back'), onClick: onNavBack, disabled: !canNavBack },
    { key: 'search', icon: <IconSearch size={15} />, label: t('tb.search'), onClick: onToggleSearch },
    { key: 'ai', icon: <IconSparkle size={15} />, label: t('ai.assistant'), onClick: onToggleAi, active: aiOpen }
  ]
  const maxHidden = overflowActions.length
  const hiddenKeys = new Set(overflowActions.slice(0, Math.min(hiddenCount, maxHidden)).map((a) => a.key))
  const inline = (key: string): boolean => !hiddenKeys.has(key)
  const hiddenActions = overflowActions.filter((a) => hiddenKeys.has(a.key))

  // Fold one more secondary button away when the toolbar overflows; bring one
  // back when the flex spacer has grown enough that it would fit (>46px slack =
  // hysteresis so it can't oscillate). Chromium-only app, so scrollWidth vs
  // clientWidth is a reliable overflow signal.
  const measureOverflow = (): void => {
    const el = toolbarRef.current
    if (!el) return
    if (el.scrollWidth > el.clientWidth + 1) {
      setHiddenCount((h) => Math.min(h + 1, maxHidden))
    } else if ((spacerRef.current?.offsetWidth ?? 0) > 46) {
      setHiddenCount((h) => Math.max(h - 1, 0))
    }
  }
  const measureRef = useRef(measureOverflow)
  measureRef.current = measureOverflow

  // Runs after EVERY render: the toolbar's own width doesn't change when its
  // CONTENT does (document loads → page count appears, zoom text, tool state),
  // so a ResizeObserver alone never fires for those — this catches them and
  // converges (each pass folds/unfolds at most one button, then no-ops).
  useLayoutEffect(() => {
    measureRef.current()
  })

  // Available-width changes (window resize, side panels opening/closing) don't
  // necessarily re-render the toolbar, so observe its box directly too.
  useEffect(() => {
    const el = toolbarRef.current
    if (!el) return
    const ro = new ResizeObserver(() => measureRef.current())
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (hiddenActions.length === 0) setOverflowMenuOpen(false)
  }, [hiddenActions.length])

  useDismissable(overflowMenuRef, overflowMenuOpen, closeOverflowMenu, NO_ESCAPE)

  /** Touch routing while a tool is armed — «fingeren tegner» vs «fingeren
   *  blar». One global setting, offered in every tool menu (the decision is
   *  about the hand, not the tool) and only on devices that have touch. */
  const fingerRow = !HAS_TOUCH ? null : (
    <>
      <div className="theme-menu-label">{t('tb.finger')}</div>
      <div className="scope-options">
        {([true, false] as const).map((draws) => (
          <button
            key={String(draws)}
            className={`scope-option${fingerDraws === draws ? ' selected' : ''}`}
            onClick={() => onFingerDrawsChange(draws)}
          >
            <strong>{t(draws ? 'tb.fingerDraws' : 'tb.fingerNavigates')}</strong>
            <span>{t(draws ? 'tb.fingerDrawsHint' : 'tb.fingerNavigatesHint')}</span>
          </button>
        ))}
      </div>
    </>
  )

  /** Colour + width + opacity for pen/marker/shape, with a quiet reset */
  const drawToolMenu = (tool: DrawPrefKey): React.JSX.Element => {
    const pref = toolPrefs[tool]
    return (
      <div className="tool-menu">
        <div className="theme-menu-label">
          {tool === 'pen' ? t('tb.pen') : tool === 'marker' ? t('tb.marker') : t('tb.shapes')}
        </div>
        {tool === 'shape' && (
          <div className="shape-row">
            {SHAPE_TOOL_TYPES.map((shape) => {
              const Icon = SHAPE_ICONS[shape]
              return (
                <button
                  key={shape}
                  className={`tb-btn shape-pick${activeTool === shape ? ' is-active' : ''}`}
                  title={t(SHAPE_LABEL_KEYS[shape])}
                  onClick={() => onToolSelect(activeTool === shape ? null : shape)}
                >
                  <Icon />
                </button>
              )
            })}
          </div>
        )}
        {/* Pen and shapes draw THIN opaque lines, where the highlighter pastels
            wash out; the marker IS a highlighter and keeps them. PEN_COLORS is
            the pen case — black, red, green, yellow, blue — and not the markup
            palette these borrowed until v0.36.0, which had no black in it. */}
        <div className="color-row">
          {renderSwatches(withCustomColors(tool === 'marker' ? HIGHLIGHT_COLORS : PEN_COLORS, customColors), (c) => (
            <button
              key={c.hex}
              className={`color-dot${pref.color.join() === c.rgb.join() ? ' selected' : ''}`}
              style={{ background: c.hex }}
              title={colorLabel(c)}
              onClick={() => onToolPrefChange(tool, { color: c.rgb })}
            />
          ))}
          {/* The same «+» as the selection menu's rows: a pick is remembered
              for every palette and becomes this tool's colour at once */}
          <CustomColorPicker
            onPick={(hex) => {
              addCustomColor(hex)
              onToolPrefChange(tool, { color: hexToRgb(hex) })
            }}
          />
        </div>
        <div className="theme-menu-label slider-label">
          {t('tb.width')}
          <output>{pref.width.toFixed(1)} pt</output>
        </div>
        <input
          type="range"
          min={TOOL_WIDTH_MIN}
          max={TOOL_WIDTH_MAX[tool]}
          step={TOOL_WIDTH_STEP}
          value={pref.width}
          onChange={(e) => onToolPrefChange(tool, { width: Number(e.target.value) })}
          aria-label={t('tb.strokeWidth')}
        />
        <div className="theme-menu-label slider-label">
          {t('tb.opacity')}
          <output>{pct(pref.opacity)}</output>
        </div>
        <input
          type="range"
          min={OPACITY_MIN}
          max={OPACITY_MAX}
          step={OPACITY_STEP}
          value={pref.opacity}
          onChange={(e) => onToolPrefChange(tool, { opacity: Number(e.target.value) })}
          aria-label={t('tb.opacity')}
        />
        {/* SPEC's two pen presets — fixed width and pressure-sensitive. Only
            offered once a pen has actually been seen on this machine. */}
        {tool === 'pen' && penSeen && (
          <>
            <div className="theme-menu-label">{t('tb.penPressureLabel')}</div>
            <div className="scope-options">
              {([true, false] as const).map((sensitive) => (
                <button
                  key={String(sensitive)}
                  className={`scope-option${penPressure === sensitive ? ' selected' : ''}`}
                  onClick={() => onPenPressureChange(sensitive)}
                >
                  <strong>{t(sensitive ? 'tb.penPressureOn' : 'tb.penPressureOff')}</strong>
                  <span>{t(sensitive ? 'tb.penPressureOnHint' : 'tb.penPressureOffHint')}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {fingerRow}
        <ResetLink
          hidden={toolPrefIsDefault(tool, pref)}
          onClick={() => onToolPrefReset(tool)}
        />
      </div>
    )
  }

  /** The signature menu: the saved signatures as pictures (you recognise your
   *  own handwriting far faster than any label), plus a way to draw another. */
  const signatureMenu = (
    <div className="tool-menu signature-menu">
      {signatures.length === 0 ? (
        <p className="signature-menu-empty">{t('sig.none')}</p>
      ) : (
        <div className="signature-list">
          {signatures.map((s) => (
            <div key={s.id} className="signature-row">
              <button
                className="signature-choice"
                onClick={() => {
                  onSignaturePick(s.id)
                  setToolMenu(null)
                }}
                title={t('sig.place')}
              >
                <img src={s.dataUrl} alt={t('sig.saved')} />
              </button>
              <button
                className="signature-delete"
                onClick={() => onSignatureDelete(s.id)}
                title={t('sig.delete')}
                aria-label={t('sig.delete')}
              >
                <IconTrash size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
      <button
        className="signature-draw"
        onClick={() => {
          onSignatureDraw()
          setToolMenu(null)
        }}
      >
        {t('sig.drawNew')}
      </button>
    </div>
  )

  /** The option popover for whichever tool has its menu open — colour, width,
   *  the shape picker, the eraser's scope, the text face, the signature list.
   *
   *  Lifted out of the tool row so it can be rendered in EITHER anchor. A tool
   *  that has folded into the "…" menu has no inline button for this to hang
   *  under, and until now that meant its options were simply gone until you
   *  widened the window — with «Figurer» the worst of it, since that button IS
   *  its menu and the folded row silently drew a rectangle instead. */
  const toolPopover = toolMenu === 'hand' ? (
            <div className="tool-menu">
              <div className="theme-menu-label">{t('tb.hand')}</div>
              <label className="theme-menu-toggle" title={t('tb.spaceHandTip')}>
                <input
                  type="checkbox"
                  checked={spaceHand}
                  onChange={(e) => onSpaceHandChange(e.target.checked)}
                />
                {t('tb.spaceHand')}
              </label>
            </div>
          ) : toolMenu === 'signature' ? (
            signatureMenu
          ) : toolMenu === 'markup' ? (
            <div className="tool-menu">
              <div className="theme-menu-label">{t('tb.markup')}</div>
              <div className="markup-grid">
                {MARKUP_TOOL_TYPES.map((m) => {
                  const Icon = MARKUP_ICONS[m]
                  return (
                    <button
                      key={m}
                      className={`markup-option${activeMarkup === m ? ' selected' : ''}`}
                      onClick={() => {
                        setMarkupType(m)
                        onMarkupSelect(m)
                      }}
                    >
                      <Icon size={16} />
                      <span>{annotTypeLabel(m)}</span>
                    </button>
                  )
                })}
              </div>
              <div className="color-row">
                {renderSwatches(withCustomColors(markupType === 'highlight' ? HIGHLIGHT_COLORS : UNDERLINE_COLORS, customColors), (c) =>
                  markupType === 'highlight' ? (
                    <button
                      key={c.hex}
                      className={`color-dot${markupPrefs[markupType].color.join() === c.rgb.join() ? ' selected' : ''}`}
                      style={{ background: c.hex }}
                      title={colorLabel(c)}
                      onClick={() => onMarkupPrefChange(markupType, { color: c.rgb })}
                    />
                  ) : (
                    <button
                      key={c.hex}
                      className={`color-bar${markupPrefs[markupType].color.join() === c.rgb.join() ? ' selected' : ''}`}
                      title={colorLabel(c)}
                      onClick={() => onMarkupPrefChange(markupType, { color: c.rgb })}
                    >
                      <span style={{ background: c.hex }} />
                    </button>
                  )
                )}
                <CustomColorPicker
                  onPick={(hex) => {
                    addCustomColor(hex)
                    onMarkupPrefChange(markupType, { color: hexToRgb(hex) })
                  }}
                />
              </div>
              <div className="theme-menu-label slider-label">
                {t('tb.opacity')}
                <output>{pct(markupPrefs[markupType].opacity)}</output>
              </div>
              <input
                type="range"
                min={OPACITY_MIN}
                max={OPACITY_MAX}
                step={OPACITY_STEP}
                value={markupPrefs[markupType].opacity}
                onChange={(e) => onMarkupPrefChange(markupType, { opacity: Number(e.target.value) })}
                aria-label={t('tb.opacity')}
              />
              <ResetLink
                hidden={markupPrefIsDefault(markupType, markupPrefs[markupType])}
                onClick={() => onMarkupPrefReset(markupType)}
              />
            </div>
          ) : toolMenu === 'text' ? (
            <div className="tool-menu">
              <div className="theme-menu-label">{t('tb.textTool')}</div>
              <div className="color-row">
                {renderSwatches(withCustomColors(FREETEXT_COLORS, customColors), (c) => (
                  <button
                    key={c.hex}
                    className={`color-dot${textPref.color.join() === c.rgb.join() ? ' selected' : ''}`}
                    style={{ background: c.hex }}
                    title={colorLabel(c)}
                    onClick={() => onTextPrefChange({ color: c.rgb })}
                  />
                ))}
                {/* The box's own popover offers the wheel for a text box; the
                    tool's menu offers the same (parity, 2026-10-24) */}
                <CustomColorPicker
                  onPick={(hex) => {
                    addCustomColor(hex)
                    onTextPrefChange({ color: hexToRgb(hex) })
                  }}
                />
              </div>
              <div className="theme-menu-label slider-label">
                {t('tb.fontSize')}
                <output>{textPref.fontSize} pt</output>
              </div>
              <input
                type="range"
                min={FONT_SIZE_MIN}
                max={FONT_SIZE_MAX}
                step={FONT_SIZE_STEP}
                value={textPref.fontSize}
                onChange={(e) => onTextPrefChange({ fontSize: Number(e.target.value) })}
                aria-label={t('tb.fontSize')}
              />
              {/* A real typeface choice, and only the PDF's own Standard 14 —
                  those need no embedding, so the words stay searchable text in
                  the file and look the same in every reader. Each chip is set
                  IN its own face: the sample is the label. */}
              <div className="theme-menu-label">{t('tb.textFont')}</div>
              <div className="font-row">
                {TEXT_FONT_FAMILIES.map((family) => {
                  const parts = textFontParts(textPref.font)
                  const face = textFontOf(family, parts.bold, parts.italic)
                  return (
                    <button
                      key={family}
                      className={`font-chip${parts.family === family ? ' selected' : ''}`}
                      style={textFontCss(face)}
                      onClick={() => onTextPrefChange({ font: face })}
                    >
                      {family}
                    </button>
                  )
                })}
              </div>
              <div className="font-style-row">
                {([
                  ['bold', 'tb.textBold'],
                  ['italic', 'tb.textItalic']
                ] as const).map(([which, tip]) => {
                  const parts = textFontParts(textPref.font)
                  const on = which === 'bold' ? parts.bold : parts.italic
                  return (
                    <button
                      key={which}
                      className={`font-style font-style-${which}${on ? ' selected' : ''}`}
                      title={t(tip)}
                      aria-pressed={on}
                      onClick={() =>
                        onTextPrefChange({
                          font: textFontOf(
                            parts.family,
                            which === 'bold' ? !parts.bold : parts.bold,
                            which === 'italic' ? !parts.italic : parts.italic
                          )
                        })
                      }
                    >
                      A
                    </button>
                  )
                })}
              </div>
              <div className="menu-hint">{t('tb.textMoveHint')}</div>
              <ResetLink hidden={textPrefIsDefault(textPref)} onClick={onTextPrefReset} />
            </div>
          ) : toolMenu === 'eraser' ? (
            <div className="tool-menu">
              <div className="theme-menu-label">{t('tb.eraser')}</div>
              <div className="scope-options">
                {(['draw', 'all'] as const).map((scope) => (
                  <button
                    key={scope}
                    className={`scope-option${eraserScope === scope ? ' selected' : ''}`}
                    onClick={() => onEraserScopeChange(scope)}
                  >
                    <strong>{t(scope === 'draw' ? 'tb.eraserScopeDraw' : 'tb.eraserScopeAll')}</strong>
                    <span>
                      {t(scope === 'draw' ? 'tb.eraserScopeDrawHint' : 'tb.eraserScopeAllHint')}
                    </span>
                  </button>
                ))}
              </div>
              {fingerRow}
              <ResetLink
                hidden={eraserScope === 'draw'}
                onClick={() => onEraserScopeChange('draw')}
              />
            </div>
          ) : toolMenu ? (
            drawToolMenu(toolMenu)
          ) : null

  return (
    <div className="toolbar" ref={toolbarRef}>
      <div className="toolbar-group">
        {/* Back to the library. It moved here from the tab strip (Emil,
            2026-08-09) so the strip holds nothing but tabs — and so it is
            reachable in fullscreen, where the strip is tucked but the toolbar
            comes back on hover.
            The tooltip is unconditional again, because the button finally does
            one thing. It used to be wired to «close this tab», so with several
            documents open it closed one and dropped you in the next — never in
            the library — and the label switched to «Close this document» to
            stop lying about it. The library is a PLACE now (App.tsx), so going
            there closes nothing and the one label is true in every case. */}
        <button className="tb-btn" onClick={onLeaveDocument} title={t('tb.libraryTip')}>
          <IconChevronLeft size={17} />
        </button>
        {/* «Innhold» lost its label: the panel holds thumbnails, contents,
            bookmarks AND notes, so the word described a quarter of it (Emil's
            observation). The left edge rail is already an icon for the same
            panel, which made the label doubly redundant. */}
        <button
          className={`tb-btn${sidebarOpen ? ' is-active' : ''}`}
          onClick={onToggleSidebar}
          title={withShortcut(t('tb.sidebarTip'), 'panel.toc')}
        >
          <IconSidebar />
        </button>
        <div className="toolbar-sep" />
        {inline('back') && (
          <button className="tb-btn" onClick={onNavBack} disabled={!canNavBack} title={withShortcut(t('tb.navBackTip'), 'nav.back')}>
            <IconArrowLeft />
          </button>
        )}
        {inline('forward') && (
          <button
            className="tb-btn"
            onClick={onNavForward}
            disabled={!canNavForward}
            title={withShortcut(t('tb.navForwardTip'), 'nav.forward')}
          >
            <IconArrowRight />
          </button>
        )}

        <div className="toolbar-sep" />

        {/* The hand and the marking tools are one cluster (Emil, 2026-10-20:
            no divider between the hand and the pen), so one menu anchor
            covers them all and the hand's own popover opens under the hand.
            The hand stays OUTSIDE the fieldset: it draws nothing, so a
            document that takes no marks may still be dragged. */}
        <div className="tool-cluster" ref={toolMenuRef}>
        {inline('hand') && (
          <span className="tb-split">
            <button
              className={`tb-btn${handTool ? ' is-active' : ''}`}
              onClick={onToggleHand}
              title={withShortcut(t('tb.handTip'), 'nav.hand')}
            >
              <IconHand />
            </button>
            <button
              className={`tb-chevron${toolMenu === 'hand' ? ' is-active' : ''}`}
              title={t('tb.toolOptionsTip')}
              onClick={() => setToolMenu((m) => (m === 'hand' ? null : 'hand'))}
            >
              <IconChevronDown size={11} />
            </button>
          </span>
        )}
        {toolMenu === 'hand' && inline('hand') ? toolPopover : null}
        {/* A fieldset, so one `disabled` reaches every tool button and chevron
            in the group at once when the document takes no marks */}
        <fieldset
          className="tool-group"
          disabled={toolsLocked}
          title={toolsLocked ? t('tb.xfaToolsOffTip') : undefined}
        >
          {(['pen', 'marker'] as const)
            .filter((tool) => inline(tool))
            .map((tool) => (
            <span className="tb-split" key={tool}>
              <button
                className={`tb-btn${activeTool === tool ? ' is-active' : ''}`}
                onClick={() => selectTool(tool)}
                title={tool === 'pen' ? t('tb.penTip') : t('tb.markerTip')}
              >
                {tool === 'pen' ? <IconPen /> : <IconMarker />}
              </button>
              <button
                className={`tb-chevron${toolMenu === tool ? ' is-active' : ''}`}
                title={t('tb.toolOptionsTip')}
                onClick={() => {
                  if (activeTool !== tool) onToolSelect(tool)
                  setToolMenu((m) => (m === tool ? null : tool))
                }}
              >
                <IconChevronDown size={11} />
              </button>
            </span>
          ))}
          {inline('markup') && (
            <span className="tb-split">
              <button
                className={`tb-btn${activeMarkup ? ' is-active' : ''}`}
                onClick={() => onMarkupSelect(activeMarkup ? null : markupType)}
                title={t('tb.markupTip')}
              >
                <IconTextMarkup />
              </button>
              <button
                className={`tb-chevron${toolMenu === 'markup' ? ' is-active' : ''}`}
                title={t('tb.markupOptionsTip')}
                onClick={() => {
                  if (!activeMarkup) onMarkupSelect(markupType)
                  setToolMenu((m) => (m === 'markup' ? null : 'markup'))
                }}
              >
                <IconChevronDown size={11} />
              </button>
            </span>
          )}
          {inline('shapes') && (
            <button
              className={`tb-btn${shapeActive ? ' is-active' : ''}`}
              onClick={() => setToolMenu((m) => (m === 'shape' ? null : 'shape'))}
              title={t('tb.shapesTip')}
            >
              <IconShapes />
            </button>
          )}
          {inline('text') && (
            <span className="tb-split">
              <button
                className={`tb-btn${activeTool === 'text' ? ' is-active' : ''}`}
                onClick={() => onToolSelect(activeTool === 'text' ? null : 'text')}
                title={t('tb.textTip')}
              >
                <IconText />
              </button>
              <button
                className={`tb-chevron${toolMenu === 'text' ? ' is-active' : ''}`}
                title={t('tb.textOptionsTip')}
                onClick={() => {
                  if (activeTool !== 'text') onToolSelect('text')
                  setToolMenu((m) => (m === 'text' ? null : 'text'))
                }}
              >
                <IconChevronDown size={11} />
              </button>
            </span>
          )}
          {inline('note') && (
            <button
              className={`tb-btn${noteActive ? ' is-active' : ''}`}
              onClick={onToggleNote}
              title={withShortcut(t('tb.noteTip'), 'tool.note')}
            >
              <IconNote />
            </button>
          )}
          {inline('signature') && (
            <span className="tb-split">
              {/* One click does the obvious thing: arm the signature you have,
                  or open the pad if you have none yet. The chevron is for
                  choosing between several, and for drawing another. */}
              <button
                className={`tb-btn${signatureActive ? ' is-active' : ''}`}
                onClick={onSignaturePrimary}
                title={withShortcut(t('tb.signatureTip'), 'tool.signature')}
              >
                <IconSignature />
              </button>
              <button
                className={`tb-chevron${toolMenu === 'signature' ? ' is-active' : ''}`}
                title={t('tb.signatureOptionsTip')}
                onClick={() => setToolMenu((m) => (m === 'signature' ? null : 'signature'))}
              >
                <IconChevronDown size={11} />
              </button>
            </span>
          )}

          {/* Eraser + undo/redo share one section: all three are "take that
              mark back again", so they belong between the same dividers. */}
          <div className="toolbar-sep" />

          {inline('eraser') && (
            <span className="tb-split">
              <button
                className={`tb-btn${activeTool === 'eraser' ? ' is-active' : ''}`}
                onClick={() => selectTool('eraser')}
                title={eraserScope === 'all' ? t('tb.eraserAllTip') : t('tb.eraserTip')}
              >
                <IconEraser />
              </button>
              <button
                className={`tb-chevron${toolMenu === 'eraser' ? ' is-active' : ''}`}
                title={t('tb.eraserOptionsTip')}
                onClick={() => setToolMenu((m) => (m === 'eraser' ? null : 'eraser'))}
              >
                <IconChevronDown size={11} />
              </button>
            </span>
          )}
          {inline('undo') && (
            <button className="tb-btn" onClick={onUndo} disabled={!canUndo} title={withShortcut(t('tb.undoTip'), 'edit.undo')}>
              <IconUndo />
            </button>
          )}
          {inline('redo') && (
            <button className="tb-btn" onClick={onRedo} disabled={!canRedo} title={withShortcut(t('tb.redoTip'), 'edit.redo')}>
              <IconRedo />
            </button>
          )}

          {toolMenu && toolMenu !== 'hand' && inline(toolMenu === 'shape' ? 'shapes' : toolMenu) ? toolPopover : null}
        </fieldset>
        </div>
      </div>

      {/* Only rendered for the rare document that IS signed — see
          SignatureInfo. Sits before the spacer so it reads as a property of the
          document rather than one more tool. */}
      {signatureInfo}

      {/* Centre (freed by moving the file name to the tab strip) holds the
          reading controls: page number + zoom, flanked by flex spacers */}
      <div className="toolbar-spacer" ref={spacerRef} />

      <div className={`toolbar-group toolbar-center${splitOpen ? ' is-split' : ''}`}>
        {splitOpen && paneSwitch}
        {/* «Bytt plass»: the columns trade sides. Lives with the switcher —
            both are about which column is where. */}
        {splitOpen && (
          <button
            className="tb-btn"
            onClick={onSwapPanes}
            title={withShortcut(t('tb.swapPanesTip'), 'view.swapPanes')}
          >
            <IconSwapPanes size={15} />
          </button>
        )}
        {centerCluster(splitOpen ? activePane : 'a')}

        {/* Zoom steps + page layout, docked right beside the zoom controls they
            belong to. Zoom applies to the active column, like the cluster;
            rotation and spread are document-wide (they are persisted with the
            reading position). */}
        <div className="theme-menu-anchor" ref={viewMenuRef}>
          <button
            className={`tb-btn${viewMenuOpen ? ' is-active' : ''}`}
            onClick={() => setViewMenuOpen((o) => !o)}
            title={t('tb.viewTip')}
          >
            <IconView />
          </button>
          {viewMenuOpen && (
            <div className="theme-menu view-menu">
              {/* Everything in this menu — zoom, rotation, spread — applies to
                  the active column, so the scope is stated once, up top. */}
              {splitOpen && (
                <div className="menu-hint menu-hint-top">
                  {t(activePane === 'b' ? 'tb.zoomAppliesRight' : 'tb.zoomAppliesLeft')}
                </div>
              )}
              <div className="theme-menu-label">{t('tb.zoom')}</div>
              {/* 100 % IS "actual size" — one chip, not a chip plus a
                  separate row saying the same thing in words. */}
              <div className="zoom-preset-row">
                {ZOOM_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    className={`zoom-preset${activeZoom.fitMode === 'custom' && activeZoom.percent === preset ? ' selected' : ''}`}
                    title={preset === 100 ? withShortcut(t('tb.actualSizeTip'), 'zoom.actual') : undefined}
                    onClick={() => activeZoom.zoomTo(preset)}
                  >
                    {preset} %
                  </button>
                ))}
              </div>
              <button
                className={`menu-action${activeZoom.fitMode === 'width' ? ' is-active' : ''}`}
                onClick={activeZoom.fitWidth}
              >
                <IconFitWidth size={15} />
                {t('tb.fitWidth')}
              </button>
              <button
                className={`menu-action${activeZoom.fitMode === 'page' ? ' is-active' : ''}`}
                onClick={activeZoom.fitPage}
              >
                <IconFitPage size={15} />
                {t('tb.fitPage')}
              </button>

              <div className="theme-menu-sep" />

              <div className="theme-menu-label">{t('tb.pageLayout')}</div>
              <div className="theme-auto-row">
                <span className="view-row-label">{t('tb.rotate')}</span>
                <span className="view-row-controls">
                  <button className="tb-btn" onClick={() => onRotate(-1)} title={withShortcut(t('tb.rotateCcwTip'), 'view.rotateLeft')}>
                    <IconRotateCcw />
                  </button>
                  <button className="tb-btn" onClick={() => onRotate(1)} title={withShortcuts(t('tb.rotateCwTip'), 'view.rotateRight')}>
                    <IconRotateCw />
                  </button>
                </span>
              </div>
              {/* Suspended while split — a pair in a half-width column is two
                  thumbnails. Greyed, not hidden, the reason on hover: the choice
                  itself survives and returns when the column stands alone. */}
              <label
                className={`theme-menu-toggle view-row-toggle${splitOpen ? ' is-disabled' : ''}`}
                title={splitOpen ? t('tb.spreadSplitTip') : undefined}
              >
                <input
                  type="checkbox"
                  checked={spread}
                  disabled={splitOpen}
                  onChange={onToggleSpread}
                />
                <IconSpread size={15} />
                {t('tb.spread')}
              </label>
              {/* Sub-option, meaningless on its own — greyed out rather than
                  hidden so the layout choice stays discoverable */}
              <label
                className={`theme-menu-toggle view-row-toggle view-row-sub${spread ? '' : ' is-disabled'}`}
              >
                <input
                  type="checkbox"
                  checked={coverPage}
                  disabled={!spread}
                  onChange={onToggleCoverPage}
                />
                <IconCoverPage size={15} />
                {t('tb.coverPage')}
              </label>
              {/* One page — or one spread — at a time, turned rather than
                  scrolled (issue #29). Combines with the spread above; unlike
                  it, one choice for every document: it is how a reader reads,
                  not what a document is. Works in a split column too. */}
              <label className="theme-menu-toggle view-row-toggle" title={t('tb.pagedTip')}>
                <input type="checkbox" checked={paged} onChange={onTogglePaged} />
                <IconPaged size={15} />
                {t('tb.paged')}
              </label>

              {/* The two-document split's visible home (Emil, 2026-09-03: it lived
                  in the tab's right-click menu alone and went unfound). Same
                  words as that menu — «Åpne i delt visning» — the other open
                  documents by name, a file picker, and the drag gesture named. */}
              {splitCandidates && (
                <>
                  <div className="theme-menu-sep" />
                  <div className="theme-menu-label">{t('tabs.openInSplit')}</div>
                  {splitCandidates.docs.map((d) => (
                    <button
                      key={d.path}
                      className="menu-action"
                      title={d.path}
                      onClick={() => {
                        setViewMenuOpen(false)
                        splitCandidates.onOpen(d.path)
                      }}
                    >
                      <IconSplit size={15} />
                      <span className="menu-action-text">{d.name}</span>
                    </button>
                  ))}
                  <button
                    className="menu-action"
                    onClick={() => {
                      setViewMenuOpen(false)
                      splitCandidates.onOpenOther()
                    }}
                  >
                    <IconFolderOpen size={15} />
                    {t('tb.splitOtherFile')}
                  </button>
                  <div className="menu-hint">{t('tb.splitDropHint')}</div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="toolbar-spacer" />

      <div className="toolbar-group">
        {inline('search') && (
          <button className="tb-btn" onClick={onToggleSearch} title={withShortcut(t('tb.searchTip'), 'search.open')}>
            <IconSearch />
          </button>
        )}

        {READ_ALOUD && inline('readaloud') && (
          <button
            className={`tb-btn${readAloudOpen ? ' is-active' : ''}`}
            onClick={onToggleReadAloud}
            title={t('tb.readAloudTip')}
          >
            <IconSpeaker />
          </button>
        )}

        <div className="toolbar-sep" />

        {/* Everything that sends the document OUT of the app lives under this
            one button: save, save a copy, print — and, for a file living in a
            Zotero library, the Zotero section (reveal the item, copy its
            citation): a citation headed for a manuscript and a hand-off to the
            Zotero client qualify the same way print does. Print used to be its own icon
            and was one of the first three to fold into "…" at any normal window
            width — a top-five action, in a menu, by accident (Emil, 2026-08-09).
            It costs a click here, which a thing nobody does twice a minute can
            afford, and Ctrl+P is untouched. The browser branch gets the same
            split button rather than a lone Save, or print would exist on one
            platform and not the other. */}
        {(() => {
          const printRow = (
            <button
              className="menu-action"
              onClick={() => {
                setSaveMenuOpen(false)
                onPrint()
              }}
              title={withShortcut(t('tb.printTip'), 'file.print')}
            >
              <IconPrint size={15} />
              {t('tb.print')}
            </button>
          )
          const grabImageRow = (
            <button
              className="menu-action"
              onClick={() => {
                setSaveMenuOpen(false)
                onGrabImage()
              }}
              title={t('menu.grabImageTip')}
            >
              <IconImageGrab size={15} />
              {t('menu.grabImage')}
            </button>
          )
          // The style, one setting shared by both sections and both sources.
          // Rendered in whichever section holds the citation (the Zotero one
          // once resolved, else the DOI one) — never in both at once.
          const stylePicker = (
            <label className="menu-select-row">
              <span>{t('cite.style')}</span>
              <select
                value={citationStyle}
                onChange={(e) => onSettingsChange({ citationStyle: e.target.value as CitationStyleId })}
              >
                {CITATION_STYLES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          )
          // The three copy rows both citation sections share. Disabled rather
          // than hidden while a text is missing (an item that exports no
          // BibTeX), so rows do not appear and vanish between documents.
          const copyRows = (section: string, item: CitedItem | null): React.JSX.Element => (
            <>
              <button
                className="menu-action"
                disabled={!item?.citation}
                onClick={() => item && copyRow(`${section}:citation`, item.citation)}
              >
                <IconCopy size={15} />
                {copiedRow === `${section}:citation` ? t('doc.copied') : t('zotero.copyCitation')}
              </button>
              <button
                className="menu-action"
                disabled={!item?.bib}
                onClick={() => item && copyRow(`${section}:bib`, item.bib)}
              >
                <IconCopy size={15} />
                {copiedRow === `${section}:bib` ? t('doc.copied') : t('zotero.copyReference')}
              </button>
              {/* BibTeX for the .tex half of the same workflow */}
              <button
                className="menu-action"
                disabled={!item?.bibtex}
                onClick={() => item && copyRow(`${section}:bibtex`, item.bibtex)}
              >
                <IconCopy size={15} />
                {copiedRow === `${section}:bibtex` ? t('doc.copied') : t('zotero.copyBibtex')}
              </button>
            </>
          )
          // Zotero rows, only for a file living in Zotero's storage layout.
          // They belong in this menu because it is the document's out-of-the-app
          // surface (save a copy, print) — a citation headed for a manuscript
          // and a hand-off to the Zotero client both qualify. The section is on
          // the canSaveInPlace branch alone: dev:web paths are basenames/URLs,
          // so the detection can never match there anyway.
          const zInfo =
            zoteroFetch.result && !('error' in zoteroFetch.result) ? zoteroFetch.result : null
          const zErr =
            zoteroFetch.result && 'error' in zoteroFetch.result ? zoteroFetch.result : null
          const zoteroSection = zoteroHit ? (
            <>
              <div className="theme-menu-sep" />
              <div className="theme-menu-label">Zotero</div>
              {(zoteroFetch.loading || zInfo || zErr) && (
                <div className="menu-hint">
                  {zoteroFetch.loading
                    ? t('zotero.loading')
                    : zErr
                      ? errorText(zErr)
                      : zInfo
                        ? citedLine(zInfo, citationStyle)
                        : ''}
                </div>
              )}
              <button
                className="menu-action"
                onClick={() => {
                  void bridge.zoteroSelect(filePath).then((r) => {
                    if (r && 'error' in r) setZoteroFetch({ loading: false, result: r })
                    else setSaveMenuOpen(false)
                  })
                }}
              >
                <IconBook size={15} />
                {t('zotero.show')}
              </button>
              {zInfo && stylePicker}
              {copyRows('zotero', zInfo)}
            </>
          ) : null
          // The DOI reserve. Shown when the document has a DOI and no Zotero
          // record was RESOLVED — so also for a Zotero storage path while
          // Zotero is off: the file may well be in the library, but a
          // reference the user can copy now beats a hint to go start Zotero.
          // Once Zotero answers, this section yields to it: one citation per
          // document, from the better source (the library's own corrected
          // metadata over a publisher's deposit).
          const dInfo = doiFetch.result && !('error' in doiFetch.result) ? doiFetch.result : null
          const dErr = doiFetch.result && 'error' in doiFetch.result ? doiFetch.result : null
          const doiSection =
            doi && !zInfo ? (
              <>
                <div className="theme-menu-sep" />
                <div className="theme-menu-label">{t('doi.label')}</div>
                <div className="menu-hint">
                  {doiFetch.loading
                    ? t('doi.loading')
                    : dErr
                      ? errorText(dErr)
                      : dInfo
                        ? citedLine(dInfo, citationStyle)
                        : `DOI ${doi}`}
                </div>
                {stylePicker}
                {!dInfo && (
                  <button className="menu-action" disabled={doiFetch.loading} onClick={askDoiClick}>
                    <IconBook size={15} />
                    {t('doi.fetch')}
                  </button>
                )}
                {dInfo && copyRows('doi', dInfo)}
              </>
            ) : null
          const chevron = (
            <button
              className={`tb-chevron${saveMenuOpen ? ' is-active' : ''}`}
              title={t('tb.saveOptionsTip')}
              aria-label={t('tb.saveOptionsTip')}
              onClick={() => setSaveMenuOpen((o) => !o)}
            >
              <IconChevronDown size={11} />
            </button>
          )
          return canSaveInPlace ? (
            /* Desktop + extension: write changes back to the file in place, plus
               save-a-copy. The extension's first in-place save may prompt once
               for write access, then stays silent (see extension-api.ts).
               Saving a copy of an UNCHANGED file is legitimate, so the chevron
               stays live even while the primary button is disabled. */
            <span className="tb-split theme-menu-anchor" ref={saveMenuRef}>
              <button
                className={`tb-btn tb-save${dirty ? ' has-changes' : ''}`}
                onClick={onSave}
                disabled={!dirty}
                title={withShortcut(t('tb.saveTip'), 'file.save')}
              >
                <IconSave />
              </button>
              {chevron}
              {/* Quiet marker: this document lives in a Zotero library, and the
                  menu behind the chevron carries its Zotero actions */}
              {zoteroHit && (
                <span className="tb-zotero-badge" aria-hidden="true">
                  Z
                </span>
              )}
              {saveMenuOpen && (
                <div className="theme-menu save-menu">
                  <button
                    className="menu-action"
                    onClick={() => {
                      setSaveMenuOpen(false)
                      onSaveAs()
                    }}
                    title={withShortcut(t(isElectron ? 'tb.saveAsTip' : 'tb.saveCopyTip'), 'file.saveAs')}
                  >
                    <IconSaveAs size={15} />
                    {isElectron ? t('tb.saveAs') : t('tb.saveCopy')}
                  </button>
                  {printRow}
                  {grabImageRow}
                  {zoteroSection}
                  {doiSection}
                </div>
              )}
            </span>
          ) : (
            // The PLAIN-WEB preview only (npm run dev:web). Not the extension:
            // canSaveInPlace is `isElectron || isExtension`, so the extension
            // takes the branch above and does offer «save a copy» — this
            // comment claimed otherwise until Emil opened the menu in a real
            // browser and saw both rows (2026-08-09).
            // One Save that bakes annotations in, then overwrites the local
            // file (opened from disk) or downloads (URL). Nothing to copy to,
            // so the menu holds print alone.
            <span className="tb-split theme-menu-anchor" ref={saveMenuRef}>
              <button
                className={`tb-btn tb-save${dirty ? ' has-changes' : ''}`}
                onClick={onSave}
                title={withShortcut(t('tb.saveToDiskTip'), 'file.save')}
              >
                <IconSaveAs />
              </button>
              {chevron}
              {saveMenuOpen && (
                <div className="theme-menu save-menu">
                  {printRow}
                  {grabImageRow}
                </div>
              )}
            </span>
          )
        })()}

        <div className="toolbar-sep" />

        {/* Reading mode: how the PAPER looks (theme + page recolouring) */}
        <div className="theme-menu-anchor" ref={themeMenuRef}>
          <button
            className={`tb-btn${themeMenuOpen ? ' is-active' : ''}`}
            onClick={() => setThemeMenuOpen((o) => !o)}
            title={t('tb.readingModeTip')}
          >
            <IconTextSettings />
          </button>
          {themeMenuOpen && (
            <div className="theme-menu">
              <div className="theme-menu-label">{t('tb.readingMode')}</div>
              <div className="theme-options">
                {THEMES.map((theme) => {
                  const selected =
                    settings.theme === theme.id ||
                    (theme.id === 'custom' && settings.theme === 'sepia')
                  return (
                    <button
                      key={theme.id}
                      className={`theme-option theme-${theme.id}${selected ? ' selected' : ''}`}
                      onClick={() =>
                        onSettingsChange(
                          theme.id === 'custom' && settings.theme === 'sepia'
                            ? // stored Sepia migrates in place: same paper, new home
                              { theme: 'custom', customTone: 'sepia' }
                            : { theme: theme.id }
                        )
                      }
                    >
                      Aa
                      <span>{t(theme.labelKey)}</span>
                    </button>
                  )
                })}
              </div>

              {settings.theme === 'auto' && (
                <div className="theme-auto-prefs">
                  <div className="theme-auto-row">
                    <span className="theme-auto-label">{t('tb.autoLight')}</span>
                    <div className="theme-auto-choices">
                      {/* Dag / Farge — «Farge» is the tinted light mode with its
                          chosen tone. A stored legacy 'sepia' reads as Farge. */}
                      {(['day', 'custom'] as const).map((id) => {
                        const selected =
                          settings.autoLight === id || (id === 'custom' && settings.autoLight === 'sepia')
                        return (
                          <button
                            key={id}
                            className={`theme-chip theme-${id}${selected ? ' selected' : ''}`}
                            onClick={() =>
                              onSettingsChange(
                                id === 'custom' && settings.autoLight === 'sepia'
                                  ? { autoLight: 'custom', customTone: 'sepia' }
                                  : { autoLight: id }
                              )
                            }
                          >
                            {t(id === 'day' ? 'tb.themeDay' : 'tb.themeCustom')}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  <div className="theme-auto-row">
                    <span className="theme-auto-label">{t('tb.autoDark')}</span>
                    <div className="theme-auto-choices">
                      {(['night', 'nightHc'] as const).map((id) => (
                        <button
                          key={id}
                          className={`theme-chip theme-${id}${settings.autoDark === id ? ' selected' : ''}`}
                          onClick={() => onSettingsChange({ autoDark: id })}
                        >
                          {t(id === 'night' ? 'tb.themeNight' : 'tb.themeNightHc')}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="theme-auto-hint">{t('tb.autoHint')}</div>
                </div>
              )}

              {(() => {
                // Which tone rows and strength sliders the menu shows. An explicit
                // theme shows its own; Auto shows BOTH halves it may resolve to
                // (Emil, 2026-09-02 — auto showed only the half on screen, so the
                // night brightness was unreachable by day).
                const inAuto = settings.theme === 'auto'
                const lightPick =
                  settings.theme === 'custom' || settings.theme === 'sepia'
                    ? settings.theme
                    : inAuto && (settings.autoLight === 'custom' || settings.autoLight === 'sepia')
                      ? settings.autoLight
                      : null
                const showNightTones = settings.theme === 'night' || (inAuto && settings.autoDark === 'night')
                const activeLightTone: CustomToneChoice | null =
                  lightPick === 'sepia' ? 'sepia' : lightPick === 'custom' ? settings.customTone : null

                /** The picked tints of one tone row and the «+» that adds
                 *  one. A tint is chosen as it is picked; forgetting the tint
                 *  in use goes back to that row's default tone. */
                const tintsRow = (
                  stored: string[],
                  active: string | null,
                  chipClass: string,
                  choose: (tint: string, tints: string[]) => void,
                  toTint: (hex: string) => string,
                  forget: (tints: string[], wasActive: boolean) => void
                ): React.JSX.Element => {
                  const tints = cleanCustomColors(stored)
                  return (
                    <div className="theme-auto-row tone-tints">
                      <span className="theme-auto-label">{t('tb.customTints')}</span>
                      <div className="theme-auto-choices">
                        {tints.map((tint) => (
                          <CustomSwatch
                            key={tint}
                            hex={tint}
                            onForget={(hex) => forget(forgetColor(tints, hex), hex === active)}
                          >
                            <button
                              className={`tone-chip tone-chip-tint${chipClass}${active === tint ? ' selected' : ''}`}
                              style={{ background: tint }}
                              title={tint.toUpperCase()}
                              aria-label={tint.toUpperCase()}
                              onClick={() => choose(tint, tints)}
                            />
                          </CustomSwatch>
                        ))}
                        <CustomColorPicker
                          onPick={(hex) => {
                            const tint = toTint(hex)
                            choose(tint, rememberColor(tints, tint))
                          }}
                        />
                      </div>
                    </div>
                  )
                }

                /** One strength slider. Live preview only while the axis is the
                 *  theme on screen; otherwise it just commits. */
                const slider = (key: 'sepia' | 'night' | 'custom'): React.JSX.Element => {
                  const range = TUNE_RANGE[key]
                  const stored = settings.themeTune[key]
                  const draft = tuneDraft?.key === key ? tuneDraft.value : null
                  const value = draft ?? (Number.isFinite(stored) ? stored : 1)
                  const commit = (v: number): void => {
                    setTuneDraft(null)
                    if (v !== stored) onSettingsChange({ themeTune: { ...settings.themeTune, [key]: v } })
                  }
                  // Named for what it actually adjusts: night moves the page's
                  // brightness, the light tones move how strongly the tone
                  // colours the paper.
                  const axisLabel = key === 'night' ? 'tb.tuneBrightness' : 'tb.tuneTint'
                  const axisTip = key === 'night' ? 'tb.tuneBrightnessTip' : 'tb.tuneTintTip'
                  return (
                    <div className="theme-tune" key={key}>
                      <div className="slider-label">
                        <span title={t(axisTip)}>{t(axisLabel)}</span>
                        <output>{pct(value)}</output>
                      </div>
                      <input
                        type="range"
                        min={range.min}
                        max={range.max}
                        step={0.05}
                        value={value}
                        onChange={(e) => {
                          const v = Number(e.target.value)
                          setTuneDraft({ key, value: v })
                          if (key === resolvedTheme) {
                            applyPageTune(
                              resolvedTheme,
                              { ...settings.themeTune, [key]: v },
                              settings.customTone,
                              settings.nightTone
                            )
                          }
                        }}
                        onPointerUp={() => draft != null && commit(draft)}
                        onKeyUp={() => draft != null && commit(draft)}
                        onBlur={() => draft != null && commit(draft)}
                      />
                      <ResetLink hidden={value === 1} onClick={() => commit(1)} />
                    </div>
                  )
                }

                return (
                  <>
                    {/* Light paper tone — under «Farge» (or a stored legacy Sepia) */}
                    {lightPick && (
                      <div className="theme-auto-prefs">
                        <div className="theme-auto-row">
                          <span className="theme-auto-label">{t('tb.customTone')}</span>
                          <div className="theme-auto-choices">
                            {CUSTOM_TONE_ORDER.map((tone) => (
                              <button
                                key={tone}
                                className={`tone-chip${activeLightTone === tone ? ' selected' : ''}`}
                                style={{ background: customToneCss(tone, 1).bg }}
                                onClick={() =>
                                  onSettingsChange(
                                    inAuto
                                      ? { autoLight: 'custom', customTone: tone }
                                      : { theme: 'custom', customTone: tone }
                                  )
                                }
                              >
                                {t(TONE_LABELS[tone])}
                              </button>
                            ))}
                          </div>
                        </div>
                        {tintsRow(
                          settings.customTints,
                          activeLightTone,
                          '',
                          (tint, customTints) =>
                            onSettingsChange({
                              ...(inAuto ? { autoLight: 'custom' } : { theme: 'custom' }),
                              customTone: tint as CustomToneChoice,
                              customTints
                            }),
                          lightTint,
                          (customTints, wasActive) =>
                            onSettingsChange({ customTints, ...(wasActive ? { customTone: 'sepia' } : {}) })
                        )}
                      </div>
                    )}
                    {lightPick && slider(lightPick === 'sepia' ? 'sepia' : 'custom')}

                    {/* Dark paper tone — night mode's own tints */}
                    {showNightTones && (
                      <div className="theme-auto-prefs">
                        <div className="theme-auto-row">
                          <span className="theme-auto-label">{t('tb.customTone')}</span>
                          <div className="theme-auto-choices">
                            {NIGHT_TONE_ORDER.map((tone) => {
                              const [r, g, b] = NIGHT_TONES[tone].bg
                              // «Hvitt» is a white swatch in a dark row — it
                              // needs the light tones' ink, not the dark ones'
                              const inkClass = tone === 'paper' ? '' : ' tone-chip-dark'
                              return (
                                <button
                                  key={tone}
                                  className={`tone-chip${inkClass}${settings.nightTone === tone ? ' selected' : ''}`}
                                  title={tone === 'paper' ? t('tb.tonePaperTip') : undefined}
                                  style={{ background: `rgb(${r}, ${g}, ${b})` }}
                                  onClick={() => onSettingsChange({ nightTone: tone })}
                                >
                                  {t(NIGHT_TONE_LABELS[tone])}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                        {tintsRow(
                          settings.nightTints,
                          settings.nightTone,
                          ' tone-chip-dark',
                          (tint, nightTints) =>
                            onSettingsChange({ nightTone: tint as NightToneChoice, nightTints }),
                          nightTint,
                          (nightTints, wasActive) =>
                            onSettingsChange({ nightTints, ...(wasActive ? { nightTone: 'warm' } : {}) })
                        )}
                      </div>
                    )}
                    {/* No brightness slider for «Hvitt»: nothing is inverted,
                        so the axis has nothing to move */}
                    {showNightTones && settings.nightTone !== 'paper' && slider('night')}
                  </>
                )
              })()}
              {/* The reading font: a face the machine has, by name, for the
                  reading surfaces — the assistant's answers, comments, the
                  preview card — never the menus. Empty is the system face. */}
              <div className="theme-font">
                <div className="slider-label">
                  <span title={t('tb.readingFontTip')}>{t('tb.readingFont')}</span>
                </div>
                <div className="theme-font-row">
                  <input
                    ref={fontInputRef}
                    className="theme-font-input"
                    type="text"
                    value={fontDraft}
                    placeholder={t('tb.readingFontPlaceholder')}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={READING_FONT_MAX_LEN}
                    onChange={(e) => {
                      setFontDraft(e.target.value)
                      setFontActive(-1)
                    }}
                    onBlur={() => {
                      commitReadingFont(fontDraft)
                      closeFontList()
                    }}
                    onKeyDown={(e) => {
                      if (fontPicker === 'open' && fontChoices.length > 0) {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault()
                          setFontActive((i) => Math.min(i + 1, fontChoices.length - 1))
                          return
                        }
                        if (e.key === 'ArrowUp') {
                          e.preventDefault()
                          setFontActive((i) => Math.max(i - 1, 0))
                          return
                        }
                        if (e.key === 'Enter' && fontActive >= 0 && fontActive < fontChoices.length) {
                          e.preventDefault()
                          pickFont(fontChoices[fontActive])
                          return
                        }
                      }
                      if (e.key === 'Enter') commitReadingFont(fontDraft)
                    }}
                  />
                  {fontPicker !== 'gone' && (
                    <button
                      type="button"
                      className="theme-font-pick"
                      title={t('tb.readingFontPickTip')}
                      disabled={fontPicker === 'busy'}
                      // Keep the focus in the field (its blur would close the
                      // list this click toggles)
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => (fontPicker === 'open' ? closeFontList() : void openFontPicker())}
                    >
                      {fontPicker === 'busy' ? t('tb.readingFontPicking') : t('tb.readingFontPick')}
                    </button>
                  )}
                </div>
                {/* The installed faces the typed name opens, each chip in its
                    own face; gone once the whole name stands in the field, and
                    while the list below is open and narrows itself */}
                {fontSuggestions.length > 0 && (
                  <div className="theme-auto-choices theme-font-suggest" aria-label={t('tb.readingFontSuggest')}>
                    {fontSuggestions.map((name) => (
                      <button
                        key={name}
                        className="theme-chip"
                        style={{ fontFamily: readingFontStack(name) }}
                        // Keep the focus (and the caret) in the field: a blur
                        // would commit the half-typed name first
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={() => commitReadingFont(name)}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                )}
                {fontPicker === 'open' && (
                  <div
                    ref={fontListRef}
                    className="theme-font-list"
                    role="listbox"
                    // Keep the focus in the field: a blur here would commit a
                    // half-typed filter as the face before the pick lands
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseLeave={() => setFontHover(null)}
                  >
                    {fontChoices.length === 0 ? (
                      <div className="theme-font-empty">{t('tb.readingFontNoMatch')}</div>
                    ) : (
                      fontChoices.map((name, i) => (
                        <button
                          key={name}
                          type="button"
                          role="option"
                          aria-selected={name === readingFont}
                          className={
                            'theme-font-item' +
                            (i === fontActive ? ' active' : '') +
                            (name === readingFont ? ' current' : '')
                          }
                          onMouseEnter={() => setFontHover(name)}
                          onClick={() => pickFont(name)}
                        >
                          {name}
                        </button>
                      ))
                    )}
                  </div>
                )}
                <div
                  className="theme-font-sample"
                  style={
                    fontSampleName
                      ? // A string: React appends px to a number here, and the
                        // adjustment is a bare ratio
                        { fontFamily: readingFontStack(fontSampleName), fontSizeAdjust: String(READING_FONT_X_HEIGHT) }
                      : undefined
                  }
                >
                  {t('tb.readingFontSample')}
                </div>
                {fontDraftName && fontInstalled === false && !fontHover && (
                  <div className="theme-auto-hint">{t('tb.readingFontMissing')}</div>
                )}
                {fontPicker === 'open' && fontFaces?.refused && (
                  <div className="theme-auto-hint">{t('tb.readingFontDenied')}</div>
                )}
                <ResetLink hidden={!readingFont && !fontDraftName} onClick={() => commitReadingFont('')} />
              </div>
              <div className="theme-menu-sep" />

              {/* Both of these shape the READING experience rather than the
                  app's plumbing, so they sit with the themes and leave the gear
                  menu to the technical things. */}
              <label
                className="theme-menu-toggle"
                title={annotsHidden ? t('tb.showAnnotsTip') : t('tb.hideAnnotsTip')}
              >
                <input type="checkbox" checked={annotsHidden} onChange={onToggleAnnots} />
                {annotsHidden ? <IconEyeOff size={15} /> : <IconEye size={15} />}
                {t('tb.hideAnnots')}
              </label>
              {/* The margin view, right under the other switch that decides
                  what of the marks is seen. The side choice folds out only
                  while it is on — off, the row is one line like the others. */}
              <label className="theme-menu-toggle" title={withShortcut(t('tb.marginNotesTip'), 'view.marginNotes')}>
                <input type="checkbox" checked={marginOn} onChange={onToggleMargin} />
                <IconMarginNotes size={15} />
                {t('tb.marginNotes')}
              </label>
              {marginOn && (
                <div className="theme-auto-row theme-margin-side">
                  <span className="theme-auto-label">{t('margin.sideLabel')}</span>
                  <div className="theme-auto-choices">
                    {(['left', 'right'] as const).map((s) => (
                      <button
                        key={s}
                        className={`theme-chip${marginSide === s ? ' selected' : ''}`}
                        onClick={() => onMarginSideChange(s)}
                      >
                        {t(s === 'left' ? 'margin.sideLeft' : 'margin.sideRight')}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {/* Night themes invert the whole page raster — this repaints the
                  picture regions in their original colours. Only offered while
                  a night theme is what the reader sees: in day/sepia nothing
                  is inverted, so the toggle would be a no-op checkbox. */}
              {isPageInverted(resolvedTheme, settings.nightTone) && (
                <label className="theme-menu-toggle" title={t('tb.keepImageColorsTip')}>
                  <input
                    type="checkbox"
                    checked={settings.nightKeepImages}
                    onChange={(e) => onSettingsChange({ nightKeepImages: e.target.checked })}
                  />
                  {t('tb.keepImageColors')}
                </label>
              )}
              <label className="theme-menu-toggle">
                <input
                  type="checkbox"
                  checked={settings.keepAwake}
                  onChange={(e) => onSettingsChange({ keepAwake: e.target.checked })}
                />
                {t('tb.keepAwake')}
              </label>
            </div>
          )}
        </div>

        {/* No margin-comments BUTTON in the strip (Emil, 2026-08-09): the
            switch lives in the view menu above, with the notes tab's copy. */}
        {inline('split') && (
          <button
            className={`tb-btn${splitOpen ? ' is-active' : ''}`}
            onClick={onToggleSplit}
            title={withShortcut(t('tb.splitTip'), 'view.split')}
          >
            <IconSplit />
          </button>
        )}
        {inline('present') && (
          <button className="tb-btn" onClick={onPresent} title={withShortcut(t('tb.presentTip'), 'view.present')}>
            <IconPresent />
          </button>
        )}
        {inline('pin') && (
          <button
            className={`tb-btn${toolbarPinned ? '' : ' is-active'}`}
            onClick={onTogglePin}
            title={withShortcut(t(toolbarPinned ? 'tb.unpinTip' : 'tb.pinTip'), 'view.togglePin')}
          >
            {toolbarPinned ? <IconPin /> : <IconPinOff />}
          </button>
        )}
        {inline('fullscreen') && (
          <button className="tb-btn" onClick={onToggleFullscreen} title={withShortcuts(t('tb.fullscreenTip'), 'view.fullscreen')}>
            <IconFullscreen />
          </button>
        )}

        <div className="toolbar-sep" />

        <div className="theme-menu-anchor" ref={settingsMenuRef}>
          <button
            className={`tb-btn${settingsMenuOpen ? ' is-active' : ''}`}
            onClick={() => setSettingsMenuOpen((o) => !o)}
            title={t('tb.settingsTip')}
          >
            <IconGear />
          </button>
          {settingsMenuOpen && (
            <div className="theme-menu settings-menu">
              <div className="theme-menu-label">{t('tb.language')}</div>
              <div className="lang-options">
                {LANGUAGES.map((lang) => (
                  <button
                    key={lang.id}
                    className={`lang-option${settings.language === lang.id ? ' selected' : ''}`}
                    onClick={() => onSettingsChange({ language: lang.id })}
                  >
                    {lang.id === 'auto' ? t('tb.langAuto') : lang.label}
                  </button>
                ))}
              </div>

              {/* Author (/T) written into new annotations — the standard PDF
                  field other readers show as the commenter. No accounts, so
                  the name is simply typed once; empty = unsigned. The detail
                  lives in the hover title, not a permanent paragraph — the
                  label + placeholder carry enough on their own (standing
                  hover-hints preference). One row, the name beside its label:
                  the gear menu had grown too long (Emil, 2026-10-19). */}
              <label className="settings-row" title={t('settings.annotAuthorHint')}>
                <span>{t('settings.annotAuthor')}</span>
                <input
                  ref={authorInputRef}
                  className="annot-author-input"
                  defaultValue={settings.annotAuthor}
                  placeholder={t('settings.annotAuthorPlaceholder')}
                  spellCheck={false}
                  onKeyDown={(e) => {
                    // Even in a menu: Ctrl+S from here should still save
                    if (bubblesWhileTyping(e)) return
                    e.stopPropagation()
                    if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur()
                  }}
                  onBlur={(e) => {
                    const name = e.target.value.trim()
                    if (name !== settings.annotAuthor) onSettingsChange({ annotAuthor: name })
                  }}
                />
              </label>

              <div className="theme-menu-sep" />

              {/* Every on/off of reading in one group of switches, no rule
                  between them (Emil, 2026-10-19). The menu at a text selection
                  is two independent toggles, the same shape (Emil, 2026-10-04):
                  WHEN it opens and HOW MUCH it covers. Off, the menu waits for
                  a right-click (long-press on touch), which has always opened
                  the same menu — for a reader who selects text to follow
                  along, not to mark it. */}
              <div className="theme-menu-label">{t('settings.reading')}</div>
              <label className="theme-menu-toggle" title={t('settings.selectionMenuAutoTip')}>
                <input
                  type="checkbox"
                  checked={settings.selectionMenuTrigger === 'auto'}
                  onChange={(e) =>
                    onSettingsChange({ selectionMenuTrigger: e.target.checked ? 'auto' : 'contextMenu' })
                  }
                />
                {t('settings.selectionMenuAuto')}
              </label>
              <label className="theme-menu-toggle" title={t('settings.selectionMenuCompactTip')}>
                <input
                  type="checkbox"
                  checked={settings.selectionMenuCompact}
                  onChange={(e) => onSettingsChange({ selectionMenuCompact: e.target.checked })}
                />
                {t('settings.selectionMenuCompact')}
              </label>

              {/* Hover previews of in-document links (issue #31): on/off plus
                  three fixed delays. The delay row stays in place when the
                  previews are off — greyed, so the menu does not jump. */}
              <label className="theme-menu-toggle" title={t('settings.linkPreviewTip')}>
                <input
                  type="checkbox"
                  checked={settings.linkPreview}
                  onChange={(e) => onSettingsChange({ linkPreview: e.target.checked })}
                />
                {t('settings.linkPreview')}
              </label>
              <div className="link-preview-delays" title={t('settings.linkPreviewDelayTip')}>
                {/* Named: three bare pills under a checkbox read as sizes, not
                    as the wait before the window opens (Emil, 2026-10-13) */}
                <span className="link-preview-delay-caption">{t('settings.linkPreviewDelay')}</span>
                <div className="lang-options" role="radiogroup" aria-label={t('settings.linkPreviewDelay')}>
                  {(['short', 'medium', 'long'] as const).map((d) => (
                    <button
                      key={d}
                      role="radio"
                      aria-checked={settings.linkPreviewDelay === d}
                      disabled={!settings.linkPreview}
                      className={`lang-option${settings.linkPreviewDelay === d ? ' selected' : ''}`}
                      onClick={() => onSettingsChange({ linkPreviewDelay: d })}
                    >
                      {t(`settings.linkPreviewDelay.${d}`)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Text on scanned pages (OCR, on this machine): as they are met,
                  or only when asked for per document — the toolbar, search
                  bar and assistant offer «Gjenkjenn tekst» then */}
              <label className="theme-menu-toggle" title={t('settings.ocrAutoTip')}>
                <input
                  type="checkbox"
                  checked={settings.ocrAuto}
                  onChange={(e) => onSettingsChange({ ocrAuto: e.target.checked })}
                />
                {t('settings.ocrAuto')}
              </label>

              {/* Startup (issue #29). Desktop only: the extension has no tab
                  strip of its own — the browser brings its tabs back itself. */}
              {isElectron && (
                <label className="theme-menu-toggle" title={t('settings.restoreSessionTip')}>
                  <input
                    type="checkbox"
                    checked={settings.restoreSession}
                    onChange={(e) => onSettingsChange({ restoreSession: e.target.checked })}
                  />
                  {t('settings.restoreSession')}
                </label>
              )}
              {/* Extension only: the one thing the extension takes from the
                  browser that a user may want back — a browser set to download
                  PDFs was overridden by the redirect with no say in it (issue
                  #16). Off, only file:// documents open here; the desktop app
                  has no equivalent, since the OS file association is already
                  the user's own choice. v0.46.0 put it in the VIEW menu by
                  mistake, where nobody saw it; it is a switch like the others
                  here (2026-10-19). */}
              {isExtension && (
                <label className="theme-menu-toggle" title={t('tb.webTakeoverTip')}>
                  <input
                    type="checkbox"
                    checked={webTakeover}
                    onChange={(e) => {
                      setWebTakeoverState(e.target.checked)
                      setWebTakeover(e.target.checked)
                    }}
                  />
                  {t('tb.webTakeover')}
                </label>
              )}

              {/* The icon Explorer puts on .pdf files (issue #26): the
                  installer's document icon by default, the app logo, or the
                  reader's own .ico. Only where main can actually write it —
                  an installed Windows build — so the row is simply absent on
                  macOS, Linux, the portable zip and the Store build. In the
                  browser the same row picks the TAB's icon instead
                  (tab-icon.ts): there the tab is where a document shows one. */}
              {iconTarget && (
                <>
                  <div className="theme-menu-sep" />
                  {/* Folded to one row with the icon in use (Emil, 2026-10-19:
                      the menu had grown long, and the icon is chosen once) —
                      the picker opens under it */}
                  <button
                    className="menu-action settings-disclosure"
                    aria-expanded={iconPickerOpen}
                    title={t(iconTarget === 'tab' ? 'settings.tabIconTip' : 'settings.fileIconTip')}
                    onClick={() => setIconPickerOpen((o) => !o)}
                  >
                    <span>{t(iconTarget === 'tab' ? 'settings.tabIcon' : 'settings.fileIcon')}</span>
                    {(() => {
                      const now =
                        iconChoice === 'custom' && iconTarget === 'tab'
                          ? settings.tabIconImage || null
                          : FILE_ICON_PREVIEWS[iconChoice]
                      return now ? <img className="settings-disclosure-icon" src={now} alt="" width={18} height={18} /> : null
                    })()}
                    <IconChevronDown size={11} />
                  </button>
                  {iconPickerOpen && (
                  <>
                  {/* The choices as the icons themselves — a file icon is
                      judged by eye, not by name. Three colourings, the app
                      logo, and «Eget …» for the reader's own; the switch above
                      the row flips the three between the badged and the plain
                      set (and re-applies the selected one, if a variant is what
                      is selected). Five chips leave no room for a name under
                      each, so one caption under the row names the current
                      choice; every chip carries its own name on hover. */}
                  <label className="theme-menu-toggle" title={t('settings.fileIconBadgeTip')}>
                    <input
                      type="checkbox"
                      checked={fileIconBadge}
                      onChange={(e) => {
                        setBadgePref(e.target.checked)
                        if (isFileIconVariant(iconChoice)) {
                          void chooseIcon(variantFor(splitVariant(iconChoice).colouring, e.target.checked))
                        }
                      }}
                    />
                    {t('settings.fileIconBadge')}
                  </label>
                  <div className="file-icon-chips">
                    {FILE_ICON_CHOICES.map((chip) => {
                      const choice: FileIconChoice =
                        chip === 'app' || chip === 'custom' ? chip : variantFor(chip, fileIconBadge)
                      // The tab's own picture, once there is one, shows on its
                      // chip — it is stored inline, so there is something to show
                      const preview =
                        choice === 'custom' && iconTarget === 'tab'
                          ? settings.tabIconImage || null
                          : FILE_ICON_PREVIEWS[choice]
                      const tip = chip === 'custom' && iconTarget === 'tab' ? 'settings.tabIconCustomTip' : FILE_ICON_TIPS[chip]
                      return (
                        <button
                          key={chip}
                          className={`file-icon-chip${iconChoice === choice ? ' selected' : ''}`}
                          title={`${t(FILE_ICON_LABELS[chip])} — ${t(tip)}`}
                          aria-label={t(FILE_ICON_LABELS[chip])}
                          aria-pressed={iconChoice === choice}
                          onClick={() => void chooseIcon(choice)}
                        >
                          {preview ? (
                            <img src={preview} alt="" width={32} height={32} />
                          ) : (
                            <span className="file-icon-chip-plus">…</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                  <div className="file-icon-caption">
                    {iconChoice === 'custom' && iconTarget === 'tab' && settings.tabIconImage
                      ? t('settings.tabIconCustomName')
                      : iconChoice === 'custom' && iconTarget === 'file' && settings.fileIconPath
                        ? settings.fileIconPath.split(/[\\/]/).pop()
                        : isFileIconVariant(iconChoice)
                          ? `${t(FILE_ICON_LABELS[splitVariant(iconChoice).colouring])}${
                              splitVariant(iconChoice).badge ? '' : ` · ${t('settings.fileIconNoBadge')}`
                            }`
                          : t(FILE_ICON_LABELS[iconChoice === 'app' ? 'app' : 'custom'])}
                  </div>
                  </>
                  )}
                  {fileIconNote && <div className="menu-hint">{fileIconNote}</div>}
                </>
              )}

              <div className="theme-menu-sep" />

              <button
                className="menu-action"
                onClick={() => {
                  setSettingsMenuOpen(false)
                  onOpenAiSettings()
                }}
              >
                <IconSparkle size={15} />
                {t('ai.keysTitle')}
              </button>
              {/* Its own entry, not part of the keys and providers: those are
                  the app's own assistant, this is what OTHER tools may read
                  (Emil, 2026-10-29). Desktop only — nothing else has a process
                  another program could start. */}
              {isElectron && (
                <button
                  className="menu-action"
                  onClick={() => {
                    setSettingsMenuOpen(false)
                    openAiTools()
                  }}
                >
                  <IconBook size={15} />
                  {t('mcp.menu')}
                </button>
              )}
              <button
                className="menu-action"
                title={t('keys.openTip')}
                onClick={() => {
                  setSettingsMenuOpen(false)
                  setShortcutsOpen(true)
                }}
              >
                <IconKeyboard size={15} />
                {t('keys.open')}
              </button>
              {isElectron && updSupport !== undefined && updSupport !== 'store' && (
                <button className="menu-action" onClick={checkForUpdates} disabled={updChecking}>
                  <IconReload size={15} />
                  {updChecking ? t('update.checking') : t('update.check')}
                </button>
              )}
              {updOutcome && <div className="menu-hint">{updateOutcomeText(updOutcome)}</div>}

              {/* No «choose the default PDF app» entry here. It shipped in
                  v0.36.0 as a deep link to ms-settings:defaultapps and came
                  straight back out (Emil, 2026-08-08): which app opens a PDF
                  is the user's business, and a reader that raises the question
                  unprompted is already halfway to nagging. The installer's
                  «Open with» association is as far as we go. */}

              <button
                className="menu-action"
                onClick={() => {
                  setSettingsMenuOpen(false)
                  setResetAsk(true)
                }}
                title={t('reset.tip')}
              >
                <IconReset size={15} />
                {t('reset.action')}
              </button>

              <div className="theme-menu-sep" />

              {/* Bug reports and feature requests: GitHub Issues is the only
                  place they can be answered, so link straight there rather than
                  inventing an in-app form with nowhere to send it. The body is
                  prefilled with the version, which is the one thing a report
                  needs and the one thing users never think to include. With
                  «Støtt prosjektet», one quiet row over the version line rather
                  than two menu rows (2026-10-19). */}
              <div className="menu-footer-links">
                <button
                  className="menu-link"
                  onClick={() =>
                    bridge.openExternal(
                      'https://github.com/emilmsh/pdf-scholar/issues/new?body=' +
                        encodeURIComponent(`\n\n---\nPDF Scholar ${appVersion}`)
                    )
                  }
                  title={t('app.feedbackTip')}
                >
                  <IconComment size={13} />
                  {t('app.feedback')}
                </button>
                <button
                  className="menu-link"
                  onClick={() => bridge.openExternal('https://github.com/sponsors/emilmsh')}
                  title={t('app.sponsorTip')}
                >
                  <IconHeart size={13} />
                  {t('app.sponsor')}
                </button>
              </div>

              <div className="menu-about">
                <span>{t('settings.about', { version: appVersion })}</span>
                <button
                  className="menu-link"
                  onClick={() => bridge.openExternal('https://github.com/emilmsh/pdf-scholar')}
                >
                  GitHub
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="toolbar-sep" />

        {/* No snip button here (Emil, 2026-08-09). "Explain a region" had THREE
            entry points: this icon, the composer button in the assistant panel,
            and right-click on the page. The composer button is the one that
            belongs — it sits where the result lands, and it is the one that can
            say why it is unavailable when the chosen model cannot read images.
            The discoverability rule is satisfied by that button, so the icon
            went rather than the bar staying a pixel wider. */}

        {/* Overflow: secondary buttons that didn't fit, folded to the LEFT of
            the (protected) Assistant button. */}
        {hiddenActions.length > 0 && (
          <div className="theme-menu-anchor" ref={overflowMenuRef}>
            <button
              className={`tb-btn${overflowMenuOpen ? ' is-active' : ''}`}
              onClick={() => setOverflowMenuOpen((o) => !o)}
              title={t('tb.more')}
              aria-label={t('tb.more')}
            >
              <IconMore />
            </button>
            {overflowMenuOpen && (
              <div className="theme-menu overflow-menu">
                {hiddenActions.map((a) => (
                  /* A row does what its inline button does. With options, that
                     means the same split: the body activates, the chevron opens
                     the menu — and the menu renders below, inside this anchor,
                     because the button it would normally hang under is exactly
                     what folded away. Picking an option keeps the "…" menu open
                     for the same reason the inline popover keeps the toolbar. */
                  <span className={`menu-action-split${a.opts ? '' : ' is-plain'}`} key={a.key}>
                    <button
                      className={`menu-action${a.active ? ' is-active' : ''}`}
                      disabled={a.disabled}
                      onClick={() => {
                        if (!a.opts) setOverflowMenuOpen(false)
                        a.onClick()
                      }}
                    >
                      {a.icon}
                      {a.label}
                    </button>
                    {a.opts && (
                      <button
                        className={`tb-chevron${toolMenu === a.opts ? ' is-active' : ''}`}
                        title={t('tb.toolOptionsTip')}
                        aria-label={t('tb.toolOptionsTip')}
                        disabled={a.disabled}
                        onClick={() => setToolMenu((m) => (m === a.opts ? null : a.opts!))}
                      >
                        <IconChevronDown size={11} />
                      </button>
                    )}
                  </span>
                ))}
                {toolMenu && !inline(toolMenu === 'shape' ? 'shapes' : toolMenu) ? toolPopover : null}
              </div>
            )}
          </div>
        )}

        {inline('ai') && (
          <button
            className={`tb-btn tb-labeled${aiOpen ? ' is-active' : ''}`}
            onClick={onToggleAi}
            title={withShortcut(t('tb.aiTip'), 'panel.ai')}
          >
            <IconSparkle />
            <span className="tb-label">{t('ai.assistant')}</span>
          </button>
        )}
      </div>

      {/* Reset-to-defaults is destructive enough to deserve the same modal
          treatment as an unsaved-changes prompt — and the detail line spells
          out exactly what survives it (API keys, library, annotations). */}
      {/* The keyboard map. It owns the keyboard while recording a chord, so it
          renders as a modal over everything — see ShortcutsDialog. */}
      {shortcutsOpen && (
        <ShortcutsDialog
          onChange={(keymap) => onSettingsChange({ keymap })}
          onClose={() => setShortcutsOpen(false)}
        />
      )}

      {resetAsk && (
        <div className="confirm-overlay" onMouseDown={(e) => e.stopPropagation()}>
          <div className="confirm-dialog" role="alertdialog" aria-modal="true">
            <p className="confirm-message">{t('reset.confirmMessage')}</p>
            <p className="confirm-detail">{t('reset.confirmDetail')}</p>
            <div className="confirm-actions">
              <button className="btn-secondary" onClick={() => setResetAsk(false)}>
                {t('app.cancel')}
              </button>
              <button
                className="btn-primary"
                autoFocus
                onClick={() => {
                  setResetAsk(false)
                  onResetApp()
                }}
              >
                {t('reset.confirmAction')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
