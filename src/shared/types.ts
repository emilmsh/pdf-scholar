// Types shared between the Electron main process, preload bridge and renderer.
import type { PdfStandardFont } from '@embedpdf/models'
import type { CitationStyleId } from './citation-style'
import type { ConversationHit, ConversationMeta, StoredConversation } from './chat-history'
import type { FileIconChoice, FileIconErrorCode, FileIconResult } from './file-icon'
import type { DocNotes } from './research-notes'
import type { McpDocument, McpErrorCode, McpPolicy, McpResult, McpStatus, McpTarget } from './mcp'
import type { ToolSession, ToolSessionMeta, ToolSessionsChange, ViewReply, ViewRequest } from './tool-bridge'

/** The four looks app.css has a block for, as `<html data-theme>`: white
 *  paper, tinted light paper, dark and black. Every theme is drawn as one of
 *  them plus inline variables (theme-tune.ts). */
export type ThemeBase = 'day' | 'custom' | 'night' | 'nightHc'

/** Light or dark — 'auto' follows the OS light/dark setting */
export type ThemeMode = 'light' | 'dark' | 'auto'

/** A theme by name. All of them have a light and a dark version except 'black',
 *  which is dark only (shared/themes.ts has the list and the rules). */
export type NamedTheme =
  | 'standard'
  | 'sepia'
  | 'gray'
  | 'green'
  | 'blue'
  | 'gruvbox'
  | 'nord'
  | 'solarized'
  | 'black'

/** A colour the reader picked, `#rrggbb`, kept as picked — theme-tune.ts makes
 *  a light paper and a dark one of it, both held to the readability bounds of
 *  the named themes, whatever the file says */
export type ToneHex = `#${string}`
export type ThemeChoice = NamedTheme | ToneHex

/** Strength relative to the shipped look, 1 = exactly as shipped: how strongly
 *  light paper is tinted, and how bright a dark page is. Standard light and
 *  Black have nothing to dial. */
export interface ThemeTune {
  light: number
  dark: number
}

/** UI language — 'auto' follows the OS/browser language */
export type LanguagePreference = 'nb' | 'en' | 'zh' | 'auto'

export interface Settings {
  themeMode: ThemeMode
  /** The theme picked for light mode; null = nothing picked there yet, so it
   *  follows the dark one (and the other way around) — see themeFor() */
  lightTheme: ThemeChoice | null
  darkTheme: ThemeChoice | null
  /** Dark mode: the document as printed — a white page in the dark chrome, the
   *  way Edge's dark mode shows a PDF (reader ask, 2026-10-04) */
  whitePage: boolean
  /** The reader's own colours in the menu, newest first */
  themeTints: string[]
  /** Strength per half, 1 = the shipped look (see ThemeTune) */
  themeTune: ThemeTune
  /** Night/Night+: keep raster images in their original colours (an unfiltered
   *  overlay over the picture regions) instead of inverting them with the page */
  nightKeepImages: boolean
  /** When the menu at a text selection opens: 'auto' right after the
   *  selection is made (the shipped behaviour), 'contextMenu' only on a
   *  right-click — or a long-press — on the selection. A reader who selects
   *  text to read along, not to mark it, asked for the quiet (2026-10-04);
   *  the right-click has always opened the same menu, so nothing is lost. */
  selectionMenuTrigger: 'auto' | 'contextMenu'
  /** The selection menu at a smaller scale: tighter colour rows, every action
   *  as an icon with its name on hover, the assistant's chips behind ✦. The
   *  SAME functions — compact means less space, never fewer choices (Emil,
   *  2026-10-04). Independent of the trigger above: it is about how much the
   *  menu covers, not when it opens. */
  selectionMenuCompact: boolean
  /** The icon Explorer shows on .pdf files (Windows installs only — see
   *  shared/file-icon.ts): the installer's document icon, the app logo, or
   *  the reader's own .ico, whose kept copy is `fileIconPath`. */
  fileIcon: FileIconChoice
  fileIconPath: string
  /** The extension's counterpart: the icon on the BROWSER TAB a document is
   *  read in (renderer's tab-icon.ts) — the same choices, drawn from the same
   *  renders. 'app' (the default) is the extension icon the tab always wore.
   *  A custom picture is kept inline as a small PNG data URL in
   *  `tabIconImage`, since the browser has no file to point at. */
  tabIcon: FileIconChoice
  tabIconImage: string
  keepAwake: boolean
  language: LanguagePreference
  /** Name written into new annotations' author field (/T) — the standard PDF
   *  metadata other readers show as the commenter. Empty (the default, since
   *  the app has no accounts) writes no author at all. */
  annotAuthor: string
  /** CSL style the save menu's reference sections format in — one setting
   *  for both sources (Zotero's local API and doi.org). Curated ids only
   *  (shared/citation-style.ts); an unknown stored value reads as APA. */
  citationStyle: CitationStyleId
  /** Rebound keyboard shortcuts: command id → its chords, where an entry
   *  REPLACES that command's shipped bindings (an empty array means the user
   *  unbound it) and an absent one means defaults. Only commands the user
   *  actually changed are stored, so the shipped map stays free to evolve.
   *
   *  Deliberately typed loosely here: the command ids and the chord grammar are
   *  the renderer's business (`src/renderer/src/keymap.ts`), main only persists
   *  the object, and a stored id that no longer exists is dropped on load
   *  rather than failing a build in main. */
  keymap: Record<string, string[]>
  /** How the library shows «Nylig lest»: the compact list, or a grid of
   *  first-page pictures (issue #28). The pictures are only ever taken while
   *  'grid' is chosen, so a reader who keeps the list pays nothing for them and
   *  has no page content stored outside the files themselves. */
  recentsView: 'list' | 'grid'
  /** How large the grid's first pages are drawn (issue #29): three fixed
   *  sizes rather than a slider. An unknown stored value reads as 'medium'
   *  (`recentsGridSizeOrDefault` in shared/recents.ts). */
  recentsGridSize: RecentsGridSize
  /** Desktop: reopen the tabs each window had when the app last quit (issue
   *  #29). A restored tab reads its file only when it is first shown, so a
   *  long session costs nothing at startup. Pinned tabs come back either way.
   *  The extension has no tab strip of its own — the browser restores its
   *  tabs — so it never reads this. */
  restoreSession: boolean
  /** «Bla side for side»: one page — or one spread — at a time, each in a
   *  viewport-tall slot of its own, turned rather than scrolled (issue #29;
   *  Acrobat's Single Page / Two-Page view without scrolling). A reading
   *  habit rather than a property of the document, so it is a preference for
   *  every document, unlike the spread, which is kept per file. */
  pagedView: boolean
  /** Hover previews of in-document links (issue #31): resting the pointer on
   *  a citation, a figure or an equation reference opens a window onto the
   *  destination without moving the page (long-press on touch). */
  linkPreview: boolean
  /** How long the pointer rests before the window opens — three fixed
   *  choices (renderer's link-preview.ts holds the milliseconds) */
  linkPreviewDelay: 'short' | 'medium' | 'long'
  /** Text for scanned pages (OCR, read on this machine): read a page with no
   *  text of its own as soon as it is met, or only once the reader asks for
   *  the document («Gjenkjenn tekst» — renderer's ocr.ts). Off spares the
   *  processor on a machine that would rather not; a document read before is
   *  remembered either way. */
  ocrAuto: boolean
  /** How often the app looks for a newer version by itself: at start and every
   *  few hours, at most once a week, or never. «Se etter oppdateringer» asks
   *  whatever this says (shared/update-channel.ts holds the rule). */
  updateChecks: UpdateChecks
}

export type RecentsGridSize = 'small' | 'medium' | 'large'

/** One tab of a window's session (issue #29, desktop): what reopens at the
 *  next launch. The path only — the document itself is read when the tab is
 *  first shown, and its reading position is kept per path anyway. */
export interface SessionTab {
  path: string
  /** Pinned tabs stay at the strip's start, lose their close button, and
   *  come back at every launch even with restoreSession off */
  pinned?: boolean
  /** The id of the tab group it belongs to (src/shared/tab-groups.ts) */
  group?: string
}

/** The colours a tab group can carry — a fixed set, as in the browsers */
export type TabGroupColor = 'blue' | 'green' | 'yellow' | 'red' | 'purple' | 'grey'

/** A named, coloured run of tabs in the strip that folds away to one chip
 *  (src/shared/tab-groups.ts) */
export interface TabGroup {
  id: string
  /** '' = unnamed: the chip shows its colour alone */
  name: string
  color: TabGroupColor
  /** Folded: the strip shows the chip, not the tabs */
  collapsed: boolean
}

/** A window's tabs in strip order (pinned first) and which one was showing */
export interface SessionWindow {
  tabs: SessionTab[]
  /** Index into `tabs` of the tab that was showing */
  active: number
  /** The groups `tabs` refer to; absent when there are none */
  groups?: TabGroup[]
}

export interface RecentFile {
  path: string
  name: string
  lastOpened: number
  /** When the reader pinned the entry into the library's «Festet» group
   *  (issue #29) — absent for an ordinary entry. Pinned entries never fall
   *  off the RECENTS_MAX cap, and the group lists them in pinning order, so a
   *  shelf of favourites stays where it was put. */
  pinnedAt?: number
  /** The library folders the entry is in (their ids; shared/library-folders.ts)
   *  — absent for an entry in none. Like a pin, a folder keeps the entry past
   *  the RECENTS_MAX cap. */
  folders?: string[]
}

