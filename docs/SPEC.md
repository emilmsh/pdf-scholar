# PDFX — Product Spec (Windows)

The app's own information architecture and toolset: a desktop-first shell (tab bar, split view, task-grouped toolbar) paired with a touch-friendly, expandable toolset concept for reading ergonomics, built natively for Windows.

## 1. Shell & Window
- **Tab bar** at top for multiple open documents. Tab context menu: Rename (renames file), Reveal (show in Explorer), Close Other Tabs. Drag to reorder. *(Shipped 2026-10-10, issue #29, desktop: pinned tabs — first in the strip, no close cross, left standing by the bulk closes — and each window's tabs reopened at the next launch, lazily: a restored document is read when its tab is first shown. Rename remains unbuilt.)*
- **Split view**: two documents, or two views of the same document, side by side; horizontal or vertical arrangement. *(Shipped: side by side — same document since v0.2x, two documents 2026-09-02 («Åpne i delt visning» on a tab, or drop a PDF on the column), with a «bytt plass» swap. A stacked/vertical arrangement remains unbuilt.)*
- **Left sidebar** (toggle via panel icon) with exactly four tabs: **Thumbnails, Outline, Bookmarks, Annotations**.
- **Top toolbar** grouped into task sections: Annotate | Edit | Fill & Sign | Export, with sidebar/layout controls on the left and search on the right. **Toolset** concept: named groups that expand inline; customization with ON TOOLBAR / MORE TOOLS drag sections and user-created toolsets.
- **Distraction-free**: click the page center to hide/show all chrome. A page-number pill ("N of M") stays bottom-right (toggleable) and opens go-to-page when clicked. F11 full-screen removes everything.
- Full **dark mode** app chrome, independent of page theme.

## 2. Reading & View Settings ("aA" popover)
- **Themes: Day (default), Sepia, Night, Night+ (higher contrast), Auto** (follows OS). Implemented as color transforms on the rendered page + matching chrome. **PDFX addition: adjustable contrast slider per theme** (owner requirement). *(Shipped 2026-09-02, reworked the same day on owner feedback: Sepia folded into «Farge» — one light-tone mode with curated paper tones (sepia cream, gray, green, blue, sand) — and Night got its own dark tones (warm, gray, blue, green) via a screen blend. The tinted modes take a strength slider named for its axis («Fargestyrke» / «Lysstyrke»; 100 % = the shipped look, Day has nothing to dial and Night+ is already maximum), the chrome follows the chosen tone, a night-mode toggle keeps images in their original colours, and 'd' cycles the modes from the keyboard. The stored 'sepia' theme id remains valid — legacy settings and the auto-mode light choice still resolve to it.)* *(Reworked 2026-12-16 after Emil's look at Readest: light/dark/Auto is one choice and the theme another, from ONE list with a light and a dark version of each — Standard, Sepia, Gray, Green, Blue, Gruvbox, Nord, Solarized, own colours, and Black (the old Night+) in the dark only. Light and dark remember a theme each, and one nothing was picked in follows the other; locking them together was weighed and dropped. «Hvitt» became the switch «Hvit side», Sand left the list (kept as an own colour by whoever used it), and 'd' switches between light and dark.)*
- **Brightness slider** (in-app overlay).
- **Scroll**: vertical + continuous (desktop default) or horizontal + single-page (page-flip). Two-page spread with "first page alone" toggle — suspended while the view is split (each column is half the width), back when the document is shown alone. *(Single-page shipped 2026-10-10 as «Bla side for side», issue #29 — vertical rather than horizontal: one page or spread per viewport-tall slot, the wheel, a swipe and the keys turning it, a zoomed-in page scrolled to its foot first; one preference for every document, in both split columns. The horizontal flip remains unbuilt.)*
- **Zoom**: ctrl+wheel / trackpad pinch; fit-width and fit-page snap modes. The zoom anchors on the pointer once the page is wider than the window; a page that fits stays centred — a document has a column, a canvas does not (issue #44, Emil 2026-10-20: Photoshop parity rejected on purpose).
- **Hand tool** *(issue #44, 2026-10-20)*: a toolbar toggle beside back/forward — on, a mouse drag moves the page and text, links and marks go quiet; Esc puts it down, and arming a marking tool does too. Unbound in the key map, since «h» hides annotations. It sits in the tool cluster beside the pen (no divider between them), with a chevron holding its one switch, «Space holder hånden»: Space held is the hand for as long as it is held, and the tool you had is back on release — off as shipped, since Space scrolls otherwise. A finger and a trackpad pan without it.
- **Crop-margins mode** (hide headers/footers/margins).
- **Keep awake** toggle (powerSaveBlocker).
- Skip: iPhone-only reflow Reading Mode.

## 3. Navigation
- **Outline tab**: hierarchical clickable TOC; right-click → Add Outline Item (from selected text), Rename, Delete, Change Destination; drag to nest.
- **Thumbnails tab**: page grid, click to jump.
- **Bookmarks tab**: user page markers; rename, delete, drag-reorder, search. *Shipped 2026-07-29 without drag-reorder or search:* the list is kept in page order, which is the order a reader wants and removes the need to arrange it, and a handful of named pages does not need a search field. Two windows on the same file both write the whole list, so the last one wins — the same last-write-wins the reading position has.
- **Go to page**: click the page pill and type a number (Ctrl+G).
- **Page scrubber**: slim slider on the right edge (vertical scroll) or bottom edge (horizontal).
- **Link previews** *(issue #31, 2026-10-10)*: resting the pointer on an in-document link opens a window onto its destination — the reference entry, the figure, the equation — without moving the page. Click in it to go there (Ctrl+click: the other column); the wheel scrolls the window. Long-press on touch; a pen's hover works like the mouse's. On/off and three fixed delays in the gear menu. What a destination IS comes from its name (hyperref's `cite.`/`figure.`/`equation.`…, publishers' `bib12`/`bm_CR12`/PLOS `…ref012`…): a figure anchored on its caption makes the window look up at the figure. **A citation is a CARD, as in Zotero's reader** *(third round, 2026-10-16)*: one row per reference, the entry's text read off the reference list as one selectable paragraph (hyphenation undone, the PDF's own URI links on its words live), each row with «Sammendrag» and «Gå til s. N» (Ctrl: the other column); an entry the page gives no text for falls back to the rendered window. A bracket is read from the LINE around the link (`citationGroup`), since a PDF links «[5» and «9]» rather than «5–9»: «[3, 5–9]» from any of its numbers is all six, provided every link on its numbers is a citation whose numbered name (if any) matches; a member whose links disagree costs only the other members, and no bracket at all falls back to the link's own characters. The members are counted along the family's destinations in list order across pages (`orderFamily`/`groupDests`), numbered names by number. Square brackets only — «(5)–(9)» and «pages 5–9» are not citations. **On a citation row, «Sammendrag»** fetches the cited paper's abstract — a click, never automatic, and in the CARD so the link itself still goes to the reference list. The entry's text is cut from the page (to the next entry's destination, else by label/indent/gap), identified by its printed DOI/arXiv id or Crossref's matcher (believed only when title and year agree), and the abstract comes from Europe PMC, Crossref or OpenAlex by DOI, the arXiv API as fallback — all keyless (`src/shared/abstract.ts`; research in `docs/agent-notes/sitat-sammendrag.md`). A work found without an abstract says so calmly; a matched (not printed) identity is flagged so a wrong match can be seen. Once asked, the window stays open when the pointer leaves, and is placed once, whole, on the side of the link that holds the abstract; its footer drags it. **In the reference list itself**, «Sammendrag» in the selection menu does the same for a selected entry — offered only when the selection reads like a reference (`looksLikeReference`), shown in a draggable bubble beside the selection.
- **Citations the PDF does not link** *(issue #215, 2026-12-17)*: in a paper with a reference list and no links of its own, the citations in the text behave as if it had them — the same card, click, Ctrl+click and «Gå til». Both styles, «Smith (2010)» and «[3, 5–9]». A citation is linked only when it names exactly ONE entry of the document's own list; a tie, a missing letter («1995» where the list has 1995a and b) or a second author the entry lacks gets nothing, since the reader is not told that a link was inferred. The file's own links always win where they stand. Read on this machine, one pass per document and only once a page shows something like a citation; nothing is written into the file. Not on scanned pages, for superscript numbers or footnote citations, above 400 pages, or in presentation mode. Rules and measurements: `docs/agent-notes/siteringer-uten-lenker.md`.
- **Navigation history back**: after ANY jump (internal hyperlink, outline, bookmark, search result, go-to-page) show a **"Back to p. N"** pill bottom-left returning to the previous reading position; maintain a full back stack.

## 4. Annotation Tools
- **Text markup**: Highlight, Underline, Strikeout (+ Squiggly). Two flows: (a) select text → context-menu action; (b) arm the tool from the toolbar, then drag across text — tool stays armed. A finished mark is **adjustable**: select it and drag either end to cover more or less text (snapping to whole words), rather than deleting it and marking again.
- **Pen**: presets — fixed-width and pressure-sensitive (stylus pressure → line width, **baked into the saved file** as a variable-width appearance stream; the InkList centerline stays standard). Adjustable color, thickness, opacity. Pen is opaque; **Marker** is a translucent freehand highlighter (always uniform width). **Eraser** removes ink — and the pen's physical eraser end erases whatever tool is armed.
- **Pen/finger routing**: with a tool armed, the pen draws while a finger scrolls and pinches (a touch near a hovering pen is treated as a resting palm). «Tegn med finger» in the tool menus turns finger drawing back on — the default until a pen has been seen on the machine.
- **Shapes**: rectangle, ellipse, line, arrow; border color/thickness, fill color, opacity. Move by drag, resize via corner handles.
- **Text comment** (typed on page) and **Pop-up Note** (sticky note; click to place, type in popup; color picker inside; can be attached to selected text via context menu → Note).
- **Stamps**: built-in collection; custom text stamps with auto-updating date/time; custom image stamps with white-to-transparent + tolerance slider.
- **Signature** (under Fill & Sign): draw/type/image, visual only.
- **Colors**: every tool has a persistent **5-slot palette**; a color-wheel button opens a full picker; right-click slot → Restore Default Colors. Palettes persist per tool across files.
- **Editing existing annotations** (including ones authored by other apps): click → popover with Properties (color/thickness/opacity) / Delete; drag to move, corner handles to resize. Rectangular lasso multi-selects ink for batch restyle/delete.
- **Undo/redo**: toolbar button with press-and-hold multi-step history; Ctrl+Z/Ctrl+Y.

## 5. Text-Selection Context Menu
- PDF actions: **Copy, Highlight, Underline, Strikeout, Note**.
- System-style actions (owner requirement): **Search Web** (default browser), **Define/Dictionary**, **Translate selection** (per-selection, not just whole-document translation), optionally Speak (Windows TTS).
- Right-click empty page area → place Note.

## 6. Annotations Panel + Export (sidebar 4th tab)
- Lists ALL annotations sorted/grouped by page: markup types show the **actual marked-up text excerpt**; notes show contents; ink shows a pen icon.
- Click to jump. Search field over markup text + note contents (NOT ink/signatures). Color-wheel filter.
- Delete per item; Clear all with confirmation.
- **Export Annotation Summary**: formats HTML, plain Text, Markdown; includes markup text, note contents, stamps, shapes; excludes ink and signatures; grouped by page.
- **Annotated Pages** export: new PDF containing only pages that carry annotations.

## 7. Search
- Find bar (Ctrl+F): Match Case, Whole Words; highlight-all; results as a text list; search history with Clear. Goes to the match nearest the middle of the window, up or down; next/previous never skip a scanned page not read yet.
- Later: cross-file content search in the file browser.

## 8. Files, Recents, Windows Integration
- **No internal library** — native filesystem. Home screen with Recents (last 20, newest first, Clear) and Favorites (custom order, color tags). *(Shipped 2026-10-10, issue #29: favourites as pinned recents in a «Festet» group — pinning order, outside the 20-cap — single entries removed with «Angre», and three grid sizes. Colour tags and Clear-all remain unbuilt.)*
- **Explorer integration**: registered .pdf handler ("Open with"; first-run hint for setting default); single-instance routing; taskbar Jump List with Recent category.
- **Remember per file**: last read position, zoom, view settings.
- **Cloud (deferred, Phase 8)**: several established desktop PDF readers ship without 2-way sync — precedent that native filesystem + sync-client folders (OneDrive/Dropbox) is acceptable.

## 9. Interop Requirement (non-negotiable)
Every annotation is written into the PDF as a standard annotation object with a proper appearance stream. Two write paths, chosen by file size: **below 150 MB the file is rewritten in full** from a cached document behind a debounced flush (`src/main/doc-cache.ts`), and **at or above 150 MB an incremental appender** (`src/main/incremental-appender.ts`) appends the new objects and an xref section to the original bytes. Acceptance test per annotation type: create in PDFX → open in Acrobat Reader, SumatraPDF → renders identically and remains editable.

## 10. Keyboard Map (shipped 2026-08-05)
Every command the keyboard can reach is declared in one registry
(`src/renderer/src/keymap.ts`) rather than as branches in two keydown handlers,
and the gear menu opens it as a **map**: grouped by task (Fil, Faner,
Navigasjon, Visning, Zoom, Paneler, Søk, Redigering, Verktøy), one row per
command, its keys as chips.

- **Rebindable.** Click a key to replace it, «+» to give a command a second one
  (several commands ship with two — redo is Ctrl+Y *and* Ctrl+Shift+Z, rotate
  right is Shift+R *and* `]`). A chord belongs to one command at a time: taking
  a key says which command lost it and offers one-click undo.
- **Reset per row and for everything**, the per-row one shown only where the
  command is off its shipped default.
- **The fourteen annotation tools are in the map but unbound as shipped** —
  which tool deserves a letter is the reader's call, not ours.
- **Fixed keys are listed too** (Esc, scrolling, the presentation arrows) so the
  map is complete rather than merely editable.
- Overrides live in `Settings.keymap` (command id → chords, absent = default),
  so they follow the reader across desktop, extension and web, and the gear
  menu's Reset clears them with everything else.
- Tooltips read their key names out of the same registry, so none of them can
  advertise a key that was rebound.

## 11. Explicitly Out of Scope (post-parity stretch)
Whole-document translation, measurement tools, scanning, writing an OCR text layer into a file, reflow mode, form creation, sound notes, stickers.

Items have left this list since it was written. **AI chat** became its own phase and shipped — see Phase 9 in `docs/ROADMAP.md`. **Text-to-speech reading** was built as well, but is hidden on every platform behind the `READ_ALOUD` flag (`src/renderer/src/flags.ts`) until a local neural voice replaces the robotic SAPI ones. **Page editing UI** left on Emil's decision 2026-08-08 (Phase 11, the stable-release push): delete, reorder, extract and merge pages are the one thing PDF Expert users look for and do not find. Note the split that survives — **filling in** a form is in scope from Phase 11; **creating** form fields is not, and stays on this list. **Text on scanned pages** left on Emil's decision 2026-10-23: a page with no text of its own is read by OCR on the reader's machine, so it can be searched, selected, highlighted and read by the assistant — Chrome's way, in memory only. *Writing* that text into the file (Acrobat's «make searchable») stays on this list: the save path is the most tested part of the app, and a hidden text layer is a change to the reader's document they did not ask for.
