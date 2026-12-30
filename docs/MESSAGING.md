# Messaging — one source for what we say about PDF Scholar

Every user-facing description of the product derives from this file: the README,
the landing page, both store listings, the app's own metadata. They are written
at different lengths for different audiences, but they must not disagree about
what the app *is*, what it does, or what it costs.

**Edit this file first, then the surfaces it lists.** A change made straight in a
store listing is a change three other places do not know about.

---

## Surfaces

| Surface | File | Notes |
| --- | --- | --- |
| README | `README.md` | The landing page's longer twin (Emil, 2026-11-23: consolidate the two). Same lede, same four facts, the nine tiles as a table, the sections in the landing page's order and under its headings — with the install steps, the keyboard shortcuts and the detail the page leaves out. Then development notes |
| Landing page | `docs/index.html` | Published by GitHub Pages from `master`. Version and download link come from the Releases API at load time — **never write a version number into it** |
| User guide | `src/guide/en.md` + `src/guide/nb.md` | How to do things, where the other surfaces say what the app can do. One text, three places: the app (gear menu → «User guide»), `docs/GUIDE.md` on GitHub and `docs/guide/` on the website. The last two are written by `npm run guide` — never edit them by hand |
| What's new | `src/news/en.md` + `src/news/nb.md` | What each version brought, in the reader's words. One text, three places: the app (gear menu → «What's new in PDF Scholar»), `docs/WHATS-NEW.md` and the release notes on GitHub. The page is written by `npm run news` |
| Microsoft Store | `docs/STORE-LISTING-DESKTOP.md` | **Machine-parsed** by `scripts/lib/store-listing.ps1` and pushed by `store-publish.ps1`. Keep the heading shape and the `**EN:**` / `**NO:**` fenced blocks intact; `npm run test:listing` checks the parse offline |
| Edge Add-ons / Chrome Web Store | `docs/STORE-LISTING.md` | Paste-ready. Neither store's API can set listing copy, so it is typed into the dashboards by hand |
| App metadata | `package.json` (`description`), `src/extension/manifest.json` (`description`), `config/electron-builder.yml` (`productName`) | Short forms of the one-liner below |
| Privacy policy | `docs/PRIVACY.md` | The authority on data handling. The privacy claims below summarise it and must not exceed it |
| GitHub repo description + topics | GitHub UI (manual) | The one-liner |
| Citation metadata | `CITATION.cff` | Name, author, licence, URL |

Not a copy surface, but adjacent and easy to leave stale: `docs/PLATFORMS.md`
(what each platform actually supports) and `docs/STORE.md` (publishing state).
When a claim here depends on a platform detail, PLATFORMS is the authority.

---

## Facts

| | |
| --- | --- |
| Product name | **PDF Scholar** — always, in every language. Not "PDFX" (the repo's internal name), not "PDF Expert clone" |
| One-line what | A PDF reader and annotator for Windows, macOS and Linux, for documents you work through rather than skim. A store listing names only its own platform |
| Price | Free. No account, no sign-in, no trial, no ads, no tracking |
| Licence | MIT. Every bundled runtime component is permissively licensed |
| Repo | <https://github.com/emilmsh/pdf-scholar> |
| Landing page | <https://emilmsh.github.io/pdf-scholar/> |
| Privacy policy URL | `https://github.com/emilmsh/pdf-scholar/blob/master/docs/PRIVACY.md` |
| Windows | Tier 1. One installer carries x64 and native arm64; per-user install, no admin rights. Also on the **Microsoft Store**, `9N75CPC0G9M2` (live). A **portable zip** per arch ships with every GitHub release (issue #17, 2026-09-08) as a secondary offer: named in the release table, in small print in the README and on the landing page, never on the stores. Say what it costs — no «Åpne med» registration, updates are noticed but not installed, AI keys stay bound to the Windows account — and where its state lives (a `data` folder beside the exe) |
| macOS | **Presented alongside Windows, no beta label** (Emil, 2026-08-11 — it has run on real Apple hardware since v0.34.0). Built in CI, feature-identical by construction. Tested on a tester's machine, not the owner's — say "tested", never "verified by the owner". The build is unsigned (Gatekeeper workaround in the README) and cannot *install* an update itself; it does **notice** one and tell you how to get it, which is not the same claim — never write that macOS auto-updates. The recommended install is the Homebrew tap — `brew install --cask emilmsh/tap/pdf-scholar` — which makes `brew upgrade` the update channel, and the in-app notice hands you that exact command. The Gatekeeper `xattr` step still applies after every install/upgrade (Homebrew ≥ 5 removed `--no-quarantine`) — never claim brew skips it |
| Linux | **Presented alongside Windows and macOS, no beta label** (Emil, 2026-11-23: nothing is called beta any more, every platform is presented alike). Built in CI, feature-identical by construction. The label went; the fact behind it did not: the author develops on Windows and has no Linux machine, so the build has not run on his hardware and no surface may call it tested or verified. Where the Linux download is described at length — the README's Linux section, the landing page's Linux card — say that once, plainly, and ask for reports through the issue tracker (Emil, 2026-09-04: say why, and ask for help). It carries no weight on the store surfaces (neither store sells the Linux build) |
| Browser extension | **Presented alongside the desktop app, no beta label** (Emil, 2026-10-24 — it is his own daily route into PDFs, with Edge as the default handler, and has been in both stores since August). **Live in BOTH stores** (confirmed 2026-08-12). Edge Add-ons: `https://microsoftedge.microsoft.com/addons/detail/pdf-scholar/jdmemepojgjhflpeckiiciibnhmbdjcc`. Chrome Web Store: `https://chromewebstore.google.com/detail/pdf-scholar/jhhlaaiegmdmjeeiopmdmoiidnbbhbmd`. One click, self-updating — this is the install to lead with, and the Load-unpacked route is now only for running a build newer than the stores carry. **Both listings lag the current release** while their updates sit in review, so never name a version on a store surface |
| Engine | pdf.js renders, PDFium (EmbedPDF) writes the annotations. Say this only where it earns its place — the README and the landing footer |
| AI | Optional, bring your own key: Anthropic, OpenAI, Azure OpenAI, OpenRouter, Google Gemini, Grok (xAI), Mistral, Groq (one key field each) — or any OpenAI-compatible endpoint, including local models via Ollama/LM Studio (no key needed for local). Continue with ChatGPT instead of a key, so the assistant runs on the reader's own ChatGPT plan with no API bill — the sign-in happens in the desktop app (v0.53.0), and the extension borrows it from an installed, signed-in desktop app (PLATFORMS §25; say «with the desktop app installed», never that the extension signs in). Since 2026-12-23 it is OpenAI's own «Sign in with ChatGPT» for open-source apps, a **preview** OpenAI can change: never say or hint that OpenAI endorses, sponsors or partners with the app, use no OpenAI or ChatGPT logo, and promise no particular plan or model (which plans, models and limits is OpenAI's to decide; a work account may need its administrator). In a store DESCRIPTION, the extension's included, still not named: a standing claim is no place for a preview. No server of ours in between |
| Zotero | Works as Zotero's external PDF reader (Zotero 7+, its "Open PDFs using" setting). A document living in a Zotero library gets a Zotero section in the save menu — show the item in Zotero, copy an in-text citation, a full reference (APA), or the BibTeX entry, fetched from Zotero's **local** API on the same machine. BibTeX comes from the translator that ships with Zotero — Better BibTeX is not needed, and its citation keys are Zotero's own generated ones, not BBT's pinned ones. Two fields are stripped before the entry reaches the clipboard: `file` (the attachment's absolute path on that machine — local disk layout nobody meant to publish) and `abstract` (several hundred words that belong in the library, not in a .bib) (2026-09-03) (no account, no network; the user enables the API once in Zotero's Advanced settings). Annotations saved into the file are standard PDF annots, which Zotero's own «Import Annotations…» adopts — highlights and underlines; text boxes and ink are not importable on Zotero's side, and that boundary is Zotero's to claim, not ours to hide. Importing MOVES them (Zotero strips the file and keeps them in its database — verified 2026-09-02); the guide says so plainly and advises skipping the import in a PDF-Scholar-first workflow. Covers stored AND linked attachments: a stored file is recognised by its path alone; a linked file (ZotFile-style libraries, a base folder on a synced drive — Emil's own setup) by asking the local API for the library's attachment list and matching the filename, so it shows its Zotero section only while Zotero runs with the API on (2026-09-03; v0.44.0 showed linked libraries nothing). **DOI reserve** (2026-09-07, after a reader pointed at RefRunner as a DOI-based formatter): a document with no resolved Zotero record whose first pages or metadata carry a DOI gets a «Reference» section instead — the DOI shown, one click fetches the APA reference and BibTeX from doi.org (Crossref/DataCite content negotiation, the same data a citation manager would import; the in-text form is APA's rule applied from the CSL fields). Explicitly a click and never automatic: it is the app's one network call outside the AI providers and the update check, and the row names doi.org. Zotero wins whenever it has the item — the library's corrected metadata beats a publisher's deposit — so the two sections never show a citation for the same document at once. **Style picker** (2026-09-07): one setting for both sources, in the section that holds the citation — eight curated CSL styles Zotero 7 ships and the CSL repository carries by the same id (APA 7, Chicago author-date and notes, Harvard Cite Them Right, IEEE, MLA 9, Nature, Vancouver). The in-text form for a DOI-cited document is derived per style family; numeric and note styles leave that row disabled rather than invent a number |
| Extension takeover | The extension opens PDFs from the web in its own tab instead of the browser's built-in reader — and that half can be switched off in the gear menu («Åpne PDF-er fra nettet her»), so a browser set to download PDFs keeps doing so; local files still open here. Added 2026-09-07 after issue #16: PDF Scholar is a reader and does not manage local folders or files — the browser and the OS already remember the last save folder, and auto-saving what the viewer shows was declined as a concept |
| Author | Emil Mathias Strøm Halseth, who reads PDFs for a living — full name wherever he is credited. Where the author is named in long form (README footer, landing footer), the approved signature is verbatim: "Built by Emil Mathias Strøm Halseth, who reads PDFs for a living, with assistance from Claude Code." (Emil's wording, 2026-08-04 — no stronger Claude credit than "assistance".) The store copyright line stays author-only |
| Logo | Elisabeth Walle — credit her wherever the logo appears, and link her name to <https://www.linkedin.com/in/elisabeth-walle-239028140/> on every surface that supports links |

---

## The one-liner

**EN:** A PDF reader for research.

**NO:** En PDF-leser for forskning.

The audience leads (Emil's call, 2026-08-09, replacing the interface-led
"nearly all page" line of 2026-08-08): the app is named for the work it
serves, and the window description moved into the lede. Keep both claims,
each said once — whichever heads a surface, the other follows in the body.

The platform left the one-liner when macOS graduated (2026-08-11): the
download buttons name the platforms, the headline names the work. The
Microsoft Store variant below keeps "for Windows" — it is the Windows store.

Store-length variant, where the one-liner alone is too thin. Verbatim what the
Microsoft Store listing carries — **250 characters is the cap**, and
`npm run test:listing` enforces it:

**EN:** A PDF reader for Windows, built for research — one slim toolbar,
everything else out of the way until you call it, and an optional AI assistant
that cites the passage it used. Free and open source.

**NO:** En PDF-leser for Windows, laget for forskning — én slank verktøylinje,
alt annet unna til du henter det fram, og en valgfri AI-assistent som viser
hvor svaret kom fra. Gratis og åpen kildekode.

## The lede

**EN:** The window is nearly all page: one slim toolbar carries the tools you
use frequently, and everything else — contents, notes, the assistant — stays
out of the way until you call it. Free, MIT-licensed, and offline unless you
ask a question.

**NO:** Vinduet er nesten bare side: én slank verktøylinje bærer verktøyene du
bruker ofte, og alt annet — innhold, notater, assistenten — holder seg unna til
du henter det fram. Gratis, MIT-lisensiert, og offline med mindre du stiller
et spørsmål.

*(The one-liner and the lede swapped roles on 2026-08-09: the one-liner names
the audience, so the lede describes the window. Opening both with the same
claim reads as a stutter, in either order.)*

**Landing page and README variant** (Emil, 2026-11-23 — the page was revised
to say more, sooner, in fewer words, and the README consolidated with it the
same day). Both lead with what the app does, and the window claim moves into
the Reading tile and section, still said once. The store listings keep the
lede above:

**EN:** Read, annotate and search papers, with split view, link previews and
an optional AI assistant that cites its sources.

Price, licence, offline and platforms follow in a strip of four facts directly
under the hero, so the lede does not repeat them.

---

## The pillars

Seven, in this order — the fourth and sixth deliberately small. Every surface
tells the same story at its own length: the landing page gives each a tile and
a short section, the store listings a block of bullets, the README the full
account.

**The landing page's shape** (Emil, 2026-11-23: more information higher up,
shorter texts, grouped in tiles):

1. Hero — one-liner, the landing lede, the downloads, the opening frame beside
   them. The downloads show every way in, in two groups: the desktop app
   (Windows, macOS, Linux) and the browser extension (Edge, Chrome), all five
   drawn alike. The visitor's own platform is the primary button. Windows downloads
   the installer; a platform with a technical choice to make — the dmg per
   chip, deb or AppImage — leads to its card at the foot of the page, where the
   choices are *(Emil, 2026-11-23)*. The Microsoft Store is a line under the
   buttons.
2. A strip of four facts: free, local, the desktop platforms, the extension.
3. Nine tiles, one per section below and linking to it: a topic label and one
   or two sentences. The tiles are the overview; a reader who stops here has
   the whole product.
4. One section per tile: the pillar's heading, one or two sentences, **at most
   three points**, and its frame beside the text. Keyboard keeps its small
   section without a tile.
5. Privacy as four cards, then the downloads as one card per platform.

The header follows the scroll and carries a download button once the hero's
own buttons have left the screen, so a download is one click from anywhere on
the page. It names the visitor's platform — «Download for macOS» on a Mac —
and leads where that platform's hero button leads; a phone gets a plain
«Download» to the cards. Beside the named button sits «All downloads», which
jumps to the cards: a visitor on Windows who wants the Mac build, the
extension or the portable zip is one click away too *(Emil, 2026-11-23)*.

Three points is a ceiling, not a target (Emil, 2026-08-09: "vi holder ting
skarpt og direkte"). The count has drifted twice — to eight and nine in August,
to nine again by November — and a section that lists everything sells nothing.
When a section wants a fourth point, the fix is to cut or merge: the README is
where the full account belongs, and a claim that only earns its place there is
not a claim the landing page was missing.

### 1. Reading

**EN heading:** Undistracted reading.
**NO heading:** Uforstyrret lesing.

*(Two heading decisions on 2026-08-09. First the aphoristic claims —
"Everything a long document asks of you", "Nowhere, unless you ask a question"
— were retired: that register reads as AI-generated marketing, not as something
a professional would write. Then bare topic labels proved too flat. The rule
that stuck: an active, factual phrase — it must state something true about the
app, never perform. The opening frame — one window shown in three themes —
still opens every surface, so the reading section sits directly under it and
carries no picture of its own.)*

- Smooth scrolling; zoom centres on the cursor or pinch point; fit width or
  whole page
- On Windows, PDF files carry a document icon of their own in Explorer — a
  sheet with red text lines and the app's mark, not the app logo — and the
  settings menu offers quieter variants, each with or without the mark, the
  logo, or an icon of yours (an .ico, or a square .png) *(reader ask, issue
  #26, 2026-10-04)*. In the browser extension the same choices set the icon
  on the browser tab a document is read in — the app logo by default, as
  before; an own picture is any square image of 16 px or more *(Emil,
  2026-10-09)*
- Light, dark or Auto (follows the system), and one list of themes for both:
  Standard, Sepia, Gray, Green, Blue, Gruvbox, Nord and Solarized, each with a
  light and a dark version, plus Black (a completely black page) in the dark and
  colours of the reader's own. Light and dark each remember their theme; until
  one is chosen there, a half follows the other *(Emil, 2026-12-16)*. Gruvbox,
  Nord and Solarized are open palettes by other people — named, never called
  ours — and colour the document's text as well as its paper. The toolbar
  follows the theme. A slider sets the strength (tint in the light, brightness
  in the dark; 100 % is the standard look), «Hvit side» shows the document as
  printed inside the dark chrome *(reader ask, 2026-10-04)*, and D switches
  between light and dark
- Night mode can keep pictures in their original colours — figures and photos
  stay true while the page inverts *(reader ask, 2026-09-02, same batch as the
  intensity slider and the two-document split)*
- A figure, table or equation can be taken out of the page as a picture:
  click a figure the app has outlined, or drag a box around anything, then
  copy it or save it as PNG. A real picture in the file comes out at its own
  resolution rather than at the size it happened to be on screen *(reader ask,
  [issue #21](https://github.com/emilmsh/pdf-scholar/issues/21))*
- Page rotation, two-page spread, full-screen presentation mode
- «Bla side for side» (Page by page): one page — or one spread — at a time,
  with space around it, turned rather than scrolled. A wheel notch, a swipe,
  the arrow keys or PageDown turn it; zoomed in, the page scrolls to its foot
  before it turns. One choice for every document, in both columns of a split
  *(reader ask, [issue #29](https://github.com/emilmsh/pdf-scholar/issues/29), 2026-10-10 — Acrobat's Single
  Page / Two-Page view without scrolling. The reporter's first request read as
  the continuous spread we already had; the follow-up made clear he meant this.
  Supporting, not a headline)*
- Table of contents, thumbnails and bookmarks in one panel; the toolbar's page
  field jumps straight to a page number. The table of contents follows the
  reading: the chapter at hand opens and is marked, the one left closes
- A page overview (O) shows every page across the whole window, in six sizes
  from finding a figure to nearly reading
- Internal links and cross-references can be followed and returned from —
  back/forward buttons hold the navigation history *(navigation elevated to two
  bullets on Emil's ask, 2026-08-12: moving around a long document matters to
  him as much as the split view, and it was buried in a subclause)*
- Internal links can be previewed where they are cited — its own section,
  pillar 1b below *(promoted from a bullet here on Emil's ask, 2026-10-13: the
  README and the landing page should bring out that previews exist for every
  kind of internal link, not only citations)*
- The toolbar can be unpinned; the page then fills the window, and the toolbar
  and panels return on hover at the window edges
- Reading positions and recent files are remembered. The library shows the
  recent files as a list, or as a grid of their first pages with how far each
  was read — a document is often recognised faster by its look than by its
  file name. The pictures are taken only while the grid is chosen, stay on the
  machine, and a password-protected document shows a lock instead of its first
  page *(reader ask, [issue #28](https://github.com/emilmsh/pdf-scholar/issues/28),
  2026-10-06 — a SumatraPDF habit; supporting, not a headline)*. Entries can be
  pinned into a «Festet» group at the top, which the 20-file limit never
  touches, or removed one at a time (with «Angre»); the grid has three sizes and
  gets the library's full width, and in the grid the page itself scrolls
  *(same reader, [issue #29](https://github.com/emilmsh/pdf-scholar/issues/29), 2026-10-10; the width and the page scroll
  were Emil's call — the box under the lockup read as a keyhole)*. Documents open
  in tabs or separate windows. Tabs can be pinned — they stay at the start of
  the strip, without a close button — and on the desktop each window gets back
  the tabs it had at the next launch, each document read only when its tab is
  first shown, so a long session costs nothing at startup *([issue #29](https://github.com/emilmsh/pdf-scholar/issues/29);
  the browser extension has no tab strip of its own — there the browser pins
  and restores its tabs)*. A tab can be duplicated — «Dupliser fane» in the tab
  menu, or Ctrl+Shift+K — for a second tab on the same document, on the page
  the first one stands on; a mark made in either shows in both *([issue #53](https://github.com/emilmsh/pdf-scholar/issues/53),
  a reader's Edge habit; in the extension the browser duplicates its own tab)*.
  A tab drags like a file: into another PDF Scholar window,
  or into anything that takes a PDF — a browser's upload field, an e-mail, a
  chat, a folder. «Flytt til nytt vindu» in the tab menu tears it into a
  window of its own *(2026-09-17, Emil's ask: dragging a tab into another
  window should work like a file upload — before this a tab dropped on the
  desktop opened a new window and could not leave the app at all. Ctrl+drag
  (Cmd on Mac) keeps the in-app move: into another window, or torn off into
  a new one on the desktop — Ctrl, not Shift, because Chromium refuses to
  start a drag from a Shift+press. Mouse only: with a finger or pen the tab
  always drags the in-app way, because the OS file drag needs a mouse button
  to end on)*
- Going back to the library closes nothing: open documents stay in the tab
  strip, and returning to one restores page, zoom and panels
- Password-protected documents open, can be annotated, and are saved with their
  protection intact. *Supporting, not a headline: a browser opens these too.*
- Files attached to a document — a court filing's exhibits, a portfolio's
  files — are listed with it, and open or save from the side panel; a
  paperclip on a page opens its file. Only document, data and media types
  open from here; anything that could run is saved, never launched. In the
  browser extension attachments download instead of opening. *Supporting, not a
  headline (Emil's ask, 2026-10-02, after a filing whose nine spreadsheet
  exhibits the app did not show at all).*
- Interface in Norwegian, English and Simplified Chinese; the choice also
  applies to the AI prompts, exports and date formats. The Chinese is
  machine-translated from the English (issue #32, 2026-10-13) — say so where
  the languages are listed, and that corrections are welcome as pull requests
- A document that changes on disk while it is open — a LaTeX build, a sync
  client, another program's save — is reloaded in place when the tab has no
  unsaved marks; a tab with unsaved marks is offered the reload in a bar
  (issue #41, desktop only — a browser has no file watcher)

### 1b. Previews where you read

Rest the pointer on a citation, a figure, a table or an equation reference
and a preview of what it points to opens beside the text, without moving the
page (long-press on a touchscreen). A citation shows its reference as text,
the way Zotero's reader does — selectable, its DOI and web links live — and a
bracketed citation like «[3, 5–9]» lists every reference in it, whichever of
its numbers the pointer rests on. Each reference has «Go to» for its place in
the list (Ctrl+click: the other column). A figure, a table or an equation gets
a window onto the page it is on: scroll it, Ctrl+wheel to rescale it, drag the
corner to make it bigger. Click inside to go there, Ctrl+click to open it in
the other column.

- On a citation, one click fetches the cited paper's abstract from free
  scholarly databases (arXiv, Europe PMC, Crossref, OpenAlex) — no key, no
  account, and only on that click; each reference in a bracket has its own. It
  folds out under its reference and closes on its own. In the reference list
  itself, select an entry and «Sammendrag» in the selection menu does the same
- Works in papers whose PDF has no links too: a citation that names exactly one
  entry of the reference list is linked to it, on this machine *(issue #215;
  never promise every citation: an ambiguous one is left alone, and scanned
  pages and superscript numbers are not read)*
- Roughly two in three citations find an abstract; books, working papers and
  some paywalled journals often do not *(never promise it for every citation)*
- «Forhåndsvis lenker» in the settings menu turns the previews off, or sets
  how long the pointer rests before one opens

*(Reader ask, [issue #31](https://github.com/emilmsh/pdf-scholar/issues/31),
2026-10-10 — Sioyek's and Zotero's reader have the preview; the abstract is the
Hover PDF extension's idea, keyless. A click, never automatic: it is a network
call, and the app is offline unless you ask. Shaped on 2026-10-13 (v0.61.1–3):
a citation shows ONLY its entry, a figure a page window with a thin scrollbar
and a corner grip, the abstract under the whole entry with its own cross; a
sideways page is measured through its own transform. Its own section on Emil's
ask the same day; its frame `link_preview` (a citation with the abstract
unfolded, page 2) shot and approved the same evening. Third round on
2026-10-16: the citation became Zotero's card — the reporter preferred it to a
rendered cut of the bibliography page, and Zotero's users are this app's
readers — and a range is read from the line around the link, since a PDF
links «[5» and «9]» rather than «5–9». The `link_preview` frame predates the
card and needs shooting again.)*

### 2. Split view

**EN heading:** Two pages at once.
**NO heading:** To sider samtidig.

- Two columns of the same document, each with its own page, zoom and rotation —
  a table or figure can stay in view beside the text that discusses it
- The second column can also hold ANOTHER document — drag its tab into the
  view, pick it under «Åpne i delt visning» in the view menu (the other open
  documents by name, or «Annen fil …»), right-click its tab, or drop a PDF on
  the column — so two papers can be read and annotated side by side *(the top
  reader ask, 2026-09-02; the view menu and the drag arrived 2026-09-03 after
  the tab menu alone went unfound — same words everywhere, «delt visning», and
  never the other paper's name in a label)*
- A dropped tab or file lands where it is dropped: on the column it hits, or,
  with one column open, on the half of it the pointer is over *(2026-09-03 —
  before this every new document took the right column)*
- The document already in a column, put into the other one — its tab dropped
  there, «Åpne i delt visning» on its own tab, or its name in the view menu —
  fills both columns: that is the same-file split's home
- Swapping the column's document for another one keeps the column: it holds
  its width while the next file loads, so the swap is one layout change and
  never a blink out to full width and straight back *(2026-09-03)*
- «Bytt plass» trades the columns' sides, in both modes
- Ctrl+click on an internal link opens its target in the other column
- Annotations can be made in either column and land in the document they are
  made in — the tools, the selection menu, the right-click menu and a mark's own
  popover all work the same in the other document's column; only the AI actions
  stay with the tab's document *(2026-09-03: with the menus staying home, the
  column read as a preview)*. With one document open they appear in both — it
  is a single document
- S reopens whatever the split held last — the other document too, on the side
  and at the width it had; a closed same-file column comes back at its page,
  zoom and width
- The two-page spread is suspended while the view is split (a pair in a
  half-width column is two thumbnails) and returns when the document is shown
  alone; the choice itself is kept, and so is the zoom the column had before
  the split — a hand-set zoom comes back exactly, a fit re-fits for the full
  width *(2026-09-03)*

### 3. Annotation

**EN heading:** Annotating while you read.
**NO heading:** Annotering mens du leser.

**The pillar's substance:** annotating does not interrupt reading. The tools
appear at the selection, the marks are listed in a panel, and neither clutters
the page. Durability is what anyone expects of a PDF annotator — it stays a
supporting bullet, phrased as a consequence, never a headline.

**EN body:** Selecting text opens the annotation menu at the selection —
highlight, underline, a comment, or a question for the assistant. A notes panel
lists every mark by page, with search and colour and type filters; comments are
edited directly in the list, and a click goes to the mark. For comments that
others will read — feedback on a draft, a marked-up student paper — a margin
view presents them as visible text beside the page, and an export produces a
copy with the comments set in a widened margin.

**NO body:** Å merke tekst åpner annoteringsmenyen ved merkingen — utheving,
understreking, kommentar, eller et spørsmål til assistenten. Et notatpanel
lister hvert merke per side, med søk og farge- og typefilter; kommentarer
redigeres direkte i lista, og ett klikk går til merket. Kommentarer som andre
skal lese — tilbakemelding på et utkast, en rettet besvarelse — kan vises i
margen som synlig tekst ved siden av siden, og en eksport lager en kopi med
kommentarene satt i en utvidet marg.

- The toolbar carries the same tools, and can be unpinned entirely
- The menu at the selection has two switches: it can wait for a right-click
  instead of opening on its own — for a reader who selects text to follow
  along, not to mark it *(reader ask, 2026-10-04)*; the right-click (a
  long-press on touch) has always opened the same menu. And it has a compact
  form: the same choices at a smaller scale, icons with their names on hover,
  about a third of the height. Never fewer choices — which action matters is
  the reader's call, not ours (Emil, 2026-10-04)
- Highlight, underline, strikeout and squiggly; pen and marker with
  hold-to-straighten; shapes, sticky notes, free text, and text-anchored
  comments
- With a stylus, the pen draws while a finger scrolls and zooms; pen pressure
  varies the line width and is preserved in the saved file
- The text tool uses the standard PDF typefaces — Helvetica, Times and Courier,
  with bold and italic — and a size, chosen before typing or changed on an
  existing box *(the size on an existing box since [issue #53](https://github.com/emilmsh/pdf-scholar/issues/53), 2026-10-23;
  before, it was a choice for the next box only. With the text tool armed, a
  click on a box opens its menu beside the editor, as Edge does)*.
  Nothing is embedded in the file; the text remains searchable and renders
  identically in other readers. (Claim the fonts, never "any font": a typeface
  outside the standard fourteen would have to travel inside the document, and
  we deliberately do not do that. v0.36 shipped a handwriting font that did,
  and it came back out.)
- A signature is drawn once — or uploaded or pasted as an image — and stamped
  where needed. It is stored locally and saved as a standard stamp annotation.
  *(Placing a signature is not the same as digitally signing a document, and no
  surface may blur the two. Where a document already carries digital signatures
  the app reports them and states that it does not verify them.)*
- Colour, thickness and opacity are set per tool and remembered between
  sessions; your own colours come from a colour wheel behind «+», in the
  selection menu and the toolbar's tool menus alike *(parity since
  2026-10-24 — the wheel sat in the selection menu only, and the toolbar
  offered the fixed row)*
- Existing marks can be adjusted rather than redrawn: the ends of a highlight,
  the corner of a shape, text box or drawing
- Comments in the margin: every note and comment as a visible card beside the
  page — left or right — colour-keyed to its mark, with a leader line to the
  passage it belongs to
- LaTeX between delimiters in a comment (`$x_i^2$`) is shown as math in the
  margin, the notes panel and the hover card *(issue #248)*. The file keeps
  the text as typed: say so wherever this is claimed, and never claim it for
  text boxes on the page, the margin export or other readers
- Margin export: a copy of the document with every page widened and the
  comments set in the new margin as ordinary annotations, numbered at their
  anchors. The original file is untouched
- The notes panel exports a summary, highlighted text included, to Word,
  Markdown or HTML
- An optional name in settings fills the standard PDF author field on new
  annotations; left empty, they stay unsigned
- A document from a Zotero library gets a Zotero section in the save menu —
  show the item in Zotero, or copy its citation, full reference or BibTeX
  entry in one of eight citation styles, fetched from Zotero's local API on
  the same machine *(landing page: a tile and a short section of its own
  since 2026-11-23 — Zotero's users are this app's readers, and the claim sat
  in the last bullet of the annotation section)*
- A document outside Zotero that carries a DOI gets a Reference section in
  the same menu: one click fetches the APA reference and BibTeX from doi.org,
  no account, and nothing is sent until you click *(README only)*
- Edits are held in a draft until saved; closing prompts, and the draft
  survives a crash
- *Supporting, never the headline:* marks are standard PDF annotations with
  appearance streams and open correctly in other readers — Zotero included,
  whose «Import Annotations…» adopts the highlights and underlines

### 4. Search

**EN heading:** Search by words or by meaning.
**NO heading:** Søk etter ord eller mening.

*(Small, like the keyboard section. Promoted to a section of its own on
2026-08-10 — it had been a README-only block, and Emil wants the surfaces at
parity: what one presents, the others present. Both modes live in ONE search
bar, a tab apart, and the frame that ships with the section shows exactly
that.)*

- By words: match case, whole word, a results list with excerpts, and every
  match marked on the page. The list opens folded, so the bar never covers the
  hit it points at; unfold it and the choice is remembered. A hit is scrolled
  clear of the bar whatever its height, and the bar itself can be dragged
  aside *(reader ask, 2026-10-04 — the open list sat over the active hit in a
  split view)*
- By meaning: describe a topic in your own words and get the passages that
  discuss it, ranked — stepped through with the same arrows as word hits,
  with the list kept open, since these are passages rather than exact
  matches. This mode uses the assistant's key
- Scanned pages are searched too *(v0.69, 2026-10-23)*: a page that is only
  a picture of text — a scan, a reprint, a photocopied chapter — is read by
  text recognition on your own computer, and from then on its words can be
  found, selected, copied, marked and asked about like any other page's.
  The pages on screen are read first; a search reads the rest and shows the
  hits as they come. Nothing is sent anywhere for this and nothing is written
  into the file; the models cover English, Norwegian and Simplified Chinese.
  *(Say "read on your computer", never "OCR" alone on a reader-facing surface;
  and never promise a perfect read — now and then two short words come out
  joined. The frame that carries this is `search_scan`.)*

### 5. The assistant

**EN heading:** An assistant that cites its sources.
**NO heading:** En assistent som oppgir kildene sine.

- Optional, and it runs on your own API key — or on your ChatGPT plan,
  signed in through the desktop app *(README and landing page only; the AI row in
  Facts says what may not be claimed about it)*
- Answers cite their sources: each claim carries a reference, and following it
  goes to the passage the claim came from
- Structured article summaries — research question, method, data, findings,
  limitations
- A figure or region can be cropped into the chat and asked about — staged in
  the composer until you press send. *(The quick «Forklar utsnitt» path is the
  exception: it sends the crop as soon as the region is drawn — the action IS
  the request. Never claim "nothing is sent until a question is asked" about
  cropping in general; PRIVACY.md states the sending rules and copy must not
  exceed it.)*
- Questions about your own annotations ("summarize what I've highlighted")
- An answer from the selection menu can be saved as a comment on the passage
  it was asked about, its sources along: a page marker («[p. 4]») where each
  source stood and the cited words listed under the answer. In other readers
  that is plain text; in PDF Scholar each marker is a link to the passage
  *(issue #137, sources since #168, v0.90.0. Say «plain text in other
  readers» wherever the link is claimed — a PDF comment holds no button, and
  Emil's bar is that other viewers see clean text, not an address they
  cannot read (2026-11-27). README and the Microsoft Store's «What's new»;
  the landing page and the store descriptions leave it out at their length)*
- A scanned document is read the same way *(v0.69)*: the assistant gets the
  recognised text of the whole document, with clickable citations like any
  other PDF, instead of only the pages you attach as images — and the panel
  says so while the pages are being read. *(Until 2026-10-23 the claim was
  "identified as such rather than answered about blindly"; that sentence is
  now false and must not survive anywhere.)*
- Conversations are kept *(issue #46, 2026-10-23)*: every conversation is
  stored with its document, the library's «Conversations» view lists them
  across documents — searchable, sorted and filtered, each citation chip
  opening the passage it came from — and an earlier conversation, about this
  paper or another, can be attached to a new question as context, chosen by
  you. A document moved or renamed keeps its conversations; the library can
  tidy old ones in one go, and export them. *(The conversations of a
  password-protected document are stored without their images.)*
- One paperclip in the composer attaches context to a question *(2026-10-24,
  Emil's call — it replaced the «Samtaler» button and the chips that sat in
  the text field)*: an earlier conversation, an image, or a local file — a
  PDF or a text file (Markdown, CSV, JSON, LaTeX, BibTeX …) — whose text
  goes along as notes beside the document. A badge counts what is attached
  and the list shows it, each item removable. The open document stays the
  only source the assistant cites *(a file's text rides in the same system
  block as conversations, capped, and «Bekreft før deling» names it before
  it leaves; PRIVACY.md states this)*
- Your notes reach the AI tools you work in *(2026-10-29, Emil: Claude Code
  and ChatGPT should find what was noted and asked about a paper without
  reading it again)*: Claude and Codex are each one switch under «AI tools»
  in the settings menu; other tools that support MCP take one config entry
  the app copies for you ([`MCP.md`](MCP.md)). They can then search your
  highlights (with the words marked), comments and assistant conversations
  across every paper — never the PDFs, never images, never where a file
  lives, nothing of a password-protected document (the PDFs' text and a
  path leave only under «Read together», the next point). Every switch is off until
  you turn it on, the same switch takes it back, and a document or a whole
  folder can be kept out in the same place. «Copy for AI» in the
  Annotations tab puts one document's notes and conversations on the
  clipboard for a tool that cannot connect. *(Nothing to download: the
  server is the desktop app itself — say so, it is the first question. The
  connection is desktop-only and not in the Microsoft Store build, PLATFORMS
  §33; the copy works everywhere. Name only the tools that have a switch of
  their own — Claude and Codex, whose config the app writes itself — and
  call the rest «other tools that support MCP» (Emil, 2026-10-29: there are
  many tools, and none is named that we have not checked can use it). Never
  "integrates with ChatGPT": in the ChatGPT app only Codex reaches it, an
  ordinary chat runs in OpenAI's cloud and cannot start a local server
  (checked 2026-10-29 — re-check in the monthly audit; the README and
  MCP.md say so, the dialog's Codex line reads «Codex (ikke chat)»). The
  extension listing names no tool and claims only the copy.)*
- Read together with the AI tool you work in *(2026-11-24, Emil: an AI that
  says «the paper says so» should point at where — otherwise you end up
  trusting it)*: with «Read together» on, Claude or Codex can show you the
  passage a claim rests on. PDF Scholar opens the document, goes to the page
  and highlights the quoted words, and tells the tool whether those words
  really are in the document — a quote that is not there comes back as
  unverified. Every reference is numbered and kept in ONE list, a tab of its own beside the assistant,
  across sessions of the tool and across documents (to show, group and sort
  as in the plugin's Sources pane; Emil, 2026-11-25), each with its page as a chip
  you can press again later; the tool writes the same number beside its
  claim («… [3]»), and with «Show your work», a separate plugin for Claude
  Code, the citation is a link in the answer that shows the passage. The tool can also read a document's text as
  PDF Scholar reads it, and see which document, page and selection you have
  in front of you. *(A switch of its own, off until turned on, in the same
  «AI tools» dialog. This is the one place a document's own text and a file
  path leave through an outside tool: say so wherever it is offered — the
  dialog and PRIVACY.md do. Desktop only and not the Microsoft Store build,
  PLATFORMS §37. Never «Claude inside PDF Scholar» or «sign in with Claude»:
  the tool stays in its own app; Anthropic's terms bar offering a Claude
  subscription sign-in in another app, checked 2026-11-24. The window comes
  up over the app you are in WITHOUT taking the keyboard — measured on
  Windows only, so claim «shows you the passage», never «switches to PDF
  Scholar». The plugin is Claude Code only — Codex has none, and gets the numbers and
  the list — and since 2026-11-25 it is a project of its own, «Show your work»
  (`/plugin install show-your-work --marketplace emilmsh/show-your-work`): the
  same link for Word, Excel, PowerPoint, text, code and web sources, Windows
  only for now. It replaced `pdf-scholar-buttons`, which shipped in this
  repository with 0.87.0. Name it wherever the feature is, as a separate
  thing to install, and never without «Windows only for now» (Emil, 2026-11-25).
  In the README and on the landing page since 0.88.0 (Emil, 2026-11-25), as
  one point under «Your notes in Claude, Codex and other AI tools», with the
  plugin as a hint beside it. On the landing page the plugin has a box of its
  own under that section's paragraph (its icon, «A separate plugin for Claude
  Code», two sentences, «Windows only for now»), linking to its repository,
  and the point no longer names it (Emil, 2026-11-25). Not in the store
  listings yet.)*
- The assistant can open in its own window, so the document keeps the whole
  screen; a citation click still goes to the passage in the window showing the
  document. *(The extension opens a separate tab instead — say "window" only
  on desktop surfaces; PLATFORMS §17 is the authority.)*
- The answer text has its own size control (80–160 %), separate from the
  document's zoom. *(README only — at listing length this is trivia.)*
- Optional web search, off by default (Anthropic and OpenAI only — the toggle
  does not appear elsewhere). One switch since 2026-10-24: on means the tool
  is there and the model searches when the question calls for it, outright or
  by implication, and never because the document says so *(Emil: the earlier
  three-way «closed / on request / always» read as confusing; «the way ChatGPT
  does it» is the reference. Never claim "always searches".)*
- LaTeX in answers is rendered
- Providers: Anthropic (Claude), OpenAI, Azure OpenAI, OpenRouter, Google
  Gemini, Grok (xAI), Mistral and Groq — one key field each, entered once —
  plus any OpenAI-compatible endpoint, including local models via Ollama or
  LM Studio (no key needed). The model menu offers a curated, verified list
  per provider, strongest first — the provider's full live listing stays
  reachable by search — and every answer reports the provider's token count.
  *(The named roll-call is for OUR surfaces — README, landing page, Microsoft
  Store. The **extension** listing carries no third-party brand name at all,
  not even "OpenAI-compatible" or "Acrobat": the Chrome Web Store rejected the
  eight-name line as keyword spam, ref "Yellow Argon", 2026-08-12, and that
  listing is now written to give a brand scanner nothing. See
  [`STORE-LISTING.md`](STORE-LISTING.md).)*

### 6. Keyboard

**EN heading:** Shortcuts you can rebind.
**NO heading:** Snarveier du kan binde om.

*(Deliberately small — one short paragraph and the keyboard-map frame, placed
after the assistant (Emil, 2026-08-09). A supporting point rather than a pillar
of the app, but the map is the proof and earns its own picture. Never at the
head of a surface: a settings dialog is a thing you go and find, not what the
app looks like.)*

- Every command is listed in one map in settings, grouped by task, with its
  keys beside it
- Any shortcut can be rebound or reset — one key or all at once

### 7. Privacy

**EN heading:** Local by default.
**NO heading:** Lokalt som standard.

- Reading, annotating and saving are entirely local; the app runs without
  network access
- Two lookups go online, each on a click and only where it is offered: a
  document's own reference from doi.org (the save menu), and a cited paper's
  abstract from free scholarly databases — arXiv, Europe PMC, Crossref,
  OpenAlex (the link preview). Only the DOI, or the one reference entry, is
  sent *(2026-10-10: the doi.org lookup had shipped on 2026-09-07 without a
  line here or in PRIVACY.md. The extension listing says «free scholarly
  databases» and names none — its no-brand-names rule)*
- Assistant requests go directly to the chosen provider, under your key and
  that provider's terms — there is no intermediary server. Signed in with a
  ChatGPT plan, the request goes to OpenAI and counts against the plan *(until
  2026-12-23 this line said whose terms and training setting applied; OpenAI's
  pages on the sign-in do not say, so neither do we)*
- An AI action normally attaches the whole document text (an excerpt for very
  long documents), and the answer labels what rode along — say "document
  content is sent when you use an AI action", never "only when you ask a
  question": several actions fire on one click
- An AI access switch in settings: **Confirm before sharing** pauses the first
  request that takes a document to a provider in a session — naming the model
  and what is about to be attached — and lets follow-up questions about the
  same document pass; a new document or a new provider asks again *(Emil,
  2026-09-03: a prompt on every request trains the click-through)*; **Off**
  blocks every AI request in the transport layer, so a stored key cannot leak
  content by accident
- **Under the hood** (in the AI settings): every AI feature's instructions as
  they are sent, the fixed rules the app adds around them, what rides along,
  and the last request this window sent — shown, never stored *(Emil,
  2026-12-12: «et dashbord som viser alt som skjer under panseret»; say
  "see exactly what is sent", never "the app hides nothing" — the provider's
  own processing is beyond what any page here can show)*. A feature's own
  instructions can be changed there, and the reader's own standing
  instructions written once for every request; both stay on the machine, are
  sent with the requests they belong to, and come back to the default with one
  reset *(Emil, 2026-12-12: «veien kort til å la brukeren tilpasse alt dette …
  med enkel mulighet til å returnere alt til default»; the rules the app reads
  its answers by — citations, answer language, the search's list — are never
  editable: say "change the instructions", never "change everything")*
- With a local model (Ollama, LM Studio), questions also stay on the machine
- An AI tool you turn on (Claude Code, Claude Desktop, Codex, …) reads your
  notes and conversations through a read-only server on your own machine, and
  what it reads goes to that tool's provider under its terms; nothing is
  shared until you turn a tool on, its switch takes it back at once, a
  document or folder can be kept out, and no file path ever leaves —
  unless you also turn on «Read together», which shares a document's text
  and the path of what you have open, and lists what was read
  *(PRIVACY.md, «AI tools on your computer»; the switches are separate from
  AI access, which governs the app's own assistant — Emil, 2026-10-29)*
- The key is stored in the platform's own key store; the exact mode differs per
  platform and the settings panel names the one in force. See "Wording we do not
  use" below before writing anything shorter than that

---

## Wording we do not use

- **"Marks that survive the file" / durability as a headline.** Interoperable
  annotations are table stakes; leading with them says we are proud of the
  minimum. Interop is a supporting bullet in pillar 3, phrased as a consequence,
  not an achievement.
- **"AI-powered".** The assistant is optional, off without a key, and never the
  first thing said about the app.
- **Anything that reads as "digitally signed" or "signature verified".** The
  signature tool stamps a picture on the page — legally an ordinary annotation,
  not a cryptographic signature — and the signature *reader* deliberately makes
  no claim about validity. Say "sign" only in the sense a pen signs paper, and
  never let a badge or a bullet suggest the app has checked a certificate.
- **"Encrypted" on its own, about the API key.** `docs/PLATFORMS.md` §12 lists
  four distinct storage modes and the settings panel states the active one; copy
  that flattens them into one promise is wrong on at least one platform. Say
  "the platform's own key store — DPAPI on Windows, Keychain on macOS, the
  system keyring on Linux", and for the extension say what it actually is.
- **A store version the listing does not actually carry.** Both extension
  listings are live (2026-08-12), so every surface leads with the one-click
  install — but review lags, and a listing routinely trails the newest release.
  Never state or imply which version a store holds; Load-unpacked is now
  described as the way to run something newer, not as the way in.
- **Version numbers in evergreen surfaces.** The landing page reads the version
  from the Releases API; the README uses a badge. Only
  `docs/STORE-LISTING-DESKTOP.md` names a version, in its "What's new" heading,
  and the publish script fails if that does not match the build.
- **Self-praise adjectives** — "polished", "beautiful", "powerful". The house
  voice states what the thing does and lets the reader conclude. Concrete beats
  superlative.
- **Design slogans as information.** "The library is a place, not an exit" is
  how the behaviour was *decided*, and it leaked from commit messages into four
  surfaces (Emil, 2026-08-09: "fjas og intern metadebt"). The reader needs what
  happens — going back closes nothing, returning restores everything — never the
  metaphor it was built under.
- **The AI register** (Emil, 2026-08-09: "typisk KI"). Aphoristic mirrors
  ("within reach, never in the way"), anthropomorphised features ("the menu
  comes to you"), benefit tails that restate the sentence ("so the cost stays
  visible"), reassurance ("nothing is lost"), cutesy detail ("a hair of
  margin"), and validation by name-drop ("as Acrobat does"). The test for every
  sentence: would a colleague write it in a paper? State the capability and its
  consequence, then stop.
- **Contrast sentences** (Emil, 2026-11-23). A feature described by what it is
  not: "rather than redrawn", "instead of only pages attached as images",
  "without moving the page", "offline unless you ask a question". Also the
  scene-setting sentence that exists to be answered by the next one ("A table
  often sits on one page and the text that discusses it on another"), the
  dash-chained triad ("— no key, no account, and only on that click") and the
  bold reassurance that opens a bullet ("Nothing to download."). Say what the
  feature does, in one plain sentence.
- **Bug history in evergreen copy.** A bullet that describes the absence of a
  former defect — "zoom that stays where you release it", "writes each mark
  exactly once", "the box can never be shrunk below its own words" — advertises
  the repair, not the capability, and dates the text. Evergreen surfaces state
  what the app does; a fix is named as a fix only in a "What's new" block.
- **"Beta"** (Emil, 2026-11-23: "vi trenger ikke omtale ting som beta lenger —
  la oss presentere alt likt"). No platform and no feature carries the label:
  macOS lost it on 2026-08-11, the browser extension on 2026-10-24, Linux and
  pen pressure on 2026-11-23. A badge on one of five download buttons says
  "second-class" louder than it says anything useful.
- **Claims about untested platforms.** Dropping the label is not a claim. Linux
  has not run on the author's hardware and no surface may call it tested;
  macOS has been tested on Apple hardware since v0.34.0, and "tested" remains
  the strongest word on offer there — never "verified", "stable" or anything
  that promises the owner stands behind the build day to day.
- **Padding.** The README is the full account, not the long one: every claim
  it makes earns its place, but each is made once and in as few words as it
  takes (Emil, 2026-10-24: "say the same in somewhat fewer words", and write
  like a developer). A clause that restates the sentence, a second example
  where one suffices, a parenthetical the reader can infer — cut.
- **A third macOS install path, or Gatekeeper explained twice.** Every surface
  offers at most two ways in — Homebrew and by hand — sharing one explanation
  of what the unsigned build costs (one `xattr` per version, no self-update).
  A surface that explains quarantine per-path has grown too convoluted.

---

## Keeping it true

Copy goes stale in three places at once, so before a release (`docs/RELEASE.md`
step 1b):

1. If the release changes **what the app is** — a new pillar-level capability, a
   platform graduating out of beta, a store listing going live — update this
   file first.
2. Then the four copy surfaces in the table above. The store listings are the
   ones nobody looks at between releases; they drift furthest.
3. `npm run test:listing` proves the Microsoft Store copy still parses. Nothing
   proves the README and the landing page agree — that is a read-through, and it
   is short.