/** A folder in the library: a name the reader sorts documents under. Not a
 *  folder on disk — what is in it is recorded on the recents entries. */
export interface LibraryFolder {
  id: string
  name: string
  createdAt: number
}

/** One change to the library's folders (applyFolderOp in
 *  shared/library-folders.ts). `create` with `paths` puts those documents in
 *  the new folder at once — the entry menu's «Ny mappe …», and the undo of a
 *  deletion. */
export type LibraryFolderOp =
  | { kind: 'create'; id: string; name: string; paths?: string[] }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'delete'; id: string }
  | { kind: 'file'; id: string; path: string; member: boolean }

/** What one recents entry shows in the library's grid view (issue #28). Taken
 *  from the open document while the grid is the chosen view, or — for an entry
 *  that never was open since — drawn once by the grid itself from the file. */
export interface RecentThumb {
  /** Page 1 as a JPEG, unthemed (the grid recolours it the way it recolours a
   *  page). Absent for a locked document, and for one with nothing to draw. */
  image?: Uint8Array
  /** Pages in the document when the picture was taken; 0 = not known (a locked
   *  file the grid could not open). The denominator of the progress line. */
  pages: number
  /** The document needed a password. No picture is kept: it would be page 1 in
   *  the clear on disk, for a file its owner chose to encrypt. */
  locked?: boolean
  /** When it was taken (ms) — the version the library caches its image URL by */
  taken: number
}

/** A RecentThumb as the library reads it: with where the reader is */
/** A document whose file is gone, and what the app still keeps for it
 *  (PdfxApi.goneDocuments — the library's tidying, issue #46) */
export interface GoneDocument {
  path: string
  name: string
  conversations: number
  /** A reading position, bookmarks or a recents entry is kept too */
  other: boolean
}

export interface RecentThumbView extends RecentThumb {
  /** 1-based page of the saved reading position, when there is one */
  page?: number
}

/** User-applied view rotation in clockwise degrees (added on top of the
 *  page's intrinsic /Rotate). Not baked into the file — a display setting. */
export type ViewRotation = 0 | 90 | 180 | 270

export interface ReadingPosition {
  /** 1-based page number of the topmost visible page */
  page: number
  /** Scroll offset within that page as a fraction of page height (0–1) */
  offset: number
  zoom: number
  /** View rotation (clockwise degrees); absent = 0 */
  rotation?: ViewRotation
  /** Two-page spread on? absent = false */
  spread?: boolean
  /** In two-page spread, show page 1 alone so facing pages pair 2-3, 4-5, …
   *  (Edge/Acrobat call it "show cover page separately"); absent = false */
  coverPage?: boolean
}

/** A page the reader marked to come back to. Stored per file next to the
 *  reading position, so it is a view-layer bookmark and NOT written into the
 *  PDF — a /Dest in the file would need the same write path annotations use, and
 *  no other reader would show it the way we do anyway. */
export interface DocBookmark {
  /** 1-based page number */
  page: number
  /** What the reader called it; empty means "just this page" and the UI shows
   *  the page number instead. */
  label: string
  createdAt: number
  /** Nested under the bookmark on this page (issue #43); absent = top level.
   *  The parent's page is its identity — a page holds at most one bookmark.
   *  The list stays flat and page-ordered; `src/shared/bookmarks.ts` derives
   *  the tree. */
  parent?: number
  /** Its children hidden in the panel */
  collapsed?: boolean
}

export interface FilePayload {
  path: string
  name: string
  data: Uint8Array
}

/** A failure the engine can name, as opposed to one it can only quote.
 *
 *  main and shared cannot reach the renderer's i18n, so they used to send
 *  Norwegian prose across IPC and an English user read a Norwegian sentence
 *  inside a translated shell. A code lets the renderer translate instead. Only
 *  failures we RECOGNISE get one: an fs or provider error still travels as its
 *  own message, because inventing a code for "whatever the OS said" would lose
 *  the only detail that helps. */
export type EngineErrorCode =
  | 'annot-not-found'
  | 'annot-no-position'
  | 'annot-no-object-number'
  | 'annot-update-rejected'
  | 'annot-list-asymmetric'
  | 'annot-empty-stroke'
  | 'annot-pressure-bake'
  | 'annot-line-endpoints'
  | 'annot-unknown-type'
  | 'annot-stamp-no-image'
  | 'form-field-not-found'
  | 'form-field-read-only'
  | 'form-field-not-written'
  | 'pdf-password-protected'
  | 'pdf-password-wrong'
  | 'pdf-print-encrypted'
  | 'doc-too-large'
  | 'doc-too-large-browser'
  | 'doc-not-open'
  | 'doc-unreachable'
  | 'append-unsupported'
  | 'append-objstm-edit'
  | 'append-encrypted'
  | 'append-no-image'
  | 'append-no-form-fill'

/** The same idea for the AI request path, which fails for its own set of named
 *  reasons. Kept a separate union because these are whole sentences shown in a
 *  chat bubble, not fragments spliced into a toast — they live under the
 *  `aierr.*` i18n prefix, and `errorText` routes on the `ai-` stem. */
export type AiErrorCode =
  | 'ai-key-missing'
  | 'ai-key-undecryptable'
  | 'ai-key-session-only'
  | 'ai-azure-unconfigured'
  | 'ai-compat-unconfigured'
  | 'ai-model-unchosen'
  | 'ai-model-no-images'
  | 'ai-endpoint-unreachable'
  | 'ai-endpoint-incompatible'
  | 'ai-context-overflow'
  | 'ai-request-too-large'
  | 'ai-rate-limited'
  | 'ai-model-overloaded'
  | 'ai-no-credit'
  | 'ai-refusal'
  | 'ai-stream-aborted'
  | 'ai-provider-unknown'
  | 'ai-aborted'
  | 'ai-no-response'
  | 'ai-disabled'
  | 'ai-chatgpt-signed-out'
  | 'ai-chatgpt-session-expired'
  | 'ai-chatgpt-refused'
  | 'ai-chatgpt-not-eligible'
  | 'ai-chatgpt-unavailable'
  | 'ai-chatgpt-no-model'
  | 'ai-chatgpt-desktop-signed-out'
  | 'ai-chatgpt-host-missing'
  | 'ai-chatgpt-host-outdated'
  | 'ai-chatgpt-host-failed'
  | 'ai-chatgpt-host-denied'
  | 'ai-subscription-limit'
  | 'ai-chatgpt-login-unsupported'
  | 'ai-chatgpt-login-other-account'
  | 'ai-chatgpt-login-plan-declined'
  | 'ai-chatgpt-login-cancelled'
  | 'ai-chatgpt-login-failed'

/** And the same for the browser-extension target, where the sandbox refuses in
 *  ways neither the engine nor a provider can. These are fragments like the
 *  `engine.*` family (they ride inside «Kunne ikke åpne filen: …»), live under
 *  the `exterr.*` prefix, and `errorText` routes on the `ext-` stem. A code here
 *  also tells the shell to offer the FIX rather than only the message — see
 *  FileAccessNotice. */
export type ExtensionErrorCode = 'ext-file-access'

/** And for the Zotero bridge (src/shared/zotero.ts): what the localhost API's
 *  answer — or its absence — means. Whole sentences under the `zoterr.*` i18n
 *  prefix, shown standalone as the hint row in the save menu's Zotero section;
 *  `errorText` routes on the `zotero-` stem. */
export type ZoteroErrorCode = 'zotero-off' | 'zotero-api-disabled' | 'zotero-item-unknown'

/** And for the DOI reserve (src/shared/doi.ts): doi.org never answered, or
 *  answered that it does not know the DOI. Same i18n shape as the Zotero codes
 *  (`doierr.*`, whole sentences on the hint row); `errorText` routes on `doi-`. */
export type DoiErrorCode = 'doi-offline' | 'doi-unknown'

/** And for the abstract behind a citation (src/shared/abstract.ts): none of
 *  the sources answered, or the entry could not be tied to one work with any
 *  confidence. Whole sentences under `abserr.*`; `errorText` routes on
 *  `abstract-`. A work found WITHOUT an abstract is not an error — see
 *  CitationAbstract. */
export type AbstractErrorCode = 'abstract-offline' | 'abstract-unidentified'

/** What the link preview's «Sammendrag» found for a reference-list entry */
export interface CitationAbstract {
  title: string
  year: string
  /** Journal, proceedings or «arXiv»; empty when no source named one */
  venue: string
  /** Empty = the work was identified, but no source has its abstract */
  abstract: string
  doi: string
  arxiv: string
  /** Where the abstract came from; empty with an empty abstract */
  source: 'arxiv' | 'europepmc' | 'crossref' | 'openalex' | ''
  /** How the work was identified: an identifier printed in the entry, or
   *  Crossref's matcher (then the UI names the matched title, so a reader can
   *  see a wrong match for what it is) */
  via: 'doi' | 'arxiv' | 'match'
}

/** And for files embedded in a document (src/shared/attachments.ts). Fragments
 *  like the `engine.*` family — they ride inside «Kunne ikke åpne vedlegget: …»
 *  — under the `atterr.*` prefix; `errorText` routes on the `attach-` stem.
 *  `attach-blocked` is main refusing a type the allow list leaves out (the UI
 *  never offers to open one, so seeing it means the check held); `attach-no-app`
 *  is a type nothing on this machine opens; `attach-unreadable` is pdf.js
 *  finding no file behind the entry. */
