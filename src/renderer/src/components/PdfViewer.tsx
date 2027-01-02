import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { OPS } from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { detectDoi } from '../doi-detect'
import { buildDocNotes, copyForAiMarkdown, metadataTitle } from '../doc-notes'
import { excludedBy, sharesWithAny } from '../../../shared/mcp'
import { openAiTools } from './AiToolsDialog'
import { isPasswordException, openDocument } from '../pdf-doc'
import type { DocResources } from '../pdf-doc'
import { renderPagesAsImages as renderAiPageImages } from '../ai-page-images'
import { recordRecentThumb } from '../recent-thumbs'
import type {
  AiAccessMode,
  AiCitation,
  AiImage,
  AnnotationType,
  DocBookmark,
  DocSignature,
  FileError,
  FilePayload,
  PageRect,
  ReadingPosition,
  Settings,
  ViewRotation
} from '../../../shared/types'
import { bridge, isElectron, isExtension } from '../bridge'
import { sendAiChat } from '../ai-under-the-hood'
import {
  hasPendingPassage,
  onPassageRequest,
  passageTarget,
  pathKey,
  registerToolViewer,
  takePendingPassage
} from '../tool-bridge'
import {
  CONVERSATION_HANDOFF_EVENT,
  loadConversations,
  notifyChangedHere,
  onConversationsChanged,
  pendingConversationFor,
  requestConversationOpen,
  upsertConversation
} from '../chat-store'
import type { ConversationOrigin, StoredConversation } from '../../../shared/chat-history'
import { MAX_ORIGIN_QUOTE, MAX_ORIGIN_RECTS } from '../../../shared/chat-history'
import { isSharedWith, markSharedWith } from '../ai-sharing'
import { useDropTarget } from './useDropTarget'
import { useDocumentDrag } from './useDocumentDrag'
import { modelSupportsImages, prettyModelName } from './ai-models'
import { commandForEvent, isKeyboardCaptured, shortcutLabel } from '../keymap'
import type { CommandId } from '../keymap'
import { registerCommandHost } from '../command-host'
import type { CommandHost } from '../command-host'
import { READ_ALOUD } from '../flags'
import {
  FREETEXT_SIZE,
  MIN_SHAPE_SIZE,
  NOTE_COLOR,
  STRIKEOUT_COLOR,
  UNDERLINE_COLOR,
  annotTypeLabel,
  annotationAtPoint,
  annotationHitTest,
  clearCustomColors,
  freetextAnchor,
  freetextMinSize,
  inkHitTest,
  inkPad,
  inkQuad,
  isMovableAnnotation,
  isTextMarkup,
  lineQuad,
  nextAnnotationId,
  quadsUnion,
  selectionRectsForPage,
  strokesBox,
  TEXT_FONT_DEFAULT
} from '../annotations'
import {
  clearToolPrefs,
  DEFAULT_TOOL_PREFS,
  loadCommentColor,
  loadToolPrefs,
  rememberCommentColor,
  saveToolPrefs
} from '../tool-prefs'
import type { DrawPrefKey, EraserScope, MarkupPref, TextPref, ToolPref } from '../tool-prefs'
import type { PdfStandardFont } from '@embedpdf/models'
import { notePenEvent, palmResting, PEN_NEAR_MS, penNear } from '../pen-input'
import { installPenEraser } from '../pen-eraser'
import { installPenSelect } from '../pen-select'
import { installTouchSelect } from '../touch-select'
import { createTwoFingers, scrollWith } from '../two-fingers'
import type { BoxSize } from '../useResizable'
import { makePaneHandle } from '../pane-handle'
import type { PaneHandle } from '../pane-handle'
import { ZOOM_MAX, ZOOM_MIN } from '../zoom'
import PagesPane from './PagesPane'
import type {
  DrawTool,
  DrawToolType,
  MarkupToolType,
  PageAnnotation,
  ResizeHandle,
  ShapeToolType
} from '../annotations'
import { collectAnnotations, reloadedAnnotations } from '../doc-load'
import { emitLocalDocEvent, onLocalDocEvent } from '../local-doc-events'
import { useSplitDocSession } from '../hooks/useSplitDocSession'
import {
  buildRows,
  flipTarget,
  GESTURE_SETTLE,
  MARGIN_NOTES_W,
  midGestureZoomIn,
  PAD_BOTTOM,
  PAD_TOP,
  PAGE_GAP,
  pageRectToView,
  RENDER_MARGIN,
  shiftLayoutX,
  SIDE_PAD,
  SPREAD_GAP,
  spreadRow,
  viewDeltaToPage,
  viewPointToPage,
  viewRectToPage,
  viewSize
} from '../rotation'
import type { RowLayout } from '../rotation'
import { createPagedWheel, holdSnap, PageSlots, releaseSnap } from '../paged-view'
import { isZoomWheel } from '../platform'
import AiPanel, { AiQuickPopover } from './AiPanel'
import type { AiQuickState, EnsuredDocument } from './AiPanel'
import {
  browserCurrentBytes,
  getEngineWithRaw,
  registerBrowserDoc,
  releaseBrowserDoc
} from '../annotation-engine-browser'
import { buildMarginCopy } from '../../../shared/margin-export'
import type { MarginExportCard } from '../../../shared/margin-export'
import { WASM_SAFE_LIMIT } from '../../../shared/pdfium-annot-ops'
import {
  marginCardAnnotations,
  MarginJumpArrows,
  marginStackBottom,
  resetMarginStacks,
  useMarginColumnBottom
} from './MarginNotes'
import type { MarginViewConfig } from './MarginNotes'
import { registerPdfiumDoc, releasePdfiumDoc } from '../pdfium-renderer'
import {
  buildAiDocument,
  chatLanguageRule,
  defaultChatSystem,
  citationPage,
  excerptSystemNote,
  nextAiRequestId,
  prepareDocumentForRequest,
  resolveCitation,
  resolveQuote,
  semanticSearchPrompt
} from '../ai'
import type { AiDocument, ResolvedCitation } from '../ai'
import { charCitationsToQuotes } from '../ai-retrieval'
import { rememberRequestTokenLimit } from '../ai-token-limits'
import AnnotHoverCard from './AnnotHoverCard'
import { CommentSourceContext } from './CommentSources'
import type { CommentSourceHandler } from './CommentSources'
import AnnotPopover from './AnnotPopover'
import LinkPreview from './LinkPreview'
import AbstractBubble from './AbstractBubble'
import { linkPreviewDelayMs } from '../link-preview'
import {
  indentBookmark,
  outdentBookmark,
  removeBookmark,
  sanitizeBookmarks,
  toggleCollapsed
} from '../../../shared/bookmarks'
import { PasswordPrompt } from './PasswordPrompt'
import { SignaturePad } from './SignaturePad'
import { SignatureInfo } from './SignatureInfo'
import { XfaInfo } from './XfaInfo'
import { AttachmentPopover, AttachmentsBadge } from './Attachments'
import type { AttachmentPopState } from './Attachments'
import { collectAttachments, opensOnAttachments, readAttachment } from '../attachments'
import type { DocAttachment } from '../attachments'
import { ATTACHMENT_ERRORS } from '../../../shared/engine-errors'
import { isXfaDocument } from '../xfa'
import {
  addSignature,
  dataUrlToBytes,
  loadSignatures,
  removeSignature,
  stampRectAt
} from '../signatures'
import type { SavedSignature } from '../signatures'
import { IconPanelLeft, IconPanelRight, IconPause, IconPlay, IconSparkle, IconStop } from './icons'
import { OverlayScrollbars } from './OverlayScrollbars'
import FreeTextEditor from './FreeTextEditor'
import PdfPage from './PdfPage'
import PageOverview from './PageOverview'
import PresentationMode from './PresentationMode'
import Sidebar from './Sidebar'
import SearchBar from './SearchBar'
import Toolbar from './Toolbar'
import { copyableLink } from '../../../shared/link-target'
import { NotePopover, SelectionMenu } from './SelectionMenu'
import { inTextField } from './TextContextMenu'
import type { MenuAction, MenuState } from './SelectionMenu'
import { SnipOverlay } from './SnipOverlay'
import type { SnipClientRect } from './SnipOverlay'
import { ImageExportPopover } from './ImageExportPopover'
import type { ImageExportState } from './ImageExportPopover'
import { pageImageRects } from '../image-regions'
import type { OpsTable, UserRect } from '../image-regions'
import { exportScale, imageExportName, pickableBoxes } from '../image-export'
import { errorText, locale, t, useLang } from '../i18n'
import { useDismissable } from '../useDismissable'
import {
  buildPageText,
  buildPageTexts,
  findMatches,
  hasExtractableText,
  IMAGE_SPANS_READY_SELECTOR,
  inImageWords,
  matchFrom,
  pagesInTheWay,
  pageTextContent,
  resolveAllMatchRects,
  resolveMatchRects,
  searchPlaceAt,
  searchPlaceOfSelection,
  TEXT_SPANS_READY_SELECTOR
} from '../search'
import { addSearchHistory, clearSearchHistory } from '../search-history'
import { saveSearchListOpen } from '../search-list-pref'
import type { ThemeLook } from '../theme-tune'
import { clearAiTextScale } from '../ai-text-scale'
import { applyReadingFont, clearReadingFont } from '../reading-font'
import type { PageText, SearchMatch, SearchOptions, SearchPlace } from '../search'
import { carryReferenceLists } from '../text-citations'
import { allowOcrStore, carryOcr, enableOcr, OCR_PRIORITY, setOcrAuto, useOcrAllowed, useOcrOffer, useOcrProgress } from '../ocr'
import { OcrBadge } from './OcrBadge'
import { offsetAtPoint, rangeOfQuads, snapToWords } from '../text-range'
import type { CharRange } from '../text-range'
import { collectExportRows, computeExcerpts, toDocx, toHtml, toMarkdown, toPlainText } from '../annot-export'
import type { ExportFormat, SidebarTab } from './Sidebar'
import { clamp } from '../clamp'
import { useReadAloud } from '../hooks/useReadAloud'
import { PANEL_DEFAULTS, PANEL_LS_KEY, usePanelWidths } from '../hooks/usePanelWidths'
import { useUndoStack } from '../hooks/useUndoStack'
import { useDevicePixelRatio } from '../hooks/useDevicePixelRatio'
import { useColumnInView } from '../hooks/useColumnInView'
import { DEFAULT_SETTINGS } from '../../../shared/defaults'

// openDocument/isPasswordException live in pdf-doc.ts, shared with the
// detached assistant window (which opens the same bytes but mounts no page).

/** What the parser said, plus what it was actually given. A file that is still
 *  being written and a genuinely broken document fail with the same message, and
 *  only the byte count and the two ends tell them apart. Logged as well as
 *  shown, because a screenshot of the error screen is often all we get. */
function loadFailure(err: unknown, bytes: Uint8Array): Error {
  const message = err instanceof Error ? err.message : String(err)
  const printable = (part: Uint8Array): string =>
    Array.from(part, (b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '·')).join('')
  const shape = t('viewer.errorBytes', {
    bytes: String(bytes.byteLength),
    head: printable(bytes.subarray(0, 8)),
    tail: printable(bytes.subarray(-8))
  })
  console.error(`[pdfx] document load failed: ${message} — ${shape}`)
  return new Error(`${message} ${shape}`)
}

/** Keys each note draft (NoteDraft.id) */
let noteDraftSeq = 0

const EMPTY_ANNOTS: PageAnnotation[] = []
const EMPTY_RECTS: PageRect[] = []

/** What the eraser removes in its default 'draw' scope: marks the user drew by
 *  hand. Ink is hit-tested against the stroke path before this set is consulted
 *  (see eraseAt), so it is only about the bbox pass. */
const ERASER_DRAWN_TYPES = new Set<AnnotationType>(['ink', 'square', 'circle', 'line', 'arrow'])

/** Which pages column something happened in. 'a' is the always-present one;
 *  'b' only exists while the split view is open. Both are equal citizens for
 *  every annotation action — the id only says WHERE to draw pane-local chrome
 *  (the text-box editor, the drag ghost) and which zoom the toolbar edits. */
export type PaneId = 'a' | 'b'
/** A column's VISUAL side — the columns can trade sides («Bytt plass»), so a
 *  side is not a pane */
export type PaneSide = 'left' | 'right'

/** The pane a DOM node sits in (each `.pages` column carries data-pane) */
function paneOfEl(el: Element | null | undefined): PaneId {
  const host = el?.closest?.('.pages') as HTMLElement | null
  return host?.dataset.pane === 'b' ? 'b' : 'a'
}

/** True when the document was fetched over the network, so nothing of it exists
 *  on disk yet. Everything else names a local original: `file://` URLs from a
 *  double-click, the picker's `fsa:` pseudo-paths, and desktop paths (never
 *  URLs). Drives the one place the distinction matters — Ctrl+S on an unchanged
 *  document, which has nothing to do for a local file and means "download this
 *  one" for a web PDF. */
/** Where a selection-bubble question is asked (issue #184): the page the
 *  selection begins on and its rects there, in page space */
function originOfMarks(perPage: { pageNumber: number; rects: PageRect[] }[], quote: string): ConversationOrigin | null {
  const first = perPage[0]
  if (!first || first.rects.length === 0) return null
  return {
    page: first.pageNumber,
    quote: quote.slice(0, MAX_ORIGIN_QUOTE),
    rects: first.rects.slice(0, MAX_ORIGIN_RECTS).map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h }))
  }
}

function isRemoteSource(path: string): boolean {
  return /^https?:\/\//i.test(path)
}

const TOOLBAR_PIN_LS_KEY = 'pdfx-toolbar-pinned'

/** Toolbar starts pinned unless the user unpinned it in a previous session */
function loadToolbarPinned(): boolean {
  try {
    return localStorage.getItem(TOOLBAR_PIN_LS_KEY) !== '0'
  } catch {
    return true
  }
}

const MARGIN_VIEW_LS_KEY = 'pdfx-margin-view'

interface MarginViewState {
  on: boolean
  side: 'left' | 'right'
}

/** Margin view starts off, right side; a reader's choices persist across
 *  sessions. Tolerates both older shapes: the v1 boolean key and the v2
 *  object that still carried a flow/stack mode (the stack list now lives in
 *  the Merknader tab, so the mode is simply dropped). */
function loadMarginView(): MarginViewState {
  try {
    const raw = localStorage.getItem(MARGIN_VIEW_LS_KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<MarginViewState>
      return { on: p.on === true, side: p.side === 'left' ? 'left' : 'right' }
    }
    return { on: localStorage.getItem('pdfx-margin-notes') === '1', side: 'right' }
  } catch {
    return { on: false, side: 'right' }
  }
}

function saveMarginView(v: MarginViewState): void {
  try {
    localStorage.setItem(MARGIN_VIEW_LS_KEY, JSON.stringify(v))
  } catch {
    /* view preference only */
  }
}

function saveToolbarPinned(pinned: boolean): void {
  try {
    localStorage.setItem(TOOLBAR_PIN_LS_KEY, pinned ? '1' : '0')
  } catch {
    /* pin preference is best-effort */
  }
}

interface PageSize {
  w: number
  h: number
}

export interface AnnotPatch {
  color?: [number, number, number]
  contents?: string
  /** freetext: re-set an existing box in another of the Standard 14. Always
   *  sent with re-measured `quads` — a wider face needs a wider box, and the
   *  measurement (freetextMinSize) is a canvas that only exists here. */
  font?: PdfStandardFont
  /** freetext: re-set an existing box at another size in points (issue #53).
   *  Sent with re-measured `quads` like `font`. */
  fontSize?: number
  /** Note drag: replacement quads (engine gets quads[0] as the new rect) */
  quads?: PageRect[]
  /** Drag-move of an ink/line/arrow: replacement strokes.
   *
   *  `| undefined` is load-bearing, unlike the other fields here. An undo patch
   *  records the record's PREVIOUS strokes, and when the forward patch added
   *  strokes to a record that had none, the previous value IS undefined —
   *  spreading that back is what erases them again. Omitting the key instead
   *  would leave the added strokes in place on undo. */
  strokes?: [number, number][][] | undefined
  /** Drag-move: relative shift in page space — the engine reads its own
   *  current geometry and writes it back shifted (see ModifyAnnotationRequest) */
  translate?: { dx: number; dy: number }
}

/** Which document an annotation action addresses: the tab's own document, or
 *  the OTHER file shown in the split column. Threaded through handles,
 *  selection and popovers so a page number can never be applied to the wrong
 *  document — both files have a page 3. */
export type DocId = 'main' | 'split'

/** Mutable identity for an annotation across undo/redo and document reloads */
export interface AnnotHandle {
  pageNumber: number
  localId: string
  fileId: number | null
  /** absent = 'main' (the shape every handle had before the two-file split);
   *  `| undefined` because handles are built with a possibly-absent doc under
   *  exactOptionalPropertyTypes */
  doc?: DocId | undefined
}

export type UndoEntry =
  | { kind: 'create'; handle: AnnotHandle; snapshot: PageAnnotation }
  | { kind: 'delete'; handle: AnnotHandle; snapshot: PageAnnotation }
  | { kind: 'change'; handle: AnnotHandle; before: AnnotPatch; after: AnnotPatch }
  /** One user action that moved several annotations at once ("clear all"), so
   *  Ctrl+Z takes them all back together rather than one per keypress. The
   *  entries hold the SAME handle objects the writes used: engineCreate stamps a
   *  new object number onto the handle it is given, and reusing them is what
   *  keeps a second undo/redo cycle pointing at the right objects. */
  | { kind: 'batch'; entries: UndoEntry[] }

interface NavPosition {
  page: number
  offset: number
}

interface NoteDraft {
  /** One per draft: keys the popover, so a second note started while the
   *  first is open gets its own instance and the first can save on its way
   *  out (issue #34) instead of the same textarea moving to the new spot. */
  id: number
  x: number
  y: number
  /** absent = 'main' — the document the note lands in */
  doc?: DocId | undefined
  /** Markup rect (viewport coords) to open clear of, so it stays readable */
  avoid?: { top: number; bottom: number; left: number } | null
  pageNumber: number
  anchor: PageRect
}

interface Props {
  payload: FilePayload
  initialPosition: ReadingPosition | null
  /** False when this viewer sits in a background tab: window-level listeners
   *  are disabled and the reading position is flushed */
  active: boolean
  settings: Settings
  look: ThemeLook
  onSettingsChange(patch: Partial<Settings>): void
  /** Presentation-mode state of the ACTIVE viewer — the app shell tucks the
   *  tab bar so the slideshow overlay owns the whole window */
  onPresentationChange(presenting: boolean): void
  /** The top chrome is being reached for — the toolbar is pinned, or it is
   *  tucked and the pointer is peeking it back. The app shell brings the TAB
   *  STRIP back with it in fullscreen: the strip sits directly above the
   *  toolbar, so sliding them down as one block is one gesture and one mental
   *  model («the chrome comes back when I reach for it») rather than two
   *  affordances a hair apart. */
  onChromeVisible(visible: boolean): void
  /** Unsaved-changes state (save model) — App needs it for close prompts */
  onDirtyChange(dirty: boolean): void
  /** The path's draft was already on screen in this window when this viewer
   *  opened — a duplicated tab (issue #53). Its marks load as always, but
   *  without the «recovered from the previous session» word: nothing was. */
  draftOnScreen?: boolean
  /** «Save a copy» wrote the current document (edits included) to `path` —
   *  App switches this tab over to the copy so work continues there */
  onSavedAs(path: string): void
  /** Save/Ctrl+S found the file changed outside the app since editing began.
   *  App runs the same save-copy/discard/cancel menu as re-opening a stale
   *  path and, unless cancelled, reloads this tab with the fresh bytes —
   *  the caller only needs the verdict to decide whether it still owns a
   *  save to perform (it never does; 'cancel' means "stay dirty, do nothing"
   *  and the other two verdicts leave nothing left to save in place). */
  onExternalSaveConflict(path: string, name: string): Promise<'save' | 'discard' | 'cancel'>
  /** CLOSE this document — the tab goes away. Reached from the error screen,
   *  where the tab holds a file that would not open and is worth nothing. */
  onClose(): void
  /** GO TO THE LIBRARY, closing nothing. These two were the same function
   *  until 2026-08-09, which is what made «back to the library» close a
   *  document instead of going anywhere. */
  onLeaveDocument(): void
  /** Browser/extension only: open another file (the shell handles the picker).
   *  When supplied, the toolbar shows a left-most file button that surfaces the
   *  current file's path and this action. Desktop leaves it undefined — the tab
   *  bar already carries the file identity. */
  onOpenFile?(): void
  /** Open a document by path, as a tab of the host's (App's openPath). For a
   *  conversation picked from the assistant's cross-document history (issue
   *  #46). Undefined where there is no tab strip to open it in — the
   *  document then opens in a new window or tab. */
  onOpenPath?(path: string): Promise<void> | void
  /** This document is about to open another as a tab of its own (a PDF
   *  attachment), so the host can put that tab in this tab's group */
  onOpeningFromHere?(): void
  /** A DIFFERENT file for the second split column (App-owned; «Åpne i delt
   *  visning»). null/undefined = the split shows this document, as always.
   *  All five are optional so single-document hosts (the extension) need not
   *  wire what they cannot reach. */
  splitDoc?: { payload: FilePayload; initialPosition: ReadingPosition | null } | null
  /** Unsaved-changes state of the split column's document */
  onSplitDirtyChange?(dirty: boolean): void
  /** Close the split document (App runs its unsaved guard, then clears
   *  splitDoc — the viewer closes the column when the prop goes null).
   *  Resolves to whether it actually closed, when the host can tell. */
  onRequestCloseSplitDoc?(): Promise<boolean> | void
  /** Pane A was closed while pane B shows another file: the column goes, both
   *  documents stay — the other one comes forward in a tab of its own */
  onRequestSplitDocToTab?(): void
  /** Filled by the viewer in front: closes the column the reader is in and
   *  answers true, or false when the view is not split (Ctrl+W asks it before
   *  it closes the tab) */
  closeColumnRef?: React.RefObject<(() => boolean) | null>
  /** Go to this place: the column that showed this document closed, and its
   *  tab takes over where the column stood. A new object is a new ask. */
  goTo?: { page: number; offset: number } | null
  /** A file was dropped on the second column, or a tab on either column — show
   *  that document in the split. Resolves to whether it actually opened, when
   *  the host can tell (a cancelled unsaved-changes guard says false). */
  onRequestOpenInSplit?(path: string): Promise<boolean> | void
  /** Bumped by App when «Åpne i delt visning» names THIS tab's own document
   *  (its tab's menu, or its name in the view menu): the same-file split, which
   *  only this viewer can open */
  sameSplitNonce?: number
  /** Desktop: the open documents, listed under «Åpne i delt visning» in
   *  the view menu */
  splitCandidates?: { name: string; path: string }[] | undefined
  /** «Annen fil …» in that menu — App shows the picker and opens the pick in the split */
  onRequestOpenOtherInSplit?: (() => void) | undefined
}

/** Load a PDF blob in an offscreen frame and ask it to print.
 *
 *  Returns false — having cleaned up after itself — whenever the frame cannot
 *  be driven: a cross-origin viewer document (Chromium's built-in PDF viewer
 *  is an extension origin), a frame that never fires load, or a print() that
 *  throws. The caller then opens a tab, which is the behaviour this replaced
 *  and is still the honest fallback rather than a silent no-op.
 *
 *  The frame is left in the DOM for a while on success: removing it while the
 *  print dialog is still open cancels the job in Chromium. */
async function printViaHiddenFrame(url: string): Promise<boolean> {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;left:-9999px;top:0'
  frame.src = url
  document.body.appendChild(frame)
  const drop = (): void => frame.remove()
  const loaded = await new Promise<boolean>((resolve) => {
    const timer = window.setTimeout(() => resolve(false), 4000)
    frame.onload = () => {
      window.clearTimeout(timer)
      resolve(true)
    }
    frame.onerror = () => {
      window.clearTimeout(timer)
      resolve(false)
    }
  })
  if (!loaded) {
    drop()
    return false
  }
  try {
    const win = frame.contentWindow
    if (!win) {
      drop()
      return false
    }
    win.focus()
    win.print()
    window.setTimeout(drop, 60_000)
    return true
  } catch {
    // SecurityError: the viewer document is not ours to drive.
    drop()
    return false
  }
}

/** How long a tucked toolbar stays up after a shortcut armed a mode — long
 *  enough to see which tool lit up, short enough that it never feels like the
 *  toolbar came back. The HUD's own idle fade is 2.6 s; this sits with it. */
const KEY_PEEK_MS = 2500
/** A zoom under way: the pages scaled by CSS around a point until it settles */
interface Gesture {
  factor: number
  originX: number
  originY: number
  fx: number
  fy: number
  /** The column scrolls sideways, so the point zoomed around may too */
  sideways?: boolean
  timer: number
}

/** One notch of a mouse wheel with Ctrl held (issue #237: a notch used to jump
 *  22 % in one frame). Five notches double the size. */
const WHEEL_ZOOM_STEP = 1.15
/** How fast the page glides there: ms for the distance left to fall to a third */
const WHEEL_ZOOM_GLIDE = 50

/** A peeked toolbar tucks once the pointer has left it and then RESTED this
 *  long (issue #224; Emil, 2026-12-22): a slip past its lower edge is not a
 *  decision to put it away, and while the pointer is still on the move the
 *  reader may be on the way back. Edge's PDF viewer has the same rule with
 *  2 s; ours lies over the text, so it is shorter. */
const TOOLBAR_LEAVE_MS = 500
/** The top of the page that brings a tucked toolbar out: Edge's 20 px */
const TOOLBAR_REVEAL_PX = 20
/** In the tab strip the pointer must rest this long before it brings the
 *  toolbar out: people go there for the tabs, or to move or close the window */
const TOOLBAR_STRIP_REST_MS = 300
/** A hand resting on the mouse still moves it a pixel or two */
const POINTER_REST_PX = 3
/** How long the toolbar takes to slide away — the `.toolbar-wrap` transition
 *  in app.css. While it does, the strip it is leaving still brings it back. */
const TOOLBAR_SLIDE_MS = 220

/** The shortcuts that put the reader in a MODE rather than doing something at
 *  once (issue #61; the rule is Emil's, 2026-10-25): a tool armed and waiting
 *  for a stroke, the hand, the page field waiting for digits. With the
 *  toolbar tucked, one of these used to land in silence — Ctrl+G focused a
 *  field nobody could see, a tool key lit a button nobody could see. What
 *  acts on the keypress itself (zoom, rotate, spread, split, hiding the
 *  annotations) is its own feedback and stays out, and so does what opens a
 *  surface of its own (the search bar, the panels, presentation). The tool
 *  keys are matched by prefix below; nav.gotoPage is not here because the
 *  toolbar's own listener swallows it before this handler — it reports
 *  through onPageFieldShortcut instead. */
const ARMS_A_MODE: ReadonlySet<CommandId> = new Set<CommandId>(['nav.hand'])

/** The commands this component runs whatever state the document is in; the rest
 *  of its commands say for themselves when they can (viewerCan) */
const VIEWER_COMMANDS: ReadonlySet<CommandId> = new Set<CommandId>([
  'file.saveAs',
  'file.print',
  'nav.prevPage',
  'nav.nextPage',
  'nav.hand',
  'doc.bookmark',
  'search.open',
  'zoom.in',
  'zoom.out',
  'zoom.actual',
  'zoom.fitToggle',
  'zoom.fitWidth',
  'zoom.fitPage',
  'view.fullscreen',
  'view.present',
  'view.pageOverview',
  'view.rotateRight',
  'view.rotateLeft',
  'view.paged',
  'view.split',
  'view.marginNotes',
  'view.togglePin',
  'panel.toc',
  'panel.ai',
  'annot.toggleHidden'
])

export default function PdfViewer({
  payload,
  initialPosition,
  active,
  settings,
  look,
  onSettingsChange,
  onPresentationChange,
  onChromeVisible,
  onDirtyChange,
  draftOnScreen = false,
  onSavedAs,
  onExternalSaveConflict,
  onClose,
  onLeaveDocument,
  onOpenFile,
  onOpenPath,
  onOpeningFromHere,
  splitDoc,
  onSplitDirtyChange,
  onRequestCloseSplitDoc,
  onRequestSplitDocToTab,
  closeColumnRef,
  goTo,
  onRequestOpenInSplit,
  sameSplitNonce,
  splitCandidates,
  onRequestOpenOtherInSplit
}: Props): React.JSX.Element {
  useLang()
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  /** The pdf.js document showing NOW, for actions that finish after a reload
   *  may have swapped it (reading an attachment's bytes, say) */
  const pdfNowRef = useRef(pdf)
  pdfNowRef.current = pdf
  /** Files the document carries — read once per open, never on a reload: a
   *  write does not change them, and the walk is the cost a reload must not
   *  pay (issue #19) */
  const [attachments, setAttachments] = useState<DocAttachment[]>([])
  /** Bumped to make the sidebar show them (see Sidebar.attachmentsFocus) */
  const [attachmentsFocus, setAttachmentsFocus] = useState(0)
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('outline')
  /** The bubble a paperclip on a page opens */
  const [attachPop, setAttachPop] = useState<AttachmentPopState | null>(null)
  // The document's own DOI, read once per loaded document from its metadata
  // and first pages (doi-detect.ts). Feeds the save menu's reference reserve
  // for a file no Zotero record covers; null = no DOI UI at all. Detection is
  // local (pdf.js text), the lookup it enables is a click in the menu.
  const [doi, setDoi] = useState<string | null>(null)
  useEffect(() => {
    setDoi(null)
    if (!pdf) return undefined
    let stale = false
    void detectDoi(pdf).then((d) => {
      if (!stale) setDoi(d)
    })
    return () => {
      stale = true
    }
  }, [pdf])
  const [sizes, setSizes] = useState<PageSize[]>([])
  const sizesRef = useRef(sizes)
  sizesRef.current = sizes
  // The paged view opens every document at a whole page — what the view is
  // for — rather than at the zoom it was last read at in the other view
  const [scale, setScale] = useState(settings.pagedView ? 0 : (initialPosition?.zoom ?? 0))
  /** User view rotation (clockwise) and two-page spread — display settings,
   *  persisted with the reading position, never written into the file */
  const [rotation, setRotation] = useState<ViewRotation>(initialPosition?.rotation ?? 0)
  const rotationRef = useRef(rotation)
  rotationRef.current = rotation
  /** The reader's two-page CHOICE — what the toolbar toggles and what the
   *  reading position persists. Whether pages actually pair up is `spread`
   *  below: suspended while the view is split (Emil, 2026-09-03 — a pair in a
   *  half-width column is two thumbnails), back the moment the column stands
   *  alone again. Opening a split never unlearns the choice. */
  const [spreadPref, setSpreadPref] = useState(initialPosition?.spread ?? false)
  const spreadPrefRef = useRef(spreadPref)
  spreadPrefRef.current = spreadPref
  /** Spread sub-option: page 1 alone, pairs 2-3, 4-5 … so facing pages align
   *  as printed. Persisted with the position like spread itself. */
  const [coverPage, setCoverPage] = useState(initialPosition?.coverPage ?? false)
  const coverPageRef = useRef(coverPage)
  coverPageRef.current = coverPage
  const [containerWidth, setContainerWidth] = useState(0)
  /** The scroller's height — read only by the paged view, whose slots are a
   *  viewport tall (the continuous layout never depends on it) */
  const [containerHeight, setContainerHeight] = useState(0)
  const [range, setRange] = useState<[number, number]>([1, 1])
  const [currentPage, setCurrentPage] = useState(initialPosition?.page ?? 1)
  // The keyboard handler is assigned per render but reads through refs, so the
  // bookmark shortcut needs the live page rather than a captured one.
  const currentPageRef = useRef(currentPage)
  currentPageRef.current = currentPage
  /** Read by stable callbacks (annotation author) without re-creating them */
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const [error, setError] = useState<string | null>(null)
  /** Edge-style toolbar auto-hide. Pinned (default) = always visible; unpinned
   *  = tucks away and reveals on top-edge hover. Persisted across sessions. */
  const [toolbarPinned, setToolbarPinned] = useState(loadToolbarPinned)
  const [toolbarPeek, setToolbarPeek] = useState(false)
  /** Margin view: notes + annotation comments as always-visible cards in a
   *  column beside each page (both panes). The gutter it needs is reserved
   *  in every layout/fit computation below via `marginGutter`. */
  const [marginView, setMarginView] = useState(loadMarginView)
  const patchMarginView = useCallback((patch: Partial<MarginViewState>) => {
    setMarginView((v) => {
      const next = { ...v, ...patch }
      saveMarginView(next)
      return next
    })
  }, [])
  const toggleMarginNotes = useCallback(() => {
    setMarginView((v) => {
      const next = { ...v, on: !v.on }
      saveMarginView(next)
      return next
    })
  }, [])
  const marginNotes = marginView.on
  /** What PdfPage needs, or null when the view is off — memoised so the
   *  object identity is stable for the memoised pages */
  const marginViewConfig = useMemo<MarginViewConfig | null>(
    () => (marginView.on ? { side: marginView.side } : null),
    [marginView]
  )
  const setMarginSide = useCallback(
    (side: 'left' | 'right') => patchMarginView({ side }),
    [patchMarginView]
  )
  const marginViewRef = useRef(marginView)
  marginViewRef.current = marginView
  /** Right-click on the margin strip: a small menu at the cursor OFFERING to
   *  hide the view — a choice, never an immediate close (Emil, 2026-09-02).
   *  Esc/outside-click dismissal via useDismissable, per the standing rule. */
  const [marginMenu, setMarginMenu] = useState<{ x: number; y: number } | null>(null)
  const marginMenuRef = useRef<HTMLDivElement>(null)
  const onMarginMenu = useCallback((x: number, y: number) => setMarginMenu({ x, y }), [])
  const closeMarginMenu = useCallback(() => setMarginMenu(null), [])
  useDismissable(marginMenuRef, marginMenu !== null, closeMarginMenu)
  /** Acrobat-style one-page-at-a-time slideshow (own fullscreen overlay) */
  const [presentation, setPresentation] = useState(false)
  const presentationRef = useRef(presentation)
  presentationRef.current = presentation
  /** Every page at once, over the whole viewer (PageOverview.tsx) */
  const [overview, setOverview] = useState(false)
  /** Transient edge-hover reveal of the side panels (quick look; retracts when
   *  the pointer moves back over the pages) */
  const [tocPeek, setTocPeek] = useState(false)
  const [aiPeek, setAiPeek] = useState(false)
  const tocPeekRef = useRef(tocPeek)
  tocPeekRef.current = tocPeek
  const aiPeekRef = useRef(aiPeek)
  aiPeekRef.current = aiPeek
  /** When a panel peek was last opened. A peek slides in from off-screen over
   *  the animation, so for a beat the cursor still sits over the pages in the
   *  region the panel is about to cover — retracting on that stray move makes
   *  the panel flicker in and straight back out. Hold the retract off briefly. */
  const peekOpenedAtRef = useRef(0)
  /** Which window edge the pointer is near. Only SHOWS the rail handle — the
   *  edge strip itself is never interactive, so the pages scrollbar (which
   *  lives exactly at the right edge) stays fully clickable/draggable. */
  const [edgeHint, setEdgeHint] = useState<'left' | 'right' | null>(null)
  /** Hover-intent timer: peek opens only after the pointer RESTS on the handle
   *  briefly, so passing by (or aiming for the scrollbar) never yanks the
   *  panel out. */
  const peekTimerRef = useRef<number | null>(null)
  /** Which fit the zoom is locked to: a fit mode re-fits when the available
   *  width changes (panel open/close, window resize) so the page never gets
   *  shoved off-centre; 'custom' preserves the exact scale */
  const [fitMode, setFitMode] = useState<'width' | 'page' | 'custom'>(
    initialPosition?.zoom && !settings.pagedView ? 'custom' : 'page'
  )
  const fitModeRef = useRef(fitMode)
  fitModeRef.current = fitMode
  const [fullscreen, setFullscreen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  /** «Sammendrag» chosen in the selection menu: the selected reference's text
   *  and where it sits on screen (AbstractBubble) */
  const [abstractAsk, setAbstractAsk] = useState<{
    text: string
    avoid: { top: number; bottom: number; left: number }
  } | null>(null)
  const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null)
  /** All annotations per page: 'file' records (painted by pdf.js) + 'session'
   *  records created now (painted by our overlay) */
  const [annots, setAnnots] = useState<ReadonlyMap<number, PageAnnotation[]>>(new Map())
  const [annotPopover, setAnnotPopover] = useState<{
    x: number
    y: number
    /** Markup rect (viewport coords) to open clear of, so it stays readable */
    avoid?: { top: number; bottom: number; left: number } | null
    pageNumber: number
    localId: string
    /** absent = 'main' — which document the annotation lives in */
    doc?: DocId | undefined
    /** Land keyboard focus in the comment field on open (comment action) */
    focusText?: boolean
  } | null>(null)
  const annotPopoverRef = useRef(annotPopover)
  annotPopoverRef.current = annotPopover
  /** Drag-resized size of a specific annotation's comment bubble, keyed by its
   *  local id. Per document session and deliberately NOT persisted: a brand-new
   *  note or text bubble must always open at the default shape (so the default
   *  is never lost), while re-opening THIS comment brings back the size it was
   *  last read at. */
  const [bubbleSizes, setBubbleSizes] = useState<ReadonlyMap<string, BoxSize>>(new Map())
  const setBubbleSize = useCallback((localId: string, size: BoxSize | null) => {
    setBubbleSizes((prev) => {
      const next = new Map(prev)
      if (size) next.set(localId, size)
      else next.delete(localId)
      return next
    })
  }, [])
  /** Selected annotation (accent frame). Outlives the popover — scrolling
   *  closes the popover but keeps the frame, per ux-planer.md §1. */
  const [selected, setSelected] = useState<{
    pageNumber: number
    localId: string
    /** absent = 'main' — only split-column marks carry 'split' */
    doc?: DocId | undefined
  } | null>(null)
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  /** Side panels pinned open (persistent toggle from the toolbar or the edge
   *  rail); a panel is visible when pinned OR peeked */
  const [tocPinned, setTocPinned] = useState(false)
  const tocPinnedRef = useRef(tocPinned)
  tocPinnedRef.current = tocPinned
  /** Split view: a second pages column beside the first — same document, same
   *  tools, own page and own zoom. See PagesPane.tsx for why it is not a second
   *  PdfViewer (one pdf.js document, one annotation map, one save model). */
  const [splitOpen, setSplitOpen] = useState(false)
  const splitOpenRef = useRef(splitOpen)
  splitOpenRef.current = splitOpen
  const holdPlaceAcrossSplitRef = useRef<() => void>(() => {})
  /** The first column's zoom from before a split took half its width. Both
   *  open paths re-fit the column to fit-width for its new size; closing the
   *  split hands this back (Emil, 2026-09-03: the zoom the two-page view had
   *  must come back with it — not a pair pressed edge to edge at fit-width).
   *  Filled and consumed through the two refs so the open/close paths above
   *  can call what is defined next to computeCurrent below. */
  const zoomBeforeSplitRef = useRef<{ fit: 'width' | 'page' | 'custom'; scale: number } | null>(
    null
  )
  const noteZoomBeforeSplitRef = useRef<() => void>(() => {})
  const restoreZoomAfterSplitRef = useRef<() => void>(() => {})
  /** Effective two-page layout: the choice, suspended while split (see spreadPref) */
  const spread = spreadPref && !splitOpen
  const spreadRef = useRef(spread)
  spreadRef.current = spread
  /** «Bytt plass»: which side each column sits on — a pure VISUAL order flip
   *  (CSS order), never a move of documents or view state. One mechanism for
   *  both split modes; pane A keeps owning the persisted reading position
   *  wherever it sits. Resets when the split closes. */
  const [paneOrder, setPaneOrder] = useState<'ab' | 'ba'>('ab')
  const paneOrderRef = useRef(paneOrder)
  paneOrderRef.current = paneOrder
  useEffect(() => {
    if (!splitOpen) setPaneOrder('ab')
  }, [splitOpen])
  const swapPanes = useCallback(() => {
    if (!splitOpenRef.current) return
    setPaneOrder((o) => (o === 'ab' ? 'ba' : 'ab'))
  }, [])
  /** Each column's scroll API (see pane-handle.ts). Declared here so every
   *  go-to action below can address a column without knowing which one it is;
   *  filled in further down once both columns exist. */
  const paneBHandleRef = useRef<PaneHandle | null>(null)
  const handleForRef = useRef<(pane: PaneId) => PaneHandle | null>(() => null)
  const followLinkFromRef = useRef<(from: PaneId, dest: unknown, toOther: boolean) => void>(
    () => {}
  )
  const toggleSplitRef = useRef<() => void>(() => {})
  const whenPaneReadyRef = useRef<(pane: PaneId, fn: () => void) => void>(() => {})
  const schedulePositionSaveRef = useRef<() => void>(() => {})
  /** The pane the user last touched. Two jobs: the toolbar's page/zoom controls
   *  edit THIS pane (and the switcher in the toolbar's centre names it), and any
   *  annotation action started without an element to inspect — a stroke
   *  completing, a text box opening — lands here. Every such action is preceded
   *  by a pointerdown in a pane, so "last pointer" is exactly "the pane being
   *  worked in"; the switcher is the same state, reachable without one. */
  const [activePane, setActivePane] = useState<PaneId>('a')
  const activePaneRef = useRef(activePane)
  activePaneRef.current = activePane
  /**
   * Which column to pulse, briefly. The persistent "this is the active column"
   * signal lives in the TOOLBAR (the column switcher) — chrome, where it can't
   * intrude on the page. On the page itself a permanent frame around
   * whichever half you are reading is exactly the kind of thing that wears you
   * down over an hour, so the page only ever gets a ~700 ms pulse: when focus
   * moves between the columns, and when a followed link lands in the other one.
   */
  const [paneFlash, setPaneFlash] = useState<PaneId | null>(null)
  const flashTimerRef = useRef<number | null>(null)
  const flashPane = useCallback((pane: PaneId) => {
    if (!splitOpenRef.current) return
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current)
    // Clear first so a repeat pulse on the same column restarts the animation
    setPaneFlash(null)
    window.requestAnimationFrame(() => setPaneFlash(pane))
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null
      setPaneFlash(null)
    }, 700)
  }, [])
  const flashPaneRef = useRef(flashPane)
  flashPaneRef.current = flashPane
  useEffect(
    () => () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current)
    },
    []
  )
  /** Move the toolbar to a column from the toolbar itself (the switcher), with
   *  the same pulse a pointer-down in the column gives — clicking a number in
   *  chrome has to be answered on the page, or nothing tells you which half you
   *  just took control of. Compared at the top level, never inside a setState
   *  updater: React may run an updater twice, and flashPane sets state itself. */
  const activatePane = useCallback((pane: PaneId) => {
    if (activePaneRef.current === pane) return
    setActivePane(pane)
    flashPaneRef.current(pane)
  }, [])

  /** The active pane, EXCEPT when it shows a different document: search hits,
   *  outline entries, note cards and citation chips all belong to the MAIN
   *  document, and landing one in a column showing another file is the silent
   *  wrong-document class of bug — so those navigations dispatch through this,
   *  never through activePaneRef directly. Pane-generic actions (zoom, rotate,
   *  page turn) keep using activePaneRef: they mean "this column" either way. */
  const mainDocPane = useCallback((): PaneId => {
    const pane = activePaneRef.current
    return pane === 'b' && sessionBRef.current ? 'a' : pane
  }, [])

  /** The DOCUMENT a pane shows: 'split' only for a pane-B column holding
   *  another file. The inverse companion of mainDocPane — write paths use it
   *  to stamp handles with the document a gesture actually touched. */
  const docOf = useCallback(
    (pane: PaneId): DocId => (pane === 'b' && sessionBRef.current ? 'split' : 'main'),
    []
  )

  /** Pane B's page + zoom. Held HERE, not inside PagesPane, because the
   *  toolbar's second centre cluster drives them — exactly the same controls
   *  pane A gets, which is the whole point of the symmetry. */
  const [paneBScale, setPaneBScale] = useState(0)
  const [paneBFit, setPaneBFit] = useState<'width' | 'page' | 'custom'>('width')
  const [paneBPage, setPaneBPage] = useState(1)
  /** …and its own orientation. Rotation per column has a concrete research use:
   *  holding a landscape-printed table upright in one column while reading the
   *  prose that discusses it in the other. Spread is per column for the same
   *  reason — if the option exists at all it has to mean "this column". */
  const [paneBRotation, setPaneBRotation] = useState<ViewRotation>(0)
  const [paneBSpreadPref, setPaneBSpreadPref] = useState(false)
  const [paneBCover, setPaneBCover] = useState(false)
  const paneBRotationRef = useRef(paneBRotation)
  paneBRotationRef.current = paneBRotation
  // Kept for the same reason as spreadPref: it is what the other file's
  // reading position and the same-file memory carry, and what a column
  // promoted to the left inherits. The column itself exists only while split,
  // so its pages never actually pair up.
  const paneBSpread = paneBSpreadPref && !splitOpen
  const paneBSpreadPrefRef = useRef(paneBSpreadPref)
  paneBSpreadPrefRef.current = paneBSpreadPref
  const paneBCoverRef = useRef(paneBCover)
  paneBCoverRef.current = paneBCover
  const paneBFitRef = useRef(paneBFit)
  paneBFitRef.current = paneBFit
  const paneBScaleRef = useRef(paneBScale)
  paneBScaleRef.current = paneBScale
  const paneBZoom = useCallback((next: number, mode: 'width' | 'page' | 'custom') => {
    setPaneBScale(next)
    setPaneBFit(mode)
  }, [])
  /** Pane B's page field. Goes through the same PaneHandle every other go-to
   *  action uses — there is exactly one way to scroll a column. */
  const goToPaneBPage = useCallback((page: number) => {
    goToPaneBPageRef.current(page)
  }, [])
  const goToPaneBPageRef = useRef<(page: number) => void>(() => {})
  /** Which fit the second column's toggle offers next. Derived from the mode
   *  rather than by comparing scales (as pane A does): PdfViewer does not know
   *  the pane's width, and a mode-derived target is the more predictable of the
   *  two anyway. */
  const paneBFitTarget: 'width' | 'page' = paneBFit === 'width' ? 'page' : 'width'

  /** What the second column was showing when it was last closed, so S brings it
   *  back rather than a fresh copy of the left column. The case this exists for:
   *  a figure parked on the right that you glance at, close, and want again —
   *  reopening on "the page you are reading" would throw it away every time.
   *  Session-scoped and per document (this component is one tab's viewer), and
   *  deliberately not persisted: reopening a file tomorrow should start on the
   *  reading position, not resurrect half a split you have forgotten about. */
  const paneBMemoryRef = useRef<{
    page: number
    /** fraction into the page, so it survives a different zoom on reopen */
    offset: number
    scale: number
    fit: 'width' | 'page' | 'custom'
    rotation: ViewRotation
    spread: boolean
    cover: boolean
    /** the divider's share too — a figure you gave 60 % of the width to comes
     *  back at 60 %, not squeezed back to half */
    share: number
  } | null>(null)

  // ---------- The split column's OTHER document («Åpne i delt visning») ----------
  // App owns WHICH file sits in pane B (splitDoc); this viewer owns HOW it
  // renders. Same-file mode: `foreign` is null, the session hook returns null,
  // and every pane-B binding below falls back to the primary document exactly
  // as it always has — the two modes share 100 % of the pane mechanics.
  const foreign = splitDoc && splitDoc.payload.path !== payload.path ? splitDoc : null
  const onSplitDocFailedRef = useRef<(message: string) => void>(() => {})
  const onSplitDocFailed = useCallback((m: string) => onSplitDocFailedRef.current(m), [])
  const sessionB = useSplitDocSession(foreign?.payload ?? null, onSplitDocFailed)
  const sessionBRef = useRef(sessionB)
  sessionBRef.current = sessionB
  const foreignRef = useRef(foreign)
  foreignRef.current = foreign

  /** An XFA form (xfa.ts) is read-only: the pages on screen are pdf.js's HTML
   *  layout of the form, not PDF pages, so a mark could only ever land on the
   *  file's blank placeholder page. Every path that would arm a tool or create
   *  a mark asks here first — per pane, because the split column may hold a
   *  form beside an ordinary paper (or the other way round). */
  const xfaDoc = isXfaDocument(pdf)
  const xfaDocRef = useRef(xfaDoc)
  xfaDocRef.current = xfaDoc
  const xfaOf = useCallback(
    (pane: PaneId): boolean =>
      pane === 'b' && sessionBRef.current
        ? isXfaDocument(sessionBRef.current.pdf)
        : xfaDocRef.current,
    []
  )
  const onRequestCloseSplitDocRef = useRef(onRequestCloseSplitDoc)
  onRequestCloseSplitDocRef.current = onRequestCloseSplitDoc
  const onRequestSplitDocToTabRef = useRef(onRequestSplitDocToTab)
  onRequestSplitDocToTabRef.current = onRequestSplitDocToTab
  const onRequestOpenInSplitRef = useRef(onRequestOpenInSplit)
  onRequestOpenInSplitRef.current = onRequestOpenInSplit
  /** What the split held when it last closed (session-scoped): the plain
   *  same-file split, or another document by path with the side it sat on and
   *  the divider's share. 's' reopens exactly this (Emil, 2026-09-03: the key
   *  should give back the last split, not fall back to the same-file one). */
  const lastSplitRef = useRef<
    { kind: 'same' } | { kind: 'foreign'; path: string; side: PaneSide; share: number }
  >({ kind: 'same' })
  /** Where the NEXT document arriving in the column should sit — the half a
   *  drop landed on, or the remembered side on an 's' reopen. Consumed by the
   *  splitDoc effect below. */
  const pendingSideRef = useRef<{ side: PaneSide; share?: number | undefined } | null>(null)
  /** Ask the host for a document in the column, placed on `side`. A request
   *  that never lands (a cancelled unsaved-changes guard, an unreadable file)
   *  must not leave the placement armed for the next one. */
  const requestSplitDoc = useCallback((path: string, side: PaneSide, share?: number) => {
    pendingSideRef.current = { side, share }
    const opening = onRequestOpenInSplitRef.current?.(path)
    if (opening)
      void opening.then((opened) => {
        if (!opened) pendingSideRef.current = null
      })
  }, [])
  /** A same-file split asked for while another document holds the column: the
   *  column is converted in place once App has closed that document. */
  const pendingSameFileRef = useRef(false)
  /** Which visual side a column sits on right now */
  const sideOf = useCallback(
    (pane: PaneId): PaneSide =>
      (pane === 'b') === (paneOrderRef.current === 'ab') ? 'right' : 'left',
    []
  )

  // Mirror the split document's dirty flag up to App (same shape as the
  // primary's onDirtyChange effect, same reason: never from a state updater)
  const sessionBDirty = sessionB?.dirty ?? false
  useEffect(() => {
    onSplitDirtyChange?.(sessionBDirty)
  }, [sessionBDirty, onSplitDirtyChange])

  const rememberPaneB = useCallback(() => {
    // Same-file memory only: a foreign document's place is persisted per path
    // (bridge.setPosition), and resurrecting the OTHER FILE from S would make
    // the plain split button mean two different things.
    if (foreignRef.current) return
    const pos = handleForRef.current('b')?.position()
    if (!pos) return
    paneBMemoryRef.current = {
      page: pos.page,
      offset: pos.offset,
      scale: paneBScaleRef.current,
      fit: paneBFitRef.current,
      rotation: paneBRotationRef.current,
      spread: paneBSpreadPrefRef.current,
      cover: paneBCoverRef.current,
      share: panelWRef.current.pane
    }
  }, [])

  /** Opening the split restores the second column where you left it, or — the
   *  first time — starts it on the page you are reading at a fresh fit (scale 0
   *  makes PagesPane pick fit-width for its width). Closing it remembers that
   *  column and hands focus back to the remaining one, so the toolbar's centre
   *  never points at a pane that is gone. */
  // Everything here runs at the TOP LEVEL, never inside a setState updater:
  // React may call an updater more than once and does not support nested state
  // updates from inside one. Doing that dropped the symmetric-width update, so
  // the split opened lopsided (398/1199 instead of 799/799).
  /** The plain same-file split: the second column opens where it was left, or
   *  — the first time — on the page you are reading at a fresh fit. Also
   *  CONVERTS a column that held another document (requestSameFileSplit): the
   *  column is already open then and only re-seeds. */
  const openSameFileSplit = useCallback(() => {
    const memory = paneBMemoryRef.current
    const page = memory?.page ?? currentPage
    // Reopening: back to the share the divider had. First time: an even split of
    // the space the one column had, both columns on the page you are reading,
    // both at a fresh fit for their new width. Nothing distinguishes them.
    const share = memory?.share ?? 0.5
    setPanelW((p) => (p.pane === share ? p : { ...p, pane: share }))
    window.setTimeout(persistPanelWidths, 0)
    setPaneBPage(page)
    // Restore the exact scale even for a fit mode: PagesPane only auto-fits a
    // column whose scale is still 0, and re-fits any fit mode for its actual
    // width anyway — so this lands right whether or not the width changed.
    setPaneBScale(memory && memory.scale > 0 ? memory.scale : 0)
    setPaneBFit(memory?.fit ?? 'width')
    // Mirror the orientation you were already reading in, so the two columns
    // are indistinguishable at the moment a FRESH split opens
    setPaneBRotation(memory?.rotation ?? rotationRef.current)
    setPaneBSpreadPref(memory?.spread ?? spreadPrefRef.current)
    setPaneBCover(memory?.cover ?? coverPageRef.current)
    // Only when the split actually OPENS: a column converted from another
    // document is already split, and the zoom noted when that one opened is
    // the one to come back to
    if (!splitOpenRef.current) noteZoomBeforeSplitRef.current()
    // A split column fits its width — or, paging, its whole page
    setFitMode(pagedRef.current ? 'page' : 'width')
    lastSplitRef.current = { kind: 'same' }
    if (!splitOpenRef.current) {
      holdPlaceAcrossSplitRef.current()
      setSplitOpen(true)
    }
    // Land the column once it can be scrolled — on the remembered spot within
    // the page, not just its top, so a figure comes back framed as you left it
    whenPaneReadyRef.current('b', () =>
      handleForRef.current('b')?.scrollToPage(page, memory?.offset ?? 0)
    )
  }, [currentPage])
  const openSameFileSplitRef = useRef(openSameFileSplit)
  openSameFileSplitRef.current = openSameFileSplit

  /** This document in BOTH columns — asked for by putting the document that
   *  already fills a column into the other one: its tab dropped there, «Åpne i
   *  delt visning» on its own tab, or its name in the view menu. With another
   *  document in the column, App closes that one first (its unsaved guard) and
   *  the splitDoc effect converts the column when it sees it go. */
  const requestSameFileSplit = useCallback(() => {
    if (foreignRef.current) {
      pendingSameFileRef.current = true
      const closing = onRequestCloseSplitDocRef.current?.()
      // A cancelled guard keeps the other document — and must not leave the
      // conversion armed for whenever that document closes later
      if (closing)
        void closing.then((closed) => {
          if (!closed) pendingSameFileRef.current = false
        })
      return
    }
    if (!splitOpenRef.current) openSameFileSplit()
  }, [openSameFileSplit])
  // App routes «Åpne i delt visning» for this tab's own document here by
  // bumping the nonce — only this viewer can open its same-file split
  const sameSplitSeenRef = useRef(sameSplitNonce ?? 0)
  useEffect(() => {
    if (!sameSplitNonce || sameSplitNonce === sameSplitSeenRef.current) return
    sameSplitSeenRef.current = sameSplitNonce
    requestSameFileSplit()
  }, [sameSplitNonce, requestSameFileSplit])

  const toggleSplit = useCallback(() => {
    // With another file in the column, the split button/'s' means "close that
    // document" — App runs its unsaved guard and clears splitDoc; the effect
    // below closes the column when the prop goes null.
    if (foreignRef.current) {
      onRequestCloseSplitDocRef.current?.()
      return
    }
    if (splitOpenRef.current) {
      rememberPaneB()
      holdPlaceAcrossSplitRef.current()
      restoreZoomAfterSplitRef.current()
      setSplitOpen(false)
      setActivePane('a')
      return
    }
    // Reopen what the split held LAST: the other document, on the side and at
    // the share it had — or the same-file column where it was left
    const last = lastSplitRef.current
    if (last.kind === 'foreign' && onRequestOpenInSplitRef.current) {
      requestSplitDoc(last.path, last.side, last.share)
      return
    }
    openSameFileSplit()
  }, [rememberPaneB, openSameFileSplit, requestSplitDoc])
  toggleSplitRef.current = toggleSplit

  /** A document dropped on a column — a tab from the strip or a PDF from the
   *  OS — lands WHERE it was dropped (Emil, 2026-09-03: not always on the
   *  right): the column it hit, or with one column the half of it. Pane A is
   *  the architecturally permanent column, so a drop on ITS side puts the new
   *  document in the second column and trades the sides — this document stays,
   *  the one that held the second column leaves. The document already in a
   *  column dropped into the OTHER column gives the same-file split (this
   *  document's) or trades the sides (the other file's); dropped into its own
   *  column it does nothing. */
  const dropDocIntoSplit = useCallback(
    (path: string, pane: PaneId, half: PaneSide | null) => {
      if (path === payload.path) {
        if (!(splitOpenRef.current && pane === 'a')) requestSameFileSplit()
        return
      }
      const other = foreignRef.current
      if (other && path === other.payload.path) {
        if (pane === 'a') swapPanes()
        return
      }
      requestSplitDoc(path, splitOpenRef.current ? sideOf(pane) : (half ?? 'right'))
    },
    [payload.path, requestSameFileSplit, sideOf, swapPanes, requestSplitDoc]
  )
  /** A PDF from the OS — or a tab dragged over from another PDF Scholar
   *  window, which arrives as exactly that (main runs a native file drag for
   *  it). Desktop only: the split's other document is addressed by path (main
   *  resolves drafts behind it). A browser drop has no real path — false lets
   *  it bubble to App's open-a-tab handler. */
  const dropFileIntoSplit = useCallback(
    (file: File, pane: PaneId, half: PaneSide | null): boolean => {
      const realPath = bridge.getPathForFile(file)
      if (!realPath) return false
      // If the file is another window's dragged tab, that window is waiting to
      // hear it landed (main ignores the report for our own drags)
      bridge.fileDropLanded(realPath)
      dropDocIntoSplit(realPath, pane, half)
      return true
    },
    [dropDocIntoSplit]
  )
  const paneADrop = useDropTarget(
    onRequestOpenInSplit ? (path, half) => dropDocIntoSplit(path, 'a', half) : undefined,
    onRequestOpenInSplit ? (file, half) => dropFileIntoSplit(file, 'a', half) : undefined,
    // With one column its two halves are the two sides the new document can take
    { halves: !splitOpen }
  )

  /**
   * Close ONE named column and keep the other's content — "lukk det panelet man
   * vil". Closing the right one is trivial. Closing the LEFT one has to be a
   * trick: the first column is the architecturally permanent one (it owns the
   * persisted reading position), so instead of removing it we move the right
   * column's view INTO it — page, orientation, spread, and a hand-set zoom —
   * and then close the right one. What the reader sees is the half they wanted
   * to keep, now filling the window.
   */
  const savePaneBPositionRef = useRef<() => void>(() => {})
  const closePane = useCallback((pane: PaneId) => {
    // Another file in the second column: closing that column closes the file's
    // view (guarded by App); closing the first moves the file to its own tab,
    // where the column stood, and this document keeps its tab.
    if (foreignRef.current) {
      if (pane === 'b') onRequestCloseSplitDocRef.current?.()
      else {
        savePaneBPositionRef.current()
        onRequestSplitDocToTabRef.current?.()
      }
      return
    }
    if (pane === 'b') {
      // Same gesture as toggling the split off, so it remembers the same way
      rememberPaneB()
      holdPlaceAcrossSplitRef.current()
      restoreZoomAfterSplitRef.current()
      setSplitOpen(false)
      setActivePane('a')
      return
    }
    const bPage = handleForRef.current('b')?.position()?.page ?? paneBPage
    // The right column's view is about to BECOME the left one — remembering it
    // would reopen a duplicate of what you are already looking at. Its zoom
    // takes over too, so the first column's pre-split zoom is not wanted back.
    paneBMemoryRef.current = null
    zoomBeforeSplitRef.current = null
    setRotation(paneBRotationRef.current)
    setSpreadPref(paneBSpreadPrefRef.current)
    setCoverPage(paneBCoverRef.current)
    // A fit mode is better recomputed for the full width than copied; an exact
    // hand-set zoom is the reader's number and is carried over verbatim.
    const bFit = paneBFitRef.current
    fitModeRef.current = bFit
    setFitMode(bFit)
    if (bFit === 'custom' && paneBScaleRef.current > 0) setScale(paneBScaleRef.current)
    setSplitOpen(false)
    setActivePane('a')
    whenPaneReadyRef.current('a', () => {
      handleForRef.current('a')?.scrollToPage(bPage)
      schedulePositionSaveRef.current()
    })
  }, [paneBPage, rememberPaneB])
  // Ctrl+W takes the column the reader is in before it takes the tab
  // (2026-12-28), the way the column's own close button does.
  useEffect(() => {
    if (!active || !closeColumnRef) return
    closeColumnRef.current = () => {
      if (!splitOpenRef.current || presentationRef.current) return false
      closePane(activePaneRef.current)
      return true
    }
    return () => {
      closeColumnRef.current = null
    }
  }, [active, closeColumnRef, closePane])
  const goToSeenRef = useRef(goTo)
  useEffect(() => {
    if (!goTo || goTo === goToSeenRef.current) return
    goToSeenRef.current = goTo
    whenPaneReadyRef.current('a', () => handleForRef.current('a')?.scrollToPage(goTo.page, goTo.offset))
  }, [goTo])
  // Open the column when a foreign document arrives; close it when App clears
  // splitDoc (close/promote both land here). Pane B's view state is seeded
  // from the OTHER file's persisted reading position at a fresh fit — and the
  // same-file memory (paneBMemoryRef) is deliberately not touched, so S after
  // a foreign split still reopens the figure you had parked there before it.
  const foreignPathRef = useRef<string | null>(null)
  const purgeUndoDocRef = useRef<(doc: DocId) => void>(() => {})
  useEffect(() => {
    const prevPath = foreignPathRef.current
    const nextPath = foreign?.payload.path ?? null
    foreignPathRef.current = nextPath
    // Whatever the column held is gone — replaced or closed. Undo entries
    // addressed to it would write into a closed session, and split-tagged
    // chrome would point at pages that no longer mean the same thing.
    if (prevPath && prevPath !== nextPath) {
      purgeUndoDocRef.current('split')
      onePageTextRef.current.split.clear()
      onePageTextPendingRef.current.split.clear()
      setSelected((sel) => (sel?.doc === 'split' ? null : sel))
      setAnnotPopover((pop) => (pop?.doc === 'split' ? null : pop))
      setFreeTextDraft((draft) => (draft?.pane === 'b' ? null : draft))
      setNoteDraft((draft) => (draft?.doc === 'split' ? null : draft))
    }
    if (foreign) {
      pendingSameFileRef.current = false
      const placement = pendingSideRef.current
      pendingSideRef.current = null
      const pos = foreign.initialPosition
      setPaneBPage(pos?.page ?? 1)
      setPaneBScale(0) // 0 = PagesPane picks a fresh fit for the column width
      setPaneBFit('width')
      setPaneBRotation(pos?.rotation ?? 0)
      setPaneBSpreadPref(pos?.spread ?? false)
      setPaneBCover(pos?.coverPage ?? false)
      if (!splitOpenRef.current) {
        // An 's' reopen brings the divider back where it was; anything else
        // starts at an even split
        const share = placement?.share ?? 0.5
        setPanelW((p) => (p.pane === share ? p : { ...p, pane: share }))
        window.setTimeout(persistPanelWidths, 0)
        noteZoomBeforeSplitRef.current()
        setFitMode(pagedRef.current ? 'page' : 'width')
        holdPlaceAcrossSplitRef.current()
        setSplitOpen(true)
      }
      // The side a drop or the reopen asked for; a menu pick keeps the order
      if (placement) setPaneOrder(placement.side === 'left' ? 'ba' : 'ab')
      lastSplitRef.current = {
        kind: 'foreign',
        path: foreign.payload.path,
        side: placement?.side ?? sideOf('b'),
        share: placement?.share ?? 0.5
      }
      setActivePane('b')
      flashPaneRef.current('b')
      whenPaneReadyRef.current('b', () =>
        handleForRef.current('b')?.scrollToPage(pos?.page ?? 1, pos?.offset ?? 0)
      )
      return
    }
    if (prevPath) {
      // What 's' brings back: that document, on the side and at the share it had
      const last = lastSplitRef.current
      if (last.kind === 'foreign') {
        lastSplitRef.current = { ...last, side: sideOf('b'), share: panelWRef.current.pane }
      }
      if (pendingSameFileRef.current) {
        // The reader asked for THIS document in both columns: convert the
        // column in place instead of closing it and opening it again
        pendingSameFileRef.current = false
        openSameFileSplitRef.current()
        setActivePane('a')
        return
      }
      if (splitOpenRef.current) {
        holdPlaceAcrossSplitRef.current()
        restoreZoomAfterSplitRef.current()
        setSplitOpen(false)
        setActivePane('a')
      }
    }
    // persistPanelWidths is declared below (usePanelWidths) — deliberately not
    // a dep: it is stable, and naming it here would be a TDZ read at render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foreign])

  /** Navigation history PER COLUMN — see the pushBack/navStep block below */
  const [navStacks, setNavStacks] = useState<
    Record<PaneId, { back: NavPosition[]; forward: NavPosition[] }>
  >({ a: { back: [], forward: [] }, b: { back: [], forward: [] } })
  const [pillsFaded, setPillsFaded] = useState(false)
  const pillsTimerRef = useRef<number | null>(null)
  /** Distraction-free: scrollbar + page pill fade after idle, wake on activity */
  const [hudFaded, setHudFaded] = useState(false)
  const hudTimerRef = useRef<number | null>(null)
  const [activeTool, setActiveTool] = useState<DrawToolType | null>(null)
  /** Text-anchored markup tool (highlight/underline/strikeout/squiggly). It
   *  marks up the text selection on mouse-up and stays armed for the next one;
   *  mutually exclusive with the freehand draw tools. */
  const [markupTool, setMarkupTool] = useState<MarkupToolType | null>(null)
  const markupToolRef = useRef(markupTool)
  markupToolRef.current = markupTool
  // Tool look-and-feel (colour, width, opacity per drawing tool; colour +
  // opacity per markup type; eraser scope) — loaded from and written back to
  // localStorage so a dialled-in tusj survives a restart. See tool-prefs.ts.
  const [prefs, setPrefs] = useState(loadToolPrefs)
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  useEffect(() => {
    saveToolPrefs(prefs)
  }, [prefs])
  const toolPrefs = prefs.tools
  const markupPrefs = prefs.markup

  const patchToolPref = useCallback((tool: DrawPrefKey, patch: Partial<ToolPref>) => {
    setPrefs((p) => ({ ...p, tools: { ...p.tools, [tool]: { ...p.tools[tool], ...patch } } }))
  }, [])
  const resetToolPref = useCallback((tool: DrawPrefKey) => {
    setPrefs((p) => ({
      ...p,
      tools: { ...p.tools, [tool]: { ...DEFAULT_TOOL_PREFS.tools[tool] } }
    }))
  }, [])
  const patchMarkupPref = useCallback((type: MarkupToolType, patch: Partial<MarkupPref>) => {
    if (type === 'highlight' && patch.color) rememberCommentColor(patch.color)
    setPrefs((p) => ({ ...p, markup: { ...p.markup, [type]: { ...p.markup[type], ...patch } } }))
  }, [])
  const resetMarkupPref = useCallback((type: MarkupToolType) => {
    if (type === 'highlight') rememberCommentColor(DEFAULT_TOOL_PREFS.markup.highlight.color)
    setPrefs((p) => ({
      ...p,
      markup: { ...p.markup, [type]: { ...DEFAULT_TOOL_PREFS.markup[type] } }
    }))
  }, [])
  const setEraserScope = useCallback((eraserScope: EraserScope) => {
    setPrefs((p) => ({ ...p, eraserScope }))
  }, [])
  const setSpaceHand = useCallback((spaceHand: boolean) => {
    setPrefs((p) => ({ ...p, input: { ...p.input, spaceHand } }))
  }, [])
  const setFingerDraws = useCallback((fingerDraws: boolean) => {
    setPrefs((p) => ({ ...p, input: { ...p.input, fingerDraws } }))
  }, [])
  const setPenPressure = useCallback((penPressure: boolean) => {
    setPrefs((p) => ({ ...p, input: { ...p.input, penPressure } }))
  }, [])
  // Pen proximity → html.pen-near. touch-action cannot tell a pen from a
  // finger (both are direct-manipulation pointers on Windows), so the draw
  // layer allows finger panning by default and this class flips it to `none`
  // while a pen is in hover range — the pen draws, the finger scrolls, and a
  // palm landing next to a hovering pen can neither draw nor scroll. Also the
  // one-time penSeen flip: the first pen this machine ever sees turns finger
  // drawing off (the tablet-app convention; the tool menus can turn it back).
  useEffect(() => {
    let timer = 0
    const el = document.documentElement
    const onPen = (e: PointerEvent): void => {
      if (e.pointerType !== 'pen') return
      notePenEvent()
      el.classList.add('pen-near')
      window.clearTimeout(timer)
      timer = window.setTimeout(() => el.classList.remove('pen-near'), PEN_NEAR_MS)
      setPrefs((p) =>
        p.input.penSeen ? p : { ...p, input: { ...p.input, fingerDraws: false, penSeen: true } }
      )
    }
    window.addEventListener('pointermove', onPen, { capture: true, passive: true })
    window.addEventListener('pointerdown', onPen, { capture: true, passive: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', onPen, { capture: true })
      window.removeEventListener('pointerdown', onPen, { capture: true })
      el.classList.remove('pen-near')
    }
  }, [])
  // The finger-draw routing rides on <html> so the CSS reaches every pane (and
  // the extension viewer) without threading a class through the tree.
  useEffect(() => {
    document.documentElement.classList.toggle('finger-draw', prefs.input.fingerDraws)
    return () => document.documentElement.classList.remove('finger-draw')
  }, [prefs.input.fingerDraws])
  const textPref = prefs.text
  const patchTextPref = useCallback((patch: Partial<TextPref>) => {
    setPrefs((p) => ({ ...p, text: { ...p.text, ...patch } }))
  }, [])
  const resetTextPref = useCallback(() => {
    setPrefs((p) => ({ ...p, text: { ...DEFAULT_TOOL_PREFS.text } }))
  }, [])
  /** The floating text-box editor (FreeTextEditor). Where it starts, in page
   *  points; it sizes, grows and moves itself from there and hands the box
   *  back on commit. `w`/`h` are set for a re-opened box only — a new one
   *  grows with its text until the reader sizes it (issue #66). `editingId`
   *  is set when re-opening an existing FreeText annotation (double-click) so
   *  commit resizes/edits it in place rather than creating a new one. */
  const [freeTextDraft, setFreeTextDraft] = useState<{
    pageNumber: number
    x: number
    y: number
    clientX: number
    clientY: number
    w?: number
    h?: number
    editingId?: string
    text?: string
    /** Set when editing an existing box, so the editor shows ITS colour/size
     *  rather than the tool preference (a re-opened red 18 pt box must not
     *  preview in the tool's current black 12 pt). New drafts leave these
     *  unset and follow the live tool preference instead. */
    color?: [number, number, number]
    fontSize?: number
    /** Editing an existing box: ITS face, so the editor shows the letters the
     *  commit will write. Unset on a new draft, which follows the tool. */
    font?: PdfStandardFont | undefined
    /** The editor is positioned inside this pane's page layout, at its zoom */
    pane: PaneId
  } | null>(null)

  const drawTool = useMemo<DrawTool | null>(() => {
    if (!activeTool) return null
    if (activeTool === 'eraser') return { type: 'eraser', color: [0, 0, 0], width: 0, opacity: 0 }
    if (activeTool === 'text') {
      return { type: 'text', color: prefs.text.color, width: 0, opacity: 1 }
    }
    if (activeTool === 'pen' || activeTool === 'marker') {
      const p = toolPrefs[activeTool]
      return { type: activeTool, color: p.color, width: p.width, opacity: p.opacity }
    }
    return {
      type: activeTool,
      color: toolPrefs.shape.color,
      width: toolPrefs.shape.width,
      opacity: toolPrefs.shape.opacity
    }
  }, [activeTool, toolPrefs, prefs.text])
  const drawToolRef = useRef(drawTool)
  drawToolRef.current = drawTool
  // Hand tool (issue #44): a mouse drag moves the page, as Acrobat's hand
  // does. A mode of its own rather than a DrawToolType — it draws nothing,
  // so a rotated or XFA document may use it and the tool fieldset's lock
  // must not reach it. Exclusive with the marking tools: arming either
  // side puts the other down. A finger and a trackpad pan without it.
  const [handTool, setHandTool] = useState(false)
  const handToolRef = useRef(handTool)
  handToolRef.current = handTool
  /** Space is down and it is what put the hand up (the opt-in «Space
   *  holds the hand»): the release puts it down again. The marking tool
   *  that was armed stays armed underneath — the hand's class makes the
   *  page inert while it is up, so the tool is simply back on release. */
  const spaceHeldRef = useRef(false)
  useEffect(() => {
    const release = (e?: KeyboardEvent): void => {
      if (e && e.key !== ' ') return
      if (!spaceHeldRef.current) return
      spaceHeldRef.current = false
      setHandTool(false)
    }
    const onBlur = (): void => release()
    window.addEventListener('keyup', release)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', onBlur)
    }
  }, [])
  const [pillEditing, setPillEditing] = useState(false)
  const [pillInput, setPillInput] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  // Bumped on every openSearch so the bar refocuses+selects even when it is
  // already open (Ctrl+F with a new selection while searching)
  const [searchFocusToken, setSearchFocusToken] = useState(0)
  const [searchOptions, setSearchOptions] = useState<SearchOptions>({
    matchCase: false,
    wholeWords: false
  })
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([])
  const [searchIndex, setSearchIndex] = useState(-1)
  const [searchBusy, setSearchBusy] = useState(false)
  /** Scanned pages being read by OCR (ocr.ts) — said in the search bar and
   *  the assistant while it lasts */
  const ocrProgress = useOcrProgress(pdf)
  /** The scanned pages alone — what the assistant waits for */
  const ocrScanProgress = useOcrProgress(pdf, true)
  /** OCR on request (settings.ocrAuto off) and this document has a page with
   *  no text: the toolbar, search bar and assistant offer «Gjenkjenn tekst» */
  const ocrOffer = useOcrOffer(pdf)
  const ocrAllowed = useOcrAllowed(pdf)
  /** Bumped when OCR becomes allowed for this document mid-session (asked
   *  for, or the setting switched on): page texts read without it are stale,
   *  so search and the assistant read the document again */
  const [ocrEpoch, setOcrEpoch] = useState(0)
  const [searchHits, setSearchHits] = useState<{
    pageNumber: number
    rects: PageRect[]
    /** Citation-jump flash (holds then fades); absent for persistent search hits */
    flash?: boolean
    /** Bumped each citation jump so the flash rects remount and the CSS fade
     *  animation replays even when a repeat/same-page click reuses the nodes */
    flashId?: number
    /** A passage an AI tool outside the app pointed at (tool-bridge.ts): it
     *  stays marked until the reader clicks in the document or presses Esc —
     *  no timer. The reader comes to it from another program, and how long
     *  that takes is not ours to guess: a window started for the occasion
     *  was not even drawn before a timed flash was over (Emil, 2026-11-25). */
    stays?: boolean
  } | null>(null)
  /** Highlight-all: every match on the pages that are currently mounted.
   *
   *  A SEPARATE channel from searchHits on purpose. That one carries the current
   *  hit and is also written by read-aloud (the spoken sentence) and by citation
   *  jumps (the 7 s flash) — one highlight for the page, so those three can never
   *  fight over it. Widening it into a map would drag both of them along.
   *
   *  Scoped to one column and one rotation, both recorded here: the rects are
   *  measured off the rotated text layer's client rects, so they are only valid
   *  in the column and rotation they were measured in. Search drives the active
   *  column, so that is the one that gets them. */
  const [searchAllHits, setSearchAllHits] = useState<{
    pane: PaneId
    rotation: ViewRotation
    byPage: Map<number, PageRect[]>
  } | null>(null)
  // Semantic (AI) search mode alongside exact text search
  const [searchMode, setSearchMode] = useState<'text' | 'ai'>('text')
  const [semantic, setSemantic] = useState<{
    status: 'idle' | 'running' | 'done' | 'noKey' | 'noText' | 'error' | 'off' | 'confirm'
    hits: { label: string; citation: AiCitation; pageNumber: number | null }[]
    index: number
    note: string | null
  }>({ status: 'idle', hits: [], index: -1, note: null })
  const semanticReqRef = useRef<number | null>(null)
  // The AI search must SAY which model answers (transparency rule). Refreshed
  // every time the bar opens or flips to AI mode — the model can have been
  // switched in the assistant panel in between.
  const [semanticModelName, setSemanticModelName] = useState('')
  useEffect(() => {
    if (!searchOpen || searchMode !== 'ai') return
    void bridge.aiGetConfig().then((c) => {
      const model = c.provider === 'azure' ? c.azure.deployment : (c.models[c.provider] ?? '')
      setSemanticModelName(prettyModelName(c.provider, model))
    })
  }, [searchOpen, searchMode, searchFocusToken])
  const [aiPinned, setAiPinned] = useState(false)
  const aiPinnedRef = useRef(aiPinned)
  aiPinnedRef.current = aiPinned
  // A conversation picked for THIS document from a panel's cross-document
  // history (issue #46): open the assistant on it. Looked for when the viewer
  // mounts (a new tab or window) and when a host says a handoff's document
  // has been opened (this tab existed already); the panel takes it from there.
  const [conversationAskId, setConversationAskId] = useState(0)
  useEffect(() => {
    const look = (): void => {
      if (pendingConversationFor(payload.path) === null) return
      setAiPinned(true)
      setConversationAskId((n) => n + 1)
    }
    look()
    window.addEventListener(CONVERSATION_HANDOFF_EVENT, look)
    return () => window.removeEventListener(CONVERSATION_HANDOFF_EVENT, look)
  }, [payload.path])
  // The dead-man switch (KI-tilgang), cached so menus can hide their AI entries
  // without an IPC roundtrip per open. A courtesy only — the transports enforce
  // the mode on every request regardless. Refreshed when the settings save
  // (AiSettings dispatches pdfx:ai-config).
  const [aiAccess, setAiAccess] = useState<AiAccessMode>('on')
  const aiAccessRef = useRef(aiAccess)
  aiAccessRef.current = aiAccess
  useEffect(() => {
    const refresh = (): void => {
      void bridge.aiGetConfig().then((c) => setAiAccess(c.access))
    }
    refresh()
    window.addEventListener('pdfx:ai-config', refresh)
    return () => window.removeEventListener('pdfx:ai-config', refresh)
  }, [])
  /** Why «Forklar område» cannot run: the chosen model reads no images. Asked
   *  each time the menu opens or the tool is armed, since the model can have
   *  been switched in the assistant panel, or another window, in between. */
  const [snipBlocked, setSnipBlocked] = useState<string | null>(null)
  const checkSnipModel = useCallback(async (): Promise<string | null> => {
    const c = await bridge.aiGetConfig()
    const model = c.models[c.provider] ?? ''
    const why = modelSupportsImages(c.provider, model, c.catalog)
      ? null
      : t('ai.noVisionTip', { model: prettyModelName(c.provider, model) })
    setSnipBlocked(why)
    return why
  }, [])
  const menuOpen = menu !== null
  const menuOpenRef = useRef(menuOpen)
  menuOpenRef.current = menuOpen
  useEffect(() => {
    if (menuOpen) void checkSnipModel()
  }, [menuOpen, checkSnipModel])
  const [aiQuick, setAiQuick] = useState<AiQuickState | null>(null)
  /** Every bubble opened gets the next number — its popover's key */
  const aiQuickSeqRef = useRef(0)
  /** Where the open bubble's answer goes if it is kept as a comment (issue
   *  #137): the selection it was asked about, captured before the selection was
   *  cleared, or a note's place beside a snipped figure. Set with every
   *  setAiQuick that opens a bubble. */
  const aiQuickTargetRef = useRef<
    | { kind: 'marks'; perPage: { pageNumber: number; rects: PageRect[]; doc: DocId }[] }
    | { kind: 'note'; pageNumber: number; anchor: PageRect; doc: DocId }
    | null
  >(null)
  /** Snip-to-explain: armed from toolbar/menu ('quick' → popover) or from
   *  the chat composer ('chat' → the region lands as a chat attachment) */
  const [snip, setSnip] = useState<null | { target: 'quick' | 'chat' }>(null)
  /** «Kopier bilde»: the same marquee, aimed at the clipboard instead of the
   *  assistant. Armed = the overlay is up; `imageGrabRegions` are the page's
   *  own raster images in client coordinates, outlined as one-click targets
   *  (they arrive a moment after the overlay — building a page's operator
   *  list is worker work, and outlines are decoration, not layout). */
  const [imageGrab, setImageGrab] = useState(false)
  const [imageGrabRegions, setImageGrabRegions] = useState<readonly SnipClientRect[]>([])
  /** Bumped on every arm/disarm, so outlines from a gesture that is over
   *  cannot land on the next one. */
  const imageGrabRunRef = useRef(0)
  /** Put the marquee away. Declared up here with the state rather than with
   *  the rest of the image-grab block far below, because `armSnip` — which
   *  sits between them — has to call it. */
  const disarmImageGrab = useCallback(() => {
    imageGrabRunRef.current++
    setImageGrab(false)
    setImageGrabRegions([])
  }, [])
  /** The captured crop, waiting for the reader to copy or save it */
  const [imageExport, setImageExport] = useState<ImageExportState | null>(null)
  /** A snipped region on its way into the chat composer (consumed by AiPanel) */
  const [chatSnip, setChatSnip] = useState<{ id: number; image: AiImage } | null>(null)
  const chatSnipSeqRef = useRef(0)
  /** Whole pages rendered for the assistant to read (scanned documents), on their
   *  way into the composer as staged attachments — never sent on their own. */
  const [chatPages, setChatPages] = useState<{
    id: number
    pages: number[]
    images: AiImage[]
  } | null>(null)
  const chatPagesSeqRef = useRef(0)
  const [chatPagesBusy, setChatPagesBusy] = useState(false)
  /** Note placement armed from the toolbar: next page click drops a note */
  const [notePlacing, setNotePlacing] = useState(false)
  /** Late-bound handle to runSemanticSearch (declared below) so the menu
   *  action handler (declared above it) can fire it without a TDZ hit */
  const runSemanticSearchRef = useRef<((queryOverride?: string) => Promise<void>) | null>(null)
  /** Bumped to make the AI panel fire the "ask my annotations" question */
  const [annotsAskId, setAnnotsAskId] = useState(0)
  /** Bumped to open the AI panel showing its key settings (gear menu, search) */
  const [aiSettingsAskId, setAiSettingsAskId] = useState(0)

  const containerRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  /** The first column's host (the flex child, not its scroller) — the split
   *  divider measures the pages area from it. */
  const pagesHostRef = useRef<HTMLDivElement>(null)
  /** The viewer root — used to reveal the unpinned toolbar from the whole top
   *  strip (tab bar included), so the pointer only has to reach the top edge. */
  const viewerRootRef = useRef<HTMLDivElement>(null)
  const scaleRef = useRef(scale)
  scaleRef.current = scale

  // ---------- Panel resizing (sidebar / AI panel dividers) ----------
  // Called here rather than with the other panel state further up: the split
  // divider measures the pages area from `pagesHostRef` (just above), and
  // `panelW.pane` has to exist before the resize observer below reads it.
  const {
    panelW,
    setPanelW,
    panelWRef,
    resizingPanel,
    beginPanelResize,
    resetPanelWidth,
    persistPanelWidths
  } = usePanelWidths(pagesHostRef)

  // ---------- Pane-agnostic geometry ----------
  // Split view puts a SECOND pages column on screen at its own zoom. Every
  // pointer handler below (markup, hit-testing, drag-move, snip, note
  // placement) used to read the one `scaleRef`, which silently gave wrong page
  // coordinates in the other pane. Instead of threading a pane identity through
  // ~15 handlers, derive the scale from the page element itself: its rendered
  // width IS the page's view width × that pane's scale. No registry to keep in
  // sync, and it cannot go stale — the DOM is the source of truth.
  //
  // The columns can also be ROTATED independently (a landscape table held beside
  // the prose that discusses it), so the rotation used to map a pointer into page
  // space has to come from the same place: each `.pages` column publishes its own
  // on `data-rotation`.
  const rotationOfPageEl = (pageEl: HTMLElement): ViewRotation => {
    const host = pageEl.closest('.pages') as HTMLElement | null
    const raw = Number(host?.dataset.rotation)
    return raw === 90 || raw === 180 || raw === 270 ? raw : raw === 0 ? 0 : rotationRef.current
  }
  const rotationOfPageElRef = useRef(rotationOfPageEl)
  rotationOfPageElRef.current = rotationOfPageEl

  /** Page sizes of the DOCUMENT the element's column shows: with another file
   *  in pane B, its own session's sizes — sample A4 and a US-letter primary
   *  differ by ~3 %, exactly enough for hit tests to miss by a stroke width. */
  const sizesOfPageEl = (pageEl: HTMLElement): { w: number; h: number }[] => {
    const session = paneOfEl(pageEl) === 'b' ? sessionBRef.current : null
    return session ? session.sizes : sizesRef.current
  }
  const sizesOfPageElRef = useRef(sizesOfPageEl)
  sizesOfPageElRef.current = sizesOfPageEl

  const scaleOfPageEl = (pageEl: HTMLElement): number => {
    const size = sizesOfPageElRef.current(pageEl)[Number(pageEl.dataset.page) - 1]
    if (!size) return scaleRef.current
    const v = viewSize(size.w, size.h, rotationOfPageElRef.current(pageEl))
    const w = pageEl.getBoundingClientRect().width
    return v.w > 0 && w > 0 ? w / v.w : scaleRef.current
  }
  const scaleOfPageElRef = useRef(scaleOfPageEl)
  scaleOfPageElRef.current = scaleOfPageEl

  /** The pdf.js document an element's column shows — pane B holds another file
   *  whenever the split is two-document. Anything that RENDERS from a page
   *  element (the image marquee) has to go through this, or a crop taken in
   *  the foreign column comes back from the host document's page. */
  const pdfOfPageEl = (pageEl: HTMLElement): PDFDocumentProxy | null => {
    const session = paneOfEl(pageEl) === 'b' ? sessionBRef.current : null
    return session ? session.pdf : pdf
  }
  const pdfOfPageElRef = useRef(pdfOfPageEl)
  pdfOfPageElRef.current = pdfOfPageEl

  /** …and its file name, for what an exported crop is called on disk. */
  const docNameOfPageEl = (pageEl: HTMLElement): string => {
    const session = paneOfEl(pageEl) === 'b' ? sessionBRef.current : null
    return session ? session.name : payload.name
  }
  const docNameOfPageElRef = useRef(docNameOfPageEl)
  docNameOfPageElRef.current = docNameOfPageEl

  /** Every mounted page element, in BOTH panes. Handlers that hit-test a client
   *  point against the pages must see the whole viewer, not one column. */
  const allPageEls = (): HTMLElement[] => [
    ...(viewerRootRef.current?.querySelectorAll<HTMLElement>('.pages .pdf-page') ?? [])
  ]
  const allPageElsRef = useRef(allPageEls)
  allPageElsRef.current = allPageEls

  // Follow the pointer into whichever pane it lands in. Capture phase so it is
  // recorded before any handler that needs it, and pointerdown rather than
  // click/focus so it is set before a drag or a stroke begins.
  useEffect(() => {
    const root = viewerRootRef.current
    if (!root) return
    const onDown = (e: PointerEvent): void => {
      const host = (e.target as Element | null)?.closest?.('.pages') as HTMLElement | null
      if (!host) return
      const next = host.dataset.pane === 'b' ? 'b' : 'a'
      setActivePane((prev) => {
        // Pulse only on an actual switch — a pulse on every click in the column
        // you are already working in would be noise
        if (prev !== next) flashPaneRef.current(next)
        return next
      })
    }
    root.addEventListener('pointerdown', onDown, true)
    return () => root.removeEventListener('pointerdown', onDown, true)
  }, [])

  const restoreRef = useRef<ReadingPosition | null>(initialPosition)
  /** Page-anchored focal point consumed by the post-zoom commit effect */
  const pendingAnchorRef = useRef<{
    pageIndex: number
    pageX: number
    pageY: number
    fx: number
    fy: number
  } | null>(null)
  /** Page index a page turn should land on once its re-fit relayout is in —
   *  the tops move with the new scale, so the scroll must wait for them. */
  const flipLandRef = useRef<number | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const gestureRef = useRef<Gesture | null>(null)
  const pageTextsRef = useRef<PageText[] | null>(null)
  /** pageTextsRef holds the words in the images too — read by a search,
   *  which waits for them. Everything else builds it without waiting
   *  (images: 'available'), and a search then reads the document again. */
  const pageTextsFullRef = useRef(false)
  /** The page texts the current search matches were found in: pageTextsRef
   *  once the whole document is read, a partial array while a scanned
   *  document's pages are still arriving from OCR */
  const searchTextsRef = useRef<PageText[] | null>(null)
  /** The match the view was last taken to, so the index can follow it when
   *  OCR adds hits on earlier pages */
  const searchActiveRef = useRef<{ pageNumber: number; start: number } | null>(null)
  const searchOpenRef = useRef(searchOpen)
  searchOpenRef.current = searchOpen

  useEffect(() => setOcrAuto(settings.ocrAuto), [settings.ocrAuto])
  const ocrAllowedRef = useRef(ocrAllowed)
  useEffect(() => {
    if (ocrAllowed && !ocrAllowedRef.current) {
      pageTextsRef.current = null
      pageTextsFullRef.current = false
      searchTextsRef.current = null
      setOcrEpoch((n) => n + 1)
    }
    ocrAllowedRef.current = ocrAllowed
  }, [ocrAllowed])
  /** «Gjenkjenn tekst»: read this document now — the whole of it, since the
   *  reader asked so that search and the assistant would have it */
  const onEnableOcr = useCallback(() => {
    if (!pdf) return
    enableOcr(pdf)
    void buildPageTexts(pdf)
      .then((texts) => {
        pageTextsRef.current ??= texts
      })
      .catch(() => {})
  }, [pdf])
  const aiHitTimerRef = useRef<number | null>(null)
  /** When this window last took the focus — tells the click that brought the
   *  reader here from the one that follows it (onMouseDown) */
  const windowFocusedAtRef = useRef(-Infinity)
  useEffect(() => {
    const focused = (): void => {
      windowFocusedAtRef.current = performance.now()
    }
    window.addEventListener('focus', focused)
    return () => window.removeEventListener('focus', focused)
  }, [])
  const searchSeqRef = useRef(0)
  const gotoSeqRef = useRef(0)
  /** Generation guard for the highlight-all resolve pass, which awaits text
   *  layers and can therefore land after the search that replaced it. */
  const allHitsSeqRef = useRef(0)
  const searchJumpedRef = useRef(false)
  /** Where the search looks from (matchFrom): what stood in the middle of
   *  the window when it began, or the match they last stepped to. `top` is where
   *  the search itself last left the column — while it still stands there the
   *  place holds, so every letter typed is measured from the same spot instead
   *  of from the match the letter before it jumped to; once the reader has
   *  scrolled, the next search looks from what they see. */
  const searchPlaceRef = useRef<{ pane: PaneId; place: SearchPlace; top: number } | null>(null)
  /** The search while pages are still being read: which, the matches so far,
   *  the way to give it up — and the steps (F3, Shift+F3) asked for that wait
   *  for a page in between, + forward and − back */
  const searchReadRef = useRef<{
    pending: ReadonlySet<number>
    matches: SearchMatch[]
    index: number
    steps: number
    signal: AbortSignal
  } | null>(null)
  const annotsRef = useRef(annots)
  annotsRef.current = annots
  const [excerpts, setExcerpts] = useState<ReadonlyMap<string, string>>(new Map())

  // Recover the marked-up text for the sidebar list (debounced; text geometry
  // work happens off the interaction path)
  useEffect(() => {
    if (!pdf || annots.size === 0) return
    let stale = false
    const timer = window.setTimeout(async () => {
      try {
        const map = await computeExcerpts(pdf, annots)
        if (!stale) setExcerpts(map)
      } catch {
        /* excerpts are cosmetic */
      }
    }, 300)
    return () => {
      stale = true
      window.clearTimeout(timer)
    }
  }, [pdf, annots])

  // ---------- Document loading ----------

  const docResourcesRef = useRef<DocResources | null>(null)

  /** Read the file again, once it has stopped changing. null when there is
   *  nothing to re-read from — a document handed to us as bytes by a file input
   *  has no path behind it. */
  const rereadSettled = useCallback(async (): Promise<Uint8Array | null> => {
    const result = await bridge.readFile(payload.path, { awaitSettled: true })
    return 'error' in result ? null : result.data
  }, [payload.path])

  /** Bumped by the error screen's "try again": a retry starts by reading the
   *  file, since the bytes already in hand are the ones that failed. */
  const [loadAttempt, setLoadAttempt] = useState(0)

  /** The password this document was unlocked with, for every RE-open that
   *  follows: the engine rewrites the file after each annotation and the copy is
   *  encrypted the same way, so reloadDocument would otherwise be locked out of
   *  the document the user is looking at. */
  const docPasswordRef = useRef<string | undefined>(undefined)

  /** Set while the unlock prompt is up; the promise resolves with what the user
   *  typed, or null if they closed it. Same shape as the external-update prompt
   *  in ExtensionApp. */
  const [passwordAsk, setPasswordAsk] = useState<{
    retry: boolean
    resolve: (password: string | null) => void
  } | null>(null)

  useEffect(() => {
    let destroyed = false
    let stopRecentThumb: (() => void) | undefined
    /** Register the bytes with the engines that need them, then hand pdf.js its
     *  own copy. In the browser the annotation engine edits an in-memory twin of
     *  the document (desktop edits a draft file instead), so the registration
     *  must follow whatever bytes pdf.js actually parsed — otherwise a retry
     *  would annotate a different version than the one on screen. */
    const openWith = (
      bytes: Uint8Array,
      password?: string
    ): { bytes: Uint8Array; resources: DocResources } => {
      // The browser twin annotates these same bytes and needs the same secret
      if (!isElectron) registerBrowserDoc(payload.path, bytes, password)
      // Spike: when the PDFium raster flag is on, the same bytes also feed the
      // render engine (no-op otherwise — the register call guards on the flag)
      registerPdfiumDoc(payload.path, bytes)
      // pdf.js transfers the underlying buffer to its worker, so hand it a copy
      const resources = openDocument(bytes.slice(), password)
      docResourcesRef.current = resources
      return { bytes, resources }
    }
    /** Ask the user, once, for this document's password. */
    const askPassword = (retry: boolean): Promise<string | null> =>
      new Promise<string | null>((resolve) => setPasswordAsk({ retry, resolve }))
    setAttachments([])
    setAttachPop(null)
    ;(async () => {
      const initial = loadAttempt === 0 ? payload.data : ((await rereadSettled()) ?? payload.data)
      if (destroyed) return
      let attempt = openWith(initial)
      let doc: PDFDocumentProxy
      try {
        doc = await attempt.resources.task.promise
      } catch (err) {
        if (destroyed) return
        if (isPasswordException(err)) {
          // Encrypted, not broken: ask until it opens or the user gives up.
          // Re-reading the file (below) would be pointless — the bytes are fine.
          let retry = false
          for (;;) {
            const entered = await askPassword(retry)
            setPasswordAsk(null)
            if (destroyed) return
            if (entered === null) throw new Error(t('password.cancelled'))
            attempt.resources.task.destroy()
            attempt.resources.port.terminate()
            attempt = openWith(attempt.bytes, entered)
            try {
              doc = await attempt.resources.task.promise
            } catch (locked) {
              if (destroyed) return
              if (isPasswordException(locked)) {
                retry = true
                continue
              }
              throw loadFailure(locked, attempt.bytes)
            }
            docPasswordRef.current = entered
            // Desktop's write engine lives in main and opens the draft itself,
            // which carries the same encryption. Browser targets no-op here.
            await bridge.docUnlock(payload.path, entered)
            break
          }
        } else {
          // We are a PDF handler: the program that asked us to open this file is
          // often the one still writing it, and a half-written file parses as a
          // broken one. Wait for it to settle, read again, and only then believe
          // the failure.
          const fresh = await rereadSettled()
          if (destroyed) return
          if (!fresh) throw loadFailure(err, attempt.bytes)
          attempt.resources.task.destroy()
          attempt.resources.port.terminate()
          attempt = openWith(fresh)
          try {
            doc = await attempt.resources.task.promise
          } catch (again) {
            throw loadFailure(again, attempt.bytes)
          }
        }
      }
      if (destroyed) return
      // What OCR reads may be kept between sessions — but a locked document's
      // text is not left in the clear on disk (ocr-store.ts)
      if (docPasswordRef.current === undefined) allowOcrStore(doc)
      setPdf(doc)
      const collected: PageSize[] = []
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i)
        if (destroyed) return
        const vp = page.getViewport({ scale: 1 })
        collected.push({ w: vp.width, h: vp.height })
      }
      setSizes(collected)
      const fileAnnots = await collectAnnotations(doc)
      if (!destroyed) setAnnots(fileAnnots)
      // After the annotation walk, which leaves every page's annotations parsed
      // in the worker — the paperclip half of this read then costs nothing.
      const files = await collectAttachments(doc, t('attach.fallbackName'))
      if (destroyed) return
      setAttachments(files)
      // A document that asks to open on its attachments (Acrobat's initial
      // view «Vedlegg-panel og side») gets them: the panel pinned, the list in
      // view. One layout change, at open, before anything is read.
      if (files.length > 0 && (await opensOnAttachments(doc)) && !destroyed) {
        setTocPinned(true)
        setAttachmentsFocus((n) => n + 1)
      }
      // The library's grid picture (issue #28), from the document already in
      // hand — but only for a reader who chose the grid, and only once the
      // pages they came for are on screen.
      if (!destroyed && settingsRef.current.recentsView === 'grid') {
        stopRecentThumb = recordRecentThumb(payload.path, doc, docPasswordRef.current !== undefined)
      }
    })().catch((err) => {
      if (!destroyed) setError(err instanceof Error ? err.message : String(err))
    })
    return () => {
      destroyed = true
      stopRecentThumb?.()
      // Unmounting with the prompt up (tab closed mid-unlock) must settle the
      // promise, or the load loop above never returns and the effect leaks.
      setPasswordAsk((ask) => {
        ask?.resolve(null)
        return null
      })
      if (!isElectron) void releaseBrowserDoc(payload.path)
      void releasePdfiumDoc(payload.path)
      // Destroy whatever is CURRENT (a reload may have swapped resources)
      docResourcesRef.current?.task.destroy()
      docResourcesRef.current?.port.terminate()
      docResourcesRef.current = null
    }
  }, [payload, loadAttempt, rereadSettled])

  /** Re-open the document after the engine rewrote it, seamlessly swapping it
   *  (old canvases stay visible until re-rendered). Desktop re-reads the draft
   *  file; the browser serializes the live in-memory document — same effect:
   *  pdf.js repaints file annotations as the engine now has them. */
  const reloadDocument = useCallback(async (pageNumber?: number) => {
    let data: Uint8Array
    if (isElectron) {
      const result = await bridge.readFile(payload.path)
      if ('error' in result) return
      data = result.data
    } else {
      const bytes = await browserCurrentBytes(payload.path)
      if (!bytes) return
      data = bytes
    }
    // Fresh bytes carry the engine's annotation edits — the PDFium raster
    // source must see them too (no-op when the spike flag is off)
    registerPdfiumDoc(payload.path, data)
    // The engine's rewrite preserved the encryption, so re-opening needs the
    // same password the user gave when the document was first unlocked.
    const resources = openDocument(data.slice(), docPasswordRef.current)
    try {
      const doc = await resources.task.promise
      // Only the page this window just wrote to is re-read when one is named
      // — see reloadedAnnotations for why that is the whole reload's cost.
      const applyAnnots = await reloadedAnnotations(doc, pageNumber)
      // The pages are the same pictures: what OCR read on them still holds
      const before = (await docResourcesRef.current?.task.promise.catch(() => null)) ?? null
      carryOcr(before, doc)
      carryReferenceLists(before, doc)
      const old = docResourcesRef.current
      docResourcesRef.current = resources
      setPdf(doc)
      setAnnots(applyAnnots)
      old?.task.destroy()
      old?.port.terminate()
    } catch {
      resources.task.destroy()
      resources.port.terminate()
    }
  }, [payload.path])

  // ---------- Notes for AI tools outside the app (shared/research-notes.ts) ----------
  // What the reader marked here, kept where the MCP server reads it (desktop:
  // userData/notes), written quietly once the marks settle — at open, and
  // after every change. Nothing is read for it that the Merknader tab has not
  // already read: the excerpts are its own. A locked document records only
  // that it is locked, which also keeps its conversations from the server.
  const [metaTitle, setMetaTitle] = useState<string | undefined>(undefined)
  useEffect(() => {
    setMetaTitle(undefined)
    if (!pdf) return undefined
    let stale = false
    void metadataTitle(pdf).then((title) => {
      if (!stale) setMetaTitle(title)
    })
    return () => {
      stale = true
    }
  }, [pdf])
  const notesWrittenRef = useRef('')
  useEffect(() => {
    if (!isElectron || !pdf) return undefined
    const timer = window.setTimeout(() => {
      const record = buildDocNotes({
        path: payload.path,
        name: payload.name,
        annots,
        excerpts,
        pages: pdf.numPages,
        doi,
        title: metaTitle,
        locked: docPasswordRef.current !== undefined
      })
      // The same record again (a reload after this window's own write, an
      // excerpt that came back unchanged) is not written again
      const key = JSON.stringify({ ...record, updatedAt: 0 })
      if (key === notesWrittenRef.current) return
      notesWrittenRef.current = key
      void bridge.setDocNotes(record)
    }, 2000)
    return () => window.clearTimeout(timer)
  }, [pdf, annots, excerpts, doi, metaTitle, payload.path, payload.name])

  // Whether THIS document is kept out of the AI tools (shared/mcp.ts) — the
  // Merknader tab's line, whose «Endre» opens the dialog on this document.
  // undefined = no line: not the desktop, or no tool may read, where it would
  // only be clutter. Read again whenever the window is focused, since the
  // dialog changes it.
  const [aiToolsKeptOut, setAiToolsKeptOut] = useState<'doc' | 'folder' | null | undefined>(undefined)
  const readAiPolicy = useCallback(() => {
    void bridge.mcpPolicy().then((policy) => {
      setAiToolsKeptOut(
        policy && sharesWithAny(policy) ? excludedBy(payload.path, policy, !/Linux/.test(navigator.platform)) : undefined
      )
    })
  }, [payload.path])
  useEffect(() => {
    readAiPolicy()
    window.addEventListener('focus', readAiPolicy)
    return () => window.removeEventListener('focus', readAiPolicy)
  }, [readAiPolicy])

  // Track container width (for fit-width zoom and horizontal layout).
  // Fall back to the window width so layout never deadlocks if the element
  // has no size yet (e.g. window minimized at startup, hidden preview tab).
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const measure = (): void => {
      setContainerWidth(el.clientWidth || window.innerWidth || 1200)
      setContainerHeight(el.clientHeight || window.innerHeight || 800)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // When a side panel is pinned open or closed the pages column changes width
  // in the SAME commit (flex reflow) — but the React layout (tops/lefts/
  // centring) would only catch up via ResizeObserver -> setContainerWidth,
  // which lands AFTER paint: the reader sees one frame of the old centring in
  // the new width (a sideways jump), then the re-centre, then the re-fit.
  // Resync everything synchronously here instead, pre-paint, so a panel
  // toggle paints exactly once: measured width, re-centred layout and (in fit
  // modes) the new fit scale all commit together.
  const pagesWidthRef = useRef(0)
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const newW = el.clientWidth
    const oldW = pagesWidthRef.current
    pagesWidthRef.current = newW
    if (oldW === newW) return
    if (fitModeRef.current === 'custom') {
      // Custom zoom keeps its exact scale — preserve the page point under the
      // viewport centre so the document isn't shoved sideways.
      if (oldW && newW && el.scrollWidth > newW + 1) {
        const center = el.scrollLeft + oldW / 2
        el.scrollLeft = Math.max(0, center - newW / 2)
      }
      setContainerWidth(newW)
    } else {
      // Fit modes: commit the new width AND the new fit scale in this same
      // pre-paint pass (refit anchors the viewport-centre page point; the
      // pending-anchor effect lands it against the fresh layout).
      setContainerWidth(newW)
      refitRef.current()
    }
    // `splitOpen` belongs here for the same reason as the two panels: opening
    // the second column takes half the width out of this one in a single
    // commit. `panelW.pane` is here too — unlike the side panels, dragging the
    // split divider must re-fit BOTH columns continuously, because the other
    // column re-fits from its own per-render measurement and a one-frame lag on
    // only this side would read as the two halves disagreeing.
  }, [tocPinned, aiPinned, splitOpen, panelW.pane])

  // View-space reference dimensions (page units) that fit-width/fit-page zoom
  // against: the first page under the current rotation, widened to a pair when
  // spread is on.
  const fitDenom = useCallback((forPage?: number): { w: number; h: number } => {
    if (sizes.length === 0) return { w: 1, h: 1 }
    // Fit against the page currently in view, not always page 1 — so a document
    // that mixes portrait and landscape pages fits the page you are actually
    // reading (fit-width on a wide page fills the width, not overflows it).
    // A page turn passes the page it is about to land on instead.
    const cur = clamp((forPage ?? currentPage) - 1, 0, sizes.length - 1)
    const row = spread ? spreadRow(cur, sizes.length, coverPage) : [cur]
    const v0 = viewSize(sizes[row[0]].w, sizes[row[0]].h, rotation)
    if (row.length > 1) {
      const v1 = viewSize(sizes[row[1]].w, sizes[row[1]].h, rotation)
      return { w: v0.w + v1.w + SPREAD_GAP, h: Math.max(v0.h, v1.h) }
    }
    return { w: v0.w, h: v0.h }
  }, [sizes, rotation, spread, coverPage, currentPage])

  // Margin view reserves its card column the same way SIDE_PAD reserves its
  // edges: subtracted from the width every layout/fit computation sees, so the
  // page centres in what is left and the cards own the difference.
  const marginGutter = marginNotes ? MARGIN_NOTES_W : 0
  const marginGutterRef = useRef(marginGutter)
  marginGutterRef.current = marginGutter

  // Pick an initial zoom if none was restored: Acrobat-style "Automatic" —
  // fit-width capped at 100% (actual size). Normal pages open readable at
  // actual size; oversized pages (posters, drawings) still scale down to fit
  // the width. At the cap the mode is 'custom' so the 100% holds exactly when
  // panels toggle or the window resizes, same as a hand-picked zoom.
  useEffect(() => {
    if (scale > 0 || sizes.length === 0 || containerWidth === 0) return
    // Paged: the whole page, fitted to its slot
    const el = containerRef.current
    if (pagedRef.current && el && el.clientHeight > 0) {
      const denom = fitDenom()
      setFitMode('page')
      setScale(
        clamp(
          Math.min(
            (containerWidth - SIDE_PAD - marginGutter) / denom.w,
            (el.clientHeight - PAD_TOP - PAD_BOTTOM) / denom.h
          ),
          ZOOM_MIN,
          ZOOM_MAX
        )
      )
      return
    }
    const fitW = (containerWidth - SIDE_PAD - marginGutter) / fitDenom().w
    if (fitW < 1) {
      setFitMode('width')
      setScale(clamp(fitW, ZOOM_MIN, ZOOM_MAX))
    } else {
      setFitMode('custom')
      setScale(1)
    }
  }, [sizes, scale, containerWidth, fitDenom, marginGutter])

  // ---------- Layout ----------

  /** «Bla side for side» (issue #29): every row in a viewport-tall slot of its
   *  own, the scroller snapping slot to slot (CSS scroll-snap on the slot
   *  anchors drawn below). A preference for every document, so it comes from
   *  the settings rather than the reading position. */
  const paged = settings.pagedView === true
  const pagedHeight = paged ? containerHeight : 0
  const pagedRef = useRef(paged)
  pagedRef.current = paged

  // Every page box on whole device pixels (issue #53): the layout re-runs
  // when the window lands on a monitor of another scale
  const devicePixelRatio = useDevicePixelRatio()
  /** The width the pages lay out in: the column less the margin view's cards */
  const viewWidth = Math.max(containerWidth - marginGutter, 120)
  const baseLayout = useMemo(() => {
    if (sizes.length === 0 || scale <= 0 || containerWidth === 0) return null
    const lay = buildRows(
      sizes,
      scale,
      rotation,
      spread,
      {
        containerWidth: viewWidth,
        pageGap: PAGE_GAP,
        padTop: PAD_TOP,
        padBottom: PAD_BOTTOM,
        sidePad: SIDE_PAD,
        spreadGap: SPREAD_GAP,
        devicePixelRatio,
        ...(pagedHeight > 0 ? { pagedHeight } : {})
      },
      coverPage
    )
    // The margin strips' overhangs are in the old layout's coordinates: forget
    // them here, before the pages lay out again and report fresh ones.
    resetMarginStacks(innerRef.current)
    // A left-hand margin means the gutter sits BEFORE the pages: shift every
    // page right by the reserved width so the column has its space.
    return shiftLayoutX(lay, marginView.side === 'left' ? marginGutter : 0, devicePixelRatio)
  }, [sizes, scale, containerWidth, viewWidth, rotation, spread, coverPage, marginGutter, marginView.side, pagedHeight, devicePixelRatio])
  // A document of mixed page widths scrolls sideways only as far as the widest
  // page in view needs (issue #225; useColumnInView.ts)
  const { layout, clipped: columnClipped, settle: settleColumn, scrolled: columnScrolled } = useColumnInView(
    baseLayout,
    containerRef,
    viewWidth,
    devicePixelRatio
  )
  // A page whose comments run on below it: the scroll height reaches them
  const marginColumnBottom = useMarginColumnBottom(innerRef, payload.path, marginNotes)
  const layoutRef = useRef(layout)
  layoutRef.current = layout

  const computeCurrent = useCallback((): { page: number; offset: number } | null => {
    const el = containerRef.current
    if (!el || !layout) return null
    const anchor = el.scrollTop + el.clientHeight * 0.35
    // Walk rows (a spread row holds two pages); report the LEFT page of the row
    let row = layout.rows[0]
    for (const r of layout.rows) {
      if (r.top <= anchor) row = r
      else break
    }
    const pageIndex = row.pages[0].index
    const offset = clamp((el.scrollTop - layout.tops[pageIndex]) / layout.heights[pageIndex], 0, 1)
    return { page: pageIndex + 1, offset }
  }, [layout])

  const updateRange = useCallback(() => {
    const el = containerRef.current
    if (!el || !layout) return
    settleColumn()
    const top = el.scrollTop - RENDER_MARGIN
    const bottom = el.scrollTop + el.clientHeight + RENDER_MARGIN
    let from = 1
    let to = 1
    for (let i = 0; i < layout.tops.length; i++) {
      const pageTop = layout.tops[i]
      // A page whose margin comments run on below it stays mounted while
      // they are near — the cards are in ITS tree, they vanish with it
      const stackBottom = marginNotes ? marginStackBottom(innerRef.current, payload.path, i + 1) : null
      const pageBottom = Math.max(pageTop + layout.heights[i], stackBottom ?? 0)
      if (pageBottom < top) from = i + 2
      if (pageTop <= bottom) to = i + 1
    }
    setRange((prev) => (prev[0] === from && prev[1] === to ? prev : [from, Math.max(from, to)]))
    const current = computeCurrent()
    if (current) setCurrentPage(current.page)
  }, [layout, computeCurrent, marginNotes, payload.path, settleColumn])
  const updateRangeRef = useRef(updateRange)
  updateRangeRef.current = updateRange

  // The first column's scroll API, built from the same refs its own code uses.
  // Both columns hand out an identical interface, so `handleFor` below is the
  // only place that has to know there are two of them at all.
  const flipARef = useRef<(dir: -1 | 1) => void>(() => {})
  const paneAHandle = useMemo(
    () =>
      makePaneHandle({
        el: () => containerRef.current,
        layout: () => layoutRef.current,
        scale: () => scaleRef.current,
        rotation: () => rotationRef.current,
        sizes: () => sizesRef.current,
        afterScroll: () => updateRangeRef.current(),
        flipPage: (dir) => flipARef.current(dir)
      }),
    []
  )
  handleForRef.current = (pane: PaneId) => (pane === 'b' ? paneBHandleRef.current : paneAHandle)

  /** Opening or closing the split flips the effective two-page layout when the
   *  reader's choice is on (spreadPref): the rows double or halve under the
   *  scroll position. Note the page + offset first so the restore effect lands
   *  the same spot in the rebuilt layout — a fit-mode refit anchors on its own,
   *  a custom zoom would otherwise land pages away. */
  const holdPlaceAcrossSplit = useCallback(() => {
    if (!spreadPrefRef.current) return
    const cur = computeCurrent()
    if (!cur) return
    restoreRef.current = {
      ...cur,
      zoom: scaleRef.current,
      rotation: rotationRef.current,
      spread: spreadPrefRef.current,
      coverPage: coverPageRef.current
    }
  }, [computeCurrent])
  holdPlaceAcrossSplitRef.current = holdPlaceAcrossSplit

  /** See zoomBeforeSplitRef. Noted as the split opens, before the open path
   *  re-fits this column to its half of the width. */
  const noteZoomBeforeSplit = useCallback(() => {
    zoomBeforeSplitRef.current = { fit: fitModeRef.current, scale: scaleRef.current }
  }, [])
  noteZoomBeforeSplitRef.current = noteZoomBeforeSplit
  /** …and handed back as it closes. A fit mode only needs the mode restored:
   *  the width effect re-fits for the full width in the same pre-paint pass,
   *  reading fitModeRef — hence the ref is set here, not only the state. A
   *  hand-set zoom is the reader's number and comes back verbatim, re-anchored
   *  on the page point under the reading position so the relayout lands where
   *  the reader was. */
  const restoreZoomAfterSplit = useCallback(() => {
    const saved = zoomBeforeSplitRef.current
    zoomBeforeSplitRef.current = null
    if (!saved) return
    fitModeRef.current = saved.fit
    setFitMode(saved.fit)
    if (saved.fit !== 'custom' || saved.scale <= 0) return
    // holdPlaceAcrossSplit may just have noted the place for the spread
    // relayout; the same spot, now at the restored zoom
    const cur = restoreRef.current ?? computeCurrent()
    pendingAnchorRef.current = null
    setScale(saved.scale)
    if (cur) {
      restoreRef.current = {
        page: cur.page,
        offset: cur.offset,
        zoom: saved.scale,
        rotation: rotationRef.current,
        spread: spreadPrefRef.current,
        coverPage: coverPageRef.current
      }
    }
  }, [computeCurrent])
  restoreZoomAfterSplitRef.current = restoreZoomAfterSplit

  const schedulePositionSave = useCallback(() => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(() => {
      const current = computeCurrent()
      if (current) {
        bridge.setPosition(payload.path, {
          ...current,
          zoom: scaleRef.current,
          rotation: rotationRef.current,
          spread: spreadPrefRef.current,
          coverPage: coverPageRef.current
        })
      }
    }, 600)
  }, [computeCurrent, payload.path])
  schedulePositionSaveRef.current = schedulePositionSave

  // Restore reading position once the layout is known
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el || !layout) return
    if (restoreRef.current) {
      const pos = restoreRef.current
      restoreRef.current = null
      const page = clamp(pos.page, 1, layout.tops.length)
      el.scrollTop = layout.tops[page - 1] + pos.offset * layout.heights[page - 1] - 8
    }
    if (flipLandRef.current !== null) {
      const i = clamp(flipLandRef.current, 0, layout.tops.length - 1)
      flipLandRef.current = null
      el.scrollTop = Math.max(0, layout.tops[i] - 8)
    }
    updateRange()
  }, [layout, sizes, scale, updateRange])

  // Commit a zoom: reposition the anchored page point under the focal spot
  // and drop the gesture transform in the SAME pre-paint frame — this is what
  // makes pinch-release seamless (gaps/margins don't scale with zoom, so a
  // plain scroll*ratio would jump).
  useLayoutEffect(() => {
    const el = containerRef.current
    const anchor = pendingAnchorRef.current
    if (!el || !layout || !anchor) return
    pendingAnchorRef.current = null
    el.scrollTop = Math.max(0, layout.tops[anchor.pageIndex] + anchor.pageY * scale - anchor.fy)
    // Through settleColumn, not a plain write: the column drawn may not be the
    // one the new place calls for, and then the anchor lands with the swap
    settleColumn(layout.lefts[anchor.pageIndex] + anchor.pageX * scale - anchor.fx)
    const inner = innerRef.current
    if (inner) {
      inner.style.transform = ''
      inner.style.willChange = ''
      inner.style.transformOrigin = '0 0'
    }
    releaseSnap(el)
    updateRange()
    // `rotation` is in the deps deliberately: a rotate that changes the layout
    // must never leave a pending anchor (set under the old rotation) to be
    // consumed here with stale coords (rotateView also clears it).
  }, [scale, layout, rotation, updateRange, settleColumn])

  // The paged view switched on or off — in this tab or in another (it is one
  // preference for every document): stay on the page that was being read, and
  // going paged, show the whole page, which is what the view is for. Runs
  // after the restore effect, against the layout that already has (or has
  // lost) its slots; currentPageRef still holds the page from before.
  const pagedSeenRef = useRef(paged)
  useLayoutEffect(() => {
    const el = containerRef.current
    if (pagedSeenRef.current === paged || !el || !layout) return
    pagedSeenRef.current = paged
    const page = clamp(currentPageRef.current, 1, layout.tops.length)
    if (paged && fitModeRef.current !== 'page' && sizesRef.current.length > 0) {
      const cur = clamp(page - 1, 0, sizesRef.current.length - 1)
      const row = spreadRef.current ? spreadRow(cur, sizesRef.current.length, coverPageRef.current) : [cur]
      const v = row.map((i) => viewSize(sizesRef.current[i].w, sizesRef.current[i].h, rotationRef.current))
      const w = v.reduce((sum, x) => sum + x.w, 0) + (v.length > 1 ? SPREAD_GAP : 0)
      const h = Math.max(...v.map((x) => x.h))
      const next = clamp(
        Math.min((el.clientWidth - SIDE_PAD - marginGutterRef.current) / w, (el.clientHeight - PAD_TOP - PAD_BOTTOM) / h),
        ZOOM_MIN,
        ZOOM_MAX
      )
      fitModeRef.current = 'page'
      setFitMode('page')
      if (Math.abs(next - scaleRef.current) / scaleRef.current >= 0.002) {
        // Land after the relayout the new zoom brings
        pendingAnchorRef.current = null
        flipLandRef.current = page - 1
        setScale(next)
        return
      }
    }
    el.scrollTop = Math.max(0, layout.tops[page - 1] - 8)
    updateRange()
  }, [paged, layout, updateRange])

  // "Immersive" reading = the toolbar auto-hides (unpinned). Drives the HUD
  // fade (scrollbar + page pill) and the floating page pill.
  const immersive = !toolbarPinned
  const immersiveRef = useRef(immersive)
  immersiveRef.current = immersive

  // Reveal the tucked toolbar from the ENTIRE top strip, not just a thin band
  // below the tab bar: a window-level move check treats everything at or above
  // (viewer top + a small margin) as the reveal zone. Because the tab bar sits
  // above the viewer's top edge, hovering it — or just shoving the pointer to
  // the very top of the screen — reveals the toolbar. The retract counts an
  // open dropdown as the toolbar, so one is never yanked away.
  //
  // The retract waits a beat (issue #224): the pointer leaving the toolbar
  // arms a timer and coming back — onto it, or into the strip above — calls
  // it off, so a slip of a few pixels past the lower edge does not lose the
  // toolbar. And once it does go, the strip it is sliding out of still calls
  // it back for as long as it is on its way: without that the pointer could
  // be back on a toolbar that kept on leaving under it.
  //
  // «On the toolbar» is read off every mouse move here, not off the wrap's
  // mouseenter/mouseleave. A toolbar brought out while the pointer is above
  // it (the tab strip) or already where it lands is never ENTERED, so it was
  // never left either, and stayed out until the pointer happened to cross it.
  //
  // What the page cannot see is the empty part of the tab strip: to the system
  // that is the window's title bar, and a pointer up there looks from here
  // exactly like one that left the window. So before it tucks the toolbar asks
  // main where the pointer is, and stays for as long as it rests anywhere
  // between the top of the window and the toolbar's lower edge.
  //
  // The same question brings a tucked toolbar out from up there: the pointer
  // that leaves the page is followed for as long as it is in the strip, and
  // once it has rested the toolbar comes. A quick flick upwards ends in the
  // strip, past the 20 px of page that would have caught it. Over a tab the
  // page does get the moves, and the same rest is asked for: a pointer on its
  // way to a tab is there for the tab, and a press says so outright.
  const toolbarLeaveTimerRef = useRef<number | null>(null)
  const toolbarTuckedAtRef = useRef(0)
  const pointerOnToolbarRef = useRef(false)
  const toolbarPeekRef = useRef(toolbarPeek)
  toolbarPeekRef.current = toolbarPeek
  /** Which wait is the current one: an answer from main that comes after the
   *  wait it was asked for was called off must neither tuck nor wait on */
  const toolbarWaitRef = useRef(0)
  /** Where the pointer was when the running wait began; null = none runs */
  const toolbarRestRef = useRef<{ x: number; y: number } | null>(null)
  const holdToolbar = useCallback(() => {
    toolbarWaitRef.current++
    toolbarRestRef.current = null
    if (toolbarLeaveTimerRef.current === null) return
    window.clearTimeout(toolbarLeaveTimerRef.current)
    toolbarLeaveTimerRef.current = null
  }, [])
  const leaveToolbar = useCallback((from: { x: number; y: number }) => {
    if (!immersiveRef.current) return
    holdToolbar()
    toolbarRestRef.current = from
    const wait = toolbarWaitRef.current
    const over = (): boolean =>
      wait !== toolbarWaitRef.current ||
      !immersiveRef.current ||
      pointerOnToolbarRef.current ||
      !toolbarPeekRef.current
    const arm = (): void => {
      toolbarLeaveTimerRef.current = window.setTimeout(() => {
        toolbarLeaveTimerRef.current = null
        if (over()) return
        void bridge
          .pointerInWindow()
          .catch(() => null)
          .then((at) => {
            if (over()) return
            const top = viewerRootRef.current?.getBoundingClientRect().top ?? 0
            if (at && at.y <= top + (toolbarWrapRef.current?.offsetHeight ?? 0)) return arm()
            toolbarRestRef.current = null
            toolbarTuckedAtRef.current = performance.now()
            setToolbarPeek(false)
          })
      }, TOOLBAR_LEAVE_MS)
    }
    arm()
  }, [holdToolbar])
  useEffect(() => holdToolbar, [holdToolbar])
  useEffect(() => {
    if (!active || !immersive) return
    let strip = 0
    let stripTimer: number | undefined
    /** Where the pointer came to rest over a tab, or was pressed there */
    let tabRest: { x: number; y: number } | null = null
    const stopStrip = (): void => {
      strip++
      window.clearTimeout(stripTimer)
      tabRest = null
    }
    const restOnTabs = (e: MouseEvent): void => {
      if (tabRest && Math.hypot(e.clientX - tabRest.x, e.clientY - tabRest.y) <= POINTER_REST_PX) return
      stopStrip()
      tabRest = { x: e.clientX, y: e.clientY }
      // Dragging a tab, or text up out of the page
      if (e.buttons !== 0) return
      stripTimer = window.setTimeout(() => {
        pointerOnToolbarRef.current = true
        toolbarPeekRef.current = true
        setToolbarPeek(true)
      }, TOOLBAR_STRIP_REST_MS)
    }
    const onDown = (e: MouseEvent): void => {
      stopStrip()
      tabRest = { x: e.clientX, y: e.clientY }
    }
    // Measured on the screen, not in the window: a window being dragged by its
    // title bar goes along with the pointer, which is not resting then
    const followStrip = (): void => {
      stopStrip()
      const mine = strip
      let rest: { x: number; y: number; since: number } | null = null
      const look = (): void => {
        void bridge
          .pointerInWindow()
          .catch(() => null)
          .then((at) => {
            if (mine !== strip || !at) return
            const top = viewerRootRef.current?.getBoundingClientRect().top ?? 0
            if (at.y >= top) return
            // Not over the window's own buttons, which are on their way to a click
            const bar = (
              navigator as { windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect(): DOMRect } }
            ).windowControlsOverlay
            const free = bar?.visible ? bar.getTitlebarAreaRect() : null
            const now = performance.now()
            const x = at.x + window.screenX
            const y = at.y + window.screenY
            if (free && (at.x < free.left || at.x > free.right)) rest = null
            else if (!rest || Math.hypot(x - rest.x, y - rest.y) > POINTER_REST_PX) rest = { x, y, since: now }
            else if (now - rest.since >= TOOLBAR_STRIP_REST_MS) {
              toolbarPeekRef.current = true
              setToolbarPeek(true)
              leaveToolbar({ x: at.x, y: at.y })
              return
            }
            stripTimer = window.setTimeout(look, 100)
          })
      }
      look()
    }
    const onMove = (e: MouseEvent): void => {
      const top = viewerRootRef.current?.getBoundingClientRect().top ?? 0
      const wrap = toolbarWrapRef.current
      const sliding = performance.now() - toolbarTuckedAtRef.current < TOOLBAR_SLIDE_MS
      const bar = Math.max(TOOLBAR_REVEAL_PX, wrap?.offsetHeight ?? 0)
      if (e.clientY < top && !sliding && !toolbarPeekRef.current) return restOnTabs(e)
      stopStrip()
      const inStrip = e.clientY <= top + (sliding ? bar : TOOLBAR_REVEAL_PX)
      // The toolbar's own band, by where it lies rather than by what the
      // pointer hit: for a moment after the reveal the toolbar is still
      // `pointer-events: none`, and a pointer that came to rest on it in that
      // moment would be read as off it — and lose it. And everything the
      // toolbar owns: an open menu hangs far below the band.
      const on =
        inStrip ||
        (toolbarPeekRef.current &&
          (e.clientY <= top + bar || (!!wrap && e.target instanceof Node && wrap.contains(e.target))))
      if (on) {
        pointerOnToolbarRef.current = true
        holdToolbar()
        if (inStrip) {
          // Ahead of the render that will say the same: the next move may
          // come before it
          toolbarPeekRef.current = true
          setToolbarPeek(true)
        }
      } else if (pointerOnToolbarRef.current) {
        pointerOnToolbarRef.current = false
        leaveToolbar({ x: e.clientX, y: e.clientY })
      } else if (toolbarRestRef.current && e.buttons === 0) {
        // Still on the move: the wait starts over. With a button down the
        // pointer is at work on the page — marking text the toolbar may lie
        // over — and the wait runs out as it was.
        const from = toolbarRestRef.current
        if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > POINTER_REST_PX)
          leaveToolbar({ x: e.clientX, y: e.clientY })
      }
    }
    // Out of the page: into the title bar, or out of the window altogether.
    // No further move will say which.
    const onOut = (e: MouseEvent): void => {
      if (pointerOnToolbarRef.current) {
        pointerOnToolbarRef.current = false
        leaveToolbar({ x: e.clientX, y: e.clientY })
      } else if (!toolbarPeekRef.current) followStrip()
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mousedown', onDown, true)
    document.documentElement.addEventListener('mouseleave', onOut)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mousedown', onDown, true)
      document.documentElement.removeEventListener('mouseleave', onOut)
      stopStrip()
      pointerOnToolbarRef.current = false
    }
  }, [active, immersive, holdToolbar, leaveToolbar])
  // A document put away puts its toolbar away: the pointer that brought it out
  // is over another document now, and nothing here would hear it leave
  useEffect(() => {
    if (active) return
    holdToolbar()
    setToolbarPeek(false)
  }, [active, holdToolbar])

  // Edge-rail handles fade in when the pointer nears a side edge. This is a
  // pure visibility hint — no overlay strip intercepts events, so the pages
  // scrollbar at the right edge is always clickable and draggable.
  useEffect(() => {
    if (!active) return
    // Hysteresis: the hint arms close to the edge but stays alive across the
    // handle's full footprint (which reaches past the arm zone) — otherwise
    // the handle would fade out under the cursor at its inner edge.
    const ARM = 28
    const KEEP = 46
    const onMove = (e: MouseEvent): void => {
      if (drawToolRef.current) {
        setEdgeHint((h) => (h ? null : h))
        return
      }
      const left = e.clientX
      const right = window.innerWidth - e.clientX
      setEdgeHint((h) => {
        if (h === 'left' && left <= KEEP) return h
        if (h === 'right' && right <= KEEP) return h
        return left <= ARM ? 'left' : right <= ARM ? 'right' : null
      })
    }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [active])

  const cancelPeekTimer = useCallback(() => {
    if (peekTimerRef.current !== null) {
      window.clearTimeout(peekTimerRef.current)
      peekTimerRef.current = null
    }
  }, [])

  /** Open a peek after a short rest on the handle (hover-intent) */
  const armPeek = useCallback(
    (side: 'left' | 'right') => {
      cancelPeekTimer()
      peekTimerRef.current = window.setTimeout(() => {
        peekTimerRef.current = null
        peekOpenedAtRef.current = performance.now()
        if (side === 'left') setTocPeek(true)
        else setAiPeek(true)
      }, 120)
    },
    [cancelPeekTimer]
  )

  useEffect(() => cancelPeekTimer, [cancelPeekTimer])

  // ---------- Locked scrolling (issue #221) ----------
  // The two split columns scroll together while the lock is on. It keeps the
  // difference between the columns' places (scroll-sync.ts) that it found when
  // it was turned on, so nothing moves then; to line the two up differently,
  // turn it off, scroll, turn it on. Off by default, off again whenever the
  // split closes or the column's document changes — a lock nobody remembers
  // turning on must not take over a later split.
  //
  // Every scroll in one column carries the other along — the wheel, a finger,
  // the scrollbar, a page turn, and a jump too (the outline, the page field, a
  // search hit, a link followed in place: the translation follows the
  // original to its references). Three are not the reader moving the pair and
  // set the lock's difference anew instead: our own write to the follower,
  // recognised by the scrollTop it left (its scroll event comes a frame
  // later); a scroll that comes with a new zoom or rotation in that column
  // in either column (a zoom keeps its own place, and the divider re-fits
  // both columns); and a
  // link sent to the OTHER column (Ctrl+click), which is there precisely so
  // the column you read in stays where it is.
  const [scrollLock, setScrollLock] = useState(false)
  const scrollLockRef = useRef(scrollLock)
  scrollLockRef.current = scrollLock
  const scrollSyncRef = useRef<{
    delta: number
    echo: Record<PaneId, number | null>
    seen: Record<PaneId, string>
    hold: Record<PaneId, number>
  }>({ delta: 0, echo: { a: null, b: null }, seen: { a: '', b: '' }, hold: { a: 0, b: 0 } })
  const viewKey = (pane: PaneId): string => {
    const h = handleForRef.current(pane)
    return h ? `${h.scale()}|${h.rotation()}` : ''
  }
  const toggleScrollLock = useCallback(() => {
    if (scrollLockRef.current) {
      setScrollLock(false)
      return
    }
    const a = handleForRef.current('a')?.docPosition()
    const b = handleForRef.current('b')?.docPosition()
    if (a == null || b == null) return
    scrollSyncRef.current = {
      delta: b - a,
      echo: { a: null, b: null },
      seen: { a: viewKey('a'), b: viewKey('b') },
      hold: { a: 0, b: 0 }
    }
    setScrollLock(true)
  }, [])
  /** A column is about to be moved by the app for the reader's sake and must
   *  not drag the other one (followLinkFrom's link sent across) */
  const holdScrollSync = useCallback((pane: PaneId) => {
    scrollSyncRef.current.hold[pane] = performance.now() + 1500
  }, [])
  const syncScrollFrom = useCallback((pane: PaneId) => {
    if (!scrollLockRef.current || !splitOpenRef.current) return
    const s = scrollSyncRef.current
    const other: PaneId = pane === 'a' ? 'b' : 'a'
    const self = handleForRef.current(pane)
    const them = handleForRef.current(other)
    const el = self?.el()
    if (!self || !them || !el) return
    const echo = s.echo[pane]
    if (echo !== null) {
      s.echo[pane] = null
      if (Math.abs(el.scrollTop - echo) < 1) return
    }
    const mine = self.docPosition()
    const theirs = them.docPosition()
    if (mine === null || theirs === null) return
    const view = viewKey(pane)
    const viewKeyOther = viewKey(other)
    if (view !== s.seen[pane] || viewKeyOther !== s.seen[other] || performance.now() < s.hold[pane]) {
      s.seen[pane] = view
      s.seen[other] = viewKeyOther
      s.delta = pane === 'a' ? theirs - mine : mine - theirs
      return
    }
    // Paged, the distance is whole pages: one page turned is one page turned
    const paged = pagedRef.current
    const delta = paged ? Math.round(s.delta) : s.delta
    const top = them.scrollToDocPosition(pane === 'a' ? mine + delta : mine - delta, paged)
    if (top !== null) s.echo[other] = top
  }, [])
  const lockedDocB = sessionB?.path ?? null
  useEffect(() => {
    setScrollLock(false)
  }, [splitOpen, lockedDocB])

  const onScroll = useCallback(() => {
    columnScrolled()
    syncScrollFrom('a')
    updateRange()
    schedulePositionSave()
    setMenu((m) => (m ? null : m))
    setAnnotPopover((p) => (p ? null : p))
    if (immersiveRef.current) wakeHudRef.current()
  }, [columnScrolled, syncScrollFrom, updateRange, schedulePositionSave])

  /** Pane B scrolling: the same floating-bubble hygiene as pane A (a popover
   *  anchored to a screen point must not stay behind while the page moves under
   *  it), minus the reading-position save — the position persisted per file is
   *  the main column's, which is what re-opening the document restores.
   *  EXCEPT with a foreign document: then the column IS that file's only view
   *  here, and its place is saved per path exactly like a tab's would be. */
  const paneBPosTimerRef = useRef<number | null>(null)
  const savePaneBPosition = useCallback(() => {
    const session = sessionBRef.current
    if (!session) return
    const pos = handleForRef.current('b')?.position()
    if (!pos) return
    bridge.setPosition(session.path, {
      page: pos.page,
      offset: pos.offset,
      zoom: paneBScaleRef.current,
      rotation: paneBRotationRef.current,
      spread: paneBSpreadPrefRef.current,
      coverPage: paneBCoverRef.current
    })
  }, [])
  savePaneBPositionRef.current = savePaneBPosition
  const onPaneBScroll = useCallback(() => {
    syncScrollFrom('b')
    setMenu((m) => (m ? null : m))
    setAnnotPopover((p) => (p ? null : p))
    if (immersiveRef.current) wakeHudRef.current()
    if (sessionBRef.current) {
      if (paneBPosTimerRef.current) window.clearTimeout(paneBPosTimerRef.current)
      paneBPosTimerRef.current = window.setTimeout(savePaneBPosition, 600)
    }
  }, [syncScrollFrom, savePaneBPosition])
  // View changes (zoom/rotation/spread) save too — scroll alone would miss a
  // rotate right before the column closes
  const sessionBPath = sessionB?.path ?? null
  useEffect(() => {
    if (!sessionBPath) return
    const timer = window.setTimeout(savePaneBPosition, 400)
    return () => window.clearTimeout(timer)
  }, [sessionBPath, paneBScale, paneBRotation, paneBSpreadPref, paneBCover, savePaneBPosition])

  const wakeHudRef = useRef<() => void>(() => {})

  // ---------- Zoom ----------

  /** Capture the page point currently under (fx, fy) in the scroll viewport */
  const makeAnchor = useCallback(
    (fx: number, fy: number): typeof pendingAnchorRef.current => {
      const el = containerRef.current
      if (!el || !layout) return null
      const prev = scaleRef.current
      const contentY = el.scrollTop + fy
      let pageIndex = 0
      for (let i = 0; i < layout.tops.length; i++) {
        if (layout.tops[i] <= contentY) pageIndex = i
        else break
      }
      return {
        pageIndex,
        pageX: (el.scrollLeft + fx - layout.lefts[pageIndex]) / prev,
        pageY: (contentY - layout.tops[pageIndex]) / prev,
        fx,
        fy
      }
    },
    [layout]
  )

  const zoomTo = useCallback(
    (next: number, focalClientY?: number) => {
      const el = containerRef.current
      const prev = scaleRef.current
      if (!el || prev <= 0) return
      next = clamp(next, ZOOM_MIN, ZOOM_MAX)
      if (next === prev) return
      const rect = el.getBoundingClientRect()
      const fy = focalClientY !== undefined ? focalClientY - rect.top : el.clientHeight / 2
      pendingAnchorRef.current = makeAnchor(el.clientWidth / 2, fy)
      setScale(next)
      schedulePositionSave()
    },
    [makeAnchor, schedulePositionSave]
  )

  /** A hand-set zoom (buttons, keyboard, exact %) leaves the fit modes so the
   *  scale is preserved verbatim when panels open or the window resizes */
  const manualZoom = useCallback(
    (next: number, focalClientY?: number) => {
      setFitMode('custom')
      zoomTo(next, focalClientY)
    },
    [zoomTo]
  )

  const fitWidth = useCallback(() => {
    if (sizes.length === 0 || containerWidth === 0) return
    setFitMode('width')
    zoomTo((containerWidth - SIDE_PAD - marginGutter) / fitDenom().w)
  }, [sizes, containerWidth, zoomTo, fitDenom, marginGutter])

  /** Whole page visible (Edge-style toggle companion to fit-width) */
  const fitPage = useCallback(() => {
    const el = containerRef.current
    if (!el || sizes.length === 0 || el.clientWidth === 0) return
    setFitMode('page')
    const denom = fitDenom()
    const fitW = (el.clientWidth - SIDE_PAD - marginGutterRef.current) / denom.w
    const fitH = (el.clientHeight - PAD_TOP - PAD_BOTTOM) / denom.h
    zoomTo(Math.min(fitW, fitH))
  }, [sizes, zoomTo, fitDenom])

  /** Book-style page turn (←/→): the previous/next row's top lands at the
   *  viewport top — a whole spread at a time in two-page view, so the
   *  left/right pairing never changes. In a fit mode the zoom re-fits against
   *  the LANDING row first (only here — never while scrolling — so a mixed
   *  portrait/landscape document keeps the fit's promise on every turn). */
  const flipA = useCallback(
    (dir: -1 | 1) => {
      const el = containerRef.current
      const lay = layoutRef.current
      const cur = computeCurrent()
      if (!el || !lay || !cur) return
      const target = flipTarget(
        cur.page - 1,
        dir,
        sizesRef.current.length,
        spreadRef.current,
        coverPageRef.current
      )
      if (target === null) return
      const mode = fitModeRef.current
      if (mode !== 'custom') {
        const denom = fitDenom(target + 1)
        const fitW = (el.clientWidth - SIDE_PAD - marginGutterRef.current) / denom.w
        const fitH = (el.clientHeight - PAD_TOP - PAD_BOTTOM) / denom.h
        const next = clamp(mode === 'width' ? fitW : Math.min(fitW, fitH), ZOOM_MIN, ZOOM_MAX)
        const prev = scaleRef.current
        if (prev > 0 && Math.abs(next - prev) / prev >= 0.002) {
          // Land after the relayout, not before — the tops move with the scale.
          pendingAnchorRef.current = null
          flipLandRef.current = target
          setScale(next)
          schedulePositionSave()
          return
        }
      }
      el.scrollTop = Math.max(0, lay.tops[target] - 8)
      updateRangeRef.current()
      schedulePositionSave()
    },
    [computeCurrent, fitDenom, schedulePositionSave]
  )
  flipARef.current = flipA

  // Re-fit when the usable width changes (a side panel pinned open/closed, or
  // the window resized). In a fit mode the page rescales to the new width and
  // stays centred — no manual pan back. 'custom' zoom is left untouched (the
  // width-measure keeps its centre point instead).
  const refit = useCallback(() => {
    const el = containerRef.current
    const mode = fitModeRef.current
    if (!el || mode === 'custom' || sizes.length === 0) return
    const cw = el.clientWidth
    const ch = el.clientHeight
    if (cw === 0) return
    const denom = fitDenom()
    const fitW = (cw - SIDE_PAD - marginGutterRef.current) / denom.w
    const fitH = (ch - PAD_TOP - PAD_BOTTOM) / denom.h
    const next = clamp(mode === 'width' ? fitW : Math.min(fitW, fitH), ZOOM_MIN, ZOOM_MAX)
    const prev = scaleRef.current
    if (prev <= 0 || Math.abs(next - prev) / prev < 0.002) return
    pendingAnchorRef.current = makeAnchor(cw / 2, ch / 2)
    setScale(next)
    schedulePositionSave()
  }, [sizes, makeAnchor, schedulePositionSave, fitDenom])
  const refitRef = useRef(refit)
  refitRef.current = refit

  // Toggling the margin column changes the usable width exactly like a side
  // panel does, so it re-fits through the same path.
  useEffect(() => {
    refitRef.current()
  }, [containerWidth, marginGutter])

  /** Which fit the toggle button should offer next: 'page' when we are at
   *  (or near) fit-width, otherwise 'width' */
  const fitTarget: 'width' | 'page' = useMemo(() => {
    if (sizes.length === 0 || containerWidth === 0) return 'page'
    const fitW = (containerWidth - SIDE_PAD - marginGutter) / fitDenom().w
    return Math.abs(scale - fitW) / fitW < 0.02 ? 'page' : 'width'
  }, [scale, sizes, containerWidth, fitDenom, marginGutter])

  /** Snap a pinch-commit scale to fit-width/fit-height/fit-page when close.
   *  Tight threshold: the snap adjusts the committed scale away from what the
   *  gesture showed on screen, so anything above ~2.5% reads as a jump.
   *  The candidates come from fitDenom() — the same view-space denominator
   *  fit-width/fit-page zoom to — so a rotated column or a two-page spread
   *  snaps to the fit the buttons would give, not to a raw-page phantom. */
  const snapScale = useCallback(
    (raw: number): number => {
      const el = containerRef.current
      if (!el || sizes.length === 0 || el.clientWidth === 0) return raw
      const denom = fitDenom()
      const fitW = (el.clientWidth - SIDE_PAD - marginGutterRef.current) / denom.w
      const fitH = (el.clientHeight - PAD_TOP - PAD_BOTTOM) / denom.h
      for (const candidate of [fitW, fitH, Math.min(fitW, fitH)]) {
        if (
          candidate >= ZOOM_MIN &&
          candidate <= ZOOM_MAX &&
          Math.abs(raw - candidate) / candidate < 0.025
        ) {
          return candidate
        }
      }
      return raw
    },
    [sizes, fitDenom]
  )

  // Commit a pinch/ctrl-wheel gesture: swap the cheap CSS transform for a
  // crisp re-render at the accumulated scale. The transform is NOT removed
  // here — the commit effect does that once the new layout is in place, so
  // there is no jump or flash on release. Mid-gesture commits skip the
  // fit-snap: snapping while the fingers are still moving fights the user.
  const commitGesture = useCallback((snap = true) => {
    const g = gestureRef.current
    const el = containerRef.current
    if (!g || !el) return
    gestureRef.current = null
    window.clearTimeout(g.timer)
    const prev = scaleRef.current
    const raw = clamp(prev * g.factor, ZOOM_MIN, ZOOM_MAX)
    // Two fingers that only scrolled leave the zoom exactly where it was
    const next = g.factor === 1 ? prev : snap ? snapScale(raw) : raw
    const anchor = makeAnchor(g.fx, g.fy)
    if (next === prev || !anchor) {
      const inner = innerRef.current
      if (inner) {
        inner.style.transform = ''
        inner.style.willChange = ''
        inner.style.transformOrigin = '0 0'
      }
      releaseSnap(el)
      updateRange()
      return
    }
    pendingAnchorRef.current = anchor
    setFitMode('custom')
    setScale(next)
    schedulePositionSave()
  }, [snapScale, makeAnchor, updateRange, schedulePositionSave])
  const commitGestureRef = useRef(commitGesture)
  commitGestureRef.current = commitGesture

  // Ctrl+wheel (and trackpad pinch, which Chromium reports as ctrl+wheel;
  // Cmd+wheel on macOS too — see isZoomWheel):
  // accumulate into a CSS transform for 60 fps feedback, re-render on settle.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const pagedWheel = createPagedWheel()
    const onWheel = (e: WheelEvent): void => {
      if (!isZoomWheel(e)) {
        // Paged: the wheel turns pages (see createPagedWheel)
        const lay = layoutRef.current
        if (pagedRef.current && lay) pagedWheel(e, el, lay)
        return
      }
      e.preventDefault()
      const inner = innerRef.current
      if (!inner || scaleRef.current <= 0) return
      // Trackpad pinches arrive as many small deltas and are tracked as they
      // come. Mouse wheels send big notches (±100+): each moves the zoom on by
      // one fixed step, and the page glides there.
      if (Math.abs(e.deltaY) >= 90) {
        glideBy(e.deltaY < 0 ? WHEEL_ZOOM_STEP : 1 / WHEEL_ZOOM_STEP, e.clientX, e.clientY)
        return
      }
      stopGlide()
      const g = segmentAt(inner, e.clientX, e.clientY)
      zoomTo(inner, g, scaleRef.current * g.factor * Math.exp(-e.deltaY * 0.006))
      window.clearTimeout(g.timer)
      if (drifted(g)) commitGestureRef.current(false)
      else g.timer = window.setTimeout(() => commitGestureRef.current(), GESTURE_SETTLE)
    }

    /** The gesture under way, or a new one around this point */
    function segmentAt(inner: HTMLDivElement, clientX: number, clientY: number): Gesture {
      const rect = el!.getBoundingClientRect()
      let g = gestureRef.current
      if (!g) {
        // Without a horizontal scrollbar pages stay centered after the commit,
        // so scale around the viewport's center axis to match; with one, scale
        // around the cursor.
        const hasHScroll = el!.scrollWidth > el!.clientWidth + 1
        const fx = hasHScroll ? clientX - rect.left : el!.clientWidth / 2
        const fy = clientY - rect.top
        g = gestureRef.current = {
          factor: 1,
          originX: el!.scrollLeft + fx,
          originY: el!.scrollTop + fy,
          fx,
          fy,
          timer: 0
        }
        inner.style.willChange = 'transform'
        inner.style.transformOrigin = `${g.originX}px ${g.originY}px`
        holdSnap(el!)
        setMenu((m) => (m ? null : m))
      }
      return g
    }

    function zoomTo(inner: HTMLDivElement, g: Gesture, scale: number): void {
      g.factor = clamp(scale, ZOOM_MIN, ZOOM_MAX) / scaleRef.current
      inner.style.transform = `scale(${g.factor})`
    }

    // Long zooms blur (CSS-scaled canvas): re-render mid-gesture once the
    // factor drifts far enough; the anchored commit makes this seamless and
    // what comes next just starts a fresh gesture segment.
    function drifted(g: Gesture): boolean {
      return g.factor > midGestureZoomIn(window.devicePixelRatio || 1) || g.factor < 1 / 1.3
    }

    /** A mouse wheel's zoom on its way: where to, and around which point.
     *  `base` is the committed scale it reckons from — changed by anything but
     *  the glide itself (a zoom button, a key), the glide gives way. */
    let glide: { target: number; x: number; y: number; base: number; last: number; raf: number } | null = null

    function stopGlide(): void {
      if (glide) cancelAnimationFrame(glide.raf)
      glide = null
    }

    function glideBy(step: number, x: number, y: number): void {
      if (glide && glide.base !== scaleRef.current) stopGlide()
      const from = glide?.target ?? scaleRef.current * (gestureRef.current?.factor ?? 1)
      const target = clamp(from * step, ZOOM_MIN, ZOOM_MAX)
      if (gestureRef.current) window.clearTimeout(gestureRef.current.timer)
      if (glide) Object.assign(glide, { target, x, y })
      else glide = { target, x, y, base: scaleRef.current, last: performance.now(), raf: requestAnimationFrame(glideOn) }
    }

    function glideOn(now: number): void {
      const inner = innerRef.current
      if (!glide || !inner || glide.base !== scaleRef.current) {
        glide = null
        // Whatever was drawn so far still has to be settled
        if (gestureRef.current) commitGestureRef.current()
        return
      }
      const g = segmentAt(inner, glide.x, glide.y)
      const at = scaleRef.current * g.factor
      const left = Math.log(glide.target / at) * Math.exp(-clamp(now - glide.last, 0, 64) / WHEEL_ZOOM_GLIDE)
      glide.last = now
      if (Math.abs(left) < 0.002) {
        zoomTo(inner, g, glide.target)
        glide = null
        g.timer = window.setTimeout(() => commitGestureRef.current(), GESTURE_SETTLE)
        return
      }
      zoomTo(inner, g, glide.target * Math.exp(-left))
      if (drifted(g)) {
        // Laid out before the next frame, which measures from it
        flushSync(() => commitGestureRef.current(false))
        glide.base = scaleRef.current
      }
      glide.raf = requestAnimationFrame(glideOn)
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      stopGlide()
      el.removeEventListener('wheel', onWheel)
    }
  }, [])

  // ---------- Touch input (Surface Pro & co.) ----------
  // Chromium only synthesizes ctrl+wheel for TRACKPAD pinches; fingers on the
  // glass arrive as touch events. One native handler set gives touch users:
  //  - two-finger pinch zoom (same CSS-preview + anchored-commit pipeline)
  //  - drag of movable annotations (scroll suppressed via touchstart)
  //  - edge swipe-in to open the side panels (the touch twin of hover-peek)
  //  - swipe down from the top strip to reveal a tucked toolbar
  // Long-press already works: Chromium synthesizes contextmenu for touch.
  const touchToolbarTimerRef = useRef<number | null>(null)
  /** pagePointFromClient is declared further down (after the annotation
   *  machinery) — the touch effect reads it through this ref to avoid TDZ */
  const pagePointFromClientRef = useRef<(x: number, y: number, el: HTMLElement) => [number, number]>(
    () => [0, 0]
  )
  /** Touch-revealed toolbar tucks itself back after a beat (no mouseleave on touch) */
  const revealToolbarTouch = useCallback(() => {
    setToolbarPeek(true)
    if (touchToolbarTimerRef.current) window.clearTimeout(touchToolbarTimerRef.current)
    touchToolbarTimerRef.current = window.setTimeout(() => setToolbarPeek(false), 6000)
  }, [])

  /** A shortcut that arms a mode (ARMS_A_MODE, the tool keys, Ctrl+G) peeks
   *  a tucked toolbar for a beat, the way a tap on the top strip does, so
   *  the mode is seen to be on (issue #61). It
   *  stays as long as the reader is IN it — the caret in the page or zoom
   *  field, the pointer resting on it — and tucks a beat after. Only a field
   *  holds it, not a button: a button clicked earlier keeps focus after the
   *  toolbar has tucked under a mouseleave, and would pin it for good. */
  const keyToolbarTimerRef = useRef<number | null>(null)
  const toolbarWrapRef = useRef<HTMLDivElement>(null)
  const revealToolbarKey = useCallback(() => {
    if (!immersiveRef.current) return
    setToolbarPeek(true)
    const arm = (): void => {
      if (keyToolbarTimerRef.current) window.clearTimeout(keyToolbarTimerRef.current)
      keyToolbarTimerRef.current = window.setTimeout(() => {
        const wrap = toolbarWrapRef.current
        const focus = document.activeElement
        const inUse =
          !!wrap &&
          ((focus instanceof HTMLInputElement && wrap.contains(focus)) ||
            wrap.matches(':hover') ||
            // A menu the command palette opened, the pointer elsewhere
            // — or a button it has just pointed out
            wrap.querySelector('.theme-menu, .tool-menu, [data-located]') !== null)
        if (inUse) arm()
        else setToolbarPeek(false)
      }, KEY_PEEK_MS)
    }
    arm()
  }, [])

  /** The author's name in a comment popup opens the gear menu at «Navn på
   *  merknader» (Toolbar's authorFieldAsk): the popup closes, a tucked
   *  toolbar peeks and stays while the caret is in the field */
  const [authorFieldAsk, setAuthorFieldAsk] = useState(0)
  const openAuthorSetting = useCallback(() => {
    setAnnotPopover(null)
    revealToolbarKey()
    setAuthorFieldAsk((n) => n + 1)
  }, [revealToolbarKey])

  useEffect(() => {
    const el = containerRef.current
    if (!el || !active) return
    const EDGE = 24
    const pinch = { active: false }
    const two = createTwoFingers()
    const swipe = { edge: null as 'left' | 'right' | 'top' | null, x: 0, y: 0, done: false }

    const beginPinchSegment = (t: TouchList, zooming = false): void => {
      const inner = innerRef.current
      if (!inner || scaleRef.current <= 0) return
      const rect = el.getBoundingClientRect()
      const midX = (t[0].clientX + t[1].clientX) / 2 - rect.left
      const midY = (t[0].clientY + t[1].clientY) / 2 - rect.top
      const hasHScroll = el.scrollWidth > el.clientWidth + 1
      const fx = hasHScroll ? midX : el.clientWidth / 2
      gestureRef.current = {
        factor: 1,
        originX: el.scrollLeft + fx,
        originY: el.scrollTop + midY,
        fx,
        fy: midY,
        sideways: hasHScroll,
        timer: 0
      }
      inner.style.willChange = 'transform'
      inner.style.transformOrigin = `${gestureRef.current.originX}px ${gestureRef.current.originY}px`
      holdSnap(el)
      two.start(t, zooming)
      pinch.active = true
      setMenu((m) => (m ? null : m))
    }

    const onTouchStart = (e: TouchEvent): void => {
      // An armed tool owns the single touch. Two fingers still move and zoom
      // the page, unless a pen is writing (a palm is two touches)
      if (drawToolRef.current && (e.touches.length < 2 || penNear())) return
      if (e.touches.length >= 2) {
        // Two fingers = pinch. preventDefault stops native panning/zooming so
        // we keep receiving moves; a stray swipe/drag in progress is dropped.
        e.preventDefault()
        swipe.edge = null
        annotDragRef.current = null
        setDragGhost(null)
        if (pinch.active) two.swap(e.touches)
        else beginPinchSegment(e.touches)
        return
      }
      const t = e.touches[0]
      // Single finger on a movable annotation arms the same drag the mouse
      // path uses; preventDefault suppresses scrolling AND compat mouse events.
      // A note is a small icon one aims at. Anything else must be SELECTED
      // first (a tap): a page of handwriting is there to be scrolled, and a
      // swipe that began on a word moved the word.
      if (!annotsHiddenRef.current) {
        const pageEl = (e.target as HTMLElement | null)?.closest?.('.pdf-page') as HTMLElement | null
        if (pageEl) {
          const pageNumber = Number(pageEl.dataset.page)
          const [hx, hy] = pagePointFromClientRef.current(t.clientX, t.clientY, pageEl)
          const hit = annotationHitTest(annotsRef.current.get(pageNumber) ?? [], hx, hy)
          const sel = selectedRef.current
          const aimedAt = hit?.type === 'note' || (sel?.pageNumber === pageNumber && sel.localId === hit?.id)
          if (hit && aimedAt && isMovableAnnotation(hit) && hit.quads[0]) {
            e.preventDefault()
            annotDragRef.current = {
              pageNumber,
              record: hit,
              startClientX: t.clientX,
              startClientY: t.clientY,
              moved: false,
              scale: scaleOfPageElRef.current(pageEl),
              rotation: rotationOfPageElRef.current(pageEl),
              pane: paneOfEl(pageEl)
            }
            return
          }
        }
      }
      // Edge starts arm a swipe-in: left/right open the panels, top reveals a
      // tucked toolbar. preventDefault so the browser doesn't claim the scroll.
      const rect = el.getBoundingClientRect()
      const fromLeft = t.clientX - rect.left
      const fromRight = rect.right - t.clientX
      const fromTop = t.clientY - rect.top
      if (immersiveRef.current && !toolbarPinned && fromTop <= EDGE) {
        swipe.edge = 'top'
      } else if (fromLeft <= EDGE) {
        swipe.edge = 'left'
      } else if (fromRight <= EDGE) {
        swipe.edge = 'right'
      } else {
        swipe.edge = null
        return
      }
      e.preventDefault()
      swipe.x = t.clientX
      swipe.y = t.clientY
      swipe.done = false
    }

    const onTouchMove = (e: TouchEvent): void => {
      if (pinch.active && e.touches.length >= 2) {
        e.preventDefault()
        const g = gestureRef.current
        const inner = innerRef.current
        if (!g || !inner) return
        const { factor, dx, dy } = two.move(e.touches)
        const target = clamp(
          scaleRef.current * factor,
          ZOOM_MIN,
          ZOOM_MAX
        )
        g.factor = target / scaleRef.current
        inner.style.transform = `scale(${g.factor})`
        scrollWith(el, g, dx, dy)
        // Long pinches blur (CSS-scaled canvas) — commit mid-gesture and start
        // a fresh segment, exactly like the wheel path.
        if (g.factor > 1.3 || g.factor < 1 / 1.3) {
          commitGestureRef.current(false)
          beginPinchSegment(e.touches, true)
        }
        return
      }
      if (annotDragRef.current) e.preventDefault() // pointermove drives the ghost
      if (swipe.edge && !swipe.done && e.touches.length === 1) {
        e.preventDefault()
        const t = e.touches[0]
        const dx = t.clientX - swipe.x
        const dy = t.clientY - swipe.y
        if (swipe.edge === 'top' && dy > 36 && Math.abs(dx) < 48) {
          swipe.done = true
          revealToolbarTouch()
        } else if (swipe.edge === 'left' && dx > 48 && Math.abs(dy) < 40) {
          swipe.done = true
          setTocPinned(true)
        } else if (swipe.edge === 'right' && dx < -48 && Math.abs(dy) < 40) {
          swipe.done = true
          setAiPinned(true)
        }
      }
    }

    const onTouchEnd = (e: TouchEvent): void => {
      if (pinch.active && e.touches.length < 2) {
        pinch.active = false
        commitGestureRef.current()
      } else if (pinch.active) two.swap(e.touches)
      if (e.touches.length === 0) swipe.edge = null
    }

    el.addEventListener('touchstart', onTouchStart, { passive: false })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchEnd)
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [active, toolbarPinned, revealToolbarTouch])

  // ---------- Annotation + context menu ----------

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600)
  }, [])

  // The split document could not open (encrypted, broken): say why and hand
  // the close back to App. Late-bound because showToast is declared here while
  // the session hook runs far above.
  onSplitDocFailedRef.current = (message: string) => {
    showToast(message)
    onRequestCloseSplitDocRef.current?.()
  }

  // ---------- Rotation + spread (view actions) ----------

  /** The fit-mode scale for a hypothetical rotation/spread, or null when the
   *  zoom is 'custom' (left untouched). Reads live refs so it can be computed
   *  with the NEXT rotation/spread before the state has committed. */
  const computeFitScale = useCallback(
    (rot: ViewRotation, spr: boolean, cov: boolean): number | null => {
      const el = containerRef.current
      const s = sizesRef.current
      if (!el || fitModeRef.current === 'custom' || s.length === 0 || el.clientWidth === 0)
        return null
      // Reference row: the first PAIR the layout will show — with the cover
      // alone that is pages 2-3, not the lone cover, or fit-width computed
      // against the narrow cover row would overflow on every pair.
      const row = spr ? spreadRow(cov && s.length > 1 ? 1 : 0, s.length, cov) : [0]
      const v0 = viewSize(s[row[0]].w, s[row[0]].h, rot)
      let dw = v0.w
      let dh = v0.h
      if (row.length > 1) {
        const v1 = viewSize(s[row[1]].w, s[row[1]].h, rot)
        dw = v0.w + v1.w + SPREAD_GAP
        dh = Math.max(v0.h, v1.h)
      }
      const fitW = (el.clientWidth - SIDE_PAD) / dw
      const fitH = (el.clientHeight - PAD_TOP - PAD_BOTTOM) / dh
      return clamp(fitModeRef.current === 'width' ? fitW : Math.min(fitW, fitH), ZOOM_MIN, ZOOM_MAX)
    },
    []
  )

  /** Re-anchor the reading position across a rotation/spread relayout: capture
   *  the current page + fractional offset into restoreRef so the same spot is
   *  scrolled back after the layout rebuilds (batched with the state change so
   *  it happens in one relayout — pinch anchor stays cleared, no jump). */
  const reanchorFor = useCallback(
    (rot: ViewRotation, spr: boolean, cov: boolean): void => {
      const cur = computeCurrent()
      pendingAnchorRef.current = null
      const nextScale = computeFitScale(rot, spr, cov)
      if (nextScale !== null) setScale(nextScale)
      if (cur) {
        restoreRef.current = {
          page: cur.page,
          offset: cur.offset,
          zoom: nextScale ?? scaleRef.current,
          rotation: rot,
          spread: spr,
          coverPage: cov
        }
      }
    },
    [computeCurrent, computeFitScale]
  )

  /** Rotate the column being worked in. Per column, because the point of the
   *  split is often exactly this: hold a landscape-printed table upright on one
   *  side while the prose stays readable on the other. The second column keeps
   *  its own orientation in session state; the first column's is the one
   *  persisted with the reading position. */
  const rotateView = useCallback(
    (dir: 1 | -1) => {
      const pane = activePaneRef.current
      const from = pane === 'b' ? paneBRotationRef.current : rotationRef.current
      const next = ((((from + dir * 90) % 360) + 360) % 360) as ViewRotation
      // Draw tools assume an un-rotated page. PdfPage refuses to mount a draw
      // layer on a rotated column anyway, so only disarm when the column you are
      // actually drawing in is the one going crooked.
      if (next !== 0 && pane === activePaneRef.current) {
        setActiveTool((tool) => {
          if (tool) showToast(t('viewer.rotatedToolsOff'))
          return null
        })
        setFreeTextDraft(null)
      }
      if (pane === 'b') {
        setPaneBRotation(next)
        return
      }
      reanchorFor(next, spreadRef.current, coverPageRef.current)
      setRotation(next)
      schedulePositionSave()
    },
    [reanchorFor, showToast, schedulePositionSave]
  )

  const toggleSpread = useCallback(() => {
    // Suspended while split (see spreadPref): the toolbar greys the toggle
    // out, this catches the keymap route. Only the first column can be active
    // outside a split, so the choice below is always the first column's.
    if (splitOpenRef.current) return
    const next = !spreadPrefRef.current
    // Entering two-page view from a custom (manual) zoom: switch to fit-page so
    // BOTH pages become visible. Without this the single-page zoom is kept and
    // the spread overflows the viewport, showing only part of it. (An existing
    // fit-width/fit-page mode already re-fits itself for the pair below.)
    if (next && fitModeRef.current === 'custom') {
      fitModeRef.current = 'page'
      setFitMode('page')
    }
    reanchorFor(rotationRef.current, next, coverPageRef.current)
    setSpreadPref(next)
    schedulePositionSave()
  }, [reanchorFor, schedulePositionSave])

  /** «Bla side for side» (issue #29). One preference for every document, so
   *  it goes to the settings; each mounted viewer — this one and the tabs
   *  behind it — follows from there, holding its own page (the paged-switch
   *  effect above). */
  const togglePaged = useCallback(() => {
    onSettingsChange({ pagedView: !settingsRef.current.pagedView })
  }, [onSettingsChange])

  /** The spread's cover sub-option (page 1 alone). Per column like spread
   *  itself; only meaningful while the column's spread is on, which is why the
   *  toolbar disables the toggle otherwise. */
  const toggleCoverPage = useCallback(() => {
    if (activePaneRef.current === 'b') {
      setPaneBCover((c) => !c)
      return
    }
    const next = !coverPageRef.current
    reanchorFor(rotationRef.current, spreadRef.current, next)
    setCoverPage(next)
    schedulePositionSave()
  }, [reanchorFor, schedulePositionSave])

  /** Tool selection guarded by rotation — draw tools are off while the column
   *  you would draw in is rotated (each column has its own orientation). */
  const selectTool = useCallback(
    (tool: DrawToolType | null) => {
      const rot =
        activePaneRef.current === 'b' ? paneBRotationRef.current : rotationRef.current
      if (tool && rot !== 0) {
        showToast(t('viewer.rotatedToolsOff'))
        return
      }
      if (tool && xfaOf(activePaneRef.current)) {
        showToast(t('viewer.xfaToolsOff'))
        return
      }
      setActiveTool(tool)
      if (tool) setMarkupTool(null) // freehand and text-markup tools are exclusive
      if (tool) setHandTool(false)
    },
    [showToast, xfaOf]
  )

  /** Arm/disarm a text-markup tool. Turning one on clears any freehand tool so
   *  the two modes never fight over the pointer. */
  const selectMarkupTool = useCallback(
    (type: MarkupToolType | null) => {
      if (type && xfaOf(activePaneRef.current)) {
        showToast(t('viewer.xfaToolsOff'))
        return
      }
      if (type) setActiveTool(null)
      if (type) setHandTool(false)
      setMarkupTool(type)
    },
    [showToast, xfaOf]
  )

  /** Arm/disarm the hand tool. Arming it puts every marking tool down, so
   *  a press on the page can mean one thing. */
  const toggleHandTool = useCallback(() => {
    const on = !handToolRef.current
    setHandTool(on)
    if (on) {
      setActiveTool(null)
      setMarkupTool(null)
    }
  }, [])

  /** The note tool's arm/disarm, and the snip tool's — the same read-only
   *  refusal as the other tools, said in words rather than by a dead button. */
  const toggleNotePlacing = useCallback(() => {
    if (xfaDocRef.current) {
      showToast(t('viewer.xfaToolsOff'))
      return
    }
    setNotePlacing((v) => !v)
  }, [showToast])
  const armSnip = useCallback(
    (target: 'quick' | 'chat') => {
      // A snip is a picture of the page canvas — blank under an XFA form
      if (xfaDocRef.current) {
        showToast(t('viewer.xfaToolsOff'))
        return
      }
      // «Kopier bilde» is the SAME full-window overlay; two of them up at once
      // would put the second one's hint over the first and hand the drag to
      // whichever mounted last.
      const arm = (): void => {
        disarmImageGrab()
        setSnip({ target })
      }
      // The composer's own button is already off for a text-only model
      if (target === 'chat') return arm()
      void checkSnipModel().then((why) => (why ? showToast(why) : arm()))
    },
    [showToast, disarmImageGrab, checkSnipModel]
  )

  // Hide all annotations (clean reading view) — hit-testing pauses too so
  // invisible annotations can't swallow clicks or show tooltips
  const [annotsHidden, setAnnotsHidden] = useState(false)
  const annotsHiddenRef = useRef(annotsHidden)
  annotsHiddenRef.current = annotsHidden

  // «Behold bildefarger» resolved against the theme actually showing: the
  // setting is night-only by meaning, so light themes render nothing extra
  // even while the preference stays saved for the next night session
  const keepImageColors = settings.nightKeepImages && look.inverted

  // ---------- Save model (dirty = unsaved draft exists) ----------

  const [dirty, setDirty] = useState(false)
  const markDirtyRef = useRef<() => void>(() => {})
  markDirtyRef.current = () => setDirty(true)

  /** Browser/extension: the bytes the last in-place save wrote, so the
   *  sidebar's document drag hands over the document as last saved rather than
   *  as loaded (doc-drag.ts). Null until the first save; the payload's own
   *  bytes stand in. A remount (new path or epoch) starts over. */
  const lastSavedBytesRef = useRef<Uint8Array | null>(null)
  const docDrag = useDocumentDrag(payload.path, payload.name, () => lastSavedBytesRef.current ?? payload.data)

  /** This viewer's identity on the intra-window doc bus — its own writes must
   *  never bounce back as a reload (mirrors how main only notifies OTHER
   *  windows). See local-doc-events.ts. */
  const docEventSenderRef = useRef<symbol>(Symbol('pdf-viewer'))
  const emitDocChanged = useCallback(
    () => emitLocalDocEvent(payload.path, 'changed', docEventSenderRef.current),
    [payload.path]
  )

  // Mirror the dirty flag up to App from an effect. Calling onDirtyChange
  // inside the setDirty updater looked equivalent, but React runs updaters
  // DURING render — updating App mid-render trips "Cannot update a component
  // while rendering a different component". App's setTabDirty bails on
  // unchanged values, so this can't ping-pong.
  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  // A leftover draft from a previous session is loaded silently — surface it
  useEffect(() => {
    let stale = false
    void bridge.docIsDirty(payload.path).then((isDirty) => {
      if (stale || !isDirty) return
      setDirty(true)
      if (!draftOnScreen) showToast(t('viewer.recovered'))
    })
    return () => {
      stale = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload.path])

  // ---------- Page bookmarks ----------
  //
  // A view-layer list per file, kept next to the reading position and never
  // written into the PDF. Held in page order so the sidebar and the B key agree
  // on what "the next one" is without either sorting.
  const [bookmarks, setBookmarks] = useState<DocBookmark[]>([])
  const bookmarksRef = useRef(bookmarks)
  bookmarksRef.current = bookmarks

  useEffect(() => {
    let stale = false
    void bridge.getBookmarks(payload.path).then((list) => {
      if (!stale) setBookmarks(sanitizeBookmarks(list))
    })
    return () => {
      stale = true
    }
  }, [payload.path])

  /** Write through immediately: the list is a handful of small objects, so a
   *  debounce would only add a window in which a crash loses the last click. */
  const persistBookmarks = useCallback(
    (next: DocBookmark[]) => {
      setBookmarks(next)
      bridge.setBookmarks(payload.path, next)
    },
    [payload.path]
  )

  const toggleBookmark = useCallback(
    (page: number) => {
      const existing = bookmarksRef.current.find((b) => b.page === page)
      if (existing) {
        // Its children, if any, move up to where it was (issue #43)
        persistBookmarks([...removeBookmark(bookmarksRef.current, page)])
        showToast(t('viewer.bookmarkRemoved', { page }))
        return
      }
      persistBookmarks(
        [...bookmarksRef.current, { page, label: '', createdAt: Date.now() }].sort(
          (a, b) => a.page - b.page
        )
      )
      showToast(t('viewer.bookmarkAdded', { page }))
    },
    [persistBookmarks, showToast]
  )

  const renameBookmark = useCallback(
    (page: number, label: string) => {
      persistBookmarks(bookmarksRef.current.map((b) => (b.page === page ? { ...b, label } : b)))
    },
    [persistBookmarks]
  )

  // Nesting (issue #43): pure rules in src/shared/bookmarks.ts; the list on
  // disk stays flat and page-ordered
  const indentBookmarkAt = useCallback(
    (page: number) => {
      const next = indentBookmark(bookmarksRef.current, page)
      if (next !== bookmarksRef.current) persistBookmarks([...next])
    },
    [persistBookmarks]
  )
  const outdentBookmarkAt = useCallback(
    (page: number) => {
      const next = outdentBookmark(bookmarksRef.current, page)
      if (next !== bookmarksRef.current) persistBookmarks([...next])
    },
    [persistBookmarks]
  )
  const toggleBookmarkCollapsed = useCallback(
    (page: number) => persistBookmarks([...toggleCollapsed(bookmarksRef.current, page)]),
    [persistBookmarks]
  )

  /** «Lag bokmerke» from the selection menu (issue #39): a bookmark on the
   *  page named by the selected text. One bookmark per page is the list's
   *  rule, so a page that already has one gets the new name instead. */
  const bookmarkWithLabel = useCallback(
    (page: number, label: string) => {
      const existing = bookmarksRef.current.find((b) => b.page === page)
      if (existing) {
        persistBookmarks(bookmarksRef.current.map((b) => (b.page === page ? { ...b, label } : b)))
        showToast(t('viewer.bookmarkRenamed', { page }))
        return
      }
      persistBookmarks(
        [...bookmarksRef.current, { page, label, createdAt: Date.now() }].sort((a, b) => a.page - b.page)
      )
      showToast(t('viewer.bookmarkAdded', { page }))
    },
    [persistBookmarks, showToast]
  )

  /** saveDocumentAs, defined below — a read-only original sends Save there */
  const saveDocumentAsRef = useRef<() => Promise<void>>(async () => {})
  const saveDocument = useCallback(async () => {
    // The file may have changed outside the app since editing began — an
    // in-place save would silently clobber that external update. Ask first;
    // App runs the same menu as re-opening a stale path and (unless
    // cancelled) reloads this tab with the fresh bytes, so there is nothing
    // left for this call to save either way.
    if (await bridge.docWasModifiedExternally(payload.path)) {
      await onExternalSaveConflict(payload.path, payload.name)
      return
    }
    // Electron writes annotation changes back to the file in place via the
    // in-process engine.
    if (isElectron) {
      const result = await bridge.docSave(payload.path)
      if (result && 'error' in result) {
        showToast(t('viewer.saveFailed', { error: errorText(result) }))
        return
      }
      if (result && 'verdict' in result) {
        if (result.verdict === 'copy') await saveDocumentAsRef.current()
        return
      }
      setDirty(false)
      // The draft is retired — another viewer of this path in THIS window
      // (a split pane) must clear its dirty flag too, like another window would
      emitLocalDocEvent(payload.path, 'draft-ended', docEventSenderRef.current)
      showToast(t('viewer.saved'))
      return
    }
    // Browser/extension: the engine's live document already carries every
    // annotation edit (create/update/delete — session AND pre-existing file
    // annotations). Serialize it, then overwrite the local file if it was
    // opened from disk, or save-picker/download for a URL-opened PDF.
    const bytes = await browserCurrentBytes(payload.path)
    if (!bytes) {
      showToast(t('viewer.saveFailed', { error: t('viewer.docNotOpen') }))
      return
    }
    const result = await bridge.saveDocumentBytes(payload.path, payload.name, bytes)
    if (!result) return // user cancelled the location picker
    if ('error' in result) {
      showToast(t('viewer.saveFailed', { error: errorText(result) }))
      return
    }
    lastSavedBytesRef.current = bytes
    setDirty(false)
    emitLocalDocEvent(payload.path, 'draft-ended', docEventSenderRef.current)
    showToast(t('viewer.saved'))
  }, [payload.path, payload.name, payload.data, showToast, onExternalSaveConflict])

  // Save a copy to a user-chosen location. Electron pulls the current bytes
  // (draft-or-original) from `path`; the browser serializes its live document
  // so the copy carries annotation edits — parity with the desktop draft.
  // On desktop the copy is then ADOPTED: the tab switches to the new file at
  // the same reading position, because saving a copy almost always means
  // "keep the original untouched, continue working in the copy". The browser
  // cannot reopen a file it just downloaded, so it keeps the toast-only flow.
  /** «Eksporter med kommentarer i margen»: a copy where every page is widened
   *  and the margin view's cards are baked in as real annotations (see
   *  src/shared/margin-export.ts). Runs the wasm engine in the renderer on all
   *  platforms — an explicit export may pay the cost the annotate path avoids
   *  on desktop. The original document is untouched. */
  const exportMarginNotes = useCallback(async () => {
    const cards: MarginExportCard[] = []
    for (const [pageNumber, list] of annotsRef.current) {
      for (const a of marginCardAnnotations(list)) {
        const text = (a.contents ?? '').trim()
        if (!text) continue // an empty note has nothing to print
        const anchor = quadsUnion(a.quads)
        cards.push({ pageIndex: pageNumber - 1, anchorY: anchor.y, anchor, text, color: a.color })
      }
    }
    if (cards.length === 0) {
      showToast(t('margin.exportEmpty'))
      return
    }
    if (payload.data.byteLength > WASM_SAFE_LIMIT) {
      showToast(t(isElectron ? 'engine.doc-too-large' : 'engine.doc-too-large-browser'))
      return
    }
    // Current bytes, draft included: main resolves the draft behind readFile
    // on desktop; browser/extension serialize the live in-memory doc.
    let bytes: Uint8Array | null
    if (isElectron) {
      const res = await bridge.readFile(payload.path)
      bytes = 'error' in res ? null : res.data
    } else {
      bytes = (await browserCurrentBytes(payload.path)) ?? payload.data.slice()
    }
    if (!bytes) {
      showToast(t('viewer.saveFailed', { error: t('margin.exportReadFailed') }))
      return
    }
    const { native, wrapped } = await getEngineWithRaw()
    // The copy's margin lands on the side the margin VIEW uses — one setting,
    // one mental model, chosen in the same menu as the export itself.
    const out = await buildMarginCopy(
      native,
      wrapped,
      bytes,
      cards,
      undefined,
      marginViewRef.current.side,
      settingsRef.current.annotAuthor.trim() || undefined,
      // The bytes above are the CURRENT document — still encrypted, because both
      // the draft and the engine's own rewrite keep the encryption.
      docPasswordRef.current,
      // A card printed on another page than its anchor's (the page's comments
      // were taller than the page) says so, in the reader's language.
      (page, how) => t(how === 'cut' ? 'margin.exportContinued' : 'margin.exportMoved', { page })
    )
    if (!(out instanceof Uint8Array)) {
      showToast(t('viewer.saveFailed', { error: errorText(out) }))
      return
    }
    const base = payload.name.replace(/\.pdf$/i, '')
    const result = await bridge.saveFileAs(`${base}${t('margin.exportSuffix')}.pdf`, out)
    if (!result) return // user cancelled the dialog
    if ('error' in result) {
      showToast(t('viewer.saveFailed', { error: errorText(result) }))
      return
    }
    showToast(t('margin.exportDone'))
  }, [payload.name, payload.path, payload.data, showToast])

  const saveDocumentAs = useCallback(async () => {
    const bytes = isElectron ? payload.data.slice() : ((await browserCurrentBytes(payload.path)) ?? payload.data.slice())
    const result = await bridge.saveFileAs(payload.name, bytes, payload.path)
    if (!result) return // user cancelled the dialog
    if ('error' in result) {
      showToast(t('viewer.saveFailed', { error: errorText(result) }))
      return
    }
    if (isElectron) {
      // Seed the copy's reading position so the swapped-in viewer opens at
      // the exact spot the user is looking at now
      const current = computeCurrent()
      if (current)
        bridge.setPosition(result.path, {
          ...current,
          zoom: scaleRef.current,
          rotation: rotationRef.current,
          spread: spreadPrefRef.current,
          coverPage: coverPageRef.current
        })
      onSavedAs(result.path)
      return
    }
    showToast(t('viewer.savedCopy'))
  }, [payload.name, payload.data, payload.path, showToast, computeCurrent, onSavedAs])
  saveDocumentAsRef.current = saveDocumentAs

  /** Annotation writes awaiting their IPC round trip. A cross-window reload
   *  must not land while one is open — see the sync effect below. */
  const pendingWritesRef = useRef(0)

  /** Immutably patch one page's annotation list */
  const mutatePage = useCallback(
    (pageNumber: number, fn: (list: PageAnnotation[]) => PageAnnotation[]) => {
      setAnnots((prev) => {
        const next = new Map(prev)
        const list = fn(prev.get(pageNumber) ?? [])
        if (list.length > 0) next.set(pageNumber, list)
        else next.delete(pageNumber)
        return next
      })
    },
    []
  )

  /** Everything an engine write needs, resolved per DOCUMENT: the tab's own
   *  (state, path, reload — exactly what the helpers always used) or the split
   *  column's session. Returns null when a 'split' handle outlives its session
   *  (the column closed mid-flight) — callers drop the operation rather than
   *  write into the wrong file. */
  const docCtxFor = useCallback(
    (doc: DocId | undefined) => {
      if (doc === 'split') {
        const session = sessionBRef.current
        if (!session) return null
        return {
          path: session.path,
          mutatePage: session.mutatePage,
          markDirty: session.markDirty,
          reload: session.reload,
          annotsOf: (pageNumber: number) => session.annots.get(pageNumber) ?? [],
          emitChanged: () => emitLocalDocEvent(session.path, 'changed', session.sender)
        }
      }
      return {
        path: payload.path,
        mutatePage,
        markDirty: () => markDirtyRef.current(),
        reload: reloadDocument,
        annotsOf: (pageNumber: number) => annotsRef.current.get(pageNumber) ?? [],
        emitChanged: emitDocChanged
      }
    },
    [payload.path, mutatePage, reloadDocument, emitDocChanged]
  )

  // Annotations are identified across undo/redo cycles by a mutable handle:
  // re-creating an annotation gives it a NEW PDF object number, and a document
  // reload regenerates local ids — the handle tracks both.
  const matchesHandle = useCallback(
    (r: PageAnnotation, handle: AnnotHandle): boolean =>
      (handle.fileId !== null && r.fileId === handle.fileId) || r.id === handle.localId,
    []
  )

  const findRecord = useCallback(
    (handle: AnnotHandle): PageAnnotation | null =>
      (docCtxFor(handle.doc)?.annotsOf(handle.pageNumber) ?? []).find((r) =>
        matchesHandle(r, handle)
      ) ?? null,
    [matchesHandle, docCtxFor]
  )

  /** A rejected write and an {error} result mean the same thing to the user:
   *  the mark never reached the file. The three engine* helpers below normalise
   *  rejections into {error} so every caller stays on one path — most of them
   *  only `void` these calls, so an escaping rejection would leave the
   *  optimistic mark on screen with nothing said and no rollback. */
  const asWriteError = useCallback(
    (err: unknown): FileError => ({ error: err instanceof Error ? err.message : String(err) }),
    []
  )

  /** Add + persist an annotation (used by user actions, redo-create, undo-delete) */
  const engineCreate = useCallback(
    async (handle: AnnotHandle, snapshot: PageAnnotation) => {
      const ctx = docCtxFor(handle.doc)
      if (!ctx) return
      const record: PageAnnotation = {
        ...snapshot,
        id: handle.localId,
        fileId: null,
        source: 'session'
      }
      ctx.mutatePage(handle.pageNumber, (list) => [...list, record])
      pendingWritesRef.current += 1
      const result = await bridge
        .annotate({
          path: ctx.path,
          pageIndex: handle.pageNumber - 1,
          type: snapshot.type,
          quads: snapshot.quads,
          color: snapshot.color,
          opacity: snapshot.opacity,
          contents: snapshot.contents,
          author: snapshot.author,
          strokes: snapshot.strokes,
          pressures: snapshot.pressures,
          width: snapshot.width,
          fontSize: snapshot.fontSize,
          font: snapshot.font,
          blend: snapshot.blend,
          // A stamp's picture goes to the engine as raw PNG bytes; the record
          // keeps the data URL, which is what the overlay can paint.
          image: snapshot.imageUrl ? dataUrlToBytes(snapshot.imageUrl) : undefined
        })
        .catch(asWriteError)
        .finally(() => {
          pendingWritesRef.current -= 1
        })
      if ('error' in result) {
        showToast(t('viewer.annotSaveFailed', { error: errorText(result) }))
        ctx.mutatePage(handle.pageNumber, (list) => list.filter((r) => r.id !== handle.localId))
      } else {
        handle.fileId = result.id
        ctx.markDirty()
        ctx.emitChanged()
        ctx.mutatePage(handle.pageNumber, (list) =>
          list.map((r) => (r.id === handle.localId ? { ...r, fileId: result.id } : r))
        )
      }
    },
    [docCtxFor, showToast, asWriteError]
  )

  /** The delete write itself, with no opinion about how to report it. Split out
   *  of engineDelete because one mark and a whole documentful differ only in
   *  that: deleting one reloads and toasts immediately, while "clear all" does
   *  each ONCE at the end — a hundred marks must not mean a hundred reloads. */
  const deleteOneAnnotation = useCallback(
    async (handle: AnnotHandle): Promise<{ failed: FileError | null; wasFilePainted: boolean }> => {
      const ctx = docCtxFor(handle.doc)
      if (!ctx) return { failed: null, wasFilePainted: false }
      const wasFilePainted = findRecord(handle)?.source === 'file'
      ctx.mutatePage(handle.pageNumber, (list) => list.filter((r) => !matchesHandle(r, handle)))
      // Never written to the file, so there is nothing to delete and nothing to
      // dirty — the optimistic removal above was the whole operation.
      if (handle.fileId === null) return { failed: null, wasFilePainted: false }
      pendingWritesRef.current += 1
      const result = await bridge
        .deleteAnnotation({
          path: ctx.path,
          pageIndex: handle.pageNumber - 1,
          id: handle.fileId
        })
        .catch(asWriteError)
        .finally(() => {
          pendingWritesRef.current -= 1
        })
      if ('error' in result) return { failed: result, wasFilePainted: false }
      ctx.markDirty()
      ctx.emitChanged()
      return { failed: null, wasFilePainted }
    },
    [docCtxFor, matchesHandle, findRecord, asWriteError]
  )

  const engineDelete = useCallback(
    async (handle: AnnotHandle) => {
      const { failed, wasFilePainted } = await deleteOneAnnotation(handle)
      if (failed) showToast(t('viewer.annotDeleteFailed', { error: errorText(failed) }))
      else if (wasFilePainted) void docCtxFor(handle.doc)?.reload(handle.pageNumber)
    },
    [deleteOneAnnotation, showToast, docCtxFor]
  )

  const engineChange = useCallback(
    async (handle: AnnotHandle, patch: AnnotPatch) => {
      const ctx = docCtxFor(handle.doc)
      if (!ctx) return
      const record = findRecord(handle)
      const wasFilePainted = record?.source === 'file'
      ctx.mutatePage(handle.pageNumber, (list) =>
        list.map((r) => (matchesHandle(r, handle) ? { ...r, ...patch } : r))
      )
      if (handle.fileId === null) {
        showToast(t('viewer.annotStillSaving'))
        return
      }
      // How a reshape's geometry travels is per-subtype (mirrors updateOn):
      // text markup sends the whole quad list (→ /QuadPoints); ink/line/arrow
      // send strokes (→ /InkList, /L); box types send quads[0] as the new rect.
      // A translate sends only the delta — the engine shifts its own geometry.
      const markup = record ? isTextMarkup(record) : false
      const reshapeQuads = patch.translate ? undefined : patch.quads
      const reshapeStrokes = patch.translate ? undefined : patch.strokes
      pendingWritesRef.current += 1
      const result = await bridge
        .updateAnnotation({
          path: ctx.path,
          pageIndex: handle.pageNumber - 1,
          id: handle.fileId,
          color: patch.color,
          contents: patch.contents,
          font: patch.font,
          fontSize: patch.fontSize,
          rect: markup ? undefined : reshapeQuads?.[0],
          quads: markup ? reshapeQuads : undefined,
          strokes: reshapeStrokes,
          translate: patch.translate
        })
        .catch(asWriteError)
        .finally(() => {
          pendingWritesRef.current -= 1
        })
      if ('error' in result) showToast(t('viewer.annotChangeFailed', { error: errorText(result) }))
      else {
        ctx.markDirty()
        ctx.emitChanged()
        // 'file' annots are painted by pdf.js from the file — refresh the canvas
        if (
          wasFilePainted &&
          (patch.color ||
            patch.quads ||
            patch.strokes ||
            patch.translate ||
            patch.font !== undefined ||
            patch.fontSize !== undefined)
        ) {
          void ctx.reload(handle.pageNumber)
        }
      }
    },
    [docCtxFor, matchesHandle, findRecord, showToast, asWriteError]
  )

  // Another window annotated the same file. Both windows write into the ONE
  // draft main keeps per path, so the draft — not a replayed patch — is the
  // truth: re-open the document from it and the two views converge exactly on
  // what a Save from either window would produce. reloadDocument keeps the old
  // canvases up until the new ones are ready, so this is visually quiet.
  //
  // Debounced because a burst of strokes in the other window would otherwise
  // ask for a reload per stroke. The window also becomes dirty: a draft now
  // exists, and closing must offer to save it whichever window you close.
  const remoteReloadRef = useRef<number | null>(null)
  useEffect(() => {
    const arm = (): void => {
      if (remoteReloadRef.current) window.clearTimeout(remoteReloadRef.current)
      remoteReloadRef.current = window.setTimeout(() => {
        remoteReloadRef.current = null
        // Never reload on top of our OWN in-flight write: engineCreate adds the
        // record to state first and patches its file id in after the round trip,
        // so a reload landing in between would drop a mark the user just made
        // (it may not be in the file yet either). Wait for the write to settle.
        if (pendingWritesRef.current > 0) {
          arm()
          return
        }
        void reloadDocument()
      }, 250)
    }
    const offChanged = bridge.onAnnotationsChangedElsewhere((path) => {
      if (path !== payload.path) return
      setDirty(true)
      arm()
    })
    // The other window ended the shared draft. On a Save the work is on disk, on
    // a discard it is gone — either way THIS window has nothing left to save, and
    // saying otherwise would offer to save nothing (and, after a discard, keep
    // showing marks the document no longer has). Re-read the file for both: it
    // is the same bytes after a save and the reverted original after a discard.
    const offEnded = bridge.onDraftEndedElsewhere((path) => {
      if (path !== payload.path) return
      setDirty(false)
      arm()
    })
    // The intra-window sibling of the two above: the same document changed in
    // THIS window (another tab's split pane, or an app-level discard). Same
    // handling — the draft in main is the truth, re-read it — and own events
    // are ignored so a write never reloads the viewer that made it.
    const offLocal = onLocalDocEvent((path, kind, sender) => {
      if (path !== payload.path || sender === docEventSenderRef.current) return
      setDirty(kind === 'changed')
      arm()
    })
    return () => {
      offChanged()
      offEnded()
      offLocal()
    }
  }, [payload.path, reloadDocument])
  useEffect(
    () => () => {
      if (remoteReloadRef.current) window.clearTimeout(remoteReloadRef.current)
    },
    []
  )

  // ---------- Undo / redo ----------

  const { pushUndo, performUndoRedo, undoDepths, purgeDoc } = useUndoStack(
    engineCreate,
    engineDelete,
    engineChange
  )
  purgeUndoDocRef.current = purgeDoc

  // ---------- User-facing annotation actions ----------

  const persistAnnotation = useCallback(
    (
      pageNumber: number,
      type: AnnotationType,
      quads: PageRect[],
      color: [number, number, number],
      opacity: number,
      contents?: string,
      // Spread into a FRESH snapshot below, so present-and-undefined is
      // indistinguishable from absent — see the note on PageAnnotation.
      extras?: {
        strokes?: [number, number][][] | undefined
        pressures?: number[][] | undefined
        width?: number | undefined
        fontSize?: number | undefined
        /** freetext: the Standard-14 face it is set in */
        font?: PdfStandardFont | undefined
        blend?: 'multiply' | undefined
        imageUrl?: string | undefined
      },
      /** Which document the mark lands in. Default: the document of the pane
       *  being worked in — correct for every tool gesture, since the capture-
       *  phase pointerdown set activePane before the gesture began. */
      doc?: DocId
    ): AnnotHandle => {
      const handle: AnnotHandle = {
        pageNumber,
        localId: nextAnnotationId(),
        fileId: null,
        doc: doc ?? docOf(activePaneRef.current)
      }
      // Author = the user's own name from settings; empty writes no /T at all
      // (the app has no accounts, so a made-up default would just be noise in
      // other readers and in the exports)
      const author = settingsRef.current.annotAuthor.trim() || undefined
      const snapshot: PageAnnotation = {
        id: handle.localId,
        fileId: null,
        source: 'session',
        type,
        quads,
        color,
        opacity,
        contents,
        author,
        strokes: extras?.strokes,
        pressures: extras?.pressures,
        width: extras?.width,
        fontSize: extras?.fontSize,
        font: extras?.font,
        blend: extras?.blend,
        imageUrl: extras?.imageUrl
      }
      pushUndo({ kind: 'create', handle, snapshot })
      // A mark that was just made is shown: with the annotations hidden (H) it
      // would exist in the Merknader tab and nowhere on the page, neither seen
      // nor reachable by a click — nobody makes a mark to not see it
      if (annotsHiddenRef.current) setAnnotsHidden(false)
      // engineCreate puts the record in state synchronously and persists in
      // the background — returning the handle lets callers reference the new
      // annotation (e.g. open its popover) without waiting for the write.
      void engineCreate(handle, snapshot)
      return handle
    },
    [pushUndo, engineCreate, docOf]
  )

  const changeAnnotation = useCallback(
    // doc defaults to 'main': every non-main caller reaches a record through
    // tagged state (selection, popover, an armed drag) and passes it on.
    (pageNumber: number, record: PageAnnotation, patch: AnnotPatch, doc?: DocId) => {
      const handle: AnnotHandle = { pageNumber, localId: record.id, fileId: record.fileId, doc }
      const before: AnnotPatch = {}
      if (patch.color) before.color = record.color
      if (patch.contents !== undefined) before.contents = record.contents ?? ''
      // A box read back from a FILE carries no font (pdf.js paints those from
      // the appearance stream), so the undo value falls back to the same default
      // buildAnnotation uses — otherwise undoing a font change on such a box
      // would omit the key and leave the new face in place.
      if (patch.font !== undefined) before.font = record.font ?? TEXT_FONT_DEFAULT
      if (patch.fontSize !== undefined) before.fontSize = record.fontSize ?? FREETEXT_SIZE
      if (patch.quads) before.quads = record.quads
      if (patch.strokes) before.strokes = record.strokes
      if (patch.translate) before.translate = { dx: -patch.translate.dx, dy: -patch.translate.dy }
      pushUndo({ kind: 'change', handle, before, after: patch })
      void engineChange(handle, patch)
    },
    [pushUndo, engineChange]
  )

  const removeAnnotation = useCallback(
    (pageNumber: number, record: PageAnnotation, doc?: DocId) => {
      const handle: AnnotHandle = { pageNumber, localId: record.id, fileId: record.fileId, doc }
      pushUndo({ kind: 'delete', handle, snapshot: { ...record } })
      setAnnotPopover(null)
      setSelected((s) => (s && s.localId === record.id ? null : s))
      void engineDelete(handle)
    },
    [pushUndo, engineDelete]
  )

  /** Delete every annotation in the document as ONE undoable action.
   *
   *  Sequential rather than parallel on purpose: the engine serialises writes
   *  per path anyway, and a burst of concurrent deletes would only queue in a
   *  place where failures are harder to count. The reload — needed because
   *  pdf.js painted the marks that came from the file — waits until the end, as
   *  does the single summary toast; a document with fifty marks would otherwise
   *  reload fifty times and show fifty toasts of which the user sees the last. */
  const removeAllAnnotations = useCallback(async () => {
    const entries: UndoEntry[] = []
    const handles: AnnotHandle[] = []
    for (const [pageNumber, list] of annotsRef.current) {
      for (const record of list) {
        const handle: AnnotHandle = { pageNumber, localId: record.id, fileId: record.fileId }
        handles.push(handle)
        entries.push({ kind: 'delete', handle, snapshot: { ...record } })
      }
    }
    if (entries.length === 0) return
    pushUndo({ kind: 'batch', entries })
    setAnnotPopover(null)
    setSelected(null)
    let failed = 0
    let needsReload = false
    for (const handle of handles) {
      const outcome = await deleteOneAnnotation(handle)
      if (outcome.failed) failed += 1
      if (outcome.wasFilePainted) needsReload = true
    }
    // The toast names the undo key, which the reader may have rebound (or
    // unbound — then a variant says the same thing without naming a key)
    const undoKeys = shortcutLabel('edit.undo')
    showToast(
      failed !== 0
        ? t('viewer.annotsClearedPartly', { failed, total: handles.length })
        : undoKeys
          ? t('viewer.annotsCleared', { count: handles.length, keys: undoKeys })
          : t('viewer.annotsClearedNoKey', { count: handles.length })
    )
    if (needsReload) void reloadDocument()
  }, [pushUndo, deleteOneAnnotation, showToast, reloadDocument])

  // ---------- Freehand drawing ----------

  const completeStroke = useCallback(
    (pageNumber: number, points: [number, number][], pressures?: number[]) => {
      const tool = drawToolRef.current
      if (!tool || tool.type === 'eraser') return
      const quads = [inkQuad([points], tool.width)]
      void persistAnnotation(pageNumber, 'ink', quads, tool.color, tool.opacity, undefined, {
        strokes: [points],
        // Pen pressures (captured only for a real pen with the pen tool) ride
        // the whole way into the file — the engine bakes the varying width as
        // the appearance stream, or refuses rather than save it uniform.
        pressures: pressures && tool.type === 'pen' ? [pressures] : undefined,
        width: tool.width,
        // The marker is the freehand twin of a text highlight: multiply keeps
        // the text under the stroke black, live and in the saved file alike
        blend: tool.type === 'marker' ? 'multiply' : undefined
      })
    },
    [persistAnnotation]
  )

  const eraseAt = useCallback(
    // The eraser works in the pane being drawn in — which may be the split
    // column's other document
    (pageNumber: number, x: number, y: number, doc: DocId = docOf(activePaneRef.current)) => {
      const list = docCtxFor(doc)?.annotsOf(pageNumber) ?? []
      // Ink strokes first (path-precise hit), then the wider bbox pass. Scope
      // decides what the second pass may touch: 'draw' keeps the eraser to
      // marks made by hand (ink + shapes), which is what its tooltip has always
      // promised; 'all' extends it to highlights, notes and text boxes so a
      // wrongly-placed markup can be wiped instead of clicked and deleted.
      for (let i = list.length - 1; i >= 0; i--) {
        const record = list[i]
        if (record.type !== 'ink') continue
        if (inkHitTest(record, x, y, 4)) {
          removeAnnotation(pageNumber, record, doc)
          return
        }
      }
      const erasable =
        prefsRef.current.eraserScope === 'all'
          ? list
          : list.filter((a) => ERASER_DRAWN_TYPES.has(a.type))
      const hit = annotationAtPoint(erasable, x, y)
      if (hit) removeAnnotation(pageNumber, hit, doc)
    },
    [removeAnnotation, docOf, docCtxFor]
  )

  const completeShape = useCallback(
    (pageNumber: number, type: ShapeToolType, a: [number, number], b: [number, number]) => {
      const tool = drawToolRef.current
      if (!tool) return
      const isLine = type === 'line' || type === 'arrow'
      const quads = [
        isLine
          ? lineQuad(a, b, tool.width)
          : {
              x: Math.min(a[0], b[0]),
              y: Math.min(a[1], b[1]),
              w: Math.abs(b[0] - a[0]),
              h: Math.abs(b[1] - a[1])
            }
      ]
      void persistAnnotation(pageNumber, type, quads, tool.color, 1, undefined, {
        width: tool.width,
        strokes: isLine ? [[a, b]] : undefined
      })
    },
    [persistAnnotation]
  )

  /** The popover's clear-of rect for a mark — declared further down (it needs
   *  the page elements); reached from the click handlers above it by ref */
  const annotAvoidRectRef = useRef<
    (pageNumber: number, record: PageAnnotation) => { top: number; bottom: number; left: number } | null
  >(() => null)

  /** Re-open an existing FreeText box in the editor (double-click) so its text
   *  and box size can be changed after insertion; commit updates it in place. */
  const openFreeTextEditor = useCallback((pageNumber: number, record: PageAnnotation) => {
    const q = record.quads[0]
    if (!q) return
    setSelected(null)
    setAnnotPopover(null)
    setFreeTextDraft({
      pageNumber,
      x: q.x,
      y: q.y,
      clientX: 0,
      clientY: 0,
      w: q.w,
      h: q.h,
      editingId: record.id,
      // A handwritten note stores its text wrapped; the editor should show the
      // sentence the user wrote, not the line breaks the box happened to need.
      text: record.contents ?? '',
      color: record.color,
      fontSize: record.fontSize ?? FREETEXT_SIZE,
      font: record.font,
      pane: activePaneRef.current
    })
  }, [])

  const placeFreeText = useCallback(
    (pageNumber: number, x: number, y: number, clientX: number, clientY: number) => {
      // Pointerdown fires before the editor's blur: clicking outside an open
      // draft must commit it in place, never re-anchor it under the cursor.
      const editor = document.querySelector<HTMLTextAreaElement>('.freetext-editor')
      if (editor) {
        editor.blur()
        return
      }
      // Clicking an existing text box with the tool armed edits that box —
      // stacking a fresh draft on top of it is never what the user meant.
      // Its style menu opens beside it too (issue #53: with the tool armed the
      // menu was unreachable — only a click with NO tool raised it): colour,
      // face, size and delete apply to this box. A click in the menu commits
      // the editor's text first (its blur), then restyles the committed box.
      const doc = docOf(activePaneRef.current)
      const existing = annotationHitTest(
        (docCtxFor(doc)?.annotsOf(pageNumber) ?? []).filter((a) => a.type === 'freetext'),
        x,
        y
      )
      if (existing) {
        openFreeTextEditor(pageNumber, existing)
        setAnnotPopover({
          x: clientX,
          y: clientY,
          // Through a ref: the measurer is declared further down, and this
          // runs on a click, long after both exist
          avoid: annotAvoidRectRef.current(pageNumber, existing),
          pageNumber,
          localId: existing.id,
          doc
        })
        return
      }
      // The text starts at the click and its first line is centred on it
      // (issue #66) — the click is no longer the box's top-left corner
      const pref = prefsRef.current.text
      const at = freetextAnchor(x, y, pref.fontSize, pref.font)
      setFreeTextDraft({
        pageNumber,
        x: at.x,
        y: at.y,
        clientX,
        clientY,
        pane: activePaneRef.current
      })
    },
    [openFreeTextEditor, docCtxFor, docOf]
  )

  // Commit the editor with the box it hands back (page points); editing an
  // existing box resizes/edits it in place, otherwise a new FreeText is
  // created at that box.
  const saveFreeText = useCallback(
    async (text: string, box: PageRect) => {
      if (!freeTextDraft) return
      // The editor sizes itself to its text, but the box it hands back is
      // floored here too — never narrower than a word, never shorter than
      // the lines (the same floor the resize handles enforce)
      const fontSize = freeTextDraft.editingId
        ? freeTextDraft.fontSize ?? FREETEXT_SIZE
        : prefsRef.current.text.fontSize
      // Measured in the box's OWN face: Courier is far wider than Helvetica at
      // the same size, so measuring every box in one font would let a
      // monospaced one commit narrower than its own words.
      const font = freeTextDraft.editingId ? freeTextDraft.font : prefsRef.current.text.font
      const min = freetextMinSize(text, fontSize, box.w, font)
      const rect = { x: box.x, y: box.y, w: Math.max(box.w, min.w), h: Math.max(box.h, min.h) }
      // The draft carries its pane — the document is whatever that pane shows
      const doc = docOf(freeTextDraft.pane)
      if (freeTextDraft.editingId) {
        // A re-opened box keeps its OWN face and size; the tool's current ones
        // belong to the next box, not to this one.
        const record = (docCtxFor(doc)?.annotsOf(freeTextDraft.pageNumber) ?? []).find(
          (r) => r.id === freeTextDraft.editingId
        )
        if (record) {
          changeAnnotation(freeTextDraft.pageNumber, record, { quads: [rect], contents: text }, doc)
        }
        setFreeTextDraft(null)
        return
      }
      const pref = prefsRef.current.text
      const handle = persistAnnotation(
        freeTextDraft.pageNumber,
        'freetext',
        [rect],
        pref.color,
        1,
        text,
        { fontSize: pref.fontSize, font: pref.font },
        doc
      )
      setFreeTextDraft(null)
      // Text boxes are one-shot: unlike pen strokes, nobody places several in
      // a row, and a lingering armed tool blocks selecting/moving the new box
      setActiveTool((tool) => (tool === 'text' ? null : tool))
      // Select the fresh box so the frame + corner handles appear at once —
      // the affordance that says "this can be moved and resized" (Fredrik
      // never discovered it when the box just sat there as flat text)
      setSelected({ pageNumber: freeTextDraft.pageNumber, localId: handle.localId, doc })
    },
    [freeTextDraft, persistAnnotation, changeAnnotation, docCtxFor, docOf]
  )

  // Stable identities for PdfPage (fresh callbacks would re-render canvases)
  const drawActionsRef = useRef({
    stroke: completeStroke,
    erase: eraseAt,
    shape: completeShape,
    text: placeFreeText
  })
  drawActionsRef.current = {
    stroke: completeStroke,
    erase: eraseAt,
    shape: completeShape,
    text: placeFreeText
  }
  const onStrokeComplete = useCallback(
    (pageNumber: number, points: [number, number][], pressures?: number[]) =>
      drawActionsRef.current.stroke(pageNumber, points, pressures),
    []
  )
  const onEraseAt = useCallback(
    (pageNumber: number, x: number, y: number) => drawActionsRef.current.erase(pageNumber, x, y),
    []
  )
  const onShapeComplete = useCallback(
    (pageNumber: number, type: ShapeToolType, a: [number, number], b: [number, number]) =>
      drawActionsRef.current.shape(pageNumber, type, a, b),
    []
  )
  const onPlaceText = useCallback(
    (pageNumber: number, x: number, y: number, clientX: number, clientY: number) =>
      drawActionsRef.current.text(pageNumber, x, y, clientX, clientY),
    []
  )

  // Margin-view card actions — same stable-identity pattern as the draw
  // actions above (PdfPage is memoised; churn re-renders page canvases).
  const marginActionsRef = useRef({ change: changeAnnotation, remove: removeAnnotation })
  marginActionsRef.current = { change: changeAnnotation, remove: removeAnnotation }
  const onMarginCommit = useCallback((pageNumber: number, localId: string, text: string) => {
    const record = (annotsRef.current.get(pageNumber) ?? []).find((r) => r.id === localId)
    if (record) marginActionsRef.current.change(pageNumber, record, { contents: text })
  }, [])
  const onMarginSelect = useCallback((pageNumber: number, localId: string) => {
    setAnnotPopover(null)
    setSelected({ pageNumber, localId })
  }, [])
  const onMarginDelete = useCallback((pageNumber: number, localId: string) => {
    const record = (annotsRef.current.get(pageNumber) ?? []).find((r) => r.id === localId)
    if (record) marginActionsRef.current.remove(pageNumber, record)
  }, [])

  /** Selection rects per page, for every rendered page the selection touches.
   *  Walks BOTH panes — a selection lives in whichever pane the user dragged in,
   *  and each pane divides by its own scale. */
  const collectSelectionRects = useCallback((): {
    pageNumber: number
    rects: PageRect[]
    /** The document the selected page belongs to — pane B's own when it shows
     *  another file, so a markup lands in the file the words are in. */
    doc: DocId
  }[] => {
    const sel = window.getSelection()
    const out: { pageNumber: number; rects: PageRect[]; doc: DocId }[] = []
    if (!sel || sel.isCollapsed) return out
    for (const pageEl of allPageElsRef.current()) {
      // selectionRectsForPage divides client offsets by scale → VIEW-space
      // rects (the on-screen rotated frame). Convert to PAGE space before they
      // become annotation quads written to the file.
      const viewRects = selectionRectsForPage(sel, pageEl, scaleOfPageElRef.current(pageEl))
      if (!viewRects) continue
      const pageNumber = Number(pageEl.dataset.page)
      const doc = docOf(paneOfEl(pageEl))
      const size = (doc === 'split' ? sessionBRef.current?.sizes : sizesRef.current)?.[pageNumber - 1]
      const rot = rotationOfPageElRef.current(pageEl)
      const rects =
        size && rot !== 0
          ? // In reading order again: the last line is the topmost on a page
            // turned upside down, and the ends of a mark are read off the
            // first box and the last
            viewRects.map((r) => viewRectToPage(r, size.w, size.h, rot)).sort((a, b) => a.y - b.y || a.x - b.x)
          : viewRects
      // Safety net for the two-pane case: a DOM selection lives in exactly one
      // pane, and the panes never overlap on screen, so clipping against the
      // other pane's copy of the same page yields nothing. If that ever stops
      // holding, one page must still produce ONE markup, not two.
      if (out.some((o) => o.pageNumber === pageNumber && o.doc === doc)) continue
      out.push({ pageNumber, rects, doc })
    }
    return out
  }, [docOf])

  const applyMarkup = useCallback(
    (
      type: 'highlight' | 'underline' | 'strikeout' | 'squiggly',
      color: [number, number, number]
    ) => {
      const perPage = collectSelectionRects()
      setMenu(null)
      if (perPage.length === 0) return
      if (type === 'highlight') rememberCommentColor(color)
      // The user's opacity for this markup type — so a mark made from the
      // right-click menu and one made with the armed toolbar tool are the same
      // annotation, not two different-looking ones.
      const opacity = prefsRef.current.markup[type].opacity
      for (const { pageNumber, rects, doc } of perPage) {
        void persistAnnotation(pageNumber, type, rects, color, opacity, undefined, undefined, doc)
      }
      window.getSelection()?.removeAllRanges()
    },
    [collectSelectionRects, persistAnnotation]
  )


  // ------------------------------------------------------------------
  // «Kopier bilde» — a picture out of the page
  // ------------------------------------------------------------------

  /** The raster images on the pages currently on screen, as client-space
   *  boxes for the marquee overlay to outline. Built only while the tool is
   *  being armed: it costs one operator list per visible page, which is real
   *  worker time, and a reader who never exports a figure must not pay it. */
  const collectImageRegions = useCallback(async (): Promise<SnipClientRect[]> => {
    const out: SnipClientRect[] = []
    for (const el of allPageElsRef.current()) {
      const box = el.getBoundingClientRect()
      if (box.bottom < 0 || box.top > window.innerHeight || box.width < 1) continue
      const doc = pdfOfPageElRef.current(el)
      if (!doc) continue
      try {
        const page = await doc.getPage(Number(el.dataset.page))
        const rects = await pageImageRects(page, OPS as unknown as OpsTable)
        if (rects.length === 0) continue
        const viewport = page.getViewport({
          scale: scaleOfPageElRef.current(el),
          rotation: (page.rotate + rotationOfPageElRef.current(el)) % 360
        })
        for (const r of rects) {
          // All four corners through the viewport (intrinsic /Rotate + the
          // column's own rotation + scale in one map), then the AABB — the
          // same conversion PdfPage's colour overlay makes.
          const pts = [
            viewport.convertToViewportPoint(r.x0, r.y0),
            viewport.convertToViewportPoint(r.x1, r.y0),
            viewport.convertToViewportPoint(r.x0, r.y1),
            viewport.convertToViewportPoint(r.x1, r.y1)
          ]
          const xs = pts.map((pt) => pt[0])
          const ys = pts.map((pt) => pt[1])
          out.push({
            x: box.left + Math.min(...xs),
            y: box.top + Math.min(...ys),
            w: Math.max(...xs) - Math.min(...xs),
            h: Math.max(...ys) - Math.min(...ys)
          })
        }
      } catch {
        /* a page whose operator list will not build simply offers no outlines */
      }
    }
    return pickableBoxes(out)
  }, [])

  /** Arm the image marquee. Clears whatever the last one produced: two crops
   *  on screen at once would be two answers to one question. */
  const armImageGrab = useCallback(() => {
    setMenu(null)
    // A crop is a picture of the page canvas, and an XFA form paints none —
    // the same refusal every other tool gives there, in words.
    if (xfaDocRef.current) {
      showToast(t('viewer.xfaToolsOff'))
      return
    }
    setSnip(null) // one marquee at a time (see armSnip)
    setImageExport(null)
    setImageGrabRegions([])
    setImageGrab(true)
    imageGrabRunRef.current++
    const run = imageGrabRunRef.current
    void collectImageRegions().then((regions) => {
      // A second arming (or a disarm) while the worker was busy — those
      // outlines belong to a gesture that is over.
      if (imageGrabRunRef.current === run) setImageGrabRegions(regions)
    })
  }, [collectImageRegions, showToast])

  // A different document under the marquee means outlines measured against
  // pages that are gone, and a crop nobody asked this file for.
  useEffect(() => {
    disarmImageGrab()
    setImageExport(null)
  }, [pdf, disarmImageGrab])

  /** The marquee closed on a box (or a click took an outlined figure whole):
   *  re-render exactly that region offscreen and put the result in front of
   *  the reader. Rendered rather than captured from the on-screen canvas,
   *  which is low-res at fit-width and recoloured by the reading theme — a
   *  figure read in night mode must not come out of the app inverted. */
  const onImageGrabDone = useCallback(
    (grab: SnipClientRect) => {
      disarmImageGrab()
      // Pick the page with the largest overlap; clamp the box to it. Both
      // columns are candidates — a figure is grabbed wherever it is on screen.
      let best: { el: HTMLElement; area: number } | null = null
      for (const el of allPageElsRef.current()) {
        const r = el.getBoundingClientRect()
        const w = Math.min(grab.x + grab.w, r.right) - Math.max(grab.x, r.left)
        const h = Math.min(grab.y + grab.h, r.bottom) - Math.max(grab.y, r.top)
        if (w > 0 && h > 0 && (!best || w * h > best.area)) best = { el, area: w * h }
      }
      if (!best) return
      const pageEl = best.el
      const pageNumber = Number(pageEl.dataset.page)
      const docName = docNameOfPageElRef.current(pageEl)
      const doc = pdfOfPageElRef.current(pageEl)
      if (!doc) return
      const pr = pageEl.getBoundingClientRect()
      const cx = Math.max(grab.x, pr.left) - pr.left
      const cy = Math.max(grab.y, pr.top) - pr.top
      const cw = Math.min(grab.x + grab.w, pr.right) - Math.max(grab.x, pr.left)
      const ch = Math.min(grab.y + grab.h, pr.bottom) - Math.max(grab.y, pr.top)
      if (cw < 4 || ch < 4) return
      void (async () => {
        try {
          const page = await doc.getPage(pageNumber)
          const cur = scaleOfPageElRef.current(pageEl)
          const rotation = (page.rotate + rotationOfPageElRef.current(pageEl)) % 360
          // The crop back in PDF user space, which is where the image regions
          // live and the only space the two can be compared in.
          const at = page.getViewport({ scale: cur, rotation })
          const corners = [
            at.convertToPdfPoint(cx, cy),
            at.convertToPdfPoint(cx + cw, cy),
            at.convertToPdfPoint(cx, cy + ch),
            at.convertToPdfPoint(cx + cw, cy + ch)
          ]
          const uxs = corners.map((c) => c[0])
          const uys = corners.map((c) => c[1])
          const userBox: UserRect = {
            x0: Math.min(...uxs),
            y0: Math.min(...uys),
            x1: Math.max(...uxs),
            y1: Math.max(...uys)
          }
          let regions: UserRect[] = []
          try {
            regions = [...(await pageImageRects(page, OPS as unknown as OpsTable))]
          } catch {
            /* no regions is a fine answer: the crop then gets print dpi */
          }
          const { scale, native } = exportScale(userBox, regions, cur)
          const k = scale / cur
          const viewport = page.getViewport({ scale, rotation })
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(cw * k))
          canvas.height = Math.max(1, Math.round(ch * k))
          await page.render({
            canvas,
            viewport,
            transform: [1, 0, 0, 1, -cx * k, -cy * k]
          }).promise
          setImageExport({
            x: grab.x,
            y: grab.y + grab.h,
            avoid: { top: grab.y, bottom: grab.y + grab.h, left: grab.x },
            dataUrl: canvas.toDataURL('image/png'),
            width: canvas.width,
            height: canvas.height,
            native,
            dpi: Math.round(scale * 72),
            pageNumber,
            docName
          })
        } catch {
          showToast(t('imgExport.failed'))
        }
      })()
    },
    [disarmImageGrab, showToast]
  )

  /** The clipboard. Electron writes it from main (see PdfxApi.copyImage);
   *  the browser and the extension run the async clipboard API themselves. */
  const copyGrabbedImage = useCallback(async () => {
    const shot = imageExport
    if (!shot) return
    const ok = await bridge.copyImage(shot.dataUrl.slice(shot.dataUrl.indexOf(',') + 1))
    if (!ok) {
      // Keep the crop on screen: it took a gesture to make, and «Lagre …»
      // still works when the clipboard is the thing refusing.
      showToast(t('imgExport.copyFailed'))
      return
    }
    setImageExport(null)
    showToast(t('imgExport.copied', { w: String(shot.width), h: String(shot.height) }))
  }, [imageExport, showToast])

  /** …or to disk, through the same save dialog every other export uses. */
  const saveGrabbedImage = useCallback(async () => {
    const shot = imageExport
    if (!shot) return
    const name = imageExportName(
      shot.docName,
      t('imgExport.suffix', { page: String(shot.pageNumber) })
    )
    const result = await bridge.saveTextFile(name, dataUrlToBytes(shot.dataUrl))
    // A cancelled dialog (null) leaves the crop standing — the reader changed
    // their mind about the folder, not about the picture.
    if (!result) return
    if ('error' in result) {
      showToast(t('viewer.saveFailed', { error: errorText(result) }))
      return
    }
    setImageExport(null)
    showToast(t('imgExport.saved', { path: result.path }))
  }, [imageExport, showToast])

  const onMenuAction = useCallback(
    (action: MenuAction) => {
      const selText = window.getSelection()?.toString().trim().slice(0, 500) ?? ''
      switch (action.kind) {
        case 'highlight':
          applyMarkup('highlight', action.color.rgb)
          break
        case 'underline':
          applyMarkup('underline', action.color?.rgb ?? UNDERLINE_COLOR)
          break
        case 'strikeout':
          applyMarkup('strikeout', action.color?.rgb ?? STRIKEOUT_COLOR)
          break
        case 'squiggly':
          applyMarkup('squiggly', action.color?.rgb ?? UNDERLINE_COLOR)
          break
        case 'comment': {
          // Highlight the selection and open the regular annotation popover
          // right away, focused on the comment field — identical to marking
          // and then clicking the mark, minus the second click. The comment
          // lives in the highlight itself; nothing extra floats on the page.
          if (!menu || menu.mode !== 'selection') break
          const { x, y } = menu
          // Capture the selection's on-screen box BEFORE clearing it, so the
          // comment bubble can open clear of the marked text (still readable
          // while composing).
          const domSel = window.getSelection()
          const selRect = domSel && domSel.rangeCount ? domSel.getRangeAt(0).getBoundingClientRect() : null
          const avoid = selRect ? { top: selRect.top, bottom: selRect.bottom, left: selRect.left } : null
          const perPage = collectSelectionRects()
          setMenu(null)
          if (perPage.length === 0) break
          const color = loadCommentColor()
          const { opacity } = prefsRef.current.markup.highlight
          let lastHandle: AnnotHandle | null = null
          for (const { pageNumber, rects, doc } of perPage) {
            lastHandle = persistAnnotation(
              pageNumber,
              'highlight',
              rects,
              color,
              opacity,
              undefined,
              undefined,
              doc
            )
          }
          if (lastHandle) {
            setSelected({
              pageNumber: lastHandle.pageNumber,
              localId: lastHandle.localId,
              doc: lastHandle.doc
            })
            setAnnotPopover({
              x,
              y,
              avoid,
              pageNumber: lastHandle.pageNumber,
              localId: lastHandle.localId,
              doc: lastHandle.doc,
              focusText: true
            })
          }
          window.getSelection()?.removeAllRanges()
          break
        }
        case 'bookmark': {
          // The page is where the selection ends; the name is the selected
          // text on one line, cut to what the sidebar's row can show.
          if (!menu || menu.mode !== 'selection' || menu.foreign) break
          const label = selText.replace(/\s+/g, ' ').trim().slice(0, 120)
          const last = collectSelectionRects().at(-1)
          setMenu(null)
          if (!last || !label) break
          bookmarkWithLabel(last.pageNumber, label)
          window.getSelection()?.removeAllRanges()
          break
        }
        case 'note': {
          if (!menu) break
          if (menu.mode === 'selection') {
            const domSel = window.getSelection()
            const selRect = domSel && domSel.rangeCount ? domSel.getRangeAt(0).getBoundingClientRect() : null
            const avoid = selRect ? { top: selRect.top, bottom: selRect.bottom, left: selRect.left } : null
            const perPage = collectSelectionRects()
            const last = perPage.at(-1)
            if (last) {
              const r = last.rects[last.rects.length - 1]
              setNoteDraft({
                id: ++noteDraftSeq,
                x: menu.x,
                y: menu.y,
                avoid,
                doc: last.doc,
                pageNumber: last.pageNumber,
                anchor: { x: r.x + r.w + 4, y: r.y, w: 20, h: 20 }
              })
            }
          } else if (menu.pagePoint) {
            setNoteDraft({
              id: ++noteDraftSeq,
              x: menu.x,
              y: menu.y,
              doc: menu.foreign ? 'split' : undefined,
              pageNumber: menu.pageNumber,
              anchor: { x: menu.pagePoint.x, y: menu.pagePoint.y, w: 20, h: 20 }
            })
          }
          setMenu(null)
          break
        }
        case 'copy':
          if (selText) {
            navigator.clipboard?.writeText(window.getSelection()?.toString() ?? '').catch(() => {})
          }
          setMenu(null)
          break
        case 'copyLink': {
          const link = copyableLink(menu?.linkUrl)
          if (link) navigator.clipboard?.writeText(link.text).catch(() => {})
          setMenu(null)
          break
        }
        case 'abstract': {
          // The whole selection with its line breaks (selText is trimmed to
          // 500 for the web actions) — the lookup rejoins a DOI broken at a
          // line end. The bubble opens clear of the selection, which stays
          // marked: it shows what was looked up.
          const domSel = window.getSelection()
          const full = domSel?.toString() ?? ''
          const r = domSel && domSel.rangeCount ? domSel.getRangeAt(0).getBoundingClientRect() : null
          setMenu(null)
          if (full.trim() && r) {
            setAbstractAsk({ text: full.slice(0, 4000), avoid: { top: r.top, bottom: r.bottom, left: r.left } })
          }
          break
        }
        case 'search':
          if (selText) {
            bridge.openExternal(`https://www.google.com/search?q=${encodeURIComponent(selText)}`)
          }
          setMenu(null)
          break
        case 'dictionary':
          if (selText) {
            bridge.openExternal(
              `https://www.google.com/search?q=define+${encodeURIComponent(selText)}`
            )
          }
          setMenu(null)
          break
        case 'translate':
          if (selText) {
            bridge.openExternal(
              `https://translate.google.com/?sl=auto&tl=no&text=${encodeURIComponent(selText)}&op=translate`
            )
          }
          setMenu(null)
          break
        case 'ai': {
          if (!selText || !menu || !pdf) {
            setMenu(null)
            break
          }
          const { x, y, pageNumber } = menu
          const mode = action.mode
          const perPage = collectSelectionRects()
          setMenu(null)
          window.getSelection()?.removeAllRanges()
          // Fetch the page text (context) before opening the popover
          void (async () => {
            let pageContext = ''
            try {
              const texts = (pageTextsRef.current ??= await buildPageTexts(pdf))
              const pageText = texts[pageNumber - 1]?.text ?? ''
              const at = pageText.indexOf(selText.slice(0, 80))
              pageContext =
                at === -1
                  ? pageText.slice(0, 2000)
                  : pageText.slice(Math.max(0, at - 1000), at + selText.length + 1000)
            } catch {
              /* context is best-effort */
            }
            aiQuickTargetRef.current = perPage.length ? { kind: 'marks', perPage } : null
            setAiQuick({
              seq: ++aiQuickSeqRef.current,
              x,
              y,
              mode,
              selection: selText,
              pageNumber,
              pageContext,
              docPath: payload.path,
              origin: originOfMarks(perPage, selText)
            })
          })()
          break
        }
        case 'snip': {
          setMenu(null)
          armSnip('quick')
          break
        }
        case 'grabImage':
          armImageGrab()
          break
        case 'reference':
        case 'critique':
        case 'ask': {
          if (!selText || !menu || !pdf) {
            setMenu(null)
            break
          }
          const { x, y, pageNumber } = menu
          const mode = action.kind
          const perPage = collectSelectionRects()
          setMenu(null)
          window.getSelection()?.removeAllRanges()
          // Attach the whole document so the model can draw on the full paper
          // (bibliography entry / free-form question); also grab local
          // context around the selection.
          void (async () => {
            let pageContext = ''
            let document: { title: string; pages: PageText[]; doc: AiDocument } | null = null
            try {
              // Build the document inline (buildAiDocument is a module fn) —
              // ensureAiDocument is declared later in the component, so
              // depending on it here would hit the const TDZ.
              const pages = (pageTextsRef.current ??= await buildPageTexts(pdf))
              const doc = buildAiDocument(pages)
              document = { title: payload.name, pages, doc }
              const pageText = pages[pageNumber - 1]?.text ?? ''
              const at = pageText.indexOf(selText.slice(0, 80))
              pageContext =
                at === -1
                  ? pageText.slice(0, 1500)
                  : pageText.slice(Math.max(0, at - 800), at + selText.length + 800)
            } catch {
              /* context is best-effort */
            }
            aiQuickTargetRef.current = perPage.length ? { kind: 'marks', perPage } : null
            setAiQuick({
              seq: ++aiQuickSeqRef.current,
              x,
              y,
              mode,
              selection: selText,
              pageNumber,
              pageContext,
              document,
              docPath: payload.path,
              origin: originOfMarks(perPage, selText)
            })
          })()
          break
        }
      }
    },
    [menu, pdf, payload.name, applyMarkup, collectSelectionRects, armImageGrab, bookmarkWithLabel]
  )

  /** Snip-to-explain: locate the page under the dragged box, re-render that
   *  region offscreen at a readable resolution (the on-screen canvas may be
   *  low-res at fit-width), then either open the quick popover in figure
   *  mode ('quick') or stage the region as a chat attachment ('chat'). */
  const onSnipDone = useCallback(
    (snipRect: { x: number; y: number; w: number; h: number }) => {
      const target = snip?.target ?? 'quick'
      setSnip(null)
      if (!pdf) return
      // Pick the page with the largest overlap; clamp the box to it. Both panes
      // are candidates — a figure is snipped wherever it is on screen.
      const pages = allPageElsRef.current()
      let best: { el: HTMLElement; area: number } | null = null
      for (const el of pages) {
        const r = el.getBoundingClientRect()
        const w = Math.min(snipRect.x + snipRect.w, r.right) - Math.max(snipRect.x, r.left)
        const h = Math.min(snipRect.y + snipRect.h, r.bottom) - Math.max(snipRect.y, r.top)
        if (w > 0 && h > 0 && (!best || w * h > best.area)) best = { el, area: w * h }
      }
      if (!best) return
      const pageEl = best.el
      const pageNumber = Number(pageEl.dataset.page)
      const pr = pageEl.getBoundingClientRect()
      const cx = Math.max(snipRect.x, pr.left) - pr.left
      const cy = Math.max(snipRect.y, pr.top) - pr.top
      const cw = Math.min(snipRect.x + snipRect.w, pr.right) - Math.max(snipRect.x, pr.left)
      const ch = Math.min(snipRect.y + snipRect.h, pr.bottom) - Math.max(snipRect.y, pr.top)
      if (cw < 12 || ch < 12) return
      void (async () => {
        try {
          const page = await pdf.getPage(pageNumber)
          // The scale of the pane the box was drawn in, not the main pane's
          const cur = scaleOfPageElRef.current(pageEl)
          // Aim for ~900px crop width so axis labels stay legible, capped so
          // tiny boxes don't explode and the canvas stays within safe limits
          const targetScale = Math.min(
            Math.max((900 / cw) * cur, cur),
            4,
            (4000 / cw) * cur,
            (4000 / ch) * cur
          )
          const k = targetScale / cur
          const viewport = page.getViewport({
            scale: targetScale,
            // The rotation of the column the box was drawn in
            rotation: (page.rotate + rotationOfPageElRef.current(pageEl)) % 360
          })
          const canvas = document.createElement('canvas')
          canvas.width = Math.floor(cw * k)
          canvas.height = Math.floor(ch * k)
          const task = page.render({
            canvas,
            viewport,
            transform: [1, 0, 0, 1, -cx * k, -cy * k]
          })
          await task.promise
          const dataUrl = canvas.toDataURL('image/png')
          const dataBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
          const image = { mediaType: 'image/png', dataBase64 }
          if (target === 'chat') {
            setChatSnip({ id: ++chatSnipSeqRef.current, image })
            setAiPinned(true)
            return
          }
          let pageContext = ''
          try {
            const texts = (pageTextsRef.current ??= await buildPageTexts(pdf))
            pageContext = texts[pageNumber - 1]?.text.slice(0, 2500) ?? ''
          } catch {
            /* context is best-effort */
          }
          // A note's place if the answer is kept: the snip's top right corner,
          // in PAGE space (the box was drawn in the column's rotated frame)
          const noteDoc = docOf(paneOfEl(pageEl))
          const noteSize = (noteDoc === 'split' ? sessionBRef.current?.sizes : sizesRef.current)?.[
            pageNumber - 1
          ]
          const noteRot = rotationOfPageElRef.current(pageEl)
          const noteView = { x: Math.max(0, (cx + cw) / cur - 20), y: cy / cur, w: 20, h: 20 }
          const noteAnchor =
            noteSize && noteRot !== 0 ? viewRectToPage(noteView, noteSize.w, noteSize.h, noteRot) : noteView
          aiQuickTargetRef.current = { kind: 'note', pageNumber, doc: noteDoc, anchor: noteAnchor }
          setAiQuick({
            seq: ++aiQuickSeqRef.current,
            // A figure's place is the note's, beside it — in the column that
            // shows THIS document (another file's column asks nothing)
            origin: noteDoc === 'main' || !sessionBRef.current ? { page: pageNumber, quote: '', rects: [noteAnchor] } : null,
            x: snipRect.x,
            y: snipRect.y + snipRect.h,
            mode: 'figure',
            selection: '',
            pageNumber,
            pageContext,
            image,
            docPath: payload.path
          })
        } catch {
          /* a cancelled/failed render just drops the snip */
        }
      })()
    },
    [pdf, snip, docOf]
  )

  /** «Lagre som kommentar» in the selection bubble (issue #137): the passage
   *  the question was about becomes a highlight carrying the answer (the same
   *  mark «Kommenter» makes, comment on the last page's), and a snipped
   *  figure's answer a note beside it. One undo step each, like any mark. */
  const saveAiComment = useCallback(
    (text: string) => {
      const target = aiQuickTargetRef.current
      if (!target || !text) return
      if (target.kind === 'note') {
        void persistAnnotation(target.pageNumber, 'note', [target.anchor], NOTE_COLOR, 1, text, undefined, target.doc)
        return
      }
      const color = loadCommentColor()
      const { opacity } = prefsRef.current.markup.highlight
      target.perPage.forEach(({ pageNumber, rects, doc }, i) => {
        const last = i === target.perPage.length - 1
        void persistAnnotation(pageNumber, 'highlight', rects, color, opacity, last ? text : undefined, undefined, doc)
      })
    },
    [persistAnnotation]
  )

  // ---------- The selection bubble's conversations (issue #184) ----------

  /** Pinned bubble conversations: a mark each beside its passage, from the
   *  store — so a pin set in another window, or taken off in the bubble, shows
   *  here as soon as it is written */
  const [pinnedAsks, setPinnedAsks] = useState<{ id: string; title: string; origin: ConversationOrigin }[]>([])
  useEffect(() => {
    let live = true
    const refresh = (): void => {
      void loadConversations(payload.path).then((list) => {
        if (!live) return
        setPinnedAsks(
          list.flatMap((c) => (c.origin?.pinned ? [{ id: c.id, title: c.title, origin: c.origin }] : []))
        )
      })
    }
    refresh()
    const off = onConversationsChanged((path) => {
      if (path === null || path === payload.path) refresh()
    })
    return () => {
      live = false
      off()
    }
  }, [payload.path])

  /** A bubble's answer kept as a conversation of this document's */
  const saveQuickConversation = useCallback(
    (chat: StoredConversation): Promise<void> =>
      upsertConversation(payload.path, payload.name, chat, docPasswordRef.current !== undefined).then(() =>
        notifyChangedHere(payload.path)
      ),
    [payload.path, payload.name]
  )

  /** The bubble's pin on a kept conversation: its mark comes or goes */
  const pinQuickConversation = useCallback(
    (id: string, pinned: boolean): void => {
      // The mark follows the pin at once; the store's answer settles it
      setPinnedAsks((list) => (pinned ? list : list.filter((a) => a.id !== id)))
      void loadConversations(payload.path).then(async (list) => {
        const c = list.find((x) => x.id === id)
        if (!c?.origin) return
        const { pinned: _was, ...rest } = c.origin
        const origin: ConversationOrigin = pinned ? { ...rest, pinned: true } : rest
        await upsertConversation(payload.path, payload.name, { ...c, origin }, docPasswordRef.current !== undefined)
        notifyChangedHere(payload.path)
      })
    },
    [payload.path, payload.name]
  )

  /** «Fortsett i chat»: the kept conversation, opened in the assistant */
  const continueQuickInChat = useCallback(
    (id: string): void => {
      requestConversationOpen(payload.path, id)
      setAiPinned(true)
      setConversationAskId((n) => n + 1)
    },
    [payload.path]
  )

  /** A mark pressed: its conversation in a bubble again, beside the mark */
  const openPinnedAsk = useCallback(
    (id: string, x: number, y: number): void => {
      void loadConversations(payload.path).then((list) => {
        const c = list.find((x) => x.id === id)
        const o = c?.origin
        if (!c || !o) return
        const anchor = o.rects[0]
        aiQuickTargetRef.current = o.quote
          ? { kind: 'marks', perPage: [{ pageNumber: o.page, rects: o.rects, doc: 'main' }] }
          : anchor
            ? { kind: 'note', pageNumber: o.page, anchor, doc: 'main' }
            : null
        const user = c.messages.find((m) => m.role === 'user')
        const image = user?.role === 'user' ? user.images?.[0] : undefined
        setAiQuick({
          seq: ++aiQuickSeqRef.current,
          x,
          y,
          mode: o.quote ? 'ask' : 'figure',
          selection: o.quote,
          pageNumber: o.page,
          pageContext: '',
          docPath: payload.path,
          origin: o,
          restored: c,
          ...(image ? { image } : {})
        })
      })
    },
    [payload.path]
  )

  /** Whole pages as images for the assistant to READ (scanned documents) —
   *  the shared renderer in ai-page-images.ts, bound to this viewer's pdf. */
  const renderPagesAsImages = useCallback(
    (from: number, count: number): Promise<{ pages: number[]; images: AiImage[] }> =>
      pdf ? renderAiPageImages(pdf, from, count) : Promise.resolve({ pages: [], images: [] }),
    [pdf]
  )

  /** The panel asked for pages; render them and hand them over to be staged. */
  const onRequestPageImages = useCallback(
    (from: number, count: number) => {
      setChatPagesBusy(true)
      void renderPagesAsImages(from, count)
        .then(({ pages, images }) => {
          if (images.length > 0) setChatPages({ id: ++chatPagesSeqRef.current, pages, images })
        })
        .finally(() => setChatPagesBusy(false))
    },
    [renderPagesAsImages]
  )

  // ---------- Digital signatures already in the document ----------

  /** Read once per document. Empty for the overwhelming majority of files, and
   *  the indicator only exists when it is not — a permanently visible badge for
   *  something that is almost never there is clutter. */
  const [docSignatures, setDocSignatures] = useState<DocSignature[]>([])
  const [signatureInfoOpen, setSignatureInfoOpen] = useState(false)
  /** The «XFA-skjema» badge's popover (XfaInfo) — closed again per document */
  const [xfaInfoOpen, setXfaInfoOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    setDocSignatures([])
    setSignatureInfoOpen(false)
    setXfaInfoOpen(false)
    if (!pdf) return
    void (async () => {
      try {
        // CHEAP GATE FIRST. Reading the signatures themselves means opening the
        // document a second time in the WASM engine — on desktop that happens in
        // main, and paying it on every open, for a badge that stays hidden for
        // all but a handful of documents, is exactly the kind of cost that is
        // invisible until it is not (it was: it blocked main long enough to
        // stall input). pdf.js already has the document parsed, and its form
        // field list answers "is there a signature field at all" for free.
        const fields = (await pdf.getFieldObjects()) as Record<
          string,
          { type?: string }[]
        > | null
        const hasSignatureField = fields
          ? Object.values(fields).some((group) =>
              group.some((f) => f?.type === 'signature')
            )
          : false
        if (!hasSignatureField || cancelled) return
        const res = await bridge.docSignatures(payload.path)
        if (!cancelled && Array.isArray(res)) setDocSignatures(res)
      } catch {
        // A document we cannot ask about is reported as unsigned rather than as
        // an error: this is an informational badge, not something the user
        // asked for, and a toast about it would be noise.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [payload.path, pdf])

  // ---------- Files embedded in the document ----------

  /** The pdf.js document a paperclip's `docKey` names: the split's other
   *  document when it is that one, else this tab's — whichever is current. */
  const pdfForDoc = useCallback(
    (docKey: string): PDFDocumentProxy | null =>
      sessionBRef.current && docKey === sessionBRef.current.path
        ? sessionBRef.current.pdf
        : pdfNowRef.current,
    []
  )

  /** The bytes, or null after saying why — in the words of what was asked */
  const attachmentBytes = useCallback(
    async (
      att: DocAttachment,
      docKey: string,
      failKey: 'attach.openFailed' | 'attach.saveFailed'
    ): Promise<Uint8Array | null> => {
      const doc = pdfForDoc(docKey)
      const data = doc ? await readAttachment(doc, att) : null
      if (!data) showToast(t(failKey, { error: errorText(ATTACHMENT_ERRORS.unreadable) }))
      return data
    },
    [pdfForDoc, showToast]
  )

  /** «Åpne»: true when it opened, so the bubble knows to close */
  const openAttachment = useCallback(
    async (att: DocAttachment, docKey: string): Promise<boolean> => {
      const data = await attachmentBytes(att, docKey, 'attach.openFailed')
      if (!data) return false
      onOpeningFromHere?.()
      const res = await bridge.openAttachment(att.name, data, docKey)
      if ('error' in res) {
        showToast(t('attach.openFailed', { error: errorText(res) }))
        return false
      }
      return true
    },
    [attachmentBytes, showToast, onOpeningFromHere]
  )

  /** «Lagre …» (desktop) / «Last ned» (browser): false on a cancelled dialog,
   *  which leaves the bubble standing — the folder changed, not the intent */
  const saveAttachment = useCallback(
    async (att: DocAttachment, docKey: string): Promise<boolean> => {
      const data = await attachmentBytes(att, docKey, 'attach.saveFailed')
      if (!data) return false
      const res = await bridge.saveAttachment(att.name, data, docKey)
      if (!res) return false
      if ('error' in res) {
        showToast(t('attach.saveFailed', { error: errorText(res) }))
        return false
      }
      // A download announces itself in the browser's own UI
      if (isElectron) showToast(t('attach.saved', { path: res.path }))
      return true
    },
    [attachmentBytes, showToast]
  )

  const saveAllAttachments = useCallback(async () => {
    const doc = pdfNowRef.current
    if (!doc) return
    const files: { name: string; data: Uint8Array }[] = []
    for (const att of attachments) {
      const data = await readAttachment(doc, att)
      if (data) files.push({ name: att.name, data })
    }
    if (files.length === 0) {
      showToast(t('attach.saveFailed', { error: errorText(ATTACHMENT_ERRORS.unreadable) }))
      return
    }
    const res = await bridge.saveAttachments(files, payload.path)
    if (!res) return
    if ('error' in res) {
      showToast(t('attach.saveFailed', { error: errorText(res) }))
      return
    }
    // The count against the list's total, so a file that could not be read
    // out is not silently missing from the folder
    showToast(
      res.folder
        ? t('attach.savedAll', {
            count: String(res.count),
            total: String(attachments.length),
            folder: res.folder
          })
        : t('attach.downloadedAll', { count: String(res.count) })
    )
  }, [attachments, payload.path, showToast])

  /** The chip: show the list, or — when it is already what the panel shows —
   *  put the panel away again, like every other toolbar toggle */
  const toggleAttachments = useCallback(() => {
    if (tocPinned && sidebarTab === 'outline') {
      setTocPinned(false)
      return
    }
    setTocPeek(false)
    setTocPinned(true)
    setAttachmentsFocus((n) => n + 1)
  }, [tocPinned, sidebarTab])

  // Stable for PdfPage (memoised on shallow props)
  const onFileAttachment = useCallback((att: DocAttachment, docKey: string, at: DOMRect) => {
    setAttachPop({ att, docKey, box: { top: at.top, bottom: at.bottom, left: at.left } })
  }, [])

  // ---------- Signature stamps ----------

  const [signatures, setSignatures] = useState<SavedSignature[]>(() => loadSignatures())
  /** The signature armed for placement, if any — the next click on a page
   *  stamps it. Held as the id so a deletion can disarm cleanly. */
  const [armedSignature, setArmedSignature] = useState<string | null>(null)
  const [signaturePadOpen, setSignaturePadOpen] = useState(false)

  const armedSignatureRef = useRef<string | null>(null)
  armedSignatureRef.current = armedSignature
  const signaturesRef = useRef<SavedSignature[]>(signatures)
  signaturesRef.current = signatures

  /** Toolbar's main signature button: do the obvious thing. Nothing saved yet →
   *  open the pad. Exactly one → arm it. Several → let the menu decide. */
  const onSignaturePrimary = useCallback(() => {
    if (armedSignatureRef.current) {
      setArmedSignature(null)
      return
    }
    if (xfaDocRef.current) {
      showToast(t('viewer.xfaToolsOff'))
      return
    }
    const list = signaturesRef.current
    if (list.length === 0) setSignaturePadOpen(true)
    else if (list.length === 1) setArmedSignature(list[0].id)
    else setArmedSignature(list[0].id) // newest first — the menu picks another
  }, [])

  const onSignatureSaved = useCallback((sig: Omit<SavedSignature, 'id'>) => {
    const saved: SavedSignature = { ...sig, id: `sig-${Date.now().toString(36)}` }
    setSignatures((list) => addSignature(list, saved))
    setSignaturePadOpen(false)
    // Straight into placement: drawing one is always a prelude to using it.
    setArmedSignature(saved.id)
  }, [])

  const onSignatureDelete = useCallback((id: string) => {
    setSignatures((list) => removeSignature(list, id))
    setArmedSignature((cur) => (cur === id ? null : cur))
  }, [])

  /** Place the armed signature at a page point, centred on the click. */
  const placeSignatureAt = useCallback(
    (clientX: number, clientY: number) => {
      const sig = signaturesRef.current.find((s) => s.id === armedSignatureRef.current)
      if (!sig) return
      for (const el of allPageElsRef.current()) {
        const r = el.getBoundingClientRect()
        if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) continue
        if (xfaOf(paneOfEl(el))) {
          showToast(t('viewer.xfaToolsOff'))
          return
        }
        const [px, py] = pagePointFromClientRef.current?.(clientX, clientY, el) ?? [0, 0]
        const rect = stampRectAt(sig, px, py)
        persistAnnotation(
          Number(el.dataset.page),
          'stamp',
          [rect],
          // A stamp has no colour of its own — the image carries it. Black at
          // full opacity keeps the record shape uniform with every other type.
          [0, 0, 0],
          1,
          undefined,
          { imageUrl: sig.dataUrl },
          docOf(paneOfEl(el))
        )
        setArmedSignature(null)
        return
      }
    },
    [persistAnnotation]
  )

  // Esc disarms the signature, like the note tool
  useEffect(() => {
    if (!armedSignature) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setArmedSignature(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [armedSignature])

  /** Toolbar note tool: click a page point, open the note draft there */
  const placeNoteAt = useCallback(
    (clientX: number, clientY: number) => {
      setNotePlacing(false)
      const pages = allPageElsRef.current()
      for (const el of pages) {
        const r = el.getBoundingClientRect()
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
          if (xfaOf(paneOfEl(el))) {
            showToast(t('viewer.xfaToolsOff'))
            return
          }
          const [px, py] = pagePointFromClientRef.current?.(clientX, clientY, el) ?? [0, 0]
          setNoteDraft({
            id: ++noteDraftSeq,
            x: clientX,
            y: clientY,
            doc: docOf(paneOfEl(el)),
            pageNumber: Number(el.dataset.page),
            anchor: { x: px, y: py, w: 20, h: 20 }
          })
          return
        }
      }
    },
    []
  )

  // Esc disarms the note tool (capture: the keypress only cancels placement)
  useEffect(() => {
    if (!notePlacing) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setNotePlacing(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [notePlacing])

  /** Persist one draft's note. Takes the draft explicitly: the popover's
   *  unmount flush (issue #34) runs after the viewer has moved on to the next
   *  draft, or to none, so it must not read the current state. */
  const commitNote = useCallback(
    (draft: NoteDraft, text: string) => {
      void persistAnnotation(draft.pageNumber, 'note', [draft.anchor], NOTE_COLOR, 1, text, undefined, draft.doc)
    },
    [persistAnnotation]
  )

  const saveNote = useCallback(
    (text: string) => {
      if (!noteDraft) return
      commitNote(noteDraft, text)
      setNoteDraft(null)
      window.getSelection()?.removeAllRanges()
    },
    [noteDraft, commitNote]
  )

  /** Avbryt and Esc: the draft goes WITHOUT its text. The viewer's own Escape
   *  handler is a capture listener and runs before the popover's, so it has to
   *  say so here or the popover's unmount flush would save what Esc threw away. */
  const noteDiscardRef = useRef(false)
  const discardNote = useCallback(() => {
    noteDiscardRef.current = true
    setNoteDraft(null)
  }, [])

  // Convert client (screen) coordinates to PAGE space (what annotations store
  // and hit-tests expect), routing through the rotation transform. The one
  // boundary all pointer→page conversions go through — a raw
  // (clientX-rect.left)/scale would be VIEW space and corrupt coords when
  // rotated. Identity at rotation 0.
  const pagePointFromClient = useCallback(
    (clientX: number, clientY: number, pageEl: HTMLElement): [number, number] => {
      const rect = pageEl.getBoundingClientRect()
      const s = scaleOfPageElRef.current(pageEl)
      const vx = (clientX - rect.left) / s
      const vy = (clientY - rect.top) / s
      const pageNumber = Number(pageEl.dataset.page)
      const size = sizesOfPageElRef.current(pageEl)[pageNumber - 1]
      if (!size) return [vx, vy]
      return viewPointToPage(vx, vy, size.w, size.h, rotationOfPageElRef.current(pageEl))
    },
    []
  )
  pagePointFromClientRef.current = pagePointFromClient

  /** Screen box of an annotation, padded, for the properties popover to open
   *  CLEAR of — the popover is 248 px wide and lands where you clicked, which is
   *  on top of the very handles that let you resize the thing (measured with
   *  elementFromPoint: a corner grip's topmost element was the popover's colour
   *  row). The bubble stays draggable, so this only decides where it starts. */
  /** A mark's box in viewport coordinates, read off the page element it is
   *  drawn in — so a split column's copy of the page answers for itself */
  const annotClientRect = useCallback(
    (
      pageEl: HTMLElement,
      pageNumber: number,
      record: PageAnnotation
    ): { left: number; top: number; right: number; bottom: number } | null => {
      if (record.quads.length === 0) return null
      const size = sizesOfPageElRef.current(pageEl)[pageNumber - 1]
      if (!size) return null
      const scale = scaleOfPageElRef.current(pageEl)
      const v = pageRectToView(quadsUnion(record.quads), size.w, size.h, rotationOfPageElRef.current(pageEl))
      const r = pageEl.getBoundingClientRect()
      return {
        left: r.left + v.x * scale,
        top: r.top + v.y * scale,
        right: r.left + (v.x + v.w) * scale,
        bottom: r.top + (v.y + v.h) * scale
      }
    },
    [sizes]
  )

  const annotAvoidRect = useCallback(
    (pageNumber: number, record: PageAnnotation): { top: number; bottom: number; left: number } | null => {
      const el = allPageElsRef.current().find((p) => Number(p.dataset.page) === pageNumber)
      if (!el) return null
      const box = annotClientRect(el, pageNumber, record)
      if (!box) return null
      const PAD = 16 // the handles sit ~10 px outside the frame
      return { top: box.top - PAD, bottom: box.bottom + PAD, left: box.left }
    },
    [annotClientRect]
  )
  annotAvoidRectRef.current = annotAvoidRect

  /** The annotation records of the document a PANE shows: pane B resolves to
   *  its own session's map when it holds another file. Every DOM-driven
   *  handler below goes through this instead of annotsRef directly, so a hit
   *  test can never match page 3 of the WRONG document. */
  const annotsFor = useCallback((pane: PaneId, pageNumber: number): PageAnnotation[] => {
    const session = pane === 'b' ? sessionBRef.current : null
    if (session) return session.annots.get(pageNumber) ?? []
    return annotsRef.current.get(pageNumber) ?? []
  }, [])

  /** The menu over a page: the selection menu after a text selection, the
   *  point menu on an empty spot, the properties popover on a mark. Every
   *  action is stamped with the document under the pointer, so the split
   *  column's other file takes markups, notes and edits like the tab's own
   *  (Emil, 2026-09-03: the column read as a preview because the menus stayed
   *  home there). The AI actions are the one thing that stays home — they ask
   *  about the tab's document — and the menu hides them for a foreign column. */
  const openMenuAt = useCallback(
    (clientX: number, clientY: number, target: EventTarget | null) => {
      const pageEl = (target as HTMLElement | null)?.closest?.('.pdf-page') as HTMLElement | null
      const sel = window.getSelection()
      const hasSelection = !!sel && !sel.isCollapsed && sel.toString().trim().length > 0
      if (hasSelection) {
        const anchorNode = sel.anchorNode
        const anchorEl =
          anchorNode instanceof Element ? anchorNode : (anchorNode?.parentElement ?? null)
        const selPage = (anchorEl?.closest?.('.pdf-page') as HTMLElement | null) ?? pageEl
        if (!selPage) return
        // Text selected in an XFA form is just a selection: nothing to mark
        // there, so no menu — Ctrl+C and the right-click text menu copy it
        if (xfaOf(paneOfEl(selPage))) return
        setMenu({
          x: clientX,
          y: clientY,
          pageNumber: Number(selPage.dataset.page),
          mode: 'selection',
          foreign: docOf(paneOfEl(selPage)) === 'split'
        })
      } else if (pageEl) {
        const pane = paneOfEl(pageEl)
        if (xfaOf(pane)) {
          setMenu(null)
          return
        }
        const doc = docOf(pane)
        const pageNumber = Number(pageEl.dataset.page)
        const [px, py] = pagePointFromClient(clientX, clientY, pageEl)
        // An annotation under the cursor takes precedence over the point menu
        const hit = annotsHiddenRef.current
          ? null
          : annotationHitTest(annotsFor(pane, pageNumber), px, py)
        if (hit) {
          setMenu(null)
          setSelected({ pageNumber, localId: hit.id, doc })
          setAnnotPopover({
            x: clientX,
            y: clientY,
            avoid: annotAvoidRect(pageNumber, hit),
            pageNumber,
            localId: hit.id,
            doc
          })
          return
        }
        setMenu({
          x: clientX,
          y: clientY,
          pageNumber,
          mode: 'point',
          pagePoint: { x: px, y: py },
          foreign: doc === 'split',
          // Set by PdfPage on each external link's anchor
          linkUrl: (target as HTMLElement | null)?.closest?.<HTMLElement>('a.pdf-link')?.dataset.url
        })
      } else {
        setMenu(null)
      }
    },
    [pagePointFromClient, annotsFor, docOf, xfaOf]
  )

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      // A comment's textarea in the margin strip: the text menu's business
      // (copy/paste), not a page menu — leave the event alone so it bubbles on
      if (inTextField(e.target)) return
      // An XFA form has no page menu (nothing can be marked in it). The event
      // stays unclaimed so the text menu takes it — copy, as for text outside
      // the pages — instead of a right-click that does nothing at all.
      const pageEl = (e.target as HTMLElement | null)?.closest?.('.pdf-page') as HTMLElement | null
      if (pageEl && xfaOf(paneOfEl(pageEl))) return
      e.preventDefault()
      if (drawToolRef.current) return
      // A word held with a finger while a markup tool is armed: the tool marks
      // it once the handles are let go (touch-select.ts), no menu in between
      if (
        markupToolRef.current &&
        (e.nativeEvent as PointerEvent).pointerType === 'touch' &&
        window.getSelection()?.isCollapsed === false
      )
        return
      openMenuAt(e.clientX, e.clientY, e.target)
    },
    [openMenuAt, xfaOf]
  )

  // The menu pops up right after finishing a text selection (unless the
  // reader set it to wait for a right-click); a plain click hit-tests
  // annotations and opens the properties popover
  const onMouseUp = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0 || drawToolRef.current || handToolRef.current) return
      // A completed note drag must not open the properties popover
      if (performance.now() - dragEndAtRef.current < 400) return
      const { clientX, clientY, target } = e
      window.setTimeout(() => {
        const sel = window.getSelection()
        if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
          // A selection in an XFA form (the tab's own, or the split column's)
          // takes neither a markup nor a menu — it is text to copy, no more
          const anchorEl =
            sel.anchorNode instanceof Element
              ? sel.anchorNode
              : (sel.anchorNode?.parentElement ?? null)
          const selPage = anchorEl?.closest?.('.pdf-page') as HTMLElement | null
          if (selPage && xfaOf(paneOfEl(selPage))) return
          // An armed text-markup tool marks the selection immediately (and stays
          // armed for the next one) instead of opening the selection menu.
          const mt = markupToolRef.current
          if (mt) {
            applyMarkup(mt, prefsRef.current.markup[mt].color)
            return
          }
          // «Bare ved høyreklikk»: the selection stays a selection, and the
          // menu waits for the right-click (onContextMenu → the same openMenuAt)
          if (settingsRef.current.selectionMenuTrigger === 'contextMenu') return
          openMenuAt(clientX, clientY, target)
          return
        }
        const pageEl = (target as HTMLElement | null)?.closest?.('.pdf-page') as HTMLElement | null
        if (!pageEl) {
          setSelected(null)
          return
        }
        const pane = paneOfEl(pageEl)
        const doc = docOf(pane)
        const pageNumber = Number(pageEl.dataset.page)
        if (annotsHiddenRef.current) return
        const [px, py] = pagePointFromClient(clientX, clientY, pageEl)
        const hit = annotationHitTest(annotsFor(pane, pageNumber), px, py)
        if (hit) {
          // Single click SELECTS a text box (frame +
          // drag-to-move); double-click opens the text editor.
          setSelected({ pageNumber, localId: hit.id, doc })
          setAnnotPopover({
            x: clientX,
            y: clientY,
            avoid: annotAvoidRect(pageNumber, hit),
            pageNumber,
            localId: hit.id,
            doc
          })
        } else {
          setSelected(null)
        }
      }, 0)
    },
    [openMenuAt, pagePointFromClient, applyMarkup, annotAvoidRect, annotsFor, docOf, xfaOf]
  )

  // A pen over text with a markup tool armed marks it (pen-select.ts). On the
  // body, since the split's other column takes the armed tool too. The class
  // holds off Chromium's pen pan while the pen hovers (app.css).
  useEffect(() => {
    if (!active || !markupTool) return
    const root = document.documentElement
    root.classList.add('markup-armed')
    const off = installPenSelect(
      document.body,
      () => markupToolRef.current !== null && !drawToolRef.current,
      () => {
        const mt = markupToolRef.current
        if (mt) applyMarkup(mt, prefsRef.current.markup[mt].color)
      }
    )
    return () => {
      root.classList.remove('markup-armed')
      off()
    }
  }, [active, markupTool, applyMarkup])

  // The same for a finger (touch-select.ts): an armed tool marks, otherwise the
  // menu opens under the selection's last line — unless it is open already,
  // since it acts on the selection as it stands.
  useEffect(() => {
    if (!active) return
    return installTouchSelect(
      () => markupToolRef.current !== null,
      (end) => {
        const node = window.getSelection()?.getRangeAt(0).endContainer
        const el = node instanceof Element ? node : node?.parentElement
        const pageEl = el?.closest<HTMLElement>('.pdf-page')
        if (!pageEl || drawToolRef.current || penNear()) return
        if (!allPageElsRef.current().includes(pageEl) || xfaOf(paneOfEl(pageEl))) return
        const mt = markupToolRef.current
        if (mt) applyMarkup(mt, prefsRef.current.markup[mt].color)
        else if (settingsRef.current.selectionMenuTrigger !== 'contextMenu' && !menuOpenRef.current)
          openMenuAt(end.right, end.bottom + 22, pageEl)
      }
    )
  }, [active, applyMarkup, openMenuAt, xfaOf])

  useEffect(() => {
    if (!active) return
    return installPenEraser(document.body, (pageEl, clientX, clientY) => {
      const pane = paneOfEl(pageEl)
      if (annotsHiddenRef.current || !allPageElsRef.current().includes(pageEl) || xfaOf(pane)) return
      const [x, y] = pagePointFromClient(clientX, clientY, pageEl)
      eraseAt(Number(pageEl.dataset.page), x, y, docOf(pane))
    })
  }, [active, eraseAt, pagePointFromClient, docOf, xfaOf])

  // Double-click a text box to re-open it in the editor (edit text + resize the
  // box after insertion). Ignored while a draw/markup tool is armed.
  const onPagesDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (drawToolRef.current || markupToolRef.current) return
      const pageEl = (e.target as HTMLElement | null)?.closest?.('.pdf-page') as HTMLElement | null
      if (!pageEl) return
      const pageNumber = Number(pageEl.dataset.page)
      const [px, py] = pagePointFromClient(e.clientX, e.clientY, pageEl)
      const hit = annotationHitTest(annotsFor(paneOfEl(pageEl), pageNumber), px, py)
      if (hit && hit.type === 'freetext') {
        e.preventDefault()
        openFreeTextEditor(pageNumber, hit)
      }
    },
    [pagePointFromClient, openFreeTextEditor, annotsFor]
  )

  /** Hand tool: drag the column under the pointer. Window listeners rather
   *  than pointer capture, since the pages' handlers are mouse events — a
   *  finger pans natively and never reaches here, and a pen the browser does
   *  not pan arrives as compat mouse events and pans the same way. A paged
   *  column holds its snap for the drag, as the pinch does, and takes it
   *  back on release. */
  const startHandDrag = useCallback((e: React.MouseEvent) => {
    const el = e.currentTarget as HTMLElement
    const startX = e.clientX
    const startY = e.clientY
    const left = el.scrollLeft
    const top = el.scrollTop
    e.preventDefault()
    el.classList.add('is-grabbing')
    holdSnap(el)
    const move = (ev: MouseEvent): void => {
      el.scrollLeft = left - (ev.clientX - startX)
      el.scrollTop = top - (ev.clientY - startY)
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      window.removeEventListener('blur', up)
      el.classList.remove('is-grabbing')
      releaseSnap(el)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    window.addEventListener('blur', up)
  }, [])

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    setMenu((m) => (m ? null : m))
    setAnnotPopover((p) => (p ? null : p))
    // A lingering citation highlight releases on the next interaction with
    // the document (while searching, the search UI owns the highlight) —
    // except that a passage a tool pointed at survives the click that only
    // brings this window to the front: the reader arrives from another
    // program, and that first click is how they get here, not a word about
    // the mark.
    const arriving = performance.now() - windowFocusedAtRef.current < 300
    if (!searchOpenRef.current) setSearchHits((h) => (h && !(h.stays && arriving) ? null : h))
    // Mousedown on a note bubble arms a drag (movement threshold decides
    // between drag and the plain click that opens the popover)
    if (handToolRef.current) {
      if (e.button === 0) startHandDrag(e)
      return
    }
    if (e.button !== 0 || drawToolRef.current || annotsHiddenRef.current) return
    // A resize handle already took this gesture. Its pointerdown fires first and
    // stops there, but the compat mousedown still arrives here — without this the
    // same press would arm a MOVE as well, and the two would fight.
    if (annotResizeRef.current || markupEditRef.current) return
    // A finger's tap sends these mouse events after the lift, with no pointerup
    // to come: a drag armed here would hang on to the mark
    const from = e.nativeEvent as MouseEvent & { sourceCapabilities?: { firesTouchEvents: boolean } | null }
    if (from.sourceCapabilities?.firesTouchEvents) return
    const pageEl = (e.target as HTMLElement | null)?.closest?.('.pdf-page') as HTMLElement | null
    if (!pageEl) return
    const pageNumber = Number(pageEl.dataset.page)
    const [hx, hy] = pagePointFromClient(e.clientX, e.clientY, pageEl)
    const hit = annotationHitTest(annotsFor(paneOfEl(pageEl), pageNumber), hx, hy)
    if (hit && isMovableAnnotation(hit) && hit.quads[0]) {
      annotDragRef.current = {
        pageNumber,
        record: hit,
        startClientX: e.clientX,
        startClientY: e.clientY,
        moved: false,
        scale: scaleOfPageElRef.current(pageEl),
        rotation: rotationOfPageElRef.current(pageEl),
        pane: paneOfEl(pageEl)
      }
      e.preventDefault()
    }
  }, [pagePointFromClient, annotsFor])

  // ---------- Hover comment card ----------
  //
  // A note's or a markup's comment, shown while the pointer rests on the
  // mark. Until 2026-10-27 this was a tooltip: it followed the pointer, had
  // no height limit and died the moment the pointer left the mark, so a long
  // comment ran off the window and could not be reached (Emil). Now it is a
  // card in the link preview's mould: hung off the mark itself so it stands
  // still while the pointer travels to it, kept open while the pointer is on
  // the mark OR the card (with the preview's grace for the way between), cut
  // at a height with the edge fading where more is left (no scrollbar), and
  // closed by Esc, a scroll, a click, or the pointer leaving both.

  const HOVER_CLOSE_GRACE_MS = 220
  const [hoverTip, setHoverTip] = useState<{
    id: string
    text: string
    /** The mark's box in viewport coordinates — the card hangs off it */
    anchor: { left: number; top: number; right: number; bottom: number }
    /** Which document the mark is in — a source chip in the card goes there */
    doc: DocId
  } | null>(null)
  const hoverTipRef = useRef(hoverTip)
  hoverTipRef.current = hoverTip
  const hoverThrottleRef = useRef(0)
  const hoverCloseTimer = useRef(0)
  /** The pointer is on the card itself — a miss on the pages must not close it */
  const hoverOnCardRef = useRef(false)
  const clearHoverClose = useCallback(() => {
    if (hoverCloseTimer.current) {
      window.clearTimeout(hoverCloseTimer.current)
      hoverCloseTimer.current = 0
    }
  }, [])
  const scheduleHoverClose = useCallback(() => {
    if (!hoverTipRef.current) return
    clearHoverClose()
    hoverCloseTimer.current = window.setTimeout(() => {
      hoverCloseTimer.current = 0
      if (!hoverOnCardRef.current) setHoverTip(null)
    }, HOVER_CLOSE_GRACE_MS)
  }, [clearHoverClose])
  const closeHoverTip = useCallback(() => {
    clearHoverClose()
    hoverOnCardRef.current = false
    if (hoverTipRef.current) setHoverTip(null)
  }, [clearHoverClose])
  // The card is a transient: anything that moves the page under it or asks
  // for something else closes it at once. A scroll INSIDE the card is its
  // own (overscroll-behavior: contain keeps it off the pages).
  useEffect(() => {
    if (!hoverTip) return
    const inCard = (target: EventTarget | null): boolean =>
      !!(target as Element | null)?.closest?.('.annot-hover-tip')
    const onScroll = (e: Event): void => {
      if (!inCard(e.target)) closeHoverTip()
    }
    const onDown = (e: MouseEvent): void => {
      if (!inCard(e.target)) closeHoverTip()
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('mousedown', onDown, true)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('mousedown', onDown, true)
    }
  }, [hoverTip, closeHoverTip])
  /** Open AND on screen: a menu, a bubble or a note draft over the mark
   *  takes the card's place, and Esc then goes to that, not to the card */
  const hoverCardShown = hoverTip !== null && !menu && !annotPopover && !noteDraft

  const onPagesMouseMove = useCallback((e: React.MouseEvent) => {
    const now = performance.now()
    if (now - hoverThrottleRef.current < 80) return
    hoverThrottleRef.current = now
    if (immersiveRef.current) wakeHudRef.current()
    // Moving back over the pages retracts any peeked edge panel — but not
    // during the slide-in, or the panel flickers straight back out (see
    // peekOpenedAtRef).
    if (now - peekOpenedAtRef.current > 260) {
      if (tocPeekRef.current) setTocPeek(false)
      if (aiPeekRef.current) setAiPeek(false)
    }
    if (drawToolRef.current || annotDragRef.current || annotsHiddenRef.current) {
      closeHoverTip()
      return
    }
    const pageEl = (e.target as HTMLElement | null)?.closest?.('.pdf-page') as HTMLElement | null
    if (!pageEl) {
      scheduleHoverClose()
      return
    }
    const pageNumber = Number(pageEl.dataset.page)
    const [hx, hy] = pagePointFromClient(e.clientX, e.clientY, pageEl)
    // annotsFor: the card reads whatever document the hovered COLUMN shows
    const hit = annotationHitTest(annotsFor(paneOfEl(pageEl), pageNumber), hx, hy)
    const text = hit?.type !== 'freetext' ? hit?.contents?.trim() : undefined
    if (hit && text) {
      // Back on the mark (or still on it): whatever close was pending is off
      clearHoverClose()
      const open = hoverTipRef.current
      if (open && open.id === hit.id && open.text === text) return
      const anchor = annotClientRect(pageEl, pageNumber, hit)
      if (anchor) setHoverTip({ id: hit.id, text, anchor, doc: docOf(paneOfEl(pageEl)) })
    } else {
      // Off the mark: the grace lets the pointer reach the card
      scheduleHoverClose()
    }
  }, [pagePointFromClient, annotsFor, annotClientRect, clearHoverClose, scheduleHoverClose, closeHoverTip, docOf])

  // ---------- Annotation dragging (note bubbles + geometric shapes) ----------

  const annotDragRef = useRef<{
    pageNumber: number
    record: PageAnnotation
    startClientX: number
    startClientY: number
    moved: boolean
    /** Scale and rotation of the pane the drag STARTED in, captured once: the
     *  cursor delta is divided by the scale and rotated into page space, and the
     *  two columns zoom AND rotate independently. */
    scale: number
    rotation: ViewRotation
    /** Which pane draws the drag ghost (it lives inside that pane's layout) */
    pane: PaneId
  } | null>(null)
  const dragEndAtRef = useRef(0)
  const [dragGhost, setDragGhost] = useState<{
    pageNumber: number
    x: number
    y: number
    w: number
    h: number
    color: [number, number, number]
    kind: 'bubble' | 'outline'
    /** Drawn inside this pane's page layout */
    pane: PaneId
  } | null>(null)

  /** Where the dragged annotation lands for a given cursor position (page space, clamped) */
  const dragTarget = useCallback(
    (drag: NonNullable<typeof annotDragRef.current>, clientX: number, clientY: number) => {
      const q = drag.record.quads[0]
      const size = sizes[drag.pageNumber - 1]
      const scale = drag.scale
      // The cursor delta is a VIEW-space vector; rotate it into page space so
      // the annotation follows the pointer under any rotation.
      const view = viewDeltaToPage(
        (clientX - drag.startClientX) / scale,
        (clientY - drag.startClientY) / scale,
        drag.rotation
      )
      const x = q.x + view.dx
      const y = q.y + view.dy
      return {
        x: clamp(x, 0, Math.max(0, (size?.w ?? q.x + q.w) - q.w)),
        y: clamp(y, 0, Math.max(0, (size?.h ?? q.y + q.h) - q.h))
      }
    },
    [sizes]
  )

  // Pointer events serve BOTH mouse and touch here: the mouse arms the drag in
  // onMouseDown, touch arms it in the touchstart handler (which suppresses
  // scrolling); either way these listeners move the ghost and commit the drop.
  useEffect(() => {
    if (!active) return
    const onMove = (e: PointerEvent): void => {
      const drag = annotDragRef.current
      if (!drag) return
      if (
        !drag.moved &&
        Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) < 3
      ) {
        return
      }
      drag.moved = true
      const { x, y } = dragTarget(drag, e.clientX, e.clientY)
      const q = drag.record.quads[0]
      setDragGhost({
        pageNumber: drag.pageNumber,
        x,
        y,
        w: q.w,
        h: q.h,
        color: drag.record.color,
        kind: drag.record.type === 'note' ? 'bubble' : 'outline',
        pane: drag.pane
      })
    }
    const onUp = (e: PointerEvent): void => {
      const drag = annotDragRef.current
      annotDragRef.current = null
      if (!drag) return
      setDragGhost(null)
      if (!drag.moved) {
        // Touch taps never get the compat mouseup (touchstart preventDefault
        // suppresses it), so give them the same affordance as a mouse click:
        // tap selects (frame + popover); a second tap on an already-selected
        // text box opens the editor (the touch stand-in for double-click).
        if (e.pointerType === 'touch') {
          const sel = selectedRef.current
          const doc = docOf(drag.pane)
          if (
            drag.record.type === 'freetext' &&
            sel?.pageNumber === drag.pageNumber &&
            sel.localId === drag.record.id
          ) {
            openFreeTextEditor(drag.pageNumber, drag.record)
          } else {
            setSelected({ pageNumber: drag.pageNumber, localId: drag.record.id, doc })
            setAnnotPopover({
              x: e.clientX,
              y: e.clientY,
              avoid: annotAvoidRect(drag.pageNumber, drag.record),
              pageNumber: drag.pageNumber,
              localId: drag.record.id,
              doc
            })
          }
        }
        return
      }
      dragEndAtRef.current = performance.now()
      const { x, y } = dragTarget(drag, e.clientX, e.clientY)
      const q = drag.record.quads[0]
      const dx = x - q.x
      const dy = y - q.y
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return
      const patch: AnnotPatch = {
        quads: drag.record.quads.map((quad) => ({ ...quad, x: quad.x + dx, y: quad.y + dy })),
        translate: { dx, dy }
      }
      if (drag.record.strokes) {
        patch.strokes = drag.record.strokes.map((s) =>
          s.map(([px, py]) => [px + dx, py + dy] as [number, number])
        )
      }
      setSelected({ pageNumber: drag.pageNumber, localId: drag.record.id, doc: docOf(drag.pane) })
      changeAnnotation(drag.pageNumber, drag.record, patch, docOf(drag.pane))
    }
    const onCancel = (): void => {
      if (!annotDragRef.current) return
      annotDragRef.current = null
      setDragGhost(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [active, dragTarget, changeAnnotation, openFreeTextEditor, annotAvoidRect, docOf])

  // ---------- Annotation resizing (corner handles + line endpoints) ----------
  //
  // The twin of dragging: same pointer listeners, same ghost, same undo — the
  // difference is that a move sends a delta and this sends the NEW geometry
  // (engine support landed with ModifyAnnotationRequest.quads/strokes). Only
  // offered unrotated, like the draw tools, because the maths below treats the
  // cursor delta as page space.

  const annotResizeRef = useRef<{
    pageNumber: number
    record: PageAnnotation
    handle: ResizeHandle
    startClientX: number
    startClientY: number
    moved: boolean
    /** Scale of the pane the grab started in (the columns zoom apart) */
    scale: number
    pane: PaneId
  } | null>(null)
  const [resizeGhost, setResizeGhost] = useState<{
    pageNumber: number
    rect: PageRect
    /** Set for a line/arrow: the ghost draws the line itself, since the box
     *  around a diagonal says nothing about where the end will land. */
    line: [[number, number], [number, number]] | null
    pane: PaneId
  } | null>(null)

  /** The geometry a resize would commit for this cursor position: page space,
   *  clamped to the page, never below MIN_SHAPE_SIZE. */
  const resizeTarget = useCallback(
    (
      rs: NonNullable<typeof annotResizeRef.current>,
      clientX: number,
      clientY: number
    ): { rect: PageRect; strokes?: [number, number][][] } => {
      // The clamp box comes from the document the pane SHOWS — pane B's own
      // page sizes when it holds another file
      const size = (rs.pane === 'b' && sessionBRef.current
        ? sessionBRef.current.sizes
        : sizes)[rs.pageNumber - 1]
      const maxW = size?.w ?? Infinity
      const maxH = size?.h ?? Infinity
      const dx = (clientX - rs.startClientX) / rs.scale
      const dy = (clientY - rs.startClientY) / rs.scale
      const box = quadsUnion(rs.record.quads)

      if (rs.handle === 'p0' || rs.handle === 'p1') {
        const pts = rs.record.strokes?.[0]
        const a0 = pts?.[0]
        const b0 = pts?.[1]
        if (!a0 || !b0) return { rect: box }
        const grabbed = rs.handle === 'p0' ? a0 : b0
        const moved: [number, number] = [
          clamp(grabbed[0] + dx, 0, maxW),
          clamp(grabbed[1] + dy, 0, maxH)
        ]
        const a = rs.handle === 'p0' ? moved : a0
        const b = rs.handle === 'p0' ? b0 : moved
        return { rect: lineQuad(a, b, rs.record.width ?? 2), strokes: [[a, b]] }
      }

      // The corner opposite the grabbed one is the anchor: it stays exactly put
      // while the grabbed corner follows the cursor.
      const left = rs.handle === 'tl' || rs.handle === 'bl'
      const top = rs.handle === 'tl' || rs.handle === 'tr'
      const anchorX = left ? box.x + box.w : box.x
      const anchorY = top ? box.y + box.h : box.y
      const movedX = clamp((left ? box.x : box.x + box.w) + dx, 0, maxW)
      const movedY = clamp((top ? box.y : box.y + box.h) + dy, 0, maxH)
      let w = Math.max(MIN_SHAPE_SIZE, Math.abs(movedX - anchorX))
      let h = Math.max(MIN_SHAPE_SIZE, Math.abs(movedY - anchorY))
      if (rs.record.type === 'freetext') {
        // A text box may never shrink below its own letters: the widest word
        // sets the width floor, the wrap at the candidate width sets the
        // height floor. The ghost simply stops following the cursor there.
        const min = freetextMinSize(
          rs.record.contents ?? '',
          rs.record.fontSize ?? FREETEXT_SIZE,
          w,
          rs.record.font
        )
        w = Math.max(w, min.w)
        h = Math.max(h, min.h)
      }
      // The box grows away from the anchored corner when a minimum kicks in,
      // so that corner stays exactly put; the upper clamp keeps a box that
      // hit the page edge from sticking out.
      const rect: PageRect = {
        x: clamp(movedX < anchorX ? anchorX - w : anchorX, 0, Math.max(0, maxW - w)),
        y: clamp(movedY < anchorY ? anchorY - h : anchorY, 0, Math.max(0, maxH - h)),
        w,
        h
      }
      if (rs.record.type !== 'ink' || !rs.record.strokes) return { rect }
      // Ink scales with its box. Both the factors and the anchor come from the
      // STROKE's own box, not the record's: the record's is inset by the stroke
      // width, and scaling about that corner drifts the drawing by pad × (s − 1)
      // — measured at ~2 pt, enough to see the anchored corner creep.
      const pad = inkPad(rs.record.width ?? 2)
      const src = strokesBox(rs.record.strokes)
      const sx = src.w > 0.01 ? Math.max(1, rect.w - 2 * pad) / src.w : 1
      const sy = src.h > 0.01 ? Math.max(1, rect.h - 2 * pad) / src.h : 1
      const ax = left ? src.x + src.w : src.x
      const ay = top ? src.y + src.h : src.y
      const strokes = rs.record.strokes.map((s) =>
        s.map(([px, py]) => [ax + (px - ax) * sx, ay + (py - ay) * sy] as [number, number])
      )
      // Recompute the box from the scaled strokes so it matches what drawing the
      // same shape by hand would have produced (stroke-width padding included).
      return { rect: inkQuad(strokes, rs.record.width ?? 2), strokes }
    },
    [sizes]
  )

  const onResizeStart = useCallback(
    (pageNumber: number, record: PageAnnotation, handle: ResizeHandle, e: React.PointerEvent) => {
      const pageEl = (e.target as HTMLElement | null)?.closest?.('.pdf-page') as HTMLElement | null
      if (!pageEl) return
      annotResizeRef.current = {
        pageNumber,
        record,
        handle,
        startClientX: e.clientX,
        startClientY: e.clientY,
        moved: false,
        scale: scaleOfPageElRef.current(pageEl),
        pane: paneOfEl(pageEl)
      }
    },
    []
  )

  useEffect(() => {
    if (!active) return
    const onMove = (e: PointerEvent): void => {
      const rs = annotResizeRef.current
      if (!rs) return
      if (!rs.moved && Math.hypot(e.clientX - rs.startClientX, e.clientY - rs.startClientY) < 3) {
        return
      }
      rs.moved = true
      const next = resizeTarget(rs, e.clientX, e.clientY)
      setResizeGhost({
        pageNumber: rs.pageNumber,
        rect: next.rect,
        line: next.strokes?.[0]?.length === 2 ? [next.strokes[0][0], next.strokes[0][1]] : null,
        pane: rs.pane
      })
    }
    const onUp = (e: PointerEvent): void => {
      const rs = annotResizeRef.current
      annotResizeRef.current = null
      if (!rs) return
      setResizeGhost(null)
      if (!rs.moved) return
      // Suppress the click that would otherwise reopen the properties popover
      dragEndAtRef.current = performance.now()
      const next = resizeTarget(rs, e.clientX, e.clientY)
      const before = quadsUnion(rs.record.quads)
      const same =
        Math.abs(next.rect.x - before.x) < 0.01 &&
        Math.abs(next.rect.y - before.y) < 0.01 &&
        Math.abs(next.rect.w - before.w) < 0.01 &&
        Math.abs(next.rect.h - before.h) < 0.01
      if (same) return
      setSelected({ pageNumber: rs.pageNumber, localId: rs.record.id, doc: docOf(rs.pane) })
      const patch: AnnotPatch = { quads: [next.rect] }
      if (next.strokes) patch.strokes = next.strokes
      changeAnnotation(rs.pageNumber, rs.record, patch, docOf(rs.pane))
    }
    const onCancel = (): void => {
      if (!annotResizeRef.current) return
      annotResizeRef.current = null
      setResizeGhost(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [active, resizeTarget, changeAnnotation, docOf])

  /** ONE page's text, for the interactive path. The whole-document pass is far
   *  too slow to sit inside a gesture — a 15-page paper takes over a second, and
   *  the end of a highlight has to start moving now. Cached per page; the
   *  full-document texts are preferred when they happen to exist already. */
  // Per DOCUMENT: the split column's other file keeps its own cache, cleared
  // by the splitDoc effect when the column's document changes (a reload of the
  // same file keeps it — the text does not move when a mark is saved).
  const onePageTextRef = useRef({
    main: new Map<number, PageText>(),
    split: new Map<number, PageText>()
  })
  const onePageTextPendingRef = useRef({
    main: new Map<number, Promise<PageText>>(),
    split: new Map<number, Promise<PageText>>()
  })
  const pageTextFor = useCallback(
    (pageNumber: number, doc: DocId = 'main'): PageText | undefined =>
      doc === 'split'
        ? onePageTextRef.current.split.get(pageNumber)
        : (pageTextsRef.current?.[pageNumber - 1] ?? onePageTextRef.current.main.get(pageNumber)),
    []
  )
  const ensureOnePageText = useCallback(
    (pageNumber: number, doc: DocId = 'main'): void => {
      const proxy = doc === 'split' ? sessionBRef.current?.pdf : pdf
      if (!proxy || pageTextFor(pageNumber, doc)) return
      const pending = onePageTextPendingRef.current[doc]
      if (pending.has(pageNumber)) return
      const p = buildPageText(proxy, pageNumber)
      pending.set(pageNumber, p)
      void p
        .then((text) => onePageTextRef.current[doc].set(pageNumber, text))
        .finally(() => pending.delete(pageNumber))
    },
    [pdf, pageTextFor]
  )

  // ---------- Dragging the ends of a text markup ----------
  //
  // A highlight one line too short used to mean erase and mark again: nothing in
  // the file says which words a Highlight covers — it is a list of rectangles,
  // and the text under them is only knowable through the rendered text layer.
  // So the ends are edited in TEXT terms: read the covered range back off the
  // page (text-range.ts), move one end to the offset under the cursor, snap to
  // whole words, and re-measure the rects the way search measures a match.
  //
  // Unrotated only: the rects come out of the text layer in view space, and the
  // view→page inverse for a rotated page is not worth building for this.

  const markupEditRef = useRef<{
    pageNumber: number
    record: PageAnnotation
    end: 'start' | 'end'
    /** The range the mark covered when the drag began — resolved on FIRST USE,
     *  not at pointerdown. Reading it needs the page's extracted text, and on a
     *  15-page paper building that takes over a second: arming the drag only
     *  once it arrived meant the gesture was already over, so pressing a knob
     *  and dragging did nothing at all until the text happened to be cached. */
    from: CharRange | null
    pageEl: HTMLElement
    scale: number
    pane: PaneId
    /** The document the mark lives in — its text, its write path */
    doc: DocId
    moved: boolean
    /** Last range resolved, so the commit does not re-measure */
    latest: { range: CharRange; rects: PageRect[] } | null
  } | null>(null)
  const [markupPreview, setMarkupPreview] = useState<{
    pane: PaneId
    byPage: ReadonlyMap<number, PageRect[]>
  } | null>(null)

  // Selecting a mark is the move before reaching for its end, so extract the
  // text now: the drag needs it, and starting the pass on pointerdown loses a
  // race against the hand on any document of a serious size.
  useEffect(() => {
    if (!selected) return
    const doc = selected.doc ?? 'main'
    const list = doc === 'split' ? sessionBRef.current?.annots : annotsRef.current
    const record = list?.get(selected.pageNumber)?.find((r) => r.id === selected.localId)
    if (record && isTextMarkup(record)) ensureOnePageText(selected.pageNumber, doc)
  }, [selected, ensureOnePageText])

  const onMarkupEndStart = useCallback(
    (pageNumber: number, record: PageAnnotation, end: 'start' | 'end', e: React.PointerEvent) => {
      const pageEl = (e.target as HTMLElement | null)?.closest?.('.pdf-page') as HTMLElement | null
      if (!pageEl || !pdf) return
      const doc = docOf(paneOfEl(pageEl))
      // The properties popover opens right under the mark it belongs to, which is
      // exactly where the text you are extending onto lives. Get it out of the
      // way for the duration of the drag (measured: it swallowed the pointer).
      setAnnotPopover(null)
      // Arm SYNCHRONOUSLY. The range this mark covers is read from the page's
      // extracted text, which may still be building — resolve() picks it up the
      // moment it lands, so a drag started too early begins working mid-gesture
      // instead of being dropped on the floor.
      markupEditRef.current = {
        pageNumber,
        record,
        end,
        from: null,
        pageEl,
        scale: scaleOfPageElRef.current(pageEl),
        pane: paneOfEl(pageEl),
        doc,
        moved: false,
        latest: null
      }
      ensureOnePageText(pageNumber, doc)
    },
    [ensureOnePageText, docOf]
  )

  useEffect(() => {
    if (!active) return
    /** The range and rects this cursor position would commit */
    const resolve = (
      edit: NonNullable<typeof markupEditRef.current>,
      clientX: number,
      clientY: number
    ): { range: CharRange; rects: PageRect[] } | null => {
      const pageText = pageTextFor(edit.pageNumber, edit.doc)
      if (!pageText) return null // still extracting; the next move will find it
      // Where the mark started, read off the page the first time it is needed.
      const from = (edit.from ??= rangeOfQuads(
        edit.pageEl,
        pageText,
        edit.record.quads,
        edit.scale
      ))
      if (!from) return null
      const at = offsetAtPoint(edit.pageEl, pageText, clientX, clientY)
      if (at === null) return null
      // The end being dragged moves; the other one is the anchor. They may not
      // cross: a mark has to keep covering at least one character.
      const raw =
        edit.end === 'start'
          ? { start: Math.min(at, from.end - 1), end: from.end }
          : { start: from.start, end: Math.max(at, from.start + 1) }
      const range = snapToWords(pageText.text, raw)
      const rects = resolveMatchRects(edit.pageEl, pageText, range, edit.scale)
      return rects && rects.length > 0 ? { range, rects } : null
    }
    const onMove = (e: PointerEvent): void => {
      const edit = markupEditRef.current
      if (!edit) return
      const next = resolve(edit, e.clientX, e.clientY)
      if (!next) return
      // Same words as last frame: nothing to redraw (word snapping means most
      // pointer moves resolve to the range already shown).
      if (
        edit.latest &&
        edit.latest.range.start === next.range.start &&
        edit.latest.range.end === next.range.end
      ) {
        return
      }
      edit.moved = true
      edit.latest = next
      setMarkupPreview({ pane: edit.pane, byPage: new Map([[edit.pageNumber, next.rects]]) })
    }
    const onUp = (): void => {
      const edit = markupEditRef.current
      markupEditRef.current = null
      if (!edit) return
      setMarkupPreview(null)
      const next = edit.latest
      if (!edit.moved || !next) return
      if (next.range.start === edit.from?.start && next.range.end === edit.from?.end) return
      dragEndAtRef.current = performance.now()
      setSelected({ pageNumber: edit.pageNumber, localId: edit.record.id, doc: edit.doc })
      changeAnnotation(edit.pageNumber, edit.record, { quads: next.rects }, edit.doc)
    }
    const onCancel = (): void => {
      if (!markupEditRef.current) return
      markupEditRef.current = null
      setMarkupPreview(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [active, changeAnnotation, pageTextFor])

  // ---------- Chrome / fullscreen / keyboard ----------

  /** Any activity wakes the reading HUD; it fades again after idle */
  const wakeHud = useCallback(() => {
    setHudFaded((f) => (f ? false : f))
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current)
    hudTimerRef.current = window.setTimeout(() => setHudFaded(true), 2600)
  }, [])
  wakeHudRef.current = wakeHud

  useEffect(() => {
    if (immersive) wakeHud()
    else {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current)
      setHudFaded(false)
    }
  }, [immersive, wakeHud])

  // Only the active tab's presentation state drives the app shell (it tucks
  // the tab bar so the slideshow overlay owns the whole window).
  useEffect(() => {
    if (active) onPresentationChange(presentation)
  }, [active, presentation, onPresentationChange])

  // …and only the active tab's chrome. An inactive tab-view is display:none,
  // so its reveal zone can never be hovered anyway — but a tab SWITCH would
  // otherwise leave the shell holding the old tab's answer.
  useEffect(() => {
    if (active) onChromeVisible(toolbarPinned || toolbarPeek)
  }, [active, toolbarPinned, toolbarPeek, onChromeVisible])

  // Pin / unpin the toolbar (Edge-style). Unpinned, it hides itself and
  // reveals on top-edge hover; the choice is remembered across sessions.
  // Unpinning is treated as "immersive reading": the side panels collapse to
  // hover-only too (their open state is remembered and restored on re-pin) so
  // the whole chrome gets out of the way in one gesture.
  const preUnpinPanelsRef = useRef<{ toc: boolean; ai: boolean } | null>(null)
  const togglePin = useCallback(() => {
    setToolbarPinned((pinned) => {
      const next = !pinned
      saveToolbarPinned(next)
      if (!next) {
        setToolbarPeek(false)
        preUnpinPanelsRef.current = { toc: tocPinnedRef.current, ai: aiPinnedRef.current }
        setTocPinned(false)
        setAiPinned(false)
        showToast(t('viewer.toolbarUnpinnedToast'))
      } else {
        // Restore panels that were open before unpinning, but never close one
        // the reader opened while immersive.
        const saved = preUnpinPanelsRef.current
        if (saved) {
          if (saved.toc) setTocPinned(true)
          if (saved.ai) setAiPinned(true)
          preUnpinPanelsRef.current = null
        }
      }
      return next
    })
  }, [showToast])

  /** Gear menu → "Nullstill til standard" (behind a confirmation).
   *
   *  Scope: every PREFERENCE the app remembers — theme, language, keep-awake,
   *  tool colours/widths/opacities, eraser scope, remembered custom colours,
   *  recent search queries, panel widths, toolbar auto-hide — plus this
   *  document's view state.
   *
   *  Deliberately NOT touched: stored API keys (losing those is a real cost and
   *  has nothing to do with "the UI looks wrong"), the recents library, reading
   *  positions, and — obviously — any annotation in any file. The confirm
   *  dialog's detail line says so, so the user knows before pressing it. */
  const resetPreferences = useCallback(() => {
    // Spread, not a literal: this argument is a Partial<Settings>, so a new
    // preference listed here by hand would compile clean and silently stop
    // being reset.
    onSettingsChange({ ...DEFAULT_SETTINGS })
    clearToolPrefs()
    setPrefs(structuredClone(DEFAULT_TOOL_PREFS))
    clearCustomColors()
    clearSearchHistory()
    saveSearchListOpen(false)
    // The assistant re-reads this when the panel next opens
    clearAiTextScale()
    // The reading font goes back to the system face at once; the menu's
    // field re-reads the store when it next opens
    clearReadingFont()
    applyReadingFont('')
    setPanelW({ ...PANEL_DEFAULTS })
    try {
      localStorage.removeItem(PANEL_LS_KEY)
    } catch {
      /* best-effort */
    }
    saveToolbarPinned(true)
    setToolbarPinned(true)
    setToolbarPeek(false)
    // Document view state too: a reader who resets because "everything looks
    // wrong" means the rotated, spread-out, oddly-zoomed page as well.
    setAnnotsHidden(false)
    setActiveTool(null)
    setMarkupTool(null)
    reanchorFor(0, false, false)
    setRotation(0)
    setSpreadPref(false)
    setCoverPage(false)
    setBubbleSizes(new Map())
    fitModeRef.current = 'page'
    setFitMode('page')
    refitRef.current()
    showToast(t('reset.done'))
  }, [onSettingsChange, reanchorFor, showToast])

  // Fullscreen is just OS fullscreen — the pin state and presentation mode are
  // independent, and the user combines them as they like
  const toggleFullscreen = useCallback(() => {
    setFullscreen((f) => {
      const next = !f
      bridge.setFullscreen(next)
      if (next) showToast(t('viewer.fullscreenToast'))
      return next
    })
  }, [showToast])

  // Presentation mode: a self-contained fullscreen slideshow overlay. Entering
  // takes the window into OS fullscreen (if it wasn't already) so nothing but
  // the current page shows; exiting restores the previous fullscreen state.
  const presFullscreenRef = useRef(false)
  const enterPresentation = useCallback(() => {
    presFullscreenRef.current = !fullscreen
    if (!fullscreen) bridge.setFullscreen(true)
    setPresentation(true)
    setToolbarPeek(false)
    setTocPeek(false)
    setAiPeek(false)
    showToast(t('viewer.presentToast'))
  }, [fullscreen, showToast])

  const openOverview = useCallback(() => {
    setMenu(null)
    setAnnotPopover(null)
    setToolbarPeek(false)
    setTocPeek(false)
    setAiPeek(false)
    setOverview(true)
  }, [])
  /** Back to the pages, the keyboard in the column that was being read */
  const closeOverview = useCallback(() => {
    setOverview(false)
    // Once the viewer takes focus again (it is inert behind the overview)
    window.setTimeout(() => handleForRef.current(activePaneRef.current)?.el()?.focus({ preventScroll: true }), 0)
  }, [])

  const exitPresentation = useCallback(() => {
    setPresentation(false)
    if (presFullscreenRef.current) {
      presFullscreenRef.current = false
      bridge.setFullscreen(false)
    }
  }, [])

  // In the browser/extension the first Esc is consumed by the browser itself
  // (it exits HTML fullscreen without delivering the keydown), which used to
  // leave the presentation overlay behind for a second Esc. Losing fullscreen
  // while presenting therefore exits the presentation too — one Esc does both.
  useEffect(() => {
    if (!presentation) return
    return bridge.onFullScreen((fs) => {
      if (!fs) exitPresentation()
    })
  }, [presentation, exitPresentation])

  // ---------- Navigation history ----------
  //
  // One stack PER COLUMN. Once a link followed in one column lands in the other,
  // a single shared history would be incoherent: "back" has to mean "back in the
  // column that moved". The pills and Alt+←/→ act on the active column.

  /** A NEW jump clears that column's forward stack (like browser history) */
  const pushBack = useCallback((pane: PaneId) => {
    const current = handleForRef.current(pane)?.position()
    if (!current) return
    setNavStacks((prev) => ({
      ...prev,
      [pane]: { back: [...prev[pane].back.slice(-49), current], forward: [] }
    }))
  }, [])

  /** Jump with a breadcrumb so the reader can return (sidebar, links, go-to) */
  const jumpToPageIn = useCallback(
    (pane: PaneId, page: number) => {
      const handle = handleForRef.current(pane)
      if (!handle?.ready()) return
      pushBack(pane)
      handle.scrollToPage(page)
    },
    [pushBack]
  )
  /** Sidebar/thumbnail jumps go to the column being worked in — unless that
   *  column shows a different document (thumbnails are the main document's) */
  const jumpToPage = useCallback(
    (page: number) => jumpToPageIn(mainDocPane(), page),
    [jumpToPageIn, mainDocPane]
  )
  /** The column those jumps move, for the outline to follow the reading in */
  const readingPane = useCallback(() => handleForRef.current(mainDocPane()), [mainDocPane])
  const readsInB = splitOpen && activePane === 'b' && !foreign
  const readingPage = readsInB ? paneBPage : currentPage
  goToPaneBPageRef.current = (page: number) => jumpToPageIn('b', page)

  const navStep = useCallback((direction: 'back' | 'forward') => {
    const pane = activePaneRef.current
    const handle = handleForRef.current(pane)
    if (!handle?.ready()) return
    setNavStacks((prev) => {
      const stack = prev[pane]
      const from = direction === 'back' ? stack.back : stack.forward
      const target = from[from.length - 1]
      if (!target) return prev
      const current = handle.position()
      handle.scrollToPage(target.page, target.offset)
      return {
        ...prev,
        [pane]:
          direction === 'back'
            ? {
                back: stack.back.slice(0, -1),
                forward: current ? [...stack.forward, current] : stack.forward
              }
            : {
                back: current ? [...stack.back, current] : stack.back,
                forward: stack.forward.slice(0, -1)
              }
      }
    })
  }, [])
  const goBack = useCallback(() => navStep('back'), [navStep])
  const goForward = useCallback(() => navStep('forward'), [navStep])

  // The nav pills fade out after idle time; navigation or hovering their
  // corner brings them back
  const revealPills = useCallback(() => {
    if (pillsTimerRef.current) window.clearTimeout(pillsTimerRef.current)
    setPillsFaded(false)
  }, [])

  const schedulePillsFade = useCallback((delay = 2600) => {
    if (pillsTimerRef.current) window.clearTimeout(pillsTimerRef.current)
    pillsTimerRef.current = window.setTimeout(() => setPillsFaded(true), delay)
  }, [])

  /** The active column's history — what the pills and Alt+←/→ act on */
  const activeNav = navStacks[activePane]

  useEffect(() => {
    if (activeNav.back.length === 0 && activeNav.forward.length === 0) return
    revealPills()
    schedulePillsFade()
  }, [activeNav, revealPills, schedulePillsFade])

  const exportAnnotations = useCallback(
    async (format: ExportFormat) => {
      if (!pdf) return
      const rows = await collectExportRows(pdf, annotsRef.current)
      if (rows.length === 0) {
        showToast(t('viewer.nothingToExport'))
        return
      }
      const meta = { fileName: payload.name, exportedAt: new Date().toLocaleString(locale()) }
      const base = payload.name.replace(/\.pdf$/i, '')
      const suffix = t('export.suffix')
      const [content, name]: [string | Uint8Array, string] =
        format === 'markdown'
          ? [toMarkdown(rows, meta), `${base} - ${suffix}.md`]
          : format === 'html'
            ? [toHtml(rows, meta), `${base} - ${suffix}.html`]
            : format === 'docx'
              ? [toDocx(rows, meta), `${base} - ${suffix}.docx`]
              : [toPlainText(rows, meta), `${base} - ${suffix}.txt`]
      const result = await bridge.saveTextFile(name, content)
      if (result && 'error' in result) showToast(t('viewer.saveFailed', { error: errorText(result) }))
      else if (result) showToast(t('viewer.exported', { path: result.path }))
    },
    [pdf, payload.name, showToast]
  )

  /** «Kopier for KI»: this document's marks and conversations as one text for
   *  a tool that cannot reach the MCP server (ChatGPT in a browser). The
   *  reader's own act, so a locked document copies too — like the export. */
  const copyNotesForAi = useCallback(async () => {
    if (!pdf) return
    const record = buildDocNotes({
      path: payload.path,
      name: payload.name,
      annots: annotsRef.current,
      excerpts: await computeExcerpts(pdf, annotsRef.current),
      pages: pdf.numPages,
      doi,
      title: metaTitle,
      locked: false
    })
    const md = copyForAiMarkdown(record, await bridge.getConversations(payload.path))
    if (!md) {
      showToast(t('viewer.nothingToCopy'))
      return
    }
    navigator.clipboard?.writeText(md).then(
      () => showToast(t('viewer.copiedForAi')),
      () => {} // clipboard denied — nothing sensible to do
    )
  }, [pdf, payload.path, payload.name, doi, metaTitle, showToast])

  const jumpToAnnotIn = useCallback((pane: PaneId, pageNumber: number, record: PageAnnotation) => {
    const handle = handleForRef.current(pane)
    const el = handle?.el()
    if (!handle?.ready() || !el) return
    pushBack(pane)
    const q = record.quads[0]
    // A third of the way down, so the mark has its context above it
    handle.scrollToPageY(pageNumber, q?.y ?? 0, el.clientHeight * 0.3)
  }, [pushBack])
  /** Select an annotation and bring it into view in the given column — the
   *  navigation behind the Merknader tab's cards and the margin's arrows. */
  const jumpSelectAnnotIn = useCallback(
    (pane: PaneId, pageNumber: number, record: PageAnnotation) => {
      setAnnotPopover(null)
      setSelected({ pageNumber, localId: record.id })
      jumpToAnnotIn(pane, pageNumber, record)
    },
    [jumpToAnnotIn]
  )
  /** The tab serves whichever column is being worked in (main document) */
  const jumpSelectAnnot = useCallback(
    (pageNumber: number, record: PageAnnotation) =>
      jumpSelectAnnotIn(mainDocPane(), pageNumber, record),
    [jumpSelectAnnotIn, mainDocPane]
  )

  /** Resolve a pdf.js destination and scroll the given column to it. The
   *  destination belongs to whatever DOCUMENT the column shows — a foreign
   *  pane B resolves against its own session, everything else against the
   *  tab's document. */
  const jumpToDestIn = useCallback(
    async (pane: PaneId, dest: unknown) => {
      const handle = handleForRef.current(pane)
      const session = pane === 'b' ? sessionBRef.current : null
      const doc = session?.pdf ?? pdf
      const paneSizes = session ? session.sizes : sizesRef.current
      if (!doc || !handle?.ready()) return
      try {
        const explicit =
          typeof dest === 'string' ? await doc.getDestination(dest) : (dest as unknown[] | null)
        if (!Array.isArray(explicit) || explicit.length === 0) return
        const ref = explicit[0]
        const pageIndex = typeof ref === 'number' ? ref : await doc.getPageIndex(ref as never)
        if (pageIndex < 0 || pageIndex >= paneSizes.length) return
        pushBack(pane)
        // XYZ destinations carry a precise y in PDF user space (bottom-up)
        const destName = (explicit[1] as { name?: string } | undefined)?.name
        if (destName === 'XYZ' && typeof explicit[3] === 'number') {
          const size = paneSizes[pageIndex]
          handle.scrollToPageY(pageIndex + 1, clamp(size.h - explicit[3], 0, size.h), 8)
        } else {
          handle.scrollToPage(pageIndex + 1)
        }
      } catch (err) {
        console.error('pdfx: klarte ikke å følge lenken', err)
      }
    },
    [pdf, pushBack]
  )
  /** Outline entries in the sidebar move the column being worked in (the
   *  outline is the main document's — never a column showing another file) */
  const jumpToDest = useCallback(
    (dest: unknown) => jumpToDestIn(mainDocPane(), dest),
    [jumpToDestIn, mainDocPane]
  )

  /**
   * A hyperlink followed in `from`. With the split open it lands in the OTHER
   * column and leaves `from` exactly where it is — following a cross-reference
   * should never cost you the sentence you were reading. The column that moved
   * gets the breadcrumb, so "back" there returns from the excursion. With one
   * column there is nowhere else to go, so it navigates in place as always.
   */
  /** Run `fn` once a column can actually be scrolled. A column that has just
   *  been mounted has no layout for a beat, and "open the split, then jump the
   *  new column" has to survive that gap. */
  const whenPaneReady = useCallback((pane: PaneId, fn: () => void) => {
    const t0 = Date.now()
    const tick = (): void => {
      if (handleForRef.current(pane)?.ready()) {
        fn()
        return
      }
      if (Date.now() - t0 > 2500) return // the column never came up; drop it
      window.setTimeout(tick, 60)
    }
    tick()
  }, [])
  whenPaneReadyRef.current = whenPaneReady

  /**
   * A hyperlink followed in column `from`.
   *
   * Plain click navigates in place, as it always has. Ctrl/Cmd+click means "show
   * it over there": it lands in the OTHER column and leaves `from` exactly where
   * it is, so a cross-reference never costs you the sentence you were reading —
   * and it OPENS the split if it is not open yet, which makes the gesture a
   * one-step "open this reference beside what I'm reading".
   *
   * Only in-document destinations get here. An external URL always hands off to
   * the system browser (see the link handler in PdfPage): there is nothing in
   * this document for a second column to show, so the modifier is a no-op there
   * and the browser applies its own new-tab conventions.
   */
  const followLinkFrom = useCallback(
    (from: PaneId, dest: unknown, toOtherPane: boolean) => {
      // With two DIFFERENT documents open the destination only exists in the
      // source column's file — "show it over there" would land it in the wrong
      // document, so the gesture degrades to a plain in-place follow.
      if (toOtherPane && sessionBRef.current) {
        void jumpToDestIn(from, dest)
        return
      }
      if (!toOtherPane) {
        void jumpToDestIn(from, dest)
        return
      }
      const target: PaneId = from === 'a' ? 'b' : 'a'
      if (!splitOpenRef.current) {
        // Opening the split re-fits both columns; jump once the new one exists.
        toggleSplitRef.current()
        whenPaneReady(target, () => {
          void jumpToDestIn(target, dest)
          flashPaneRef.current(target)
        })
        return
      }
      holdScrollSync(target)
      void jumpToDestIn(target, dest)
      // A brief pulse on the column that moved, rather than a toast: you need to
      // know WHERE the reference landed, and you need to know it once.
      flashPaneRef.current(target)
    },
    [jumpToDestIn, whenPaneReady, holdScrollSync]
  )
  followLinkFromRef.current = followLinkFrom

  // Stable identities for PdfPage — new callbacks would re-render page canvases
  const linkActionsRef = useRef({
    internal: (_d: unknown, _toOther: boolean): void => {},
    external: (_u: string): void => {}
  })
  linkActionsRef.current = {
    internal: (d: unknown, toOther: boolean) => followLinkFrom('a', d, toOther),
    external: (u: string) => bridge.openExternal(u)
  }
  const onInternalLink = useCallback(
    (d: unknown, toOther: boolean) => linkActionsRef.current.internal(d, toOther),
    []
  )
  const onExternalLink = useCallback((u: string) => linkActionsRef.current.external(u), [])
  const onPaneBInternalLink = useCallback(
    (d: unknown, toOther: boolean) => followLinkFromRef.current('b', d, toOther),
    []
  )

  // ---------- Search ----------

  /** Poll until the page's text layer exists (it renders asynchronously) */
  const waitForTextLayer = useCallback(
    (pane: PaneId, pageNumber: number, timeoutMs = 4000, imageWords = false): Promise<HTMLElement | null> =>
      new Promise((resolve) => {
        const t0 = Date.now()
        const tick = (): void => {
          const pageEl = handleForRef.current(pane)?.el()?.querySelector<HTMLElement>(
            `.pdf-page[data-page="${pageNumber}"]`
          )
          // A range among the words in the page's images waits for those
          // too: they join the layer after its first build (PdfPage)
          if (pageEl?.querySelector(imageWords ? IMAGE_SPANS_READY_SELECTOR : TEXT_SPANS_READY_SELECTOR)) {
            return resolve(pageEl)
          }
          if (Date.now() - t0 > timeoutMs) return resolve(pageEl ?? null)
          window.setTimeout(tick, 120)
        }
        tick()
      }),
    []
  )

  const gotoMatch = useCallback(
    async (matches: SearchMatch[], i: number, stepped: boolean) => {
      const texts = pageTextsRef.current ?? searchTextsRef.current
      if (!texts || matches.length === 0) return
      // Search moves the column being worked in — the active one — so a hit
      // never yanks the column you were using as a reference. (Main document:
      // a column showing another file can never receive a hit.)
      const pane = mainDocPane()
      const handle = handleForRef.current(pane)
      const el = handle?.el()
      if (!handle?.ready() || !el) return
      const match = matches[i]
      setSearchIndex(i)
      searchActiveRef.current = { pageNumber: match.pageNumber, start: match.start }
      // A match the reader went to is where the next search starts from
      if (stepped) searchPlaceRef.current = { pane, place: [{ page: match.pageNumber, start: match.start }], top: el.scrollTop }
      const seq = ++gotoSeqRef.current
      const bar = document.querySelector('.search-bar')?.getBoundingClientRect()
      const paneRect = el.getBoundingClientRect()
      // A match the search itself found that is already in plain sight is
      // marked where it is: the page the reader is on does not move
      if (!stepped) {
        const shown = el.querySelector<HTMLElement>(`.pdf-page[data-page="${match.pageNumber}"]`)
        const inPlace = shown && resolveMatchRects(shown, texts[match.pageNumber - 1], match, handle.scale())
        if (shown && inPlace) {
          const page = shown.getBoundingClientRect()
          const clear = inPlace.every((r) => {
            const left = page.left + r.x * handle.scale()
            const top = page.top + r.y * handle.scale()
            const right = left + r.w * handle.scale()
            const bottom = top + r.h * handle.scale()
            const underBar = !!bar && left < bar.right && right > bar.left && top < bar.bottom && bottom > bar.top
            return (
              !underBar &&
              left >= paneRect.left &&
              right <= paneRect.left + el.clientWidth &&
              top >= paneRect.top &&
              bottom <= paneRect.top + el.clientHeight
            )
          })
          if (clear) {
            setSearchHits({ pageNumber: match.pageNumber, rects: inPlace })
            return
          }
        }
      }
      // One way back per search, to where it first moved the reader from
      if (!searchJumpedRef.current) pushBack(pane)
      searchJumpedRef.current = true
      const landed = (): void => {
        if (searchPlaceRef.current?.pane === pane) searchPlaceRef.current.top = el.scrollTop
      }
      // Bring the page into view so its text layer renders, then refine
      handle.scrollToPage(match.pageNumber)
      landed()
      const pageEl = await waitForTextLayer(pane, match.pageNumber, 6000, inImageWords(texts[match.pageNumber - 1], match))
      if (seq !== gotoSeqRef.current || !pageEl) return
      const rects = resolveMatchRects(pageEl, texts[match.pageNumber - 1], match, handle.scale())
      if (!rects) {
        setSearchHits(null)
        return
      }
      setSearchHits({ pageNumber: match.pageNumber, rects })
      // Land the hit BELOW the search bar, never behind it. The bar floats over
      // the top-right of the viewer, and with its results list unfolded it
      // reaches well past the 35 % anchor — a reader's screenshot (2026-10-04)
      // had the active hit sitting under the list in the right-hand column.
      // Measured live from the bar that is actually there: a folded bar costs
      // nothing, an unfolded one pushes the hit just clear of its lower edge,
      // and a column the bar does not overlap horizontally keeps the plain
      // anchor. Capped so a tiny window still lands the hit on screen.
      const overlapsPane = !!bar && bar.left < paneRect.right && bar.right > paneRect.left
      const clearance = overlapsPane ? bar.bottom - paneRect.top + 24 : 0
      const anchor = Math.min(el.clientHeight * 0.7, Math.max(el.clientHeight * 0.35, clearance))
      handle.scrollToPageY(match.pageNumber, rects[0].y, anchor)
      landed()
      if (pane === 'a') schedulePositionSave()
    },
    [pushBack, waitForTextLayer, schedulePositionSave]
  )

  /** Take the steps asked for, as far as the pages in between are read; the
   *  ones in the way go first in the OCR queue, and the search calls this
   *  again as each comes in */
  const takeSteps = useCallback(() => {
    const now = searchReadRef.current
    if (!now || !pdf || now.matches.length === 0 || now.index < 0) return
    const { matches, pending, signal } = now
    let moved = false
    while (now.steps !== 0) {
      const delta = now.steps > 0 ? 1 : -1
      const inTheWay = pagesInTheWay(matches, now.index, delta, pending)
      if (inTheWay.length > 0) {
        for (const page of inTheWay) {
          void pageTextContent(pdf, page, { priority: OCR_PRIORITY.step, signal }).catch(() => {})
        }
        break
      }
      now.index = (now.index + delta + matches.length) % matches.length
      now.steps -= delta
      moved = true
    }
    if (moved) void gotoMatch(matches, now.index, true)
  }, [pdf, gotoMatch])

  // Debounced live search whenever the query/options change (exact-text mode
  // only — AI mode searches on Enter, never live)
  useEffect(() => {
    if (!searchOpen || !pdf || searchMode === 'ai') return
    const seq = ++searchSeqRef.current
    const query = searchQuery.trim()
    if (!query) {
      setSearchMatches([])
      setSearchIndex(-1)
      setSearchHits(null)
      setSearchBusy(false)
      return
    }
    setSearchBusy(true)
    searchReadRef.current = null
    const pane = mainDocPane()
    const column = handleForRef.current(pane)?.el()
    const held = searchPlaceRef.current
    if (column && !(held && held.pane === pane && Math.abs(held.top - column.scrollTop) < 2)) {
      searchPlaceRef.current = { pane, place: searchPlaceAt(column), top: column.scrollTop }
    }
    const place = searchPlaceRef.current?.place ?? []
    const from: SearchPlace = place.length > 0 ? place : [{ page: 1, start: 0 }]
    // Closing the bar, or the next keystroke, gives up the OCR pages this
    // search was still waiting for (the next keystroke asks again at once,
    // and the pages already read are kept)
    const abort = new AbortController()
    let jumped = false
    /** Matches in `texts`; `final` once every page is in. A scanned document
     *  arrives a page at a time, and its hits show as they are found — a long
     *  book takes minutes to read, and the first hit is worth having now. */
    const show = (texts: PageText[], final: boolean, pending?: ReadonlySet<number>): void => {
      if (seq !== searchSeqRef.current) return
      const matches = findMatches(texts, query, searchOptions, from[0].page)
      searchTextsRef.current = texts
      setSearchMatches(matches)
      setSearchBusy(false)
      if (matches.length === 0) {
        if (final) {
          setSearchIndex(-1)
          setSearchHits(null)
        }
        return
      }
      if (jumped) {
        // Hits on earlier pages shift the list: keep the index on the hit shown
        const active = searchActiveRef.current
        const at = active ? matches.findIndex((m) => m.pageNumber === active.pageNumber && m.start === active.start) : -1
        if (at >= 0) setSearchIndex(at)
        read(matches, at, pending)
        return
      }
      const first = matchFrom(matches, texts, from, pending)
      // A page that could hold a better match is still being read: listed,
      // but the reader is not taken away from where it may be about to turn up
      if (first < 0) {
        searchActiveRef.current = null
        setSearchIndex(-1)
        setSearchHits(null)
        return
      }
      jumped = true
      void gotoMatch(matches, first, false)
      read(matches, first, pending)
    }
    /** Note how far the reading has come, and take the steps that waited */
    const read = (matches: SearchMatch[], index: number, pending: ReadonlySet<number> = new Set()): void => {
      const steps = searchReadRef.current?.steps ?? 0
      searchReadRef.current = { pending, matches, index, steps, signal: abort.signal }
      if (steps !== 0) takeSteps()
    }
    const timer = window.setTimeout(async () => {
      try {
        // Search waits for the words in images (and shows what it has
        // meanwhile); a text built without them is read again
        const texts =
          pageTextsFullRef.current && pageTextsRef.current
            ? pageTextsRef.current
            : await buildPageTexts(pdf, {
                images: 'wait',
                signal: abort.signal,
                from: from[0].page,
                onProgress: (partial, pending) => show(partial, false, pending)
              })
        pageTextsRef.current = texts
        pageTextsFullRef.current = true
        show(texts, true)
      } catch {
        if (seq === searchSeqRef.current) setSearchBusy(false)
      }
    }, 250)
    return () => {
      window.clearTimeout(timer)
      abort.abort()
    }
  }, [searchOpen, searchQuery, searchOptions, pdf, gotoMatch, takeSteps, mainDocPane, ocrEpoch])

  // Highlight-all: resolve every match on the pages that are mounted right now.
  //
  // Only mounted pages can be measured at all — a page more than RENDER_MARGIN
  // from the viewport has no text layer (PdfPage clears it), so this re-runs as
  // the mounted set changes: `range` for column A, `paneBPage` for column B.
  // Deliberately NOT hung off onScroll, which fires unthrottled; the mounted
  // range is a coalesced state transition and is the only thing that matters.
  useEffect(() => {
    if (!searchOpen || searchMode === 'ai' || searchMatches.length === 0) {
      setSearchAllHits(null)
      return
    }
    const pane = mainDocPane() // main document only — never a foreign column
    const paneRotation = pane === 'b' ? paneBRotationRef.current : rotationRef.current
    // Rects measured in another rotation (or column) are simply wrong, not
    // stale-but-close, so drop them before the async work rather than after.
    setSearchAllHits((prev) =>
      prev && (prev.pane !== pane || prev.rotation !== paneRotation) ? null : prev
    )
    const texts = pageTextsRef.current ?? searchTextsRef.current
    const handle = handleForRef.current(pane)
    const host = handle?.el()
    if (!texts || !handle || !host) return
    const byPageMatches = new Map<number, SearchMatch[]>()
    for (const match of searchMatches) {
      const list = byPageMatches.get(match.pageNumber)
      if (list) list.push(match)
      else byPageMatches.set(match.pageNumber, [match])
    }
    const seq = ++allHitsSeqRef.current
    let cancelled = false
    void (async () => {
      const byPage = new Map<number, PageRect[]>()
      for (const [pageNumber, list] of byPageMatches) {
        if (!host.querySelector(`.pdf-page[data-page="${pageNumber}"]`)) continue
        // Mounted, but the text layer renders asynchronously after mount — wait
        // for it rather than losing the page's highlights until the next scroll.
        const imageWords = list.some((m) => inImageWords(texts[pageNumber - 1], m))
        const pageEl = await waitForTextLayer(pane, pageNumber, imageWords ? 6000 : 2000, imageWords)
        if (cancelled || seq !== allHitsSeqRef.current) return
        if (!pageEl) continue
        const rects = resolveAllMatchRects(pageEl, texts[pageNumber - 1], list, handle.scale())
        if (rects && rects.length > 0) byPage.set(pageNumber, rects)
      }
      if (cancelled || seq !== allHitsSeqRef.current) return
      setSearchAllHits(byPage.size > 0 ? { pane, rotation: paneRotation, byPage } : null)
    })()
    return () => {
      cancelled = true
    }
  }, [
    searchOpen,
    searchMode,
    searchMatches,
    // activePane, not just the ref: search drives whichever column is active, so
    // switching columns has to move the highlights over with it. Reading the ref
    // alone left them painted in the column you had just left.
    activePane,
    range,
    paneBPage,
    rotation,
    paneBRotation,
    scale,
    paneBScale,
    splitOpen,
    waitForTextLayer
  ])

  const openSearch = useCallback(() => {
    // Seed the query with the current text selection: select a word, Ctrl+F,
    // and it is already in the field (selected, so typing replaces it).
    // Collapse whitespace — cross-span selections stringify with newlines.
    const selection = window.getSelection()?.toString().replace(/\s+/g, ' ').trim() ?? ''
    if (selection) {
      setSearchQuery(selection.slice(0, 200))
      // …and the search starts on the very words that were marked
      const pane = mainDocPane()
      const column = handleForRef.current(pane)?.el()
      const place = column ? searchPlaceOfSelection(column, window.getSelection()) : null
      if (column && place) searchPlaceRef.current = { pane, place, top: column.scrollTop }
    }
    searchJumpedRef.current = false
    setSearchOpen(true)
    setSearchFocusToken((n) => n + 1)
  }, [])

  const closeSearch = useCallback(() => {
    // Remember the query on the way out, and only if it found something. That
    // covers the common flow — Ctrl+F, type, read the highlighted hits, Escape —
    // which never presses Enter, while keeping the half-typed prefixes the live
    // search runs on out of the list.
    if (searchMatches.length > 0) addSearchHistory(searchQuery)
    // Closing on a match is having got there: the next search looks from it
    // (unless the reader scrolls on — `top` is left as it was)
    const active = searchActiveRef.current
    if (searchPlaceRef.current && searchMatches.length > 0 && active) {
      searchPlaceRef.current.place = [{ page: active.pageNumber, start: active.start }]
    } else searchPlaceRef.current = null
    setSearchOpen(false)
    setSearchHits(null)
    setSearchAllHits(null)
    if (semanticReqRef.current !== null) {
      bridge.aiAbort(semanticReqRef.current)
      semanticReqRef.current = null
    }
    setSemantic({ status: 'idle', hits: [], index: -1, note: null })
  }, [searchQuery, searchMatches.length])

  // ---------- Semantic (AI) search ----------

  const runSemanticSearch = useCallback(async (queryOverride?: string, confirmed = false) => {
    if (!pdf) return
    const query = (queryOverride ?? searchQuery).trim()
    if (!query) return
    const config = await bridge.aiGetConfig()
    // The dead-man switch: 'off' says so where the results would have been;
    // 'confirm' stages the search until the note's own Send is pressed.
    if (config.access === 'off') {
      setSemantic({ status: 'off', hits: [], index: -1, note: null })
      return
    }
    if (!config.hasKey[config.provider]) {
      setSemantic({ status: 'noKey', hits: [], index: -1, note: null })
      return
    }
    // …once per document and provider: a search after a chat about the same
    // paper with the same provider shares nothing new (ai-sharing.ts)
    if (config.access === 'confirm' && !confirmed && !isSharedWith(payload.path, config.provider)) {
      setSemantic({ status: 'confirm', hits: [], index: -1, note: null })
      return
    }
    const pages = (pageTextsRef.current ??= await buildPageTexts(pdf))
    // No text layer, nothing to search semantically either — say so instead of
    // paying for a request against a document made of page markers.
    if (!hasExtractableText(pages)) {
      setSemantic({ status: 'noText', hits: [], index: -1, note: null })
      return
    }
    setSemantic({ status: 'running', hits: [], index: -1, note: null })
    markSharedWith(payload.path, config.provider)
    const doc = buildAiDocument(pages)
    // Above the model's context window the search runs over a BM25 excerpt
    // keyed on the query (ai-retrieval.ts); a note under the results says so.
    const prep = prepareDocumentForRequest(
      { pages, doc },
      config.provider,
      config.models[config.provider],
      query
    )
    const requestId = nextAiRequestId()
    semanticReqRef.current = requestId
    // System + document block are byte-identical to the chat panel so the
    // Anthropic prompt cache is shared; the search instruction is in the user
    // message only.
    const result = await sendAiChat({
      requestId,
      // The DEFAULT chat prompt, never the reader's version: the app reads
      // this answer as a numbered list, and a changed prompt must not be able
      // to break that. With nothing changed it is the chat's prompt byte for
      // byte, so the two still share the provider's prompt cache.
      system: defaultChatSystem() + (prep.excerpt ? excerptSystemNote() : ''),
      messages: [{ role: 'user', text: semanticSearchPrompt(query) }],
      document: { title: payload.name, text: prep.doc.text },
      // The chat's rule, for the same cache; the prompt names the language
      languageRule: chatLanguageRule(),
      purpose: 'search'
    })
    if (semanticReqRef.current !== requestId) return // superseded/aborted
    semanticReqRef.current = null
    rememberRequestTokenLimit(config.provider, config.models[config.provider] ?? '', result.tokenLimit)
    if ('error' in result) {
      setSemantic({ status: 'error', hits: [], index: -1, note: errorText(result) })
      return
    }
    // Char citations point into the excerpt this request attached — resolve
    // them to real pages now, while that exact text is known
    const parts = prep.excerpt ? charCitationsToQuotes(result.parts, prep.doc) : result.parts
    const hits: { label: string; citation: AiCitation; pageNumber: number | null }[] = []
    for (const part of parts) {
      const label = part.text.replace(/^\s*\d+[.)]\s*/, '').trim()
      for (const c of part.citations) {
        if (c.kind === 'web' || c.kind === 'conversation') continue // semantic hits must live in the document
        const fallback = c.kind === 'char' ? c.citedText : c.quote
        hits.push({ label: label || fallback.slice(0, 80), citation: c, pageNumber: citationPage(c, prep.doc) })
      }
    }
    setSemantic({
      status: 'done',
      hits,
      index: -1,
      note:
        hits.length === 0
          ? parts.map((p) => p.text).join(' ').trim()
          : prep.excerpt
            ? t('ai.excerptSearchNote')
            : null
    })
  }, [pdf, searchQuery, payload.name])
  runSemanticSearchRef.current = runSemanticSearch

  const pickSemanticHit = useCallback(
    (i: number) => {
      const hit = semantic.hits[i]
      if (!hit) return
      setSemantic((s) => ({ ...s, index: i }))
      const pages = pageTextsRef.current
      if (!pages) return
      const doc = buildAiDocument(pages)
      const resolved = resolveCitation(hit.citation, pages, doc)
      if (resolved) void jumpToAiCitation(resolved)
      else if (hit.pageNumber && hit.pageNumber >= 1 && hit.pageNumber <= pages.length) {
        void jumpToAiCitation({ pageNumber: hit.pageNumber, start: 0, end: 0 })
      }
    },
    [semantic.hits]
  )

  // ↑ ↓ / F3 step whichever list the bar is showing: the exact matches, or
  // the AI search's ranked passages (Emil, 2026-10-04 — the list stays open
  // there because the hits are not word matches, but stepping is good anyway)
  const searchStep = useCallback(
    (delta: number) => {
      if (searchMode === 'ai') {
        const n = semantic.hits.length
        if (n === 0) return
        pickSemanticHit((semantic.index + delta + n) % n)
        return
      }
      // Null until the search has shown where it lands: there is nothing to
      // step from before that (nor among the matches of the words before)
      if (!searchReadRef.current) return
      searchReadRef.current.steps += delta
      takeSteps()
    },
    [searchMode, semantic.hits.length, semantic.index, pickSemanticHit, takeSteps]
  )

  // ---------- Read aloud ----------

  const {
    readAloud,
    readRate,
    setReadRate,
    readVoice,
    setReadVoice,
    voices,
    voiceManualRef,
    startReadAloud,
    stopReadAloud,
    toggleReadPause
  } = useReadAloud({
    pdf,
    active,
    currentPage,
    containerRef,
    layoutRef,
    pageTextsRef,
    scaleRef,
    updateRange,
    waitForTextLayer,
    setSearchHits
  })

  // ---------- AI ----------

  const ensureAiDocument = useCallback(async (): Promise<EnsuredDocument | null> => {
    if (!pdf) return null
    const pages = (pageTextsRef.current ??= await buildPageTexts(pdf))
    // hasText travels with the document because a scanned PDF yields a document
    // that is nothing but page markers, and the panel has to say so rather than
    // spend a request on it and show whatever the model makes of the emptiness.
    return { pages, doc: buildAiDocument(pages), hasText: hasExtractableText(pages) }
  }, [pdf])

  /** Citation chip clicked: jump to the cited passage and highlight it,
   *  reusing the search-hit overlay and the text-layer rect machinery.
   *  `stays`: a passage a tool outside the app pointed at — marked until the
   *  reader clicks it away, where the assistant's own chips flash and fade. */
  const jumpToAiCitation = useCallback(
    async (resolved: ResolvedCitation, stays = false) => {
      const texts = pageTextsRef.current
      if (!texts) return
      // Like search: the cited passage opens in the column being worked in
      // (main document — citations resolve against the tab's own text)
      const pane = mainDocPane()
      // A citation handed over from the library or another document arrives
      // while this tab is still laying its pages out: wait for that (a few
      // seconds at most) rather than drop the jump. A click in a settled
      // view is ready at once and never waits.
      let handle = handleForRef.current(pane)
      for (let waited = 0; waited < 5000 && !(handle?.ready() && handle.el()); waited += 100) {
        await new Promise((r) => setTimeout(r, 100))
        handle = handleForRef.current(pane)
      }
      const el = handle?.el()
      if (!handle?.ready() || !el) return
      pushBack(pane)
      const seq = ++gotoSeqRef.current
      handle.scrollToPage(resolved.pageNumber)
      const pageEl = await waitForTextLayer(pane, resolved.pageNumber, 6000, inImageWords(texts[resolved.pageNumber - 1], resolved))
      if (seq !== gotoSeqRef.current || !pageEl) return
      const rects = resolveMatchRects(
        pageEl,
        texts[resolved.pageNumber - 1],
        { start: resolved.start, end: resolved.end },
        handle.scale()
      )
      if (!rects || rects.length === 0) return
      setSearchHits(
        stays
          ? { pageNumber: resolved.pageNumber, rects, flashId: seq, stays: true }
          : { pageNumber: resolved.pageNumber, rects, flash: true, flashId: seq }
      )
      // The citation highlight releases by itself after a moment (or on the
      // next click in the document) — it's a pointer, not a selection. One
      // that stays has no timer, and an earlier flash's must not take it.
      if (aiHitTimerRef.current) window.clearTimeout(aiHitTimerRef.current)
      aiHitTimerRef.current = stays
        ? null
        : window.setTimeout(() => {
            if (!searchOpenRef.current) setSearchHits(null)
          }, 7000)
      handle.scrollToPageY(resolved.pageNumber, rects[0].y, el.clientHeight * 0.35)
      if (pane === 'a') schedulePositionSave()
    },
    [pushBack, waitForTextLayer, schedulePositionSave]
  )

  /** A source chip in a COMMENT was pressed (issue #168, CommentSources.tsx):
   *  an AI answer kept as a comment names its sources in its text, and they
   *  are followed like the chat's own — to the page, the passage flashing when
   *  the comment lists it and the page still holds it. The split view's other
   *  file has no text read in here: its chips turn that column to the page. */
  const onCommentSource = useCallback<CommentSourceHandler>(
    ({ page, quote }, from) => {
      // Which document the comment is in: read off where the chip sits — a
      // margin card in the other file's column, or the bubble or hover card of
      // a mark there (paneOfEl answers 'a' for anything outside the columns)
      const other =
        !!sessionBRef.current &&
        (paneOfEl(from) === 'b' ||
          (from.closest('.annot-popover') !== null && annotPopoverRef.current?.doc === 'split') ||
          (from.closest('.annot-hover-tip') !== null && hoverTipRef.current?.doc === 'split'))
      // The bubble and the card hang off a mark that is about to scroll away
      // (closing the bubble saves what was typed in it)
      setAnnotPopover(null)
      closeHoverTip()
      if (other) {
        goToPaneBPageRef.current(page)
        return
      }
      void ensureAiDocument().then((ensured) => {
        if (!ensured || page > ensured.pages.length) return
        const passage = quote ? resolveQuote(page, quote, ensured.pages) : null
        void jumpToAiCitation(passage ?? { pageNumber: page, start: 0, end: 0 })
      })
    },
    [closeHoverTip, ensureAiDocument, jumpToAiCitation]
  )

  // «Les sammen» (tool-bridge.ts): what an AI tool outside the app may ask of
  // this document — where a quoted passage is, its text, what is selected.
  // Registered always and asked only while the reader's switches are on.
  const toolPageRef = useRef({ page: currentPage, pages: sizes.length, asking: false })
  toolPageRef.current = { page: currentPage, pages: sizes.length, asking: passwordAsk !== null }
  useEffect(
    () =>
      registerToolViewer({
        path: payload.path,
        locked: () => docPasswordRef.current !== undefined || toolPageRef.current.asking,
        page: () => toolPageRef.current.page,
        pageCount: () => toolPageRef.current.pages,
        texts: async () => {
          const ensured = await ensureAiDocument()
          return ensured ? { pages: ensured.pages, hasText: ensured.hasText } : null
        },
        jump: (target) => void jumpToAiCitation(target, true),
        selection: () => {
          const sel = window.getSelection()
          if (!sel || sel.isCollapsed) return ''
          // Only what is selected in THIS document's pages
          return containerRef.current?.contains(sel.anchorNode) ? sel.toString() : ''
        }
      }),
    [payload.path, ensureAiDocument, jumpToAiCitation]
  )

  // A tool just brought a passage up in this document: the right panel opens
  // on its «Henvisninger» tab, so the claim and its passage are seen
  // together (and can be come back to once the reader has looked elsewhere)
  const [toolRefsAskId, setToolRefsAskId] = useState(0)
  const openToolRefs = useCallback(() => {
    setToolRefsAskId((n) => n + 1)
    setAiPinned(true)
  }, [])
  useEffect(
    () =>
      bridge.onToolSessionsChanged((change) => {
        if (change.shownHere && change.docPath && pathKey(change.docPath) === pathKey(payload.path)) openToolRefs()
      }),
    [payload.path, openToolRefs]
  )

  // A reference pressed in another document's list names a passage HERE: go
  // to it once this document's text is there to look it up in (a tab opened
  // for it is still loading — ensureAiDocument changes identity when it has)
  useEffect(() => {
    let cancelled = false
    const take = (): void => {
      if (!hasPendingPassage(payload.path)) return
      // The list first, at once: the reader pressed it in another tab's panel
      // and must find it standing when this tab comes up — not a closed panel
      // until the document's text is read (seconds for a long or scanned one,
      // and never if it cannot be read at all). Emil, 2026-11-27.
      openToolRefs()
      void ensureAiDocument().then((ensured) => {
        if (cancelled || !ensured) return
        const passage = takePendingPassage(payload.path)
        if (!passage) return
        void jumpToAiCitation(passageTarget(ensured.pages, passage.page, passage.quote), true)
      })
    }
    take()
    const off = onPassageRequest(take)
    return () => {
      cancelled = true
      off()
    }
  }, [payload.path, ensureAiDocument, jumpToAiCitation, openToolRefs])

  // A DETACHED assistant clicked a citation in this document: show it here.
  // ensureAiDocument first — a viewer that never opened its own panel has no
  // page texts yet, and the jump needs them to resolve rects. Returning true
  // is the ack that some window showed it (BroadcastChannel targets outside
  // Electron; main already routed to this window on desktop).
  useEffect(
    () =>
      bridge.onAssistantJumpRequest((path, target) => {
        if (path !== payload.path) return false
        void ensureAiDocument().then(() => jumpToAiCitation(target))
        return true
      }),
    [payload.path, ensureAiDocument, jumpToAiCitation]
  )

  /** The user's annotations as a compact text block for the AI (same data as
   *  the export: page, type, marked-up excerpt, comment) */
  const getAnnotationsText = useCallback(async (): Promise<string | null> => {
    if (!pdf) return null
    const rows = await collectExportRows(pdf, annotsRef.current)
    if (rows.length === 0) return null
    return rows
      .map(({ pageNumber, record, excerpt }) => {
        let line = `[${t('app.pageAbbrev')} ${pageNumber}] ${annotTypeLabel(record.type)}`
        if (excerpt) line += `: «${excerpt}»`
        if (record.contents) line += ` — ${record.contents}`
        return line
      })
      .join('\n')
  }, [pdf])

  const hasAnnotations = useMemo(
    () => [...annots.values()].some((list) => list.length > 0),
    [annots]
  )

  const askAnnotations = useCallback(() => {
    setAiPinned(true)
    setAnnotsAskId((n) => n + 1)
  }, [])

  /** Print the document as it stands. Browser parity: print the LIVE document
   *  (annotation edits included) via a blob in Chromium's viewer — the desktop
   *  prints the draft file the same way through a hidden window. */
  const printDocument = useCallback(() => {
    void (async () => {
      if (!isElectron) {
        const bytes = await browserCurrentBytes(payload.path)
        if (bytes) {
          const url = URL.createObjectURL(
            new Blob([bytes as BlobPart], { type: 'application/pdf' })
          )
          // We render the page onto a canvas, and that canvas is NOT the
          // document — printing it would print our screen rendering, at our
          // resolution and through our theme filter. So the real bytes (with
          // the annotation edits baked in) go to something that can print a
          // PDF properly. On the desktop that is a hidden Electron window;
          // here it is the browser's own PDF viewer.
          //
          // Try to reach its print dialog directly through a hidden frame, so
          // "Print" prints instead of merely offering a preview to print from
          // (Emil, 2026-08-09). Chromium hands a PDF to its bundled viewer,
          // which may sit on another origin — then contentWindow.print()
          // throws and we fall back to the tab, which is what this always did.
          const printed = await printViaHiddenFrame(url)
          if (!printed) window.open(url, '_blank', 'noopener')
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
          return
        }
      }
      const result = await bridge.printFile(payload.path)
      if (result && 'error' in result)
        showToast(t('viewer.printFailed', { error: errorText(result) }))
    })()
  }, [payload.path, showToast])

  // The two window-level input handlers below read ~35 pieces of state
  // between them. As a dependency array that meant detaching and re-attaching
  // both listeners on every search step, annotation click and first mark. They
  // are mirrored in refs instead — reassigned each render, called through a
  // stable wrapper — which is the pattern the rest of this file already uses
  // for state that event handlers must see fresh. The listeners now attach
  // once per tab activation.
  const onKeyDownRef = useRef<(e: KeyboardEvent) => void>(() => {})
  const onMouseNavRef = useRef<(e: MouseEvent) => void>(() => {})
  /** What the command palette may ask of this viewer, read when it asks */
  const commandHostRef = useRef<CommandHost | null>(null)

  onKeyDownRef.current = (e: KeyboardEvent): void => {
    // The shortcuts dialog is recording a chord — every key belongs to it, or
    // binding 'T' would also toggle the panel behind the dialog
    if (isKeyboardCaptured()) return
    const tag = (e.target as HTMLElement | null)?.tagName
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA'
    // The presentation overlay owns the keyboard while it is open
    if (presentationRef.current) return

    // Escape is deliberately NOT a rebindable command: it is the way out of
    // every state the viewer can be in, and this order IS the nesting order —
    // innermost thing first. Only bare Escape, so a chord like Ctrl+Escape can
    // still be bound to something below.
    if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (hoverCardShown) closeHoverTip()
      else if (freeTextDraft) setFreeTextDraft(null)
      else if (noteDraft) discardNote()
      else if (menu) setMenu(null)
      else if (aiQuick) setAiQuick(null)
      else if (annotPopover) setAnnotPopover(null)
      else if (selected) setSelected(null)
      else if (handTool) setHandTool(false)
      else if (activeTool) setActiveTool(null)
      else if (markupTool) setMarkupTool(null)
      else if (readAloud !== 'closed') stopReadAloud()
      else if (searchOpen) closeSearch()
      else if (searchHits) setSearchHits(null)
      else if (aiPinned) setAiPinned(false)
      else if (fullscreen) toggleFullscreen()
      return
    }

    // Space held = the hand, for as long as it is held (opt-in, in the
    // hand's own menu). Not a command in the map — a chord fires on press,
    // this one lasts as long as the key — and never from a text field or a
    // focused button, where Space already means something. With the hand
    // already up by its toggle, Space keeps scrolling as it always did.
    if (
      e.key === ' ' &&
      !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey &&
      prefs.input.spaceHand &&
      !isTyping && tag !== 'BUTTON' && !inTextField(e.target) &&
      (!handToolRef.current || spaceHeldRef.current)
    ) {
      e.preventDefault()
      if (!e.repeat && !handToolRef.current) {
        spaceHeldRef.current = true
        setHandTool(true)
      }
      return
    }

    const command = commandForEvent(e, isTyping)
    if (!command) return
    // Menus, dialogs and native selects own their arrow keys — a page
    // turning under an open menu is never what the keypress meant.
    // The page overview covers what the viewer's commands act on. The browser
    // must not have their keys either (Ctrl+S would offer the viewer page).
    if (overview && command !== 'view.fullscreen') {
      if (viewerCan(command)) e.preventDefault()
      return
    }
    if (command === 'nav.prevPage' || command === 'nav.nextPage') {
      const target = e.target instanceof HTMLElement ? e.target : null
      if (
        target &&
        (target.tagName === 'SELECT' ||
          target.closest('[role="menu"],[role="dialog"],[role="listbox"]'))
      )
        return
    }
    // A key that ran a command is ours alone: the browser also acting on it
    // (Ctrl+S offering to save the viewer page, Ctrl+F opening its own find
    // bar) is never wanted
    if (runViewerCommand(command)) e.preventDefault()
  }

  /** What each of the viewer's commands does, for the keyboard and the command
   *  palette alike. False = it was not ours, or there was nothing to do it to. */
  const runViewerCommand = (command: CommandId): boolean => {
    // A shortcut that arms a mode shows the (tucked) toolbar where the mode
    // is lit — before the switch, so a tool key that ends up arming nothing
    // (AI off for the snip) still shows the reader where the press went
    if (ARMS_A_MODE.has(command) || command.startsWith('tool.')) revealToolbarKey()
    switch (command) {
      case 'view.fullscreen':
        toggleFullscreen()
        return true
      case 'edit.undo':
        void performUndoRedo('undo')
        return true
      case 'edit.redo':
        void performUndoRedo('redo')
        return true
      case 'nav.back':
        goBack()
        return true
      case 'nav.forward':
        goForward()
        return true
      case 'nav.prevPage':
      case 'nav.nextPage': {
        handleForRef.current(activePaneRef.current)?.flipPage(
          command === 'nav.nextPage' ? 1 : -1
        )
        return true
      }
      case 'file.save':
        // Save over the current file when there is something to save. Desktop
        // and the extension both write in place (the extension via a retained
        // File System Access handle — its first save may prompt once for write
        // access); the plain-web fallback bakes annotations and downloads.
        //
        // With nothing to save, an unchanged LOCAL file is already on disk in the
        // state on screen — Ctrl+S does nothing, same as the desktop app. A PDF
        // fetched from the web has no local copy at all, so there the key means
        // "get this file", and since we swallow the browser's own Ctrl+S (which
        // would offer to save the viewer PAGE, never the PDF) it has to: it does
        // exactly what the Save-a-copy button does — one Save dialog, or a
        // download where pickers are missing. Edge's built-in viewer sets that bar.
        if (dirty || (!isElectron && !isExtension)) void saveDocument()
        else if (isExtension && isRemoteSource(payload.path)) void saveDocumentAs()
        return true
      case 'file.saveAs':
        void saveDocumentAs()
        return true
      case 'file.print':
        printDocument()
        return true
      case 'annot.delete': {
        // With nothing selected the key is not ours — Backspace must stay
        // whatever the browser makes of it.
        const target = selected ?? annotPopover
        if (!target) return false
        const record = (docCtxFor(target.doc)?.annotsOf(target.pageNumber) ?? []).find(
          (r) => r.id === target.localId
        )
        if (record) removeAnnotation(target.pageNumber, record, target.doc)
        return true
      }
      case 'search.open':
        openSearch()
        return true
      case 'search.next':
        searchStep(1)
        return true
      case 'search.prev':
        searchStep(-1)
        return true
      // The zoom family follows the ACTIVE column, like rotate/spread/page-turn
      // above — 'w' with the right column active used to re-fit the left one
      // (feedback, 2026-09-02). Same routing the toolbar's centre cluster uses.
      case 'zoom.in':
        if (activePaneRef.current === 'b')
          paneBZoom(clamp(paneBScaleRef.current * 1.15, ZOOM_MIN, ZOOM_MAX), 'custom')
        else manualZoom(scaleRef.current * 1.15)
        return true
      case 'zoom.out':
        if (activePaneRef.current === 'b')
          paneBZoom(clamp(paneBScaleRef.current / 1.15, ZOOM_MIN, ZOOM_MAX), 'custom')
        else manualZoom(scaleRef.current / 1.15)
        return true
      case 'zoom.actual':
        // Actual size (100%), matching standard PDF-reader convention
        if (activePaneRef.current === 'b') paneBZoom(1, 'custom')
        else manualZoom(1)
        return true
      case 'zoom.fitToggle':
        if (activePaneRef.current === 'b') setPaneBFit(paneBFitRef.current === 'width' ? 'page' : 'width')
        else if (fitTarget === 'page') fitPage()
        else fitWidth()
        return true
      case 'zoom.fitWidth':
        if (activePaneRef.current === 'b') setPaneBFit('width')
        else fitWidth()
        return true
      case 'zoom.fitPage':
        if (activePaneRef.current === 'b') setPaneBFit('page')
        else fitPage()
        return true
      case 'view.rotateRight':
        rotateView(1)
        return true
      case 'view.rotateLeft':
        rotateView(-1)
        return true
      case 'view.spread':
        toggleSpread()
        return true
      case 'view.coverPage':
        toggleCoverPage()
        return true
      case 'view.paged':
        togglePaged()
        return true
      case 'view.present':
        enterPresentation()
        return true
      case 'view.pageOverview':
        openOverview()
        return true
      case 'view.split':
        toggleSplit()
        return true
      case 'view.swapPanes':
        swapPanes()
        return true
      case 'view.marginNotes':
        toggleMarginNotes()
        return true
      case 'view.togglePin':
        togglePin()
        return true
      case 'view.readAloud':
        if (!READ_ALOUD) return false
        if (readAloud === 'closed') void startReadAloud()
        else stopReadAloud()
        return true
      case 'panel.toc':
        setTocPinned((o) => !o)
        return true
      case 'panel.ai':
        setAiPinned((o) => !o)
        return true
      case 'annot.toggleHidden':
        setAnnotsHidden((h) => !h)
        return true
      case 'doc.bookmark':
        // Bokmerke / bookmark the page you are reading. Also reachable from the
        // sidebar tab, which is where the shortcut is advertised.
        toggleBookmark(currentPageRef.current)
        return true
      case 'nav.hand':
        toggleHandTool()
        return true
      // Tools toggle: the bound key arms the tool, and pressing it again puts it
      // down — the same thing clicking its toolbar button twice does.
      case 'tool.pen':
      case 'tool.marker':
      case 'tool.eraser':
      case 'tool.text':
      case 'tool.square':
      case 'tool.circle':
      case 'tool.line':
      case 'tool.arrow': {
        const tool = command.slice('tool.'.length) as DrawToolType
        selectTool(activeTool === tool ? null : tool)
        return true
      }
      case 'tool.highlight':
      case 'tool.underline':
      case 'tool.strikeout':
      case 'tool.squiggly': {
        const tool = command.slice('tool.'.length) as MarkupToolType
        selectMarkupTool(markupTool === tool ? null : tool)
        return true
      }
      case 'tool.note':
        toggleNotePlacing()
        return true
      case 'tool.signature':
        // The same one-click behaviour the toolbar button has: arm the
        // signature you have, open the pad if you have none, disarm if it is
        // already armed. A keyboard route that only ever opened the pad would
        // be a different feature wearing the same name.
        onSignaturePrimary()
        return true
      case 'tool.snip':
        // Dead-man switch on: don't arm a tool whose whole purpose is a request
        if (aiAccessRef.current === 'off') return true
        if (snip) setSnip(null)
        else armSnip('quick')
        return true
      default:
        // A shell command (tabs, windows, opening a file) — App owns those
        return false
    }
  }
  commandHostRef.current = {
    // The presentation has the window to itself
    can: (id) => !presentation && !overview && viewerCan(id),
    run: (id) => void runViewerCommand(id),
    isOn: (id) => {
      switch (id) {
        case 'view.fullscreen':
          return fullscreen
        case 'view.spread':
          return activePane === 'b' ? paneBSpread : spread
        case 'view.coverPage':
          return activePane === 'b' ? paneBCover : coverPage
        case 'view.paged':
          return paged
        case 'view.split':
          return splitOpen
        case 'view.marginNotes':
          return marginNotes
        case 'panel.toc':
          return tocPinned
        case 'panel.ai':
          return aiPinned
        case 'nav.hand':
          return handTool
        default:
          return undefined
      }
    },
    extras: () =>
      marginNotes
        ? [
            {
              id: 'margin.side',
              group: t('keys.catView'),
              label: t('palette.marginSide'),
              value: t(marginView.side === 'left' ? 'margin.sideLeft' : 'margin.sideRight'),
              options: (['left', 'right'] as const).map((side) => ({
                id: `margin.side.${side}`,
                group: t('keys.catView'),
                label: t(side === 'left' ? 'margin.sideLeft' : 'margin.sideRight'),
                current: marginView.side === side,
                run: () => setMarginSide(side)
              }))
            }
          ]
        : []
  }
  function viewerCan(id: CommandId): boolean {
    switch (id) {
      case 'edit.undo':
        return undoDepths.undo > 0
      case 'edit.redo':
        return undoDepths.redo > 0
      case 'nav.back':
        return activeNav.back.length > 0
      case 'nav.forward':
        return activeNav.forward.length > 0
      case 'file.save':
        return dirty || (!isElectron && !isExtension) || (isExtension && isRemoteSource(payload.path))
      case 'annot.delete':
        return !!(selected ?? annotPopover)
      case 'search.next':
      case 'search.prev':
        return (searchMode === 'ai' ? semantic.hits : searchMatches).length > 0
      case 'view.spread':
        return !splitOpen
      case 'view.coverPage':
        return activePane === 'b' ? paneBSpread : spread
      case 'view.swapPanes':
        return splitOpen
      case 'view.readAloud':
        return READ_ALOUD
      case 'tool.snip':
        return !xfaDoc && aiAccess !== 'off'
      default:
        if (id.startsWith('tool.')) return !xfaDoc
        return VIEWER_COMMANDS.has(id)
    }
  }

  // Logitech-style side buttons mirror Alt+←/→ (button 3 = back, 4 = forward).
  // preventDefault stops Chromium from also walking its own (empty) history.
  onMouseNavRef.current = (e: MouseEvent): void => {
    if (presentationRef.current) return
    if (e.button === 3) {
      e.preventDefault()
      goBack()
    } else if (e.button === 4) {
      e.preventDefault()
      goForward()
    }
  }

  useEffect(() => {
    if (!active) return
    const onKeyDown = (e: KeyboardEvent): void => onKeyDownRef.current(e)
    const onMouseNav = (e: MouseEvent): void => onMouseNavRef.current(e)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('mouseup', onMouseNav)
    const unregister = registerCommandHost({
      can: (id) => commandHostRef.current?.can(id) ?? false,
      run: (id) => commandHostRef.current?.run(id),
      isOn: (id) => commandHostRef.current?.isOn?.(id),
      extras: () => commandHostRef.current?.extras?.() ?? []
    })
    return () => {
      unregister()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('mouseup', onMouseNav)
    }
  }, [active])

  // Hiding annotations (H) or activating a draw tool pauses hit-testing —
  // clear the selection frame so it never floats over a mode where it can't
  // be interacted with.
  useEffect(() => {
    if (annotsHidden || activeTool) {
      setSelected(null)
      setAnnotPopover(null)
    }
  }, [annotsHidden, activeTool])

  // Focus the scroll container so PageUp/PageDown/arrows work immediately
  useEffect(() => {
    if (active) containerRef.current?.focus()
  }, [pdf, active])
  // A column that closed took the keyboard with it: the one left takes over
  useEffect(() => {
    if (active && !splitOpen && document.activeElement === document.body) containerRef.current?.focus()
  }, [splitOpen, active])

  // Persist the reading position immediately when the tab goes to the
  // background or the viewer unmounts (the debounced save may not have fired)
  const flushPosition = useCallback(() => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
    const current = computeCurrent()
    if (current)
      bridge.setPosition(payload.path, {
        ...current,
        zoom: scaleRef.current,
        rotation: rotationRef.current,
        spread: spreadPrefRef.current,
        coverPage: coverPageRef.current
      })
  }, [computeCurrent, payload.path])
  const flushPositionRef = useRef(flushPosition)
  flushPositionRef.current = flushPosition

  useEffect(() => {
    if (!active) flushPositionRef.current()
  }, [active])

  useEffect(() => () => flushPositionRef.current(), [])

  useEffect(
    () => () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      if (gestureRef.current) window.clearTimeout(gestureRef.current.timer)
      if (pillsTimerRef.current) window.clearTimeout(pillsTimerRef.current)
      if (aiHitTimerRef.current) window.clearTimeout(aiHitTimerRef.current)
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current)
      if (touchToolbarTimerRef.current) window.clearTimeout(touchToolbarTimerRef.current)
      if (keyToolbarTimerRef.current) window.clearTimeout(keyToolbarTimerRef.current)
      if (fullscreen) bridge.setFullscreen(false)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  // ---------- Render ----------

  // Before the error screen: a locked document is not a failed one, and the
  // prompt has to be reachable while the load is still suspended waiting on it.
  if (passwordAsk) {
    return (
      <PasswordPrompt
        name={payload.name}
        retry={passwordAsk.retry}
        active={active}
        onSubmit={(password) => passwordAsk.resolve(password)}
        onCancel={() => passwordAsk.resolve(null)}
      />
    )
  }

  if (error) {
    return (
      <div className="viewer-error">
        <p>{t('viewer.errorTitle')}</p>
        <p className="viewer-error-detail">{error}</p>
        <div className="viewer-error-actions">
          {/* Retry first: the file being written while we read it is the most
              common reason a document that is fine fails to open. */}
          <button
            className="btn-primary"
            onClick={() => {
              setError(null)
              setLoadAttempt((n) => n + 1)
            }}
          >
            {t('viewer.errorRetry')}
          </button>
          <button className="btn-secondary" onClick={onClose}>
            {t('app.back')}
          </button>
        </div>
      </div>
    )
  }

  const toolbarVisible = toolbarPinned || toolbarPeek
  const tocVisible = tocPinned || tocPeek
  const aiVisible = aiPinned || aiPeek

  /** The face the open editor should type in: a re-opened box's own, or — for
   *  a fresh draft — the tool's current one, which is what the commit will
   *  use. Typing in one face and committing in another is not a preview. */
  const editorFont = freeTextDraft?.editingId ? freeTextDraft.font : textPref.font

  /** Pane-local chrome: the floating text-box editor and the drag ghost. Both
   *  are positioned in PAGE-LAYOUT coordinates, which differ per column (each
   *  has its own zoom), so the same JSX is rendered inside whichever column the
   *  interaction belongs to — identical behaviour in both, one implementation. */
  const paneOverlay = (
    pane: PaneId,
    lay: RowLayout,
    paneScale: number,
    paneRotation: ViewRotation
  ): React.JSX.Element | null => (
    <>
      {freeTextDraft &&
        freeTextDraft.pane === pane &&
        (() => {
          // The page the box is on, in points — from the document the pane
          // SHOWS — so a growing box knows where the page's right edge is
          const page = (pane === 'b' && sessionB ? sessionB.sizes : sizes)[freeTextDraft.pageNumber - 1]
          return (
            <FreeTextEditor
              // A new draft is a new editor: its size and position state
              // start over rather than carrying the last box's along
              key={`${freeTextDraft.pageNumber}:${freeTextDraft.x}:${freeTextDraft.y}:${freeTextDraft.editingId ?? ''}`}
              pageLeft={lay.lefts[freeTextDraft.pageNumber - 1]}
              pageTop={lay.tops[freeTextDraft.pageNumber - 1]}
              scale={paneScale}
              pageW={page?.w ?? 612}
              pageH={page?.h ?? 792}
              x={freeTextDraft.x}
              y={freeTextDraft.y}
              w={freeTextDraft.w}
              h={freeTextDraft.h}
              text={freeTextDraft.text ?? ''}
              // An edited box previews in ITS stored look; a new draft follows
              // the tool preference live, so what you type is what commits
              color={freeTextDraft.color ?? textPref.color}
              fontSize={freeTextDraft.fontSize ?? textPref.fontSize}
              font={editorFont}
              opaque={!!freeTextDraft.editingId}
              onCommit={(text, box) => void saveFreeText(text, box)}
              onCancel={() => setFreeTextDraft(null)}
            />
          )
        })()}
      {/* A pinned bubble's mark beside its passage (issue #184): the app's
          own, never in the file — hidden with the annotations, and only in a
          column that shows THIS document */}
      {!annotsHidden &&
        (pane === 'a' || !sessionB) &&
        pinnedAsks.map((a) => {
          const i = a.origin.page - 1
          const size = sizes[i]
          const r = a.origin.rects[0]
          if (!size || !r || lay.tops[i] === undefined) return null
          const v = pageRectToView(r, size.w, size.h, paneRotation)
          return (
            <button
              key={a.id}
              className="ask-mark"
              style={{
                left: lay.lefts[i] + lay.widths[i] - 28,
                top: lay.tops[i] + (v.y + v.h / 2) * paneScale - 11
              }}
              title={t('ai.askMarkTip', { title: a.title })}
              aria-label={t('ai.askMarkTip', { title: a.title })}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                const b = e.currentTarget.getBoundingClientRect()
                openPinnedAsk(a.id, b.left, b.bottom)
              }}
            >
              <IconSparkle size={13} />
            </button>
          )
        })}
      {dragGhost &&
        dragGhost.pane === pane &&
        (() => {
          // The ghost is stored in page space; rotate it to view space so it
          // tracks the pointer under rotation. Sizes come from the document
          // the pane SHOWS (pane B's own when it holds another file).
          const size = (pane === 'b' && sessionB ? sessionB.sizes : sizes)[
            dragGhost.pageNumber - 1
          ]
          const gv = size
            ? pageRectToView(
                { x: dragGhost.x, y: dragGhost.y, w: dragGhost.w, h: dragGhost.h },
                size.w,
                size.h,
                paneRotation
              )
            : { x: dragGhost.x, y: dragGhost.y, w: dragGhost.w, h: dragGhost.h }
          const style = {
            left: lay.lefts[dragGhost.pageNumber - 1] + gv.x * paneScale,
            top: lay.tops[dragGhost.pageNumber - 1] + gv.y * paneScale,
            width: gv.w * paneScale,
            height: gv.h * paneScale,
            ...(dragGhost.kind === 'bubble'
              ? { background: `rgb(${dragGhost.color.map((v) => Math.round(v * 255)).join(',')})` }
              : {})
          }
          return (
            <div
              className={dragGhost.kind === 'bubble' ? 'note-drag-ghost' : 'annot-drag-ghost'}
              style={style}
            />
          )
        })()}
      {resizeGhost &&
        resizeGhost.pane === pane &&
        (() => {
          // Resize handles only exist unrotated, so page space IS view space here
          // and the ghost needs no rotation transform.
          const r = resizeGhost.rect
          const left = lay.lefts[resizeGhost.pageNumber - 1] + r.x * paneScale
          const top = lay.tops[resizeGhost.pageNumber - 1] + r.y * paneScale
          const style = { left, top, width: r.w * paneScale, height: r.h * paneScale }
          // For a line the box is meaningless; draw the line the release will
          // commit, inside a viewBox in page units so no coordinate is scaled twice.
          if (resizeGhost.line) {
            const [a, b] = resizeGhost.line
            return (
              <svg className="annot-resize-ghost-line" style={style} viewBox={`0 0 ${r.w} ${r.h}`} preserveAspectRatio="none">
                <line x1={a[0] - r.x} y1={a[1] - r.y} x2={b[0] - r.x} y2={b[1] - r.y} />
              </svg>
            )
          }
          return <div className="annot-drag-ghost" style={style} />
        })()}
    </>
  )
  // The native web view only ever shows for the active tab (a background tab's
  // placeholder rect would float it over another document)
  return (
    // Source chips in comments (CommentSources.tsx) reach onCommentSource
    // through this — the tree under it is left at its own indentation
    <CommentSourceContext.Provider value={onCommentSource}>
    <div
      ref={viewerRootRef}
      className={`viewer${immersive ? ' toolbar-unpinned' : ''}${immersive && hudFaded ? ' hud-faded' : ''}`}
    >
      <div
        ref={toolbarWrapRef}
        className={`toolbar-wrap${toolbarVisible ? '' : ' tucked'}`}
        inert={overview}
      >
        <Toolbar
          active={active}
          authorFieldAsk={authorFieldAsk}
          page={currentPage}
          pageCount={sizes.length}
          zoomPercent={scale > 0 ? Math.round(scale * 100) : 100}
          settings={settings}
          look={look}
          sidebarOpen={tocPinned}
          canNavBack={activeNav.back.length > 0}
          canNavForward={activeNav.forward.length > 0}
          onNavBack={goBack}
          onNavForward={goForward}
          handTool={handTool}
          onToggleHand={toggleHandTool}
          spaceHand={prefs.input.spaceHand}
          onSpaceHandChange={setSpaceHand}
          activeTool={activeTool}
          toolPrefs={toolPrefs}
          onToolSelect={selectTool}
          activeMarkup={markupTool}
          markupPrefs={markupPrefs}
          onMarkupSelect={selectMarkupTool}
          onMarkupPrefChange={patchMarkupPref}
          onMarkupPrefReset={resetMarkupPref}
          eraserScope={prefs.eraserScope}
          onEraserScopeChange={setEraserScope}
          fingerDraws={prefs.input.fingerDraws}
          onFingerDrawsChange={setFingerDraws}
          penSeen={prefs.input.penSeen}
          penPressure={prefs.input.penPressure}
          onPenPressureChange={setPenPressure}
          spread={splitOpen && activePane === 'b' ? paneBSpread : spread}
          coverPage={splitOpen && activePane === 'b' ? paneBCover : coverPage}
          onRotate={rotateView}
          onToggleSpread={toggleSpread}
          onToggleCoverPage={toggleCoverPage}
          paged={paged}
          onTogglePaged={togglePaged}
          onToolPrefChange={patchToolPref}
          onToolPrefReset={resetToolPref}
          textPref={textPref}
          onTextPrefChange={patchTextPref}
          onTextPrefReset={resetTextPref}
          onToggleSidebar={() => setTocPinned((o) => !o)}
          onLeaveDocument={onLeaveDocument}
          onGoToPage={jumpToPage}
          onZoomIn={() => manualZoom(scaleRef.current * 1.15)}
          onZoomOut={() => manualZoom(scaleRef.current / 1.15)}
          onZoomTo={(percent) => manualZoom(percent / 100)}
          onFitWidth={fitWidth}
          onFitPage={fitPage}
          fitMode={fitMode}
          fitTarget={fitTarget}
          onSettingsChange={onSettingsChange}
          onToggleSearch={() => (searchOpen ? closeSearch() : openSearch())}
          filePath={payload.path}
          doi={doi}
          dirty={dirty}
          onSave={() => void saveDocument()}
          onSaveAs={() => void saveDocumentAs()}
          canSaveInPlace={isElectron || isExtension}
          annotsHidden={annotsHidden}
          onToggleAnnots={() => setAnnotsHidden((h) => !h)}
          marginOn={marginNotes}
          marginSide={marginView.side}
          onToggleMargin={toggleMarginNotes}
          onMarginSideChange={setMarginSide}
          canUndo={undoDepths.undo > 0}
          canRedo={undoDepths.redo > 0}
          onUndo={() => void performUndoRedo('undo')}
          onRedo={() => void performUndoRedo('redo')}
          onPrint={printDocument}
          onGrabImage={armImageGrab}
          readAloudOpen={readAloud !== 'closed'}
          onToggleReadAloud={() => {
            if (readAloud === 'closed') void startReadAloud()
            else stopReadAloud()
          }}
          aiOpen={aiPinned}
          onToggleAi={() => setAiPinned((o) => !o)}
          noteActive={notePlacing}
          onToggleNote={toggleNotePlacing}
          toolsLocked={xfaDoc}
          signatureActive={armedSignature !== null}
          signatures={signatures}
          onSignaturePrimary={onSignaturePrimary}
          onSignaturePick={setArmedSignature}
          onSignatureDraw={() => setSignaturePadOpen(true)}
          onSignatureDelete={onSignatureDelete}
          signatureInfo={
            <>
              <SignatureInfo
                signatures={docSignatures}
                open={signatureInfoOpen}
                onToggle={() => setSignatureInfoOpen((v) => !v)}
                onClose={() => setSignatureInfoOpen(false)}
                locale={locale()}
              />
              {/* Same slot, same reason: a property of the DOCUMENT, and one
                  the reader must be told about — the tools are gone and the
                  fields take nothing, and silence would read as a bug */}
              {xfaDoc && (
                <XfaInfo
                  open={xfaInfoOpen}
                  onToggle={() => setXfaInfoOpen((v) => !v)}
                  onClose={() => setXfaInfoOpen(false)}
                />
              )}
              {/* And the files it carries: invisible otherwise, and a filing
                  whose exhibits ride along as attachments reads as complete
                  without them */}
              <AttachmentsBadge
                count={attachments.length}
                active={tocPinned && sidebarTab === 'outline'}
                onClick={toggleAttachments}
              />
              {/* A scanned document while OCR waits to be asked for */}
              <OcrBadge offer={ocrOffer} onEnable={onEnableOcr} />
            </>
          }
          onOpenAiSettings={() => {
            setAiPinned(true)
            setAiSettingsAskId((n) => n + 1)
          }}
          toolbarPinned={toolbarPinned}
          onTogglePin={togglePin}
          onPageFieldShortcut={revealToolbarKey}
          onPresent={enterPresentation}
          onToggleFullscreen={toggleFullscreen}
          splitOpen={splitOpen}
          onSwapPanes={swapPanes}
          scrollLocked={scrollLock}
          onToggleScrollLock={toggleScrollLock}
          onToggleSplit={toggleSplit}
          splitCandidates={
            onRequestOpenInSplit && onRequestOpenOtherInSplit
              ? {
                  docs: splitCandidates ?? [],
                  onOpen: onRequestOpenInSplit,
                  onOpenOther: onRequestOpenOtherInSplit
                }
              : undefined
          }
          onClosePane={closePane}
          activePane={activePane}
          onActivatePane={activatePane}
          panePage={paneBPage}
          paneZoomPercent={paneBScale > 0 ? Math.round(paneBScale * 100) : 100}
          paneFitMode={paneBFit}
          paneFitTarget={paneBFitTarget}
          panePageCount={sessionB ? sessionB.sizes.length : undefined}
          onPaneGoToPage={goToPaneBPage}
          onPaneZoomTo={(percent) => paneBZoom(clamp(percent / 100, ZOOM_MIN, ZOOM_MAX), 'custom')}
          onPaneZoomIn={() => paneBZoom(clamp(paneBScale * 1.15, ZOOM_MIN, ZOOM_MAX), 'custom')}
          onPaneZoomOut={() => paneBZoom(clamp(paneBScale / 1.15, ZOOM_MIN, ZOOM_MAX), 'custom')}
          onPaneFitWidth={() => setPaneBFit('width')}
          onPaneFitPage={() => setPaneBFit('page')}
          onResetApp={resetPreferences}
        />
      </div>
      {/* Tucked-toolbar reveal: mouse hovers this top hot-zone; touch swipes
          down from the top edge (handled in the touch effect) — no permanent
          on-screen affordance. */}
      {immersive && <div className="reveal-zone" onMouseEnter={() => setToolbarPeek(true)} />}

      {/* Edge rails — pointer near an edge fades the HANDLE in (window-level
          hint, no interactive strip: the pages scrollbar at the right edge
          must stay clickable). Resting on the handle peeks the panel; click
          toggles it pinned. */}
      <div className={`edge-rail edge-rail-left${tocVisible ? ' panel-open' : ''}${edgeHint === 'left' && !tocVisible ? ' hint' : ''}`}>
        <span
          className="edge-rail-handle"
          title={t('tb.tocRailTip')}
          onMouseEnter={() => {
            if (!tocPinned) armPeek('left')
          }}
          onMouseLeave={cancelPeekTimer}
          onClick={() => {
            cancelPeekTimer()
            setTocPeek(false)
            setTocPinned((o) => !o)
          }}
        >
          <IconPanelLeft size={15} />
        </span>
      </div>
      <div className={`edge-rail edge-rail-right${aiVisible ? ' panel-open' : ''}${edgeHint === 'right' && !aiVisible ? ' hint' : ''}`}>
        <span
          className="edge-rail-handle"
          title={t('tb.aiRailTip')}
          onMouseEnter={() => {
            if (!aiPinned) armPeek('right')
          }}
          onMouseLeave={cancelPeekTimer}
          onClick={() => {
            cancelPeekTimer()
            setAiPeek(false)
            setAiPinned((o) => !o)
          }}
        >
          <IconPanelRight size={15} />
        </span>
      </div>

      <div
        className={`viewer-body${resizingPanel ? ' panel-resizing' : ''}${
          tocPeek && !tocPinned ? ' toc-peek' : ''
        }${aiPeek && !aiPinned ? ' ai-peek' : ''}${
          splitOpen && paneOrder === 'ba' ? ' panes-swapped' : ''
        }`}
        inert={overview}
        style={
          {
            '--sidebar-w': `${panelW.sidebar}px`,
            '--ai-w': `${panelW.ai}px`,
            // Grow factors, not widths: the two columns divide whatever the side
            // panels leave over in this ratio, so both shrink together. The two
            // sum to exactly 1, which is what makes flexbox hand out ALL the
            // free space — a lone column must therefore be a full 1, or it
            // would grow to only its share of the width and leave the rest bare.
            '--pane-a-grow': `${splitOpen && pdf ? 1 - panelW.pane : 1}`,
            '--pane-b-grow': `${panelW.pane}`
          } as React.CSSProperties
        }
      >
        <Sidebar
          darkText={look.inverted}
          open={tocVisible}
          pdf={pdf}
          sizes={sizes}
          currentPage={currentPage}
          annotations={annots}
          excerpts={excerpts}
          onJumpToPage={jumpToPage}
          onJumpToDest={jumpToDest}
          readingPane={readingPane}
          readingKey={`${readsInB ? 'b' : 'a'}:${readingPage}`}
          onOpenOverview={openOverview}
          onJumpToAnnot={jumpSelectAnnot}
          onDeleteAnnot={removeAnnotation}
          onDeleteAllAnnots={() => void removeAllAnnotations()}
          selectedAnnotId={selected?.localId ?? null}
          onCommentChange={onMarginCommit}
          marginOn={marginNotes}
          marginSide={marginView.side}
          onToggleMargin={toggleMarginNotes}
          onMarginSideChange={setMarginSide}
          onExportMargin={() => void exportMarginNotes()}
          bookmarks={bookmarks}
          onToggleBookmark={toggleBookmark}
          onRenameBookmark={renameBookmark}
          onIndentBookmark={indentBookmarkAt}
          onOutdentBookmark={outdentBookmarkAt}
          onToggleBookmarkCollapsed={toggleBookmarkCollapsed}
          onExport={exportAnnotations}
          onCopyForAi={() => void copyNotesForAi()}
          aiToolsKeptOut={aiToolsKeptOut}
          onChangeAiTools={() => openAiTools(payload.path)}
          onAskAi={askAnnotations}
          docName={payload.name}
          docPath={payload.path}
          onOpenFile={onOpenFile}
          docDrag={onOpenFile ? docDrag : undefined}
          attachments={attachments}
          onOpenAttachment={(att) => void openAttachment(att, payload.path)}
          onSaveAttachment={(att) => void saveAttachment(att, payload.path)}
          onSaveAllAttachments={() => void saveAllAttachments()}
          onShowAttachment={(att, box) =>
            setAttachPop({ att, docKey: payload.path, box: { top: box.top, bottom: box.bottom, left: box.left } })
          }
          attachmentsFocus={attachmentsFocus}
          onTabChange={setSidebarTab}
        />
        {tocPinned && (
          <div
            className={`panel-resizer panel-resizer-sidebar${resizingPanel === 'sidebar' ? ' active' : ''}`}
            title={t('viewer.resizerTip')}
            onPointerDown={(e) => beginPanelResize('sidebar', e)}
            onDoubleClick={() => resetPanelWidth('sidebar')}
          />
        )}

        <div
          className={`pages-host${paneFlash === 'a' ? ' pane-flash' : ''}`}
          ref={pagesHostRef}
          {...paneADrop.handlers}
        >
          {paneADrop.hint && (
            <div className={`pane-drop-hint${paneADrop.half ? ` is-${paneADrop.half}` : ''}`}>
              <span>{t('viewer.dropSplitHint')}</span>
            </div>
          )}
        <div
          className={`pages${drawTool ? ' drawing' : ''}${handTool ? ' hand' : ''}${paged ? ' paged' : ''}`}
          data-pane="a"
          data-dockey={payload.path}
          data-rotation={rotation}
          ref={containerRef}
          tabIndex={-1}
          onScroll={onScroll}
          onContextMenu={onContextMenu}
          onMouseUp={onMouseUp}
          onMouseDown={onMouseDown}
          onDoubleClick={onPagesDoubleClick}
          onMouseMove={onPagesMouseMove}
          onMouseLeave={scheduleHoverClose}
        >
          {layout && pdf ? (
            <div
              className="pages-inner"
              ref={innerRef}
              style={{
                height: Math.max(layout.total, marginColumnBottom + PAD_BOTTOM),
                width: layout.contentWidth + marginGutter,
                // The rows too wide for the cut column hang over its edges
                ...(columnClipped ? { overflowX: 'clip' as const } : {})
              }}
            >
              {paged && <PageSlots layout={layout} />}
              {sizes.map((size, i) => {
                const pageNumber = i + 1
                const active = pageNumber >= range[0] && pageNumber <= range[1]
                return (
                  <PdfPage
                    key={pageNumber}
                    pdf={pdf}
                    docKey={payload.path}
                    pageNumber={pageNumber}
                    top={layout.tops[i]}
                    left={layout.lefts[i]}
                    cssWidth={layout.widths[i]}
                    cssHeight={layout.heights[i]}
                    scale={scale}
                    rotation={rotation}
                    pageW={size.w}
                    pageH={size.h}
                    active={active}
                    annotations={annots.get(pageNumber) ?? EMPTY_ANNOTS}
                    hideAnnots={annotsHidden}
                    keepImageColors={keepImageColors}
                    darkText={look.inverted}
                    selectedId={
                      selected?.pageNumber === pageNumber && selected.doc !== 'split'
                        ? selected.localId
                        : null
                    }
                    searchRects={
                      searchHits?.pageNumber === pageNumber ? searchHits.rects : EMPTY_RECTS
                    }
                    searchAllRects={
                      (searchAllHits?.pane === 'a' && searchAllHits.byPage.get(pageNumber)) ||
                      EMPTY_RECTS
                    }
                    searchFlash={!!searchHits?.flash && searchHits.pageNumber === pageNumber}
                    searchFlashId={
                      searchHits?.flash && searchHits.pageNumber === pageNumber
                        ? searchHits.flashId
                        : undefined
                    }
                    drawTool={drawTool}
                    fingerDraws={prefs.input.fingerDraws}
                    penPressure={prefs.input.penPressure}
                    onInternalLink={onInternalLink}
                    onExternalLink={onExternalLink}
                    onFileAttachment={onFileAttachment}
                    onStrokeComplete={onStrokeComplete}
                    onErase={onEraseAt}
                    onShapeComplete={onShapeComplete}
                    onPlaceText={onPlaceText}
                    onResizeStart={onResizeStart}
                    onMarkupEndStart={onMarkupEndStart}
                    markupPreview={
                      (markupPreview?.pane === 'a' && markupPreview.byPage.get(pageNumber)) ||
                      EMPTY_RECTS
                    }
                    marginView={marginViewConfig}
                    onMarginCommit={onMarginCommit}
                    onMarginSelect={onMarginSelect}
                    onMarginDelete={onMarginDelete}
                    onMarginMenu={onMarginMenu}
                  />
                )
              })}
              {paneOverlay('a', layout, scale, rotation)}
            </div>
          ) : (
            <div className="viewer-loading">
              <div className="spinner" />
              <span>{t('viewer.opening', { name: payload.name })}</span>
            </div>
          )}
        </div>
        {/* Margin on + nothing in sight: quiet arrows to the nearest comment */}
        {marginViewConfig && !annotsHidden && (
          <MarginJumpArrows
            scrollRef={containerRef}
            layout={layout}
            annots={annots}
            sizes={sizes}
            scale={scale}
            rotation={rotation}
            side={marginViewConfig.side}
            onJump={(p, r) => jumpSelectAnnotIn('a', p, r)}
          />
        )}
        {/* The margin strip's right-click menu (fixed at the cursor; the strip
            itself reported viewport coordinates). One choice, not an action —
            hiding the view on the raw right-click was tried and felt like the
            app snatching the margin away. */}
        {marginMenu && (
          <div
            ref={marginMenuRef}
            className="tab-menu"
            style={{
              left: Math.min(marginMenu.x, window.innerWidth - 220),
              top: Math.min(marginMenu.y, window.innerHeight - 48)
            }}
          >
            <button
              className="menu-item"
              onClick={() => {
                setMarginMenu(null)
                patchMarginView({ on: false })
              }}
            >
              {t('margin.hide')}
            </button>
          </div>
        )}
        <OverlayScrollbars
          scrollRef={containerRef}
          layoutKey={layout ? `${layout.total}:${layout.contentWidth}` : 'none'}
        />
        </div>

        {/* Split view: a full second column, mounted only while open so closing
            it frees every page canvas. Same tools, same annotation map, same
            save — only page and zoom are its own. With a FOREIGN document
            (splitDoc) the column binds to its own session instead: own proxy,
            own annots, own dirty — every pane mechanic below is shared. */}
        {splitOpen && pdf && (
          <>
            <div
              className={`panel-resizer panel-resizer-pane${resizingPanel === 'pane' ? ' active' : ''}`}
              title={t('viewer.resizerTip')}
              onPointerDown={(e) => beginPanelResize('pane', e)}
              onDoubleClick={() => resetPanelWidth('pane')}
            />
            {foreign && !sessionB?.pdf ? (
              // The column's document is still loading — opening, or being
              // REPLACED by another one. It keeps its slot and its width while
              // it does (Emil, 2026-09-03: no blink out to full width and
              // straight back); the first column is never relaid out, because
              // as far as the flex row is concerned nothing moved.
              <div className="pages-host pane-b">
                <div className="viewer-loading">
                  <div className="spinner" />
                  <span>{t('viewer.opening', { name: foreign.payload.name })}</span>
                </div>
              </div>
            ) : (
              <PagesPane
                pdf={sessionB?.pdf ?? pdf}
                docKey={sessionB ? sessionB.path : payload.path}
                sizes={sessionB ? sessionB.sizes : sizes}
                annots={sessionB ? sessionB.annots : annots}
                annotsHidden={annotsHidden}
                keepImageColors={keepImageColors}
                darkText={look.inverted}
                onTabDrop={
                  onRequestOpenInSplit ? (path) => dropDocIntoSplit(path, 'b', null) : undefined
                }
                onFileDrop={
                  onRequestOpenInSplit ? (file) => dropFileIntoSplit(file, 'b', null) : undefined
                }
                rotation={paneBRotation}
                spread={paneBSpread}
                coverPage={paneBCover}
                paged={paged}
                scale={paneBScale}
                fitMode={paneBFit}
                onZoom={paneBZoom}
                onPageChange={setPaneBPage}
                flash={paneFlash === 'b'}
                drawTool={drawTool}
                handTool={handTool}
                fingerDraws={prefs.input.fingerDraws}
                penPressure={prefs.input.penPressure}
                // The frame follows the document the column shows — a selection
                // in one file must never draw on the other's page numbers
                selected={
                  selected && (selected.doc === 'split') === !!foreign ? selected : null
                }
                searchHits={foreign ? null : searchHits}
                searchAllHits={
                  !foreign && searchAllHits?.pane === 'b' ? searchAllHits.byPage : null
                }
                onContextMenu={onContextMenu}
                onMouseUp={onMouseUp}
                onMouseDown={onMouseDown}
                onDoubleClick={onPagesDoubleClick}
                onMouseMove={onPagesMouseMove}
                onMouseLeave={scheduleHoverClose}
                onScroll={onPaneBScroll}
                onStrokeComplete={onStrokeComplete}
                onErase={onEraseAt}
                onShapeComplete={onShapeComplete}
                onPlaceText={onPlaceText}
                marginView={foreign ? null : marginViewConfig}
                onMarginCommit={onMarginCommit}
                onMarginSelect={onMarginSelect}
                onMarginDelete={onMarginDelete}
                onMarginMenu={onMarginMenu}
                onMarginJump={(p, r) => jumpSelectAnnotIn('b', p, r)}
                onResizeStart={onResizeStart}
                onMarkupEndStart={onMarkupEndStart}
                markupPreview={markupPreview?.pane === 'b' ? markupPreview.byPage : null}
                onExternalLink={onExternalLink}
                onFileAttachment={onFileAttachment}
                onInternalLink={onPaneBInternalLink}
                onHandle={(h) => {
                  paneBHandleRef.current = h
                }}
                overlay={({ layout: lay, scale: s }) => paneOverlay('b', lay, s, paneBRotation)}
              />
            )}
          </>
        )}

        {aiPinned && (
          <div
            className={`panel-resizer panel-resizer-ai${resizingPanel === 'ai' ? ' active' : ''}`}
            title={t('viewer.resizerTip')}
            onPointerDown={(e) => beginPanelResize('ai', e)}
            onDoubleClick={() => resetPanelWidth('ai')}
          />
        )}
        {/* Always mounted, collapsed to width 0 when closed — the EXACT
            structure of the left sidebar. Mount-on-hover was the source of
            the peek jank the left side never had. */}
        <div className={`right-panel${aiVisible ? ' open' : ''}`}>
          <div className="right-panel-body">
            <div className="right-pane">
              <AiPanel
                open={aiVisible}
                docTitle={payload.name}
                docPath={payload.path}
                ensureDocument={ensureAiDocument}
                ocrProgress={ocrScanProgress}
                ocrOffer={ocrOffer}
                onEnableOcr={onEnableOcr}
                docEpoch={ocrEpoch}
                hasAnnotations={hasAnnotations}
                annotsAskId={annotsAskId}
                getAnnotationsText={getAnnotationsText}
                openSettingsAskId={aiSettingsAskId}
                onCitationClick={(resolved, stays) => void jumpToAiCitation(resolved, stays)}
                onClose={() => {
                  setAiPeek(false)
                  setAiPinned(false)
                }}
                chatSnip={chatSnip}
                onChatSnipConsumed={() => setChatSnip(null)}
                onRequestSnip={() => armSnip('chat')}
                onDetach={() => {
                  // The chat moves out; the docked panel closes behind it.
                  // Reopening it (A) is allowed — both write the same stored
                  // history, and the panel refreshes on the storage event.
                  bridge.openAssistant(payload.path)
                  setAiPeek(false)
                  setAiPinned(false)
                }}
                chatPages={chatPages}
                onChatPagesConsumed={() => setChatPages(null)}
                onRequestPageImages={onRequestPageImages}
                pagesBusy={chatPagesBusy}
                currentPage={currentPage}
                pageCount={sizes.length}
                conversationAskId={conversationAskId}
                toolRefsAskId={toolRefsAskId}
                toolTab
                isLocked={() => docPasswordRef.current !== undefined}
                onOpenElsewhere={(path) => {
                  // The host opens the document (a tab, focused or created),
                  // then every viewer looks for the handoff — the one showing
                  // that path opens its panel on the conversation
                  if (onOpenPath) {
                    void Promise.resolve(onOpenPath(path)).then(() =>
                      window.dispatchEvent(new Event(CONVERSATION_HANDOFF_EVENT))
                    )
                  } else bridge.newWindow(path)
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {(activeNav.back.length > 0 || activeNav.forward.length > 0) && layout && (
        <div
          className={`nav-pills${pillsFaded ? ' faded' : ''}`}
          onMouseEnter={revealPills}
          onMouseLeave={() => schedulePillsFade(1400)}
        >
          {activeNav.back.length > 0 && (
            <button className="back-pill" onClick={goBack} title="Alt+←">
              {t('viewer.backToPage', { page: activeNav.back[activeNav.back.length - 1].page })}
            </button>
          )}
          {activeNav.forward.length > 0 && (
            <button className="back-pill" onClick={goForward} title="Alt+→">
              {t('viewer.forwardToPage', { page: activeNav.forward[activeNav.forward.length - 1].page })}
            </button>
          )}
        </div>
      )}

      {!toolbarVisible &&
        layout &&
        (pillEditing ? (
          <form
            className="page-pill editing"
            onSubmit={(e) => {
              e.preventDefault()
              const n = parseInt(pillInput, 10)
              if (!Number.isNaN(n)) jumpToPage(n)
              setPillEditing(false)
            }}
          >
            <input
              autoFocus
              value={pillInput}
              onChange={(e) => setPillInput(e.target.value.replace(/[^0-9]/g, ''))}
              // autoFocus is a programmatic focus, which parks the caret at the
              // END of the current page number — typing 5 on page 1 asked for 15
              onFocus={(e) => e.currentTarget.select()}
              onBlur={() => setPillEditing(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setPillEditing(false)
                }
              }}
              aria-label={t('tb.goToPage')}
            />
            <span>{t('viewer.ofPages', { count: sizes.length })}</span>
          </form>
        ) : (
          <button
            className="page-pill"
            title={t('tb.goToPage')}
            onClick={() => {
              setPillInput(String(currentPage))
              setPillEditing(true)
            }}
          >
            {currentPage} {t('viewer.ofPages', { count: sizes.length })}
          </button>
        ))}

      {searchOpen && (
        <SearchBar
          focusToken={searchFocusToken}
          query={searchQuery}
          options={searchOptions}
          matches={searchMatches}
          index={searchIndex}
          busy={searchBusy}
          ocr={ocrProgress}
          ocrScan={ocrScanProgress}
          ocrOffer={ocrOffer}
          onEnableOcr={onEnableOcr}
          mode={searchMode}
          onModeChange={setSearchMode}
          aiStatus={semantic.status}
          aiHits={semantic.hits.map((h) => ({ label: h.label, pageNumber: h.pageNumber }))}
          aiIndex={semantic.index}
          aiNote={semantic.note}
          aiModelName={semanticModelName}
          onAiSearch={(confirmed) => void runSemanticSearch(undefined, confirmed)}
          onAiCancel={() => setSemantic({ status: 'idle', hits: [], index: -1, note: null })}
          onAiPick={pickSemanticHit}
          onOpenAiSettings={() => {
            closeSearch()
            setAiPinned(true)
            setAiSettingsAskId((n) => n + 1)
          }}
          onQueryChange={setSearchQuery}
          onOptionsChange={setSearchOptions}
          onNext={() => searchStep(1)}
          onPrev={() => searchStep(-1)}
          onPick={(i) => {
            if (searchReadRef.current) Object.assign(searchReadRef.current, { index: i, steps: 0 })
            void gotoMatch(searchMatches, i, true)
          }}
          onClose={closeSearch}
        />
      )}

      {menu && (
        <SelectionMenu
          menu={menu}
          onAction={onMenuAction}
          aiEnabled={aiAccess !== 'off'}
          snipBlocked={snipBlocked}
          compact={settings.selectionMenuCompact}
        />
      )}
      {snip && !imageGrab && (
        <SnipOverlay onDone={onSnipDone} onCancel={() => setSnip(null)} />
      )}
      {imageGrab && (
        <SnipOverlay
          onDone={onImageGrabDone}
          onCancel={disarmImageGrab}
          hint={t('imgExport.hint')}
          regions={imageGrabRegions}
        />
      )}
      {attachPop && (
        <AttachmentPopover
          state={attachPop}
          onOpen={() => openAttachment(attachPop.att, attachPop.docKey)}
          onSave={() => saveAttachment(attachPop.att, attachPop.docKey)}
          onClose={() => setAttachPop(null)}
        />
      )}
      {imageExport && (
        <ImageExportPopover
          state={imageExport}
          onCopy={copyGrabbedImage}
          onSave={saveGrabbedImage}
          onRedo={armImageGrab}
          onClose={() => setImageExport(null)}
        />
      )}
      {/* Armed text tool: the same pill the note tool shows, and it says out
          loud that the box stays movable/resizable — the part of the tool
          nobody discovered on their own */}
      {activeTool === 'text' && !freeTextDraft && (
        <div className="snip-hint tool-arm-hint">{t('text.hint')}</div>
      )}
      {notePlacing && (
        <div
          className="note-place-overlay"
          onPointerDown={(e) => {
            if (palmResting(e)) return
            e.preventDefault()
            placeNoteAt(e.clientX, e.clientY)
          }}
        >
          <div className="snip-hint">{t('note.hint')}</div>
        </div>
      )}
      {/* Armed signature: same click-to-place overlay as the note tool, with a
          preview riding the cursor so the drop point is never a guess. */}
      {armedSignature && (
        <div
          className="note-place-overlay"
          onPointerDown={(e) => {
            if (palmResting(e)) return
            e.preventDefault()
            placeSignatureAt(e.clientX, e.clientY)
          }}
        >
          <div className="snip-hint">{t('sig.armed')}</div>
        </div>
      )}
      {signaturePadOpen && (
        <SignaturePad onSave={onSignatureSaved} onCancel={() => setSignaturePadOpen(false)} />
      )}
      {aiQuick && (
        <AiQuickPopover
          key={aiQuick.seq}
          state={aiQuick}
          onSaveConversation={saveQuickConversation}
          onPinConversation={pinQuickConversation}
          onContinueInChat={continueQuickInChat}
          onSaveComment={aiQuickTargetRef.current ? saveAiComment : undefined}
          onCitation={(c) => {
            const pages = pageTextsRef.current
            if (!pages) return
            const doc = buildAiDocument(pages)
            const resolved = resolveCitation(c, pages, doc)
            if (resolved) void jumpToAiCitation(resolved)
            else {
              const p = citationPage(c, doc)
              if (p && p >= 1 && p <= pages.length) void jumpToAiCitation({ pageNumber: p, start: 0, end: 0 })
            }
          }}
          onClose={() => setAiQuick(null)}
        />
      )}
      {abstractAsk && (
        <AbstractBubble
          key={abstractAsk.text}
          text={abstractAsk.text}
          avoid={abstractAsk.avoid}
          onClose={() => setAbstractAsk(null)}
        />
      )}
      {/* Hover previews of in-document links (issue #31) — listens on the
          viewer root, so both columns get them with no per-page wiring */}
      <LinkPreview
        darkText={look.inverted}
        hostRef={viewerRootRef}
        enabled={settings.linkPreview && active}
        delayMs={linkPreviewDelayMs(settings.linkPreviewDelay)}
      />
      {annotPopover &&
        (() => {
          const popoverAnnots =
            annotPopover.doc === 'split' ? (sessionB?.annots ?? annots) : annots
          const record = (popoverAnnots.get(annotPopover.pageNumber) ?? []).find(
            (r) => r.id === annotPopover.localId
          )
          if (!record) return null
          return (
            <AnnotPopover
              onAuthorClick={openAuthorSetting}
              x={annotPopover.x}
              y={annotPopover.y}
              avoid={annotPopover.avoid}
              focusText={annotPopover.focusText}
              annotation={record}
              onColor={(color) => {
                if (record.type === 'highlight') rememberCommentColor(color)
                changeAnnotation(annotPopover.pageNumber, record, { color }, annotPopover.doc)
              }}
              onFont={(font) => {
                // Re-measure in the NEW face before sending: Courier is far
                // wider than Helvetica at the same size, so keeping the old box
                // would wrap the words somewhere else than they were written —
                // or clip them, which reads as data loss. The box only ever
                // GROWS here: shrinking a box the user had widened on purpose
                // would undo a deliberate choice, so the floor is the minimum
                // and the current width wins when it is already wider.
                const q = record.quads[0]
                if (!q) return
                const min = freetextMinSize(record.contents ?? '', record.fontSize ?? 12, q.w, font)
                const w = Math.max(q.w, min.w)
                const h = Math.max(q.h, min.h)
                changeAnnotation(
                  annotPopover.pageNumber,
                  record,
                  { font, ...(w !== q.w || h !== q.h ? { quads: [{ ...q, w, h }] } : {}) },
                  annotPopover.doc
                )
              }}
              onFontSize={(fontSize) => {
                // Same floor rule as the face: bigger letters need a bigger
                // box, and a box the reader widened on purpose is not shrunk
                const q = record.quads[0]
                if (!q || fontSize === (record.fontSize ?? FREETEXT_SIZE)) return
                const min = freetextMinSize(record.contents ?? '', fontSize, q.w, record.font)
                const w = Math.max(q.w, min.w)
                const h = Math.max(q.h, min.h)
                changeAnnotation(
                  annotPopover.pageNumber,
                  record,
                  { fontSize, ...(w !== q.w || h !== q.h ? { quads: [{ ...q, w, h }] } : {}) },
                  annotPopover.doc
                )
              }}
              onContents={(contents) =>
                changeAnnotation(annotPopover.pageNumber, record, { contents }, annotPopover.doc)
              }
              onDelete={() => removeAnnotation(annotPopover.pageNumber, record, annotPopover.doc)}
              onClose={() => setAnnotPopover(null)}
              size={bubbleSizes.get(annotPopover.localId) ?? null}
              onResize={(size) => setBubbleSize(annotPopover.localId, size)}
            />
          )
        })()}
      {noteDraft && (
        <NotePopover
          key={noteDraft.id}
          x={noteDraft.x}
          y={noteDraft.y}
          avoid={noteDraft.avoid}
          onSave={saveNote}
          onFlush={(text) => {
            // This instance only ever rendered for ITS draft (the key), so
            // the closure's noteDraft is the one the text belongs to
            const discard = noteDiscardRef.current
            noteDiscardRef.current = false
            if (!discard) commitNote(noteDraft, text)
          }}
          onCancel={discardNote}
        />
      )}
      {readAloud !== 'closed' && (
        <div className="readaloud-bar">
          <button className="tb-btn" onClick={toggleReadPause} title={t('ra.playPause')}>
            {readAloud === 'playing' ? <IconPause size={16} /> : <IconPlay size={16} />}
          </button>
          <button className="tb-btn" onClick={stopReadAloud} title={t('ra.stop')}>
            <IconStop size={16} />
          </button>
          <select
            className="readaloud-rate"
            value={readRate}
            title={t('ra.rate')}
            onChange={(e) => setReadRate(Number(e.target.value))}
          >
            {[0.75, 1, 1.25, 1.5, 2].map((r) => (
              <option key={r} value={r}>
                {r}×
              </option>
            ))}
          </select>
          <select
            className="readaloud-voice"
            value={readVoice}
            title={t('ra.voice')}
            onChange={(e) => {
              voiceManualRef.current = true
              setReadVoice(e.target.value)
            }}
          >
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {hoverCardShown && hoverTip && (
        <AnnotHoverCard
          text={hoverTip.text}
          anchor={hoverTip.anchor}
          onPointerEnter={() => {
            hoverOnCardRef.current = true
            clearHoverClose()
          }}
          onPointerLeave={() => {
            hoverOnCardRef.current = false
            scheduleHoverClose()
          }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
      {overview && pdf && sizes.length > 0 && (
        <PageOverview
          active={active}
          darkText={look.inverted}
          pdf={pdf}
          sizes={sizes}
          currentPage={readingPage}
          onPick={(page) => {
            closeOverview()
            jumpToPage(page)
          }}
          onClose={closeOverview}
        />
      )}
      {presentation && pdf && sizes.length > 0 && (
        <PresentationMode
          darkText={look.inverted}
          pdf={pdf}
          sizes={sizes}
          initialPage={currentPage}
          onPageChange={(page) => {
            setCurrentPage(page)
            paneAHandle.scrollToPage(page)
          }}
          onExit={exitPresentation}
        />
      )}
    </div>
    </CommentSourceContext.Provider>
  )
}