export type AttachmentErrorCode = 'attach-blocked' | 'attach-no-app' | 'attach-unreadable'

/** A bibliographic item as the save menu cites it — the fields the Zotero
 *  section and the DOI reserve have in common, so one set of rows renders
 *  either. */
export interface CitedItem {
  /** The CSL style the citation and bib are actually in — the requested one,
   *  or APA when the source lacked the requested style (Zotero without that
   *  style installed). The renderer notes the difference on the hint row. */
  style: CitationStyleId
  title: string
  /** Creator family names, in order — the renderer formats the summary, since
   *  only it knows the UI language («A mfl.» vs «A et al.») */
  creators: string[]
  year: string
  /** In-text citation in `style`, e.g. «(Vaswani et al., 2017)». Empty for a
   *  DOI-cited document in a numeric or note style — nothing worth inventing */
  citation: string
  /** Full bibliography entry in the same style */
  bib: string
  /** BibTeX entry. Empty when the source has none to give — the copy row
   *  disables itself on that. */
  bibtex: string
}

/** What the app knows about a document living in Zotero's storage layout
 *  (…/storage/<KEY>/file.pdf — the folder name IS the attachment item's key).
 *  Metadata and both citation forms come from Zotero's local API, flattened to
 *  plain text (the CSL HTML stripped). */
export interface ZoteroInfo extends CitedItem {
  attachmentKey: string
  /** The bibliographic item the attachment hangs under; null = standalone */
  parentKey: string | null
  /** Zotero's own BibTeX export of the item, its local `file` path stripped.
   *  Empty when the item exports to nothing (a standalone attachment) or the
   *  export request failed. */
  bibtex: string
}

/** The reserve for a document outside Zotero: what doi.org resolved the
 *  document's printed DOI to (Crossref/DataCite metadata, APA via the
 *  registrar's citeproc, the in-text form applied from the CSL fields here). */
export interface DoiInfo extends CitedItem {
  doi: string
}

export interface FileError {
  /** Always set: the fallback text, and what goes in the log */
  error: string
  /** Set when the failure is one of the recognised kinds above, so the renderer
   *  can show its own translation rather than this string. */
  code?:
    | EngineErrorCode
    | AiErrorCode
    | ExtensionErrorCode
    | ZoteroErrorCode
    | DoiErrorCode
    | AbstractErrorCode
    | AttachmentErrorCode
    | FileIconErrorCode
    | McpErrorCode
    | undefined
}

/** A partial update where "not changing this field" may be written as an explicit
 *  `undefined` rather than by omitting the key.
 *
 *  `Partial<T>` is not enough under exactOptionalPropertyTypes: it permits the key
 *  to be absent but rejects `{ provider: undefined }`, which is exactly what a
 *  caller produces when it forwards optional values out of another object. Every
 *  consumer of a patch in this codebase merges with `??` or a spread, so the two
 *  forms mean the same thing — this type says so instead of each call site
 *  working around it. */
export type Patch<T> = { [K in keyof T]?: T[K] | undefined }

/** Where a dragged tab came to rest (PdfxApi.dragTabFile / tabDropAtCursor).
 *  'window' = another PDF Scholar window took it (the source closes its tab),
 *  'new' = torn off into a fresh window (cursor hit-test path only; the source
 *  closes its tab), 'same' = released over the source window (reorder /
 *  same-file split — handled by the renderer's own drop events), 'outside' =
 *  the native file drag delivered it somewhere else, or nowhere (a browser
 *  upload, an e-mail draft, a folder, the desktop) — the tab stays. */
export type TabDropResult = 'window' | 'new' | 'same' | 'outside'

/** What the unsaved-changes prompt settled on. `error` only ever accompanies
 *  'cancel': the user chose Save, the write failed, and the document must stay
 *  open with its draft intact — the caller keeps the tab AND says why. Without
 *  this channel a failed save is indistinguishable from a successful one, and
 *  the tab closes over annotations that never reached disk. */
export interface CloseOutcome {
  verdict: 'save' | 'discard' | 'cancel'
  error?: string
}

export type AnnotationType =
  | 'highlight'
  | 'underline'
  | 'strikeout'
  | 'squiggly'
  | 'note'
  | 'ink'
  | 'square'
  | 'circle'
  | 'line'
  | 'arrow'
  | 'freetext'
  /** An image placed on the page — the signature the user drew once and stamps
   *  wherever it is needed. A standard /Stamp annotation with the image in its
   *  appearance stream, so every other reader shows it. */
  | 'stamp'
  // HISTORY: v0.35–v0.36 had a 'handnote' here too — a text box drawn in an
  // embedded handwriting font, also a /Stamp. It was removed in v0.37: its
  // whole purpose was to SIMULATE pen writing for the screenshots, and a typed
  // note wearing handwriting is a costume, not a feature (Emil, 2026-08-09).
  // Anyone who wants handwriting has a pen and uses the pen tool. A file that
  // still contains one opens fine — it is a /Stamp with an appearance stream,
  // and reads back as an (uneditable) stamp.

/** Rect in PDF points, origin at the page's top-left, y growing downward —
 *  the same direction as pdf.js viewport space and as what the write engine
 *  expects, so no flip happens anywhere. */
export interface PageRect {
  x: number
  y: number
  w: number
  h: number
}

export interface AnnotateRequest {
  path: string
  /** 0-based page index */
  pageIndex: number
  type: AnnotationType
  quads: PageRect[]
  /** rgb 0–1 */
  color: [number, number, number]
  opacity: number
  // `| undefined` alongside `?`: the renderer builds these requests as plain
  // object literals, so an unused field is PRESENT and undefined rather than
  // absent, which exactOptionalPropertyTypes treats as distinct. Both are
  // accepted because both are what the engine already handles — it checks
  // `!== undefined` on every one of them.
  contents?: string | undefined
  author?: string | undefined
  /** ink: freehand strokes; line/arrow: [[start, end]] — in page space */
  strokes?: [number, number][][] | undefined
  /** ink (pen): per-point pen pressure (0–1), parallel to `strokes`. Presence
   *  makes the engine bake a variable-width appearance stream (the stroke's
   *  calligraphy) instead of PDFium's uniform one; the InkList keeps the
   *  centerline so other editors still see a standard Ink. */
  pressures?: number[][] | undefined
  /** ink/shapes: stroke width in PDF points */
  width?: number | undefined
  /** freetext only */
  fontSize?: number | undefined
  /** freetext only: which of the 14 standard PDF fonts the box is set in.
   *  Standard-14 ONLY, deliberately: PDFium builds the appearance stream for
   *  those itself, nothing is embedded, the words stay searchable, and every
   *  reader in the world already has them. Omitted means Helvetica. Any other
   *  typeface would have to be embedded, and FPDFAnnot_AppendObject refuses
   *  every subtype but STAMP and INK — which is the trap the handwriting note
   *  fell into. */
  font?: PdfStandardFont | undefined
  /** freetext only: opaque fill behind the text (rgb 0–1). Used by the
   *  margin export's numbered anchor chips, which sit over page content and
   *  must stay readable there. */
  background?: [number, number, number] | undefined
  /** freetext only: box border (the chips carry the anchor's colour here) */
  border?: { color: [number, number, number]; width: number } | undefined
  /** ink (marker): bake the appearance with /BM Multiply so text under the
   *  stroke stays legible — the freehand twin of a text highlight */
  blend?: 'multiply' | undefined
  /** stamp only: the PNG bytes to embed. PDFium decodes these itself and stores
   *  the image in the appearance stream, so nothing here re-encodes pixels.
   *  Travels over IPC as a Uint8Array (structured clone handles it). */
  image?: Uint8Array | undefined
}

/** A digital signature found in the document.
 *
 *  Deliberately says nothing about VALIDITY. Verifying a signature means
 *  parsing the PKCS#7 blob and walking a certificate chain to a trust store —
 *  a crypto dependency this app does not carry, and the kind of claim that is
 *  worse than useless if it is wrong. What we can honestly report is that the
 *  document carries signatures, when they were made and why; the UI says the
 *  rest in words. */
export interface DocSignature {
  /** /M — when it was signed, as the PDF recorded it. May be empty. */
  time: string
  /** /Reason — free text the signer typed, when they typed one */
  reason: string
  /** The signature handler, e.g. `adbe.pkcs7.detached` or `ETSI.CAdES.detached`
   *  (the latter is what makes a signature PAdES). Empty when unreadable. */
  subFilter: string
  /** True when the signature declares a DocMDP transform — "no changes allowed
   *  after this point", the certification signature rather than an approval. */
  certifying: boolean
}

/** On success carries the PDF object number of the (new) annotation */
export type AnnotateResult = { ok: true; id: number } | FileError

export interface ModifyAnnotationRequest {
  path: string
  /** 0-based page index */
  pageIndex: number
  /** PDF object number identifying the annotation */
  id: number
  // Present-and-undefined is fine here for the same reason as AnnotateRequest:
  // updateOn guards each field with `!== undefined` before touching the model,
  // so an undefined field is a no-op rather than a write of nothing.
  color?: [number, number, number] | undefined
  opacity?: number | undefined
  contents?: string | undefined
  /** freetext only: re-set the box in another of the Standard 14. The engine
   *  writes it to the model's fontFamily and lets PDFium rebuild the appearance
   *  stream, exactly as at create time — so a box re-set in Courier is
   *  indistinguishable from one typed in Courier, and the words stay real text.
   *
   *  The RECT is not derived from this. A wider face needs a wider box, and the
   *  measurement lives in the renderer (freetextMinSize, which is a canvas), not
   *  here — so the caller sends the re-measured `quads` in the SAME patch. A
   *  font sent alone is honoured and may leave the text wrapping differently. */
  font?: PdfStandardFont | undefined
  /** freetext only: re-set the box at another size, in points (issue #53 —
   *  the size could be chosen for the NEXT box only). Same contract as
   *  `font`: the engine writes the model's fontSize (the /DA size in the
   *  appender) and rebuilds the appearance; the re-measured `quads` travel
   *  in the same patch. */
  fontSize?: number | undefined
  /** Move/resize (note drag) — page space, top-left origin */
  rect?: PageRect | undefined
  /** Move: translate all geometry by (dx, dy) in page space (top-left origin,
   *  y down). The engine reads the annotation's own geometry and writes it back
   *  shifted — per-subtype, because a Line's endpoints and an Ink's stroke list
   *  do not follow a plain rect move. */
  translate?: { dx: number; dy: number } | undefined
  // ---- resize / re-shape: the caller sends the NEW geometry outright ----
  // `translate` can only shift what is already there, which is why a mark used
  // to be un-editable: getting one line more of a highlight, or a square 20 pt
  // wider, meant deleting it and drawing again. These two carry the replacement
  // geometry in the same page space as AnnotateRequest, so the engines reuse the
  // create-time builders for the appearance and nothing about the shape is
  // computed twice.
  /** Text markup (highlight/underline/strikeout/squiggly): the whole new quad
   *  list, one quad per line of text. */
  quads?: PageRect[] | undefined
  /** line/arrow: one pair of endpoints. ink: the whole new stroke list. */
  strokes?: [number, number][][] | undefined
  /** ink (pen): pressures parallel to `strokes`, when the caller holds them.
   *  The engines re-bake a moved/re-shaped pressure stroke's appearance either
   *  way (stored pressures are read back from the annotation itself); sending
   *  them here just skips that read. */
  pressures?: number[][] | undefined
}

export interface DeleteAnnotationRequest {
  path: string
  pageIndex: number
  id: number
}

/** What to put in one AcroForm field.
 *
 *  Three kinds because PDFium's form-fill environment has three doors and no
 *  fourth: text goes in through the edit control (select-all + replace),
 *  check boxes and radio buttons are TOGGLED (there is no "set to true"), and
 *  a combo/list box picks by OPTION INDEX rather than by label — the label is
 *  display text and two options may share one. A signature field is not here
 *  at all: signing needs cryptography we deliberately do not carry (see
 *  DocSignature). */
export type FormFieldValue =
  | { kind: 'text'; text: string }
  | { kind: 'checked'; checked: boolean }
  | {
      kind: 'choice-index'
      /** 0-based index into the field's /Opt array */
      index: number
      // `| undefined` alongside `?` for the same reason as AnnotateRequest: the
      // renderer builds these as plain object literals, so an unused field is
      // present-and-undefined rather than absent.
      /** Omitted means "select it" — the only thing a combo box can do, and
       *  what a click on a list box option means. `false` deselects, which
       *  only a multi-select list box can honour. */
      selected?: boolean | undefined
    }

export interface SetFormFieldRequest {
  path: string
  /** 0-based page index */
  pageIndex: number
  /** PDF object number of the WIDGET annotation — the same identity every
   *  annotation write uses. Deliberately not the field's /T name (two widgets
   *  of one radio group share it) and not EmbedPDF's /NM uuid (reading that
   *  MINTS one into annotations that lack it, dirtying the document). */
  id: number
  value: FormFieldValue
}

// ---------- AI (BYO API key, multi-provider) ----------

export type AiProviderId =
  | 'anthropic'
  | 'openai'
  // OpenAI through the user's ChatGPT PLAN instead of an API key: «Sign in
  // with ChatGPT», OpenAI's own flow for open-source apps. Signed in on the
  // desktop only; the extension borrows that sign-in through the app's native host —
  // see src/main/chatgpt-oauth.ts and src/shared/native-host.ts, and
  // docs/PLATFORMS.md §25 for the divergence.
  | 'chatgpt'
  | 'azure'
  // First-class hosted OpenAI-compatible services (one key each; base URLs in
  // shared/ai-provider-profile.ts COMPAT_SERVICES)
  | 'openrouter'
  | 'gemini'
  | 'xai'
  | 'mistral'
  | 'groq'
  // Custom OpenAI-compatible endpoint / local servers (Ollama, LM Studio)
  | 'compat'
  | 'mock'

/** How hard the model should reason; mapped per provider/model in main */
export const STANDARD_THINKING_LEVELS = ['off', 'low', 'medium', 'high'] as const
export const THINKING_LEVELS = [...STANDARD_THINKING_LEVELS, 'xhigh', 'max'] as const
export type ThinkingLevel = (typeof THINKING_LEVELS)[number]

/** The dead-man switch over every AI request. Enforced where the request
 *  actually leaves (main's ai:chat handler, the extension's aiChat, the web
 *  mock) — hiding buttons is a courtesy, this is the guarantee.
 *  - 'on': AI actions fire when used (the pre-existing behaviour, and the
 *    default — a stored key means the user has set the assistant up).
 *  - 'confirm': every request pauses for an explicit go-ahead that names the
 *    model and what is about to be attached, including one-click actions that
 *    otherwise send on selection (Forklar, Oppsummer, snip-to-explain).
 *  - 'off': no request is sent at all; transports answer `ai-disabled`. */
export type AiAccessMode = 'on' | 'confirm' | 'off'

export interface AiConfig {
  provider: AiProviderId
  /** Model id/deployment per provider */
  models: Record<AiProviderId, string>
  /** apiVersion '' means "use the app's built-in default" — stored empty so the
   *  default can move with app updates without touching saved config */
  azure: { endpoint: string; deployment: string; apiVersion: string }
  /** The OpenAI-compatible provider: any server speaking /chat/completions —
   *  OpenRouter, Mistral, Groq, or a local Ollama/LM Studio. baseUrl is the
   *  API root (usually ending in /v1); the model id lives in models.compat
   *  and the (optional) key in the ordinary key store. */
  compat: { baseUrl: string }
  /** Reasoning effort (default 'medium') */
  thinking: ThinkingLevel
  /** The dead-man switch: 'on' | 'confirm' | 'off' (default 'on') */
  access: AiAccessMode
}

/** Capability summary for an Anthropic model, normalized from the Models API's
 *  `capabilities` tree. This is what lets request shaping stop guessing from
 *  model-name regexes: the API says outright whether adaptive thinking and
 *  which effort levels are accepted. Absent for providers whose models
 *  endpoint returns no capability data (OpenAI). */
export interface AiModelCaps {
  /** capabilities.thinking.types.adaptive.supported */
  adaptiveThinking: boolean
  /** capabilities.thinking.types.enabled.supported (budget_tokens style) */
  budgetThinking: boolean
  /** Effort levels with supported:true, in ladder order ([] = no effort param) */
  effort: string[]
}

/** One model as reported live by a provider's models endpoint */
export interface AiRemoteModel {
  id: string
  displayName?: string
  caps?: AiModelCaps
  /** The context the server will actually serve for this model (tokens),
   *  when the endpoint can tell us — today only Ollama via /api/show
   *  (num_ctx if configured, else the server default, capped by the
   *  architecture's maximum). Absent = unknown, use the provider floor. */
  contextTokens?: number
  /** Whether the model accepts images, when the endpoint reports it (Ollama's
   *  capabilities array, OpenRouter's architecture.input_modalities). Absent =
   *  unknown — treated as "allow and let the degrade nets handle it". */
  vision?: boolean
  /** Whether the model answers with anything OTHER than text (OpenRouter's
   *  architecture.output_modalities). Image and music generators sit in the
   *  same listing as the chat models and cannot answer a question about a
   *  document at all — Nano Banana returns pictures, Lyria returns audio — so
   *  the selection in curateRemoteModels drops them. Stated this way round on
   *  purpose: "not images" would still have let the music through.
   *  Absent = unknown. */
  emitsNonText?: boolean
  /** When the provider first listed the model, in unix SECONDS, where the
   *  listing carries it (OpenRouter does). Absent = unknown, and unknown never
   *  drops a model — only a date we have and that is old does. */
  createdAt?: number
  /** What the provider charges for OUTPUT, in USD per million tokens, where the
   *  listing says (OpenRouter's `pricing.completion`, quoted per token).
   *
   *  It is here as the only honest proxy for model STRENGTH available in a
   *  listing: nobody publishes parameter counts, but every vendor prices its
   *  flagship above its small model, and does so consistently within its own
   *  lineup. That is what the menu sorts on, so Sol/Opus sit above Luna/Haiku
   *  (Emil, 2026-08-13). Across vendors it means much less — which is fine,
   *  because the sort only ever runs inside one vendor's list. Absent =
   *  unknown, and the order falls back to newest-first. */
  outputPrice?: number
}

/** Cached snapshot of the providers' live model lists, fetched with the user's
 *  own API key (see src/shared/ai-model-catalog.ts). Per-provider timestamps so
 *  one provider failing to refresh never blocks the other. Missing entry =
 *  never fetched (no key yet, or fetch always failed) — callers fall back to
 *  the curated list / regex heuristics. */
export interface AiModelCatalog {
  anthropic?: { fetchedAt: number; models: AiRemoteModel[] }
  openai?: { fetchedAt: number; models: AiRemoteModel[] }
  /** What the signed-in PLAN serves; dropped when the account changes */
  chatgpt?: { fetchedAt: number; models: AiRemoteModel[] }
  openrouter?: { fetchedAt: number; models: AiRemoteModel[] }
  gemini?: { fetchedAt: number; models: AiRemoteModel[] }
  xai?: { fetchedAt: number; models: AiRemoteModel[] }
  mistral?: { fetchedAt: number; models: AiRemoteModel[] }
  groq?: { fetchedAt: number; models: AiRemoteModel[] }
  /** Also remembers WHICH endpoint the list came from, so a changed base URL
   *  never shows another server's models */
  compat?: { fetchedAt: number; models: AiRemoteModel[]; baseUrl: string }
}

/** What is actually protecting a stored API key right now.
 *
 *  This is deliberately NOT a boolean. "Encrypted or not" cannot describe the
 *  three real situations, and a UI that promises encryption generically is
 *  lying on at least one platform. Each variant below states what it protects
 *  against AND what it does not, because that is what the user needs to decide
 *  whether to paste a key with billing attached to it. */
export type KeyStorageMode =
  /** Encrypted at rest by the operating system's own key store — Windows DPAPI,
   *  macOS Keychain, or Linux Secret Service (gnome-keyring/kwallet). The blob
   *  is decryptable only by this OS user on this machine, so copying the file
   *  elsewhere yields nothing. Does not protect against code already running as
   *  this user, which can ask the OS to decrypt just as the app does. */
  | 'os-keystore'
  /** Encrypted with AES-GCM under a key that no script can read: a
   *  non-extractable WebCrypto key kept in IndexedDB, where `exportKey` throws.
   *  Protects the stored bytes against anything that merely READS the browser
   *  profile (a backup, a sync copy, another program on disk). It does NOT
   *  protect against code running inside this browser profile, which can use
   *  the key without ever seeing it — and Chrome makes no promise that the key
   *  material itself is encrypted at rest, so a determined attacker with raw
   *  file access could still reassemble it. Defence in depth, not a keychain. */
  | 'browser-nonextractable'
  /** Held in memory for this session only, never written to disk. Chosen when
   *  no key store is available at all: forgetting the key on quit is strictly
   *  better than leaving it in a file in the clear. */
  | 'session-only'
  /** On disk with nothing protecting it. Only reachable via a legacy stored
   *  value; the app does not write this any more. */
  | 'plaintext'

/** Config as exposed to the renderer — keys never leave the main process */
export interface AiConfigView extends AiConfig {
  hasKey: Record<AiProviderId, boolean>
  /** How keys are held on this platform, so the settings UI can say so exactly */
  keyStorage: KeyStorageMode
  /** Whether this platform can store provider API keys at all (desktop and
   *  extension can; the plain-web preview is mock-only). Drives the
   *  "add your API key" callout in the assistant. */
  keysSupported: boolean
  /** Live model lists as last fetched from the providers ({} until a key
   *  exists and a refresh has succeeded) */
  catalog: AiModelCatalog
  /** The ChatGPT-plan sign-in. `supported` is false where it cannot run at
   *  all (the web preview); `account` is the signed-in email, '' when signed
   *  out. `borrowed`: the extension, which cannot sign in itself and runs on
   *  the installed desktop app's sign-in through its native host
   *  (shared/native-host.ts). The tokens themselves never leave main. */
  chatgpt: {
    supported: boolean
    account: string
    borrowed: boolean
    /** Accounts signed in here before, the last one first (desktop): which one
     *  to continue with, or another */
    known: { id: string; label: string }[]
  }
}

/** Outcome of the ChatGPT sign-in: the new view, or a named failure */
export type ChatgptLoginResult = { ok: true; config: AiConfigView } | FileError

/** Signed out here in any case; `confirmed` says whether OpenAI answered that
 *  the session is ended there too */
export type ChatgptLogoutResult = { config: AiConfigView; confirmed: boolean }

/** An image attached to a user message (figure snip, pasted screenshot).
 *  Raw base64 without the data: prefix; mediaType e.g. 'image/png'. */
export interface AiImage {
  mediaType: string
  dataBase64: string
}

export interface AiMessage {
  role: 'user' | 'assistant'
  text: string
  /** Only meaningful on user messages, and built present-and-undefined when the
   *  turn has no attachments — the provider adapters all check for a non-empty
   *  array, so absent and undefined are the same request on the wire. */
  images?: AiImage[] | undefined
}

/** Web-search availability for a chat request. 'off' = tool not attached;
 *  'ask' = tool attached but the model may only use it when the user's
 *  message explicitly asks for a web lookup; 'on' = the model searches
 *  whenever it judges the answer needs external information. */
export type AiWebSearchMode = 'off' | 'ask' | 'on'

export interface AiChatRequest {
  requestId: number
  system: string
  messages: AiMessage[]
  /** Page-joined document text; sent with citations enabled where supported */
  document: { title: string; text: string } | null
  /** Web-search mode (server-side provider tool). Only honored by providers
   *  that support it (Anthropic, OpenAI); others ignore it. Absent = 'off'. */
  webSearch?: AiWebSearchMode
  /** Which language to answer in (src/renderer/src/ai.ts, issue #75). Every
   *  provider path puts it LAST in the system prompt — after the web-search
   *  hint and the quote contract — because the rule a model read last is the
   *  one a weaker model keeps, and an English document, English scaffolding
   *  and English citation rules all pull the other way. */
  languageRule?: string
  /** The reader's own standing instructions («Under panseret» → «Egne
   *  instruksjoner»), as typed. Every provider path puts them right after
   *  the request's own system prompt, under a fixed header, and before the
   *  fixed rules — so the citation contract and the answer language still
   *  come after them. Absent or blank = the system prompt is exactly what it
   *  was without them. */
  ownInstructions?: string
  /** What the request is for, when it is not the chat panel. No provider ever
   *  sees this — it exists so the screenshot fixture layer (src/main/ai.ts)
   *  can tell a semantic-search request from a chat question; the two are
   *  otherwise the same shape (text-only, one user message). */
  purpose?: 'search'
  /** A random id that stays the same through one conversation and names
   *  nothing stored (never the conversation's own id). Only a service that
   *  asks for one ever sees it — OpenCode's `x-opencode-session`, issue #154;
   *  absent = a fresh one per request. */
  sessionId?: string
}

/** Normalized citation. 'char' = offsets into the document text we sent
 *  (Anthropic char_location); 'quote' = verbatim quote + page, resolved by
 *  the renderer via text search (prompt-contract providers); 'web' = an
 *  external source from the web-search tool, opened in the browser. */
export type AiCitation =
  | { kind: 'char'; start: number; end: number; citedText: string }
  | { kind: 'quote'; pageNumber: number; quote: string }
  | { kind: 'web'; url: string; title: string }
  /** An attached earlier conversation the answer drew on — its [SAMTALE n]
   *  tag, turned into a chip that opens that conversation
   *  (shared/conversation-context.ts). Never a source in the document. */
  | { kind: 'conversation'; docPath: string; id: string; docName: string; title: string }

export interface AiContentPart {
  text: string
  citations: AiCitation[]
}

/** What a streamed delta carries. Absent = answer text to append; 'thinking' =
 *  the model's reasoning, a liveness signal only; 'alive' = the provider sent
 *  something, at most one a second (ai-liveness.ts); 'block' = a new text block
 *  opens (native citations attach per block, so the panel needs the boundary
 *  to put each chip where the final answer will); 'citation' = a native
 *  citation for the block that is open, carried in the delta's `citation`. */
export type AiDeltaKind = 'thinking' | 'alive' | 'block' | 'citation'

export interface AiUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

/** The account's per-request input-token ceiling for the model that was just
 *  asked, when the provider said so: its rate-limit headers
 *  (`x-ratelimit-limit-tokens`, Anthropic's
 *  `anthropic-ratelimit-input-tokens-limit`) or, failing those, the «Limit N»
 *  its rejection named. This is a per-MINUTE bucket, used as a per-request
 *  ceiling because a single request that does not fit one minute's budget can
 *  never succeed — waiting does not help it. Absent means the provider did not
 *  say; the renderer remembers what it hears per provider+model and caps the
 *  document budget by it (ai-token-limits.ts). Rides on both arms because the
 *  informative case is the rejection. */
export type AiChatResult =
  | {
      ok: true
      parts: AiContentPart[]
      usage: AiUsage
      model: string
      tokenLimit?: number
      /** Set when the provider's server-side fallback answered in place of the
       *  chosen model (Anthropic, after a safety-classifier decline): the id of
       *  the model that finished the answer. The panel says so on the answer. */
      fallbackModel?: string
    }
  | (FileError & { tokenLimit?: number })

/** Where a clicked citation should land in the document: a page plus a char
 *  range within that page's extracted text (start === end means "just the
 *  page"). This is the payload the detached assistant sends to whichever
 *  window is SHOWING the document — the renderer's ResolvedCitation is this
 *  exact shape. */
export interface AiCitationTarget {
  pageNumber: number
  start: number
  end: number
}

/** Settings.updateChecks */
export type UpdateChecks = 'always' | 'weekly' | 'off'

/** Why a build can't self-update: developer run, unsigned macOS, a Microsoft
 *  Store/MSIX package (the Store owns the update cycle), or the portable
 *  Windows zip (nothing is installed, so nothing can be replaced on quit).
 *  `null` means self-update is supported. Note that 'mac' and 'portable' bar
 *  INSTALLING an update, not detecting one — those builds still check and
 *  report 'manual'. */
export type UpdateUnsupportedReason = 'dev' | 'mac' | 'store' | 'portable'

/** How a build that can't self-update gets the new version: `brew` when it was
 *  installed from the Homebrew cask, `download` for a hand-installed dmg and
 *  for the portable Windows zip. */
export type ManualUpdateChannel = 'brew' | 'download'

/** Result of a manual "check for updates".
 *  - available: newer version detected, not downloaded (offer a download)
 *  - ready: an update is already downloaded and installs on quit/restart
 *  - manual: newer version detected, but this build can't install it itself
 *    (macOS, portable Windows) — `channel` says how the user does it
 *  - none: this is the latest version
 *  - unsupported: no check was even attempted (dev run, or Microsoft Store —
 *    the Store owns the update cycle there)
 *  - error: the check itself failed (offline, rate-limited, …) */
export interface UpdateCheckOutcome {
  status: 'available' | 'ready' | 'manual' | 'none' | 'unsupported' | 'error'
  /** Version on offer (available/ready/manual) */
  version?: string
  /** Currently running app version */
  current: string
  /** Why self-update is unsupported, when status = 'unsupported' */
  reason?: UpdateUnsupportedReason
  /** How to install it by hand, when status = 'manual' */
  channel?: ManualUpdateChannel
}

export interface PdfxApi {
  openFileDialog(): Promise<FilePayload | FileError | null>
  /** `awaitSettled` waits for the file to stop changing before reading it, for
   *  the retry after a parse failure — the likeliest cause of one is that the
   *  program which asked us to open the file was still writing it. Platforms
   *  that serve URLs rather than files ignore the flag and simply read again. */
  readFile(path: string, opts?: { awaitSettled?: boolean }): Promise<FilePayload | FileError>
  getRecents(): Promise<RecentFile[]>
  // ---------- The library's grid view (issue #28, shared/recent-thumbs.ts) ----------
  /** The stored first-page pictures of the recents, keyed by path, each with
   *  the page its reading position is at. Pictures of files that have left the
   *  recents list are deleted on the way, so the store never outgrows it. */
  getRecentThumbs(): Promise<Record<string, RecentThumbView>>
  /** Keep the picture for a recents entry, replacing any earlier one. Fire and
   *  forget, like setPosition; refused for a path not in the recents. */
  setRecentThumb(path: string, thumb: RecentThumb): void
  /** A recents entry's bytes, for the grid to draw a picture the file never got
   *  while open. Read WITHOUT readFile's side effects — that call files the
   *  document as just opened, which would reshuffle the very list being drawn
   *  (and the OS's recent documents with it). null = not to be read here: not
   *  in the recents, gone, larger than RECENT_THUMB_READ_MAX_BYTES, or a
   *  platform that would have to download it again (a URL in the extension). */
  readRecentForThumb(path: string): Promise<Uint8Array | null>
  // ---------- Keeping «Nylig lest» tidy (issue #29, shared/recents.ts) ----------
  // Each returns the list as it now stands, so the library redraws from the
  // store's answer rather than a guess of its own.
  /** Take one entry out of the recents, and its grid picture with it. The OS's
   *  own recent-documents list (Jump List, Dock) has no single-entry removal,
   *  so it is left alone. */
  removeRecent(path: string): Promise<RecentFile[]>
  /** Undo of removeRecent: the entry back at its index with its own date and
   *  pin. The picture is not — the grid draws it again where it can. */
  restoreRecent(entry: RecentFile, index: number): Promise<RecentFile[]>
  /** Pin the entry into the «Festet» group, or let it go back among the rest */
  pinRecent(path: string, pinned: boolean): Promise<RecentFile[]>
  /** The library's folders (shared/library-folders.ts) */
  getLibraryFolders(): Promise<LibraryFolder[]>
  /** Make, rename or delete a folder, or put a document in or out of one;
   *  answers with both lists as they now stand */
  libraryFolderOp(op: LibraryFolderOp): Promise<{ folders: LibraryFolder[]; recents: RecentFile[] }>
  getSettings(): Promise<Settings>
  getPosition(path: string): Promise<ReadingPosition | null>
  getPendingPath(): Promise<string | null>
  /** Desktop: the tabs this window should reopen — the last session's, or only
   *  its pinned tabs with restoreSession off. Handed out once, like the
   *  pending path; null when there is nothing (and on the web/extension). */
  getPendingSession(): Promise<SessionWindow | null>
  /** Desktop: this window's tabs as they stand now, for the next launch.
   *  Fire and forget, sent on every change to the strip (debounced). */
  setSessionTabs(session: SessionWindow): void
  setPosition(path: string, pos: ReadingPosition): void
  /** Bookmarks for one file, page order. Same fire-and-forget shape as
   *  setPosition: the list is small, the write is not worth awaiting, and losing
   *  the last one to a crash costs a click. */
  getBookmarks(path: string): Promise<DocBookmark[]>
  setBookmarks(path: string, bookmarks: DocBookmark[]): void
  // ---------- AI conversations (issue #46, shared/chat-history.ts) ----------
  /** One document's conversations, newest first. Desktop keeps one file per
   *  document under userData/chats, the extension an IndexedDB record, dev:web
   *  localStorage — the same contract everywhere, nothing evicted. */
  getConversations(path: string): Promise<StoredConversation[]>
  /** Replace one document's list. `name` rides along so the cross-document
   *  history can name a document the recents no longer hold. An empty list
   *  removes the document from the store. Awaited: the panel refreshes its
   *  list from the store after a delete, so the write must have landed. */
  setConversations(path: string, name: string, list: StoredConversation[]): Promise<void>
  /** Every document's conversations without their messages or text,
   *  newest first — what the cross-document lists show and count */
  listConversations(): Promise<ConversationMeta[]>
  /** The conversations every word of the query occurs in, newest first,
   *  each with a snippet. Runs where the store is (desktop: main, over its
   *  cached summaries), so a window receives the hits and never the text of
   *  every conversation. An empty query lists them all. */
  searchConversations(query: string): Promise<ConversationHit[]>
  /** Another window or tab wrote a document's conversations (a docked panel
   *  and a detached assistant edit the same history). `path` is the document,
   *  or null where the platform cannot say which (dev:web's storage event). */
  onConversationsChanged(cb: (path: string | null) => void): () => void
  // ---------- A document's identity across a move (issue #46, shared/doc-identity.ts) ----------
  /** Record the document's fingerprint (its /ID[0], read from the bytes by
   *  the renderer) for this path, and carry over the records — conversations,
   *  bookmarks, reading position, a pinned recents entry — of any other path
   *  with the same fingerprint whose file is GONE. Awaited before the position
   *  is read, so a moved file opens where it was left. Returns the paths the
   *  records followed from ([] = none). */
  docIdentity(path: string, name: string, fingerprint: string): Promise<string[]>
  // ---------- The library's tidying (issue #46, shared/chat-library.ts) ----------
  /** Every document the app keeps anything about — conversations, reading
   *  position, bookmarks, a recents entry — whose file is known to be GONE,
   *  with what is kept for it. The same «gone» as docIdentity's: a path that
   *  cannot be checked (a URL, a picked file, no file access) is never in it. */
  goneDocuments(): Promise<GoneDocument[]>
  /** Forget everything kept about these documents: conversations, position,
   *  bookmarks, fingerprint, recents entry and its picture. For the library's
   *  «Dokumenter som ikke finnes lenger»; refuses nothing, so the caller
   *  passes only what goneDocuments named. */
  forgetDocuments(paths: string[]): Promise<void>
  // ---------- Notes for AI tools outside the app (shared/research-notes.ts, shared/mcp.ts) ----------
  /** Desktop: keep this document's notes where the MCP server reads them
   *  (userData/notes). A no-op elsewhere — neither the extension nor a
   *  browser tab has a process another program could start. */
  setDocNotes(record: DocNotes): Promise<void>
  /** Desktop: the recents whose marks have not been read into a notes record
   *  since their file last changed — each handed out once per session, and
   *  only while some tool may read. [] elsewhere. */
  notesBackfillTargets(): Promise<{ path: string; name: string }[]>
  /** Desktop: which AI tools are here and connected; null where none can be */
  mcpStatus(): Promise<McpStatus | null>
  /** Desktop: turn one tool's switch on or off — its entry in the tool's own
   *  config written or taken back, and the server's answer to it with it */
  mcpConnect(target: McpTarget, on: boolean): Promise<McpResult>
  /** Desktop: the switches and what is kept out; null where no tool can be
   *  connected */
  mcpPolicy(): Promise<McpPolicy | null>
  /** Desktop: what is kept out (the switches turn only through mcpConnect) */
  mcpSetPolicy(patch: Partial<Pick<McpPolicy, 'excludedDocs' | 'excludedFolders' | 'live'>>): Promise<McpPolicy | null>
  /** Desktop: every document with notes or conversations, as the panel lists
   *  them; [] elsewhere */
  mcpDocuments(): Promise<McpDocument[]>
  /** Desktop: a folder to keep out, from the system's folder picker */
  mcpPickFolder(): Promise<string | null>
  // ---------- Reading together with an AI tool (shared/tool-bridge.ts) ----------
  /** Desktop: answer what an AI tool asks of this window's documents — show a
   *  passage, read a document's text, say what is open. Registering is what
   *  tells main this window can; nothing ever arrives unless «Les sammen» and
   *  a tool's switch are on. A no-op elsewhere. */
  onToolRequest(cb: (req: ViewRequest) => Promise<ViewReply>): () => void
  /** Desktop: the sessions of AI tools that pointed at or read something,
   *  the one last added to first; [] elsewhere */
  toolSessions(): Promise<ToolSessionMeta[]>
  toolSession(id: string): Promise<ToolSession | null>
  removeToolSession(id: string): Promise<void>
  /** Take single entries off a session's list (the «Henvisninger» tab's ✕ on
   *  a reference, or on a document's heading); the session goes with its last */
  removeToolEntries(id: string, entryIds: string[]): Promise<void>
  onToolSessionsChanged(cb: (change: ToolSessionsChange) => void): () => void
  setSettings(patch: Partial<Settings>): void
  /** Write an annotation into the PDF file (EmbedPDF/PDFium; the >150 MB path
   *  goes through src/main/incremental-appender.ts instead) */
  annotate(req: AnnotateRequest): Promise<AnnotateResult>
  /** Change color/opacity/contents of an existing annotation */
  updateAnnotation(req: ModifyAnnotationRequest): Promise<AnnotateResult>
  deleteAnnotation(req: DeleteAnnotationRequest): Promise<AnnotateResult>
  /** Fill one AcroForm field, addressed by its widget's PDF object number.
   *  Returns that same id on success — the value is READ BACK out of the field
   *  before we report ok, because PDFium returns success for writes it did not
   *  perform (unchecking a radio button being the measured case). */
  setFormField(req: SetFormFieldRequest): Promise<AnnotateResult>
  /** Open an http(s) URL in the system browser */
  openExternal(url: string): void
  /** Open a new app window, optionally loading a document (side-by-side use) */
  newWindow(path?: string): void
  /** A tab is being dragged BY THE MOUSE: run a NATIVE file drag of its
   *  document — the same drag Explorer starts — so it can be dropped wherever
   *  a file can: a browser's upload field, an e-mail, a chat, a folder, or
   *  another PDF Scholar window (which takes it through its ordinary
   *  file-drop handler). Resolves when the drag ends, with where the file
   *  landed. ONLY for a drag with a mouse button held: the OS drag loop waits
   *  for that button's release, and with none held it never returns — main
   *  is wedged for good (measured 2026-09-17 with a synthetic dragstart).
   *  The strip gates on pointer type + buttons; everything else takes
   *  tabDropAtCursor. Desktop only; the web preview answers 'same'. */
  dragTabFile(path: string): Promise<TabDropResult>
  /** A tab's in-window HTML5 drag ended (touch, pen, or anything the native
   *  drag may not take). Main hit-tests the cursor against every window:
   *  'window' = handed to another window (merge), 'new' = torn off into a
   *  fresh window, 'same' = dropped back on the source (no-op). The source
   *  closes its tab for 'window'/'new'. */
  tabDropAtCursor(path: string): Promise<TabDropResult>
  /** Where the mouse is in this window's page, in CSS pixels, by the OS's own
   *  account — or null: outside the window, or nobody can say (a browser,
   *  Wayland). For the one place the page cannot see for itself: the empty
   *  part of the tab strip is the window's title bar to the system (a drag
   *  region), and no mouse event reaches the page from there. */
  pointerInWindow(): Promise<{ x: number; y: number } | null>
  /** This window just received a dropped PDF with a real path — its own
   *  drop handler is opening it. Main matches the path against a tab drag in
   *  flight from another window, which is how THAT window learns its tab
   *  arrived and may close. A drop with no drag in flight is ignored. */
  fileDropLanded(path: string): void
  // ---------- Save model (annotation edits go to a draft, not the file) ----------
  /** Tell main a document is open in this window (unsaved-changes guard) */
  docOpened(path: string): void
  docClosed(path: string): void
  /** Hand over the password an encrypted document was just unlocked with, so the
   *  write engine can open it too. The renderer is where the unlock happens —
   *  pdf.js refuses the bytes and the user types the password — but on desktop
   *  the annotation engine lives in main and opens the draft itself, which is
   *  encrypted the same way. Held in memory for the session only, never written
   *  to disk. A no-op on the platforms whose write engine is already in the
   *  renderer (browser, extension). */
  docUnlock(path: string, password: string): Promise<void>
  /** The digital signatures the document carries, if any. Read once per open —
   *  a signature cannot appear while the file sits there. Never reports whether
   *  a signature is VALID; see DocSignature. */
  docSignatures(path: string): Promise<DocSignature[] | FileError>
  /** True when the document has unsaved annotation changes (a draft exists) */
  docIsDirty(path: string): Promise<boolean>
  /** True when the original file changed outside the app since this session
   *  started annotating it — checked before Save so an in-place write never
   *  silently clobbers a newer external version. Always false when there is
   *  no real overwrite-in-place target for `path` (e.g. a URL-opened PDF in
   *  the browser/extension) — nothing to conflict with. */
  docWasModifiedExternally(path: string): Promise<boolean>
  /** Write the draft back over the original file. A read-only original is asked
   *  about first; `verdict` is the answer when nothing was written: 'copy' = run
   *  the save-a-copy flow instead, 'cancel' = leave everything as it is. */
  docSave(path: string): Promise<{ ok: true } | { verdict: 'copy' | 'cancel' } | FileError>
  /** Native save/discard/cancel prompt; performs the chosen action */
  docConfirmClose(path: string): Promise<CloseOutcome>
  /** Native prompt shown when re-opening a path whose tab has unsaved
   *  annotations AND the on-disk file has changed underneath it — a plain
   *  reload would silently drop the annotated draft. Question only, no
   *  action performed: 'save' means the caller should still run the
   *  save-a-copy flow (saveFileAs) before discarding/reloading. */
  docConfirmExternalUpdate(path: string): Promise<'save' | 'discard' | 'cancel'>
  /** Silently drop the document's draft. Only safe when the edits are known
   *  to live elsewhere — «save a copy» flushes them into the copy the app is
   *  about to switch to, and the original must not resurrect them. */
  docDiscard(path: string): Promise<void>
  /** Fires in every OTHER window that has `path` open when this window's
   *  annotation write lands. There is exactly one draft per path (main owns it),
   *  so the receiver re-reads that draft rather than replaying a patch: the file
   *  is the single source of truth, which is the only way two windows editing
   *  the same document cannot drift apart. Never fires in the window that made
   *  the change. */
  onAnnotationsChangedElsewhere(cb: (path: string) => void): () => void
  /** Fires in every OTHER window that has `path` open when this window ends the
   *  shared draft — a Save (the work is now on disk) or a discard (it is gone).
   *  Without it those windows would keep offering to save nothing, and after a
   *  discard would keep showing marks the document no longer has. */
  onDraftEndedElsewhere(cb: (path: string) => void): () => void
  /** Fires when `path`'s bytes changed on disk through something other than
   *  this app — a LaTeX build, a sync client, another program's save (issue
   *  #41). main watches every open document's folder, waits for the write to
   *  finish and ignores its own saves; the receiver decides whether to reload
   *  (App.tsx: a clean tab reloads in place, a tab with unsaved marks is
   *  offered to). Desktop only — a browser has no file watcher (PLATFORMS.md). */
  onFileChangedOnDisk(cb: (path: string) => void): () => void
  /** Open the system print dialog for the PDF file */
  printFile(path: string): Promise<{ ok: true } | FileError>
  /** Save exported content (text, or bytes for binary formats like .docx) via
   *  a save dialog; null = user cancelled */
  saveTextFile(
    defaultName: string,
    content: string | Uint8Array
  ): Promise<{ path: string } | FileError | null>
  /** Put a picture on the system clipboard — the crop behind «Kopier bilde».
   *  `dataBase64` is a PNG. Not navigator.clipboard.write from the renderer:
   *  the crop is rendered asynchronously, so by the time there are bytes the
   *  transient user activation Chromium wants for a clipboard write is often
   *  gone, and the write fails with NotAllowedError on exactly the documents
   *  that took longest to render. Electron writes it from main instead, which
   *  needs no activation and puts a real bitmap on the Windows clipboard
   *  (CF_DIB), so Word and PowerPoint paste it as a picture. The browser and
   *  the extension do run the async clipboard API — they have no main process
   *  — and return false when it is refused. */
  copyImage(dataBase64: string): Promise<boolean>
  /** Save a copy of the current PDF to a user-chosen location. `data` is the
   *  renderer's bytes (used by the web/extension download path); Electron
   *  prefers `path` so unsaved annotation edits (the draft) are included.
   *  null = user cancelled. */
  saveFileAs(
    defaultName: string,
    data: Uint8Array,
    path?: string
  ): Promise<{ path: string } | FileError | null>
  /** Persist final PDF bytes for the browser save flow: overwrites the original
   *  local file when it was opened via a file handle, otherwise prompts for a
   *  location. `name` is the suggested filename. null = user cancelled. */
  saveDocumentBytes(
    path: string,
    name: string,
    data: Uint8Array
  ): Promise<{ path: string } | FileError | null>
  // ---------- Files embedded in the document (src/shared/attachments.ts) ----------
  /** Save one embedded file through a save dialog. `name` is the attachment's
   *  own name, so it is untrusted: every platform cleans it before it touches a
   *  file system. Desktop marks the saved file with the Mark of the Web of
   *  `docPath`, the same as `openAttachment`. null = the user cancelled. The
   *  browser targets download it under that name (the browser marks downloads
   *  itself; the File System Access picker is kept for the PDF). */
  saveAttachment(
    name: string,
    data: Uint8Array,
    docPath: string
  ): Promise<{ path: string } | FileError | null>
  /** «Lagre alle»: every embedded file into one folder the user picks. A name
   *  already taken in that folder gets « (2)» rather than overwriting anything.
   *  null = cancelled. Desktop and the extension pick a real folder; the plain
   *  browser preview downloads them one by one (`folder` is then ''). */
  saveAttachments(
    files: { name: string; data: Uint8Array }[],
    docPath: string
  ): Promise<{ folder: string; count: number } | FileError | null>
  /** Open an embedded file. Desktop: a PDF opens as a new tab in the asking
   *  window; a type on the allow list opens in the system's program, from a
   *  temp copy carrying the Mark of the Web of `docPath` (the document it came
   *  in); anything else is refused with `attach-blocked` — main checks the
   *  type itself rather than trusting that the UI never offered it. A browser
   *  page cannot start a program, so the browser targets download the file and
   *  the browser's own download UI opens it (docs/PLATFORMS.md). */
  openAttachment(name: string, data: Uint8Array, docPath: string): Promise<{ ok: true } | FileError>
  /** Reveal the file in Windows File Explorer */
  showInFolder(path: string): void
  /** Zotero metadata for a file in Zotero's storage layout (see ZoteroInfo).
   *  null = not such a path, or this platform cannot tell — show no Zotero UI
   *  at all. A FileError with a zotero-* code = the file IS Zotero's, but the
   *  local API said no (Zotero not running / API toggle off / unknown item). */
  zoteroInfo(path: string, style?: CitationStyleId): Promise<ZoteroInfo | FileError | null>
  /** Reveal the item in the Zotero client (zotero://select). The zotero:// URL
   *  is built platform-side from a validated 8-char key derived from the path —
   *  the renderer never supplies a URL (the shell:open-external rule in
   *  src/main/index.ts). Works with the local API off; prefers the parent item
   *  when a completed zoteroInfo call has resolved it. */
  zoteroSelect(path: string): Promise<{ ok: true } | FileError>
  /** The formatted reference for a DOI the renderer found in the document
   *  (see DoiInfo) — resolved through https://doi.org by content negotiation.
   *  The reserve for a file no Zotero record covers; the renderer calls it on
   *  a click, never on open, and shows the destination on the row. Every
   *  platform runs the same shared client (doi.org is CORS-open). A FileError
   *  with a doi-* code = nothing answered, or the DOI is unknown there. */
  doiCite(doi: string, style?: CitationStyleId): Promise<DoiInfo | FileError>
  /** The abstract behind a citation: the reference-list entry's TEXT goes in
   *  (the renderer read it from the page), the platform identifies the work
   *  and asks the four keyless sources in src/shared/abstract.ts. Only ever on
   *  a click in the link preview. The renderer never hands over a URL — every
   *  request is built here from fixed hosts. */
  citationAbstract(entry: string): Promise<CitationAbstract | FileError>
  setFullscreen(on: boolean): void
  /** Notifies when the window enters/leaves OS fullscreen */
  onFullScreen(cb: (fullscreen: boolean) => void): () => void
  /** Sync the native window-controls overlay with the current theme */
  setTitleBarColors(color: string, symbolColor: string): void
  /** Resolve the real filesystem path of a File dropped onto the window (Electron only) */
  getPathForFile(file: File): string | null
  onOpenPath(cb: (path: string) => void): () => void
  /** App version for the About/settings surface (package.json / manifest) */
  getVersion(): Promise<string>
  /** The version this reader updated from, once per update; null when there is
   *  nothing to tell: no update, a new install, or asked already (shared/news.ts) */
  newsClaim(): Promise<string | null>
  /** The system's preferred languages, most preferred first (BCP 47 tags):
   *  the OS's own list on desktop, navigator.languages in a browser. Only the
   *  AI's default answer language reads it (shared/answer-language.ts). */
  systemLanguages(): Promise<string[]>
  // ---------- Auto-update (Electron only; no-ops elsewhere) ----------
  // Policy: checks are quiet and automatic, but DOWNLOADING an update is
  // always the user's decision — nothing is fetched or installed silently.
  /** Fires when a newer version has been detected (nothing downloaded yet) */
  onUpdateAvailable(cb: (version: string) => void): () => void
  /** Download progress for a user-initiated update download (0–100) */
  onUpdateProgress(cb: (percent: number) => void): () => void
  /** Fires when an update has been downloaded and will install on quit */
  onUpdateReady(cb: (version: string) => void): () => void
  /** Fires when a newer version exists that this build can't install itself
   *  (macOS) — the UI shows how to update by hand instead of a download button */
  onUpdateManual(cb: (version: string, channel: ManualUpdateChannel) => void): () => void
  /** Whether this build can self-update, resolved locally (no network). Lets
   *  the UI hide the "check for updates" control on builds where it's moot —
   *  notably Store/MSIX. `null` = self-update supported. */
  updateSupport(): Promise<UpdateUnsupportedReason | null>
  /** Manual "check for updates"; resolves with the outcome */
  updateCheck(): Promise<UpdateCheckOutcome>
  /** The reader closed the notice about this version: no automatic notice names
   *  it again. A newer version, or a manual check, still does. */
  updateSkip(version: string): void
  /** Start downloading the detected update (user consent) */
  updateDownload(): void
  /** Quit and install the downloaded update now (no-op when none is ready) */
  updateRestart(): void
  // ---------- The .pdf file icon in Explorer (Windows installs) ----------
  /** False everywhere but a packaged, installed Windows build — the only place
   *  the ProgId the app would rewrite is the one Explorer reads */
  fileIconSupported(): Promise<boolean>
  /** Apply a choice; 'custom' opens the .ico picker in main. The result
   *  carries the settings fields to adopt, or a named failure. */
  setFileIcon(choice: FileIconChoice): Promise<FileIconResult>
  // ---------- AI ----------
  aiGetConfig(): Promise<AiConfigView>
  /** Patch config; `keys` entries are plaintext and encrypted at rest in main */
  aiSetConfig(patch: Partial<AiConfig> & { keys?: Partial<Record<AiProviderId, string>> }): Promise<AiConfigView>
  /** Refresh the live model catalog from every provider with a usable key.
   *  TTL-gated (a fresh cache returns immediately) unless force; resolves with
   *  the updated view either way, so callers can just re-render from it.
   *  Fetch failures keep the previous snapshot — this never makes things worse. */
  aiRefreshModels(force?: boolean): Promise<AiConfigView>
  /** Sign in with a ChatGPT plan (opens the browser, waits for the callback).
   *  On the desktop the browser sign-in; in the extension, permission to
   *  start the desktop app's native host and a look at its sign-in; in the
   *  web preview `ai-chatgpt-login-unsupported`. `account` (desktop): an id
   *  from `chatgpt.known`, or 'new' for another account; left out, the last
   *  one used. */
  aiChatgptLogin(account?: string): Promise<ChatgptLoginResult>
  /** End the ChatGPT session and forget its tokens */
  aiChatgptLogout(): Promise<ChatgptLogoutResult>
  /** Streams deltas via onAiDelta; resolves with the final result */
  aiChat(request: AiChatRequest): Promise<AiChatResult>
  aiAbort(requestId: number): void
  /** `kind` absent = answer text to append; 'thinking' = the model's reasoning
   *  stream, forwarded as a liveness signal only (never rendered as answer);
   *  'block'/'citation' = native citations as they arrive (see AiDeltaKind) */
  onAiDelta(
    cb: (requestId: number, text: string, kind?: AiDeltaKind, citation?: AiCitation) => void
  ): () => void
  // ---------- Detached assistant (chat in its own window/tab) ----------
  /** Open (or focus) the assistant surface for a document: a second
   *  BrowserWindow on desktop, a separate viewer.html tab in the extension,
   *  a second browser tab in dev:web (docs/PLATFORMS.md). */
  openAssistant(path: string): void
  /** A citation was clicked in a detached assistant: ask whichever window is
   *  showing `path` to scroll there and raise itself. Resolves false when no
   *  surface has the document open — the assistant then offers to open it. */
  assistantJumpToCitation(path: string, target: AiCitationTarget): Promise<boolean>
  /** Viewer side of the same channel: fires when a detached assistant asks
   *  this window to show a citation in `path`. The callback returns true when
   *  THIS window showed it — that answer drives the BroadcastChannel ack (and
   *  tab self-activation) outside Electron; on desktop main already routed to
   *  the right window and the return value is ignored. */
  onAssistantJumpRequest(cb: (path: string, target: AiCitationTarget) => boolean): () => void
}

declare global {
  interface Window {
    api?: PdfxApi
  }
}
