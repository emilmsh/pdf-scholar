# Platform support & parity contract

PDF Scholar targets **desktop + the browser extension**. Mobile/tablet is out of
scope for now. The reference platform is **Windows x64** — every other target is
measured against it. This file is the contract: which platforms we ship, what
"parity" means per tier, and the complete list of allowed divergences. If a
difference between platforms is not listed here, it is a bug.

Constraint behind several decisions below: **zero recurring distribution costs**
(decided 2026-07-19). No Apple Developer Program ($99/yr) — macOS ships unsigned.
One-time fees (Microsoft Partner Center, Chrome Web Store) are acceptable.

## Tier matrix

| Platform | Tier | Artifact | Auto-update |
| --- | --- | --- | --- |
| Windows x64 | 1 | `PDF-Scholar-Setup-<v>.exe` (universal NSIS) | electron-updater |
| Windows arm64 | 1 | same universal installer (arch picked at install) | electron-updater |
| Windows portable (x64 / arm64) | 1 | `PDF-Scholar-<v>-portable-<arch>.zip` — the installer's tree, extract and run | detect-only: in-app notice linking the releases page (see divergence 21) |
| Microsoft Store (x64 + arm64) | 1 | `PDF-Scholar-<v>-x64.appx` + `-arm64.appx` (MSIX, signed by the Store on ingestion) | the Store; electron-updater self-disables via `process.windowsStore` (`src/main/updater.ts`) |
| Extension (Edge/Chrome) | 1 | `pdf-scholar-extension.zip` | store auto-update; sideload = in-app notice |
| macOS 11+ (arm64 + x64) | 2 | `PDF-Scholar-<v>-arm64.dmg` / `-x64.dmg` — **unsigned** | detect-only: in-app notice with the `brew upgrade` command (see below); no self-install |
| Linux x64 | 2 | `PDF-Scholar-<v>.AppImage` + `.deb` | electron-updater |

The Microsoft Store is a live release channel, not a plan: the same Windows build
ships there as MSIX, which removes the SmartScreen "unknown publisher" warning the
GitHub exe cannot escape. Build it with `npm run dist:store`; publishing is
`docs/STORE.md` and step 4 of `docs/RELEASE.md`.

Deferred (revisit deliberately, don't drift into them): Linux arm64 (free GitHub
arm runners exist when wanted), Firefox port of the extension (≈days of work,
unlocks Firefox for Android too), PWA/iPad/Android.

**Tier 1** — full feature parity, manually verified, release-blocking.
**Tier 2** — same renderer and features *by construction* (shared code, `PdfxApi`
abstraction), built and packaged in CI on every push, but not manually verified
per release (no owner hardware — macOS has had hands-on testing on a tester's
Apple machine as of v0.34.0; Linux has not run on real hardware). User-reported
regressions are treated as bugs, not as acceptable platform lag.

## Allowed divergences (the complete list)

1. **macOS is unsigned and un-notarized** (zero-cost decision): Gatekeeper shows
   the "damaged / unverified developer" flow on first launch; README documents
   the workaround (copy to Applications, then `xattr -cr` — the "damaged"
   variant never offers System Settings → Open Anyway). Consequence:
   **no auto-INSTALL on macOS** — Squirrel.Mac validates the update against the
   running app's designated requirement, and an ad-hoc signature's DR is
   cdhash-based, so it changes every build and can never match. (There is no
   free way around this: a free Apple account issues Development certificates,
   not the Developer ID that distribution outside the App Store requires.)
   **Detection is not affected** — it is an HTTPS GET against the releases API,
   no signature involved — so the mac build DOES check on the same cadence as
   the others (`initManualUpdates` in `src/main/updater.ts`), under the same
   `Settings.updateChecks` and the same closed-version rule, and shows a notice
   carrying the way out: the `brew upgrade` command with a copy button when the
   app was installed from the cask (a `Caskroom/pdf-scholar` directory exists),
   a "download" button to the releases page otherwise. The **Homebrew tap**
   ([`emilmsh/homebrew-tap`](https://github.com/emilmsh/homebrew-tap),
   auto-bumped by `.github/workflows/update-tap.yml` when a release is
   published — needs the `TAP_GITHUB_TOKEN` secret) is the recommended
   install: `brew upgrade` stands in for auto-update. It does NOT ease the
   Gatekeeper step — Homebrew ≥ 5 removed `--no-quarantine`, so the `xattr`
   command recurs after every install/upgrade (the cask's caveats print it).
2. **Window chrome**: Windows/Linux use the native window-controls overlay
   (right side, theme-colored via `setTitleBarOverlay`); macOS has traffic
   lights (left, colors fixed — the `window:titlebar-colors` IPC is a no-op
   there by design). The tab strip insets itself via `env(titlebar-area-*)` on
   all platforms.
3. **Keyboard**: every binding is declared once in
   `src/renderer/src/keymap.ts`, where the modifier is written `mod` and
   resolves to Cmd on macOS, Ctrl elsewhere (`parseChord` is the only place that
   decides). Two deliberate exceptions: tab cycling is a literal `ctrl+tab` on
   every platform (Cmd+Tab is the macOS app switcher), and wheel zoom
   (`platform.ts` → `isZoomWheel`) takes Ctrl+wheel everywhere — trackpad pinch
   arrives as ctrl+wheel, also on macOS — and Cmd+wheel on macOS as well, the
   mac convention for a mouse (Ctrl+wheel is often the OS's screen zoom there).
   The user can rebind anything from the gear
   menu's **Hurtigtaster** map; overrides live in `Settings.keymap` and are
   stored as `mod`, so one keymap means the same thing on either platform.
4. **File open plumbing**: Windows/Linux get paths via argv + `second-instance`;
   macOS via `app.on('open-file')`. Same renderer behavior (`open-path` event).
5. **Windows-only cosmetics**: taskbar Jump List. Nothing else — and one thing
   that briefly was: v0.36.0 shipped a **«Velg standardapp for PDF-filer»**
   settings entry that deep-linked to `ms-settings:defaultapps`, and it was
   removed the same day (Emil, 2026-08-08). Which app opens a PDF is the user's
   business; the installer's «Åpne med» association is as far as we go. Do not
   reintroduce it in any form — the divergence it would create is not worth
   having on any platform, and `shell:open-external` stays restricted to
   http(s).
   macOS-only: Dock + app menu, app stays alive on window-all-closed. The native
   Window menu (`windowMenu` role) lets macOS supply the window list and system
   sizing/tiling commands available on that OS version. Document tabs remain
   app-managed; the menu does not add native tab management or a Close command
   that would take over Cmd+W.
6. **Linux packaging reality**: the AppImage gets no menu entry / PDF
   association without AppImageLauncher, and Ubuntu 24.04+'s AppArmor default
   blocks the Chromium sandbox inside AppImages — the **deb is the recommended
   install on Ubuntu/Debian** and README says so. AI-key encryption
   (`safeStorage`) needs a keyring daemon (gnome-keyring/kwallet); without one the
   app keeps the key in memory for that session and writes nothing to disk
   (`src/main/ai.ts`, `KeyStorageMode` = `session-only`), because with no key
   store there is nowhere safe to keep a key-encryption key either. The user
   re-enters it each launch and the settings panel says why. Versions before
   2026-07-26 wrote `plain:<base64>` instead; `migrateLegacyPlaintextKeys()`
   clears that on first launch.
7. **Extension in-place save needs one write-access grant for read-only-opened
   PDFs**: the extension DOES save annotations back to the current file in place
   (desktop parity — `Toolbar.tsx` shows the same «Lagre» + «Lagre kopi» split,
   `canSaveInPlace = isElectron || isExtension`). When the file was opened via
   the app's picker it already holds a writable File System Access handle and
   saves silently from the first click. When it was opened by navigating to a
   `file://`/URL PDF (fetched read-only, no handle), the browser's security
   model forbids silent writes to a local file, so the FIRST save opens a Save
   picker to grant write access. That handle is retained for the session AND
   persisted across sessions in IndexedDB (`extension-fs-grants.ts`, keyed by the
   file URL — chrome.storage's JSON store can't hold a FileSystemHandle), so the
   same file is granted AT MOST ONCE EVER: a later session pre-warms the handle
   on open (`docOpened`, silent `queryPermission`) and saves silently, or asks
   once to resume permission on the Save click. Grants are deliberately
   **per-file, not folder-wide** — the extension never requests broader access
   than the user reached for (keeps the store-review permission story simple). A
   stale handle (file moved/deleted) is dropped so the next save re-grants. Edge's
   built-in viewer skips even the one grant only because it is privileged
   first-party browser code, not sandboxed web content. The plain-web dev
   fallback (`dev:web`, no `chrome.runtime`) has no writable path at all and keeps
   the single download-export button. See `docs/BROWSER-EXTENSION.md`. (Standing
   rule: extension and desktop otherwise stay at feature parity.)
8. **Extension update mechanism**: store installs auto-update (that is the whole
   point of publishing — see `docs/STORE.md`); Chromium gives sideloaded
   ("Load unpacked") installs NO update channel, so those get a once-a-day
   GitHub-release check + dismissible notice (once a week or never if
   `Settings.updateChecks` says so — the row is in the gear menu there, and in
   every desktop build but the Store's; a store install has neither)
   (`src/renderer/src/extension-update.ts`), gated on
   `chrome.management.getSelf().installType === 'development'`.
9. **«Save a copy» adopts the copy on desktop only**: after the save dialog,
   the tab switches to the new file (same reading position) and the original's
   draft is discarded — work continues in the copy. The browser/extension
   cannot reopen a file it just downloaded (no readable path back from a
   download, and the FS Access picker handle is not a recents-addressable
   file), so there it stays a plain export with a «Kopi lagret» toast.
   **Ctrl+S with nothing to save** splits by document SOURCE, not by platform
   (`isRemoteSource` in `PdfViewer.tsx`): an unchanged local file — desktop
   path, `file://` double-click, or picked `fsa:` file — does nothing, exactly
   like the desktop app, because the bytes on disk already match the screen. An
   unchanged http(s) PDF has no local copy at all, so there the extension routes
   the key to save-a-copy (same picker, download as fallback): the app swallows
   the browser's own Ctrl+S (which would offer to save the viewer PAGE), and
   Edge's built-in viewer downloads the PDF on that key, so leaving it inert
   would read as broken.
10. **Document button (browser/extension only)**: the single-tab extension shell
    has no tab bar, so the file's identity (name + source path) and the
    "open another file" action have no home. A left-most toolbar button
    (`Toolbar.tsx`, gated on the `onOpenFile` prop, which only `ExtensionApp`
    passes) surfaces both: it shows the open file's name, reveals the full path
    on click (`prettyPath` renders a `file://` URL as `C:\…`, a picked file as
    just its name, an http(s) URL decoded) with copy-to-clipboard, and opens
    another file. Desktop leaves `onOpenFile` undefined — the tab bar already
    carries the file name (+ path tooltip, «Vis i mappe»), so the button never
    appears there. Rationale: an `extension://…/viewer.html?file=…` page cannot
    make the browser address bar show a clean path, so the app must.
11. **Cross-WINDOW annotation sync is Electron-only.** Two desktop windows on the
    same file write into the ONE draft main keeps per path, so a save from either
    window writes every mark exactly once; main broadcasts
    `annots:changed-elsewhere` to the other windows holding that path (tracked in
    `openDocs`) and they re-read the draft — the file, not a replayed patch, is
    the source of truth, so the two views cannot drift. The browser/extension has
    no equivalent: a second browser tab holds its own in-memory copy of the
    document with no shared draft to re-read, so
    `onAnnotationsChangedElsewhere` is a no-op there (`bridge.ts`), as is its
    counterpart `onDraftEndedElsewhere` (which clears the other windows'
    unsaved-changes flag when one of them saves or discards the shared draft).
    The SPLIT VIEW (two columns in one window) is renderer-only and therefore
    identical on every platform — both columns share one annotation map in one
    component tree, with no IPC involved. `npm run test:windows` covers the
    Electron behaviour end to end (two real windows, verified with mupdf).
    The TWO-DOCUMENT split (another file in the second column, 2026-09-02) is
    renderer-only too, but its entry points are desktop-shaped: «Åpne i delt
    visning» lives in the tab context menu and the drop-on-a-column gesture
    needs a real file path, so the single-document extension never reaches it.
    That is a genuine platform difference (the extension has no tabs), not a
    parity regression — the same-document split behaves identically everywhere.
    Within ONE desktop window the same file may be open both as a tab and in
    another tab's split column: the renderer refcounts main's per-window
    open-document bookkeeping (`doc-registry.ts`) and mirrors the cross-window
    broadcasts on a local bus (`local-doc-events.ts`), so the draft-per-path
    model above holds unchanged.
12. **API-key protection is per-platform, because the platforms genuinely differ.**
    `KeyStorageMode` (`src/shared/types.ts`) names each case and the settings panel
    states the active one verbatim; do NOT collapse this back into a boolean or
    write copy that promises "encrypted" generically. Desktop with a key store →
    `os-keystore` (DPAPI/Keychain/Secret Service). Desktop without one →
    `session-only`, in memory, nothing on disk. Extension → `browser-nonextractable`:
    AES-GCM under a non-extractable WebCrypto key in IndexedDB
    (`src/renderer/src/extension-key-crypto.ts`), which defeats reading the profile
    but not code running inside it. An extension cannot reach an OS key store at
    all; full parity would need a native-messaging host. If a new platform is added,
    it must map to one of these modes and say so — a platform whose protection is
    not describable here does not ship the AI features.
13. **The live AI model catalog is parity-identical by construction.** Fetch,
    TTL and merge logic live once in `src/shared/ai-model-catalog.ts` (same rule
    as the chat core); only the cache location differs — desktop persists it in
    `pdfx-state.json` (main process, `ai:refresh-models` IPC), the extension in
    `chrome.storage.local` (`extension-ai.ts`). The plain-web preview is
    keyless/mock-only, so it has no catalog to fetch (`aiRefreshModels` no-ops).
    Curated-list maintenance is platform-neutral: `docs/MODEL-UPDATE.md`.
14. **The compat family (the five hosted services + custom/local endpoints)
    has FULL parity on the extension — a correction.** An earlier version of
    this point claimed user-typed endpoints were CORS-dependent there; that
    was wrong: the manifest already carries `host_permissions` for
    `http://*/*` + `https://*/*` (required for the PDF-viewer takeover), and
    host permissions exempt extension-page fetches from CORS for every host —
    typed-in ones included. The one residual seam is server-side: a server
    that itself rejects foreign `Origin` headers (Ollama honors
    `OLLAMA_ORIGINS`, but its defaults allow extension origins; LM Studio has
    a CORS toggle for browser use). Such a rejection surfaces as the named
    `ai-endpoint-unreachable` error, never something cryptic.
15. **The extension must ASK for local-file access; the desktop app just has
    it.** Reading a `file://` PDF needs Chromium's «Allow access to file URLs»,
    which is not a manifest permission: it lives on the extension's details
    page, only the user may flip it, and a store install always arrives with it
    off. Nothing in the install flow can request it, so the extension asks in
    words — one tab at install (only when the browser confirms the access is
    missing, never on an update), a dismissible card on the welcome screen, and
    the fix instead of the error when a local PDF fails to open (the named code
    `ext-file-access`). The desktop app has no equivalent state and shows none of
    this: the probe returning "cannot tell" is treated as granted precisely so
    the shared renderer stays silent everywhere else. Settings address is
    per-browser (`edge://` vs `chrome://`); see `docs/BROWSER-EXTENSION.md` and
    `npm run test:file-access`.

15. **Password-protected documents open, and annotate, on every platform — with
    two named exceptions.** The unlock prompt lives in the renderer (pdf.js is
    what refuses the bytes), so all three targets share it. Where they differ is
    only in where the password is then kept: desktop hands it to main over
    `doc:unlock` because the write engine opens the draft there
    (`src/main/doc-passwords.ts`, memory only, dropped when the draft is
    discarded); the browser and extension keep it beside the bytes in
    `annotation-engine-browser.ts`, since their engine is already in the
    renderer. Nothing is ever persisted, on any platform — re-opening a locked
    document asks again. The two exceptions, both platform-independent:
    **printing** a locked document (`pdf-print-encrypted`) — Electron prints
    through Chromium's own PDF plugin in a hidden window and there is no way to
    hand it a password, so it says so instead of hanging; and **annotating a
    locked document over 150 MB** (`append-encrypted`) — that size routes to the
    incremental appender, which writes object bytes with plain Node and has no
    cipher. Reading a locked file of any size works everywhere. Covered by
    `npm run test:password` on all three OSes.

16. **Signature stamps work everywhere; over 150 MB they do not.** The saved
    signature lives in the renderer (`src/renderer/src/signatures.ts`,
    localStorage, same as the tool preferences), so all three targets behave
    identically — including the pad, which accepts mouse, pen and finger. The
    one divergence is by document SIZE, not platform: above 150 MB writes route
    to the incremental appender, which builds annotation dictionaries by hand
    and has no image encoder, so a stamp is refused there with
    `append-no-image` while every other mark still works. Reading a document's
    EXISTING digital signatures is likewise uniform — and uniformly limited: we
    report that signatures are present and what they say about themselves
    (`getSignatures`), and never whether they are valid, which would need a
    PKCS#7 parser and a trust store. The UI says so in words rather than
    implying a check we did not do. Covered by `npm run test:signatures` (CI,
    all three OSes) and `npm run test:signature-stamp` (desktop session).

17. **The detached assistant is a real second window on the desktop and a
    separate tab in the browser/extension.** The chat panel's «Åpne i eget
    vindu» hosts the assistant for one document in its own surface
    (`AssistantApp.tsx`, mounted when the page URL says so —
    `parseAssistantTarget` in `shared/viewer-url.ts`). Desktop opens a frameless
    `BrowserWindow` with its OWN remembered bounds (`state.assistantWindow`,
    never the main window's key); the extension opens a `viewer.html` tab in
    assistant mode and dev:web a second browser tab — web content cannot own
    app windows, the same adaptation as «new window». Citation clicks are
    relayed to whichever window SHOWS the document: through main on desktop
    (`assistant:jump`, routed via the same openDocs map as the annotation
    broadcast, and main also raises the target window), over a
    `BroadcastChannel` between same-origin tabs otherwise — where the receiving
    extension tab pulls itself forward via `chrome.tabs.getCurrent`/`update`
    (no «tabs» permission needed, and that permission stays forbidden). A tab
    cannot be raised by its SENDER outside Electron; the ack tells the
    assistant somebody showed it, and a missed ack becomes the «Åpne
    dokumentet» toast. Chat history is the same shared localStorage store on
    every platform (panels refresh on the `storage` event; simultaneous writes
    stay last-write-wins). A detached assistant re-asks an encrypted
    document's password — nothing is persisted, per §15. Covered by
    `npm run test:assistant` (desktop session) and the URL forms by
    `npm run test:viewer-url` (CI).

18. **Zotero-awareness starts from the file's path, so each platform sees what
    its file identity exposes.** A document whose path matches Zotero's storage
    layout (`…/storage/<8-char KEY>/file.pdf`) is Zotero's by construction;
    any other local path is matched by filename against the library's
    attachment list from the local API — LINKED attachments, fetched once per
    session and indexed (both in `shared/zotero.ts`; a linked file therefore
    shows its Zotero UI only while Zotero runs with the API on). Either gets
    a Zotero section in the save menu (reveal the item via `zotero://select`,
    copy a citation/reference fetched from Zotero's local API on
    `127.0.0.1:23119`) and a «Vis i Zotero» row in the tab context menu.
    Desktop: full support — HTTP runs in MAIN (the local API's CORS behaviour
    is undocumented), and the `zotero://` URL is built in main from a validated
    8-char key per the `shell:open-external` rule. Extension: identical for
    PDFs opened by navigating to a `file://` URL — storage folder or linked
    file alike — the viewer page fetches `127.0.0.1` itself (CORS-exempt via the manifest's host
    permissions, the same fact as §14) and hands `zotero://` to the browser's
    own external-protocol prompt (browser-dependent; if a browser refuses
    protocol navigation from extension pages, that one row hides there).
    `fsa:`-picked files expose only a basename and http(s) PDFs are not local
    files, so they show no Zotero UI — a File System Access limitation, not a
    closable gap. dev:web: none (no real paths). Zero-UI-when-inapplicable is
    the parity invariant, the same shape as §10. The mapping (path → key →
    citation, error codes, caching) is shared logic covered keylessly by
    `npm run test:zotero` (CI).
    **The DOI reserve is platform-free by construction.** A document with no
    RESOLVED Zotero record (any non-Zotero file; a Zotero storage path while
    Zotero is off) whose metadata or first two pages carry a DOI gets a
    «Referanse» section instead: the DOI shown, one row that fetches the
    reference from doi.org on click (Crossref/DataCite content negotiation —
    the reference in the chosen style, BibTeX, and the in-text form applied
    from the CSL fields per style family), then the same three copy rows as
    the Zotero section. The style is one setting (`citationStyle`, eight
    curated CSL ids in `shared/citation-style.ts`) shown as a picker in
    whichever section holds the citation; both platform clients accept only a
    curated id and read anything else as APA. Detection
    is pdf.js text in the renderer (`doi-detect.ts`) and so identical
    everywhere, including `fsa:` files and http(s) PDFs in the extension; the
    lookup runs the one shared client (`shared/doi.ts`) from main on desktop
    and from the page in the extension (doi.org and both agencies answer
    `Access-Control-Allow-Origin: *`). dev:web: detection runs, but its
    plain-web save menu holds print alone, so no section renders there. It
    is the app's one network call outside the AI providers and the update
    check, which is why it is a click and never automatic. Covered keylessly
    by `npm run test:doi` (CI).

19. **The extension's takeover of web PDFs has an off-switch; the desktop has
    nothing to switch.** «Åpne PDF-er fra nettet her» in the gear menu renders
    on the extension alone: off, http(s) navigations go wherever the browser
    was set to send them (its own reader, or a download) and only `file://`
    documents open here (`extension-takeover.ts`, `background.ts`; the flag
    lives in `chrome.storage.local`, not in `Settings`, because no other
    platform has the concept). The desktop equivalent is the OS file
    association, which is already the user's own choice — so no row there is
    the parity, not a gap. Asked for by a user whose browser was set to
    download a batch of articles and got them opened instead (issue #16).
    Covered by `npm run test:file-access` (CI).

20. **The right-click menu for text is the desktop's own; the browser targets
    keep the browser's.** Electron ships no context menu at all, so every
    surface without a menu of its own (the assistant's answers, settings, the
    library, a comment's textarea) was selectable but uncopyable by mouse.
    `TextContextMenu` (mounted in `main.tsx`, `isElectron` only) offers
    Kopier / Klipp ut / Lim inn / Marker alt wherever no surface has already
    preventDefaulted the click — the pages, the tab strip and the sidebar
    header keep their menus, so one right-click never opens two — while the
    page menu stays open when the chat is right-clicked and copied. dev:web and
    the extension render nothing: the browser's menu is already there and
    knows more (search, inspect, spell-check), so drawing ours over it would be
    the divergence. Keyboard copy (Ctrl/Cmd+C) works identically everywhere.
    Covered by `npm run test:text-menu` (desktop session).

21. **The portable Windows zip is the installer without the install** (issue
    #17, 2026-09-08). Same win-unpacked tree, zipped per arch (a zip cannot
    pick the arch at install time the way the universal NSIS does), for
    machines where nothing may be installed, USB sticks, and people who want
    nothing in the registry. It is a secondary offer: the release table lists
    it under the installer, the README and the landing page carry it in small
    print, the stores never. What differs, all of it a consequence of nothing
    being installed: (a) **state lives in `data/` beside the exe**
    (`src/main/portable.ts` moves `userData` + `sessionData` there before any
    path is read — the state file, drafts, the single-instance lock all
    follow), so the folder moves as a whole; if that folder cannot be created
    the default `%APPDATA%` location stands. AI keys are still DPAPI-bound to
    the Windows account and do not travel to another machine — same rule as
    the installer, said plainly in the README. (b) **No file association, no
    «Åpne med» row** until the user browses to the exe once — the installer's
    registration is the thing that was skipped. (c) **Detect-only updates**:
    `NsisUpdater` would download the Setup exe and run it on quit, turning the
    portable copy into an install nobody asked for, so the build takes the
    macOS path (`initManualUpdates`, channel `download`) and the notice links
    the releases page. Detection reads the disk, not an env var — the NSIS
    uninstaller sits beside an installed exe and never beside an extracted one
    (`isPortableExtract` in `src/shared/update-channel.ts`, covered by
    `npm run test:update-channel`). Nothing else differs — the renderer does
    not know it is portable.

22. **A tab dragged by the MOUSE drags as a FILE on the desktop; touch, pen
    and the web preview keep an in-window drag.** For a mouse drag with the
    left button down the strip cancels its HTML5 drag and has main run
    `webContents.startDrag` with the document's path (`tab:drag-file`), so
    the tab lands wherever a file can — another PDF Scholar window (through
    its ordinary file-drop handler), a browser's upload field, an e-mail, a
    folder. The receiving window reports `file:drop-landed`, and only that
    report closes the source's tab (the draft travels by path in main, as
    before). Mouse only because the OS drag loop ends on that button's
    release and without one never returns — main froze for good under a
    synthetic dragstart (2026-09-17) — and Electron has no API to check the
    button, so the strip's pointerdown record is the whole guard (the
    DragEvent's own `buttons` is 0 in Chromium — never gate on it). Touch,
    pen and Ctrl+drag (Cmd+drag on macOS) keep the HTML5 drag and the cursor
    hit-test (`tab:drop-at-cursor`: another window merges, the desktop tears
    off into a new window, the source is a no-op) — the desktop gestures of
    before; the modifier is how a mouse asks for them, and a finger has no
    way to drag a tab out of the app. The modifier is Ctrl and not Shift
    because Chromium starts no drag from a Shift+mousedown (it extends the
    selection instead), not Alt because Alt+drag moves the window on several
    Linux desktops, and Cmd on macOS because Ctrl+press is the context-menu
    click there — the one per-platform difference in the gesture. In `dev:web` neither
    exists: reorder and drag-to-split inside the window work and a release
    answers `'same'`. The extension has no tab strip at all (each document
    is a browser tab), so the SIDEBAR'S DOCUMENT ROW stands in for the tab
    there (`src/renderer/src/doc-drag.ts`, `test:doc-drag`): a web page
    cannot start an OS file drag, but Chromium's `DownloadURL` drag type
    turns the drop into a file where the OS delivers files — a folder, the
    desktop, Outlook — from a `blob:` of the bytes we hold, so it works the
    same for a URL-, `file://`- and picker-opened PDF, online or not. **Not
    into a web page in the same browser** (ChatGPT's upload field, a webmail
    composer): Chromium hands its own drag to its own pages as an internal
    marker with no file in it — verified 2026-09-21, the drop sees
    `chromium/x-drag-id` and `files.length === 0` — and a web page has no way
    to originate a real-file drag (a File without a path is dropped from the
    drag data). The desktop's tab drag carries a real path and so lands in
    those fields; here the route is Explorer first, then the field. This is
    the one thing the desktop drag does that the extension's cannot. What travels is the document as LAST SAVED (as loaded before any
    save), like the desktop's file on disk; an unsaved draft stays behind on
    both. The tab strip's private MIME rides along, so another PDF Scholar
    tab opens the dropped document (its own row over itself is a no-op), and
    there is no `text/plain` on either platform. Being an HTML5 drag it has
    no OS drag loop to wedge, so finger and pen drag it too — the one place
    the extension is AHEAD of the desktop's mouse-only file drag. Hand
    checked on Windows/Edge 2026-09-21: Explorer receives the file from the
    `blob:` URL, also from the `<button>`; the same-browser web drop does not
    (above). Very large blobs remain a hand check.
    **macOS, unverified:** Electron's native drag may
    return before the drop there, in which case the landing report finds no
    drag in flight and the source keeps its tab — a copy instead of a move,
    never a lost tab. With the mouse, tear-off into a new window is the tab
    menu's «Flytt til nytt vindu», and dropping a tab on the desktop does
    what dropping a file does (Explorer copies it).

23. **XFA forms open read-only, identically everywhere — and that is the
    whole feature.** A dynamic XFA form (Adobe LiveCycle: `/NeedsRendering`,
    an `/XFA` stream, no AcroForm fields) is laid out from its XML by pdf.js
    (`enableXfa` in `src/renderer/src/pdf-doc.ts`, the same engine Firefox
    shows these with) and mounted as HTML where a page normally has its text
    layer (`src/renderer/src/xfa.ts`, `.xfa-host`). Reading, search, text
    selection and copy, and the assistant's text all work; a toolbar badge
    («XFA-skjema») says what does not. Uniform limits, by design and not by
    platform: **no filling, no marks, no saving** — the pages on screen are
    not PDF pages (the file holds one blank «Please wait…» page), pdf.js is
    the only engine that could write XFA data back and pdf.js never writes in
    this app, and XFA itself was deprecated in PDF 2.0. Every path that would
    arm a tool or create a mark refuses with `viewer.xfaToolsOff`, per pane
    (a form in the split column beside a paper keeps its own refusal).
    Thumbnails, presentation mode, the assistant's page images and printing
    see the placeholder page, since all four are rasters of the PDF page.
    Static XFA forms (an AcroForm twin, no `/NeedsRendering`) are untouched
    and keep rendering from their PDF pages. Chrome and Edge do not open
    dynamic XFA at all (Edge only behind `PDFXFAEnabled`), so this sits
    above the interop bar rather than at it. Covered by `npm run test:xfa`
    (CI, all three OSes), which also pins that sample.pdf opens identically
    with the flag on.
24. **«Kopier bilde» captures identically everywhere; only the two exits
    differ.** The marquee, the outlined image regions, the crop's render scale
    and the preview bubble are all renderer code
    (`src/renderer/src/image-export.ts`, `image-regions.ts`,
    `components/SnipOverlay.tsx`, `components/ImageExportPopover.tsx`), so a
    figure comes out byte-identical on every platform — including in the split
    column's other document, which renders from the page under the pointer and
    is named after ITS file. What differs is where it goes. **Clipboard:**
    Electron writes it from main through `nativeImage` + `clipboard.writeImage`
    (`clipboard:write-image`), which needs no user activation and lands a
    CF_DIB on the Windows clipboard so Word and PowerPoint paste a picture; the
    browser and the extension have no main process and run
    `navigator.clipboard.write` with a `ClipboardItem`, returning false when
    Chromium refuses (the bubble then stays up and says to save instead). The
    renderer never calls the async clipboard API on the desktop: the crop is
    rendered asynchronously, and by the time there are bytes the transient
    activation Chromium wants is usually gone — it would fail on exactly the
    documents that took longest to render. **Saving:** desktop gets the native
    save dialog (`file:save-text`, which already writes bytes verbatim and
    derives its filter from the extension); the browser and the extension get a
    download under the same name (the extension inherits the base bridge here —
    the File System Access picker is reserved for the PDF itself). Nothing
    about the picture changes between them.
25. **The ChatGPT-plan sign-in happens on the desktop; the extension borrows
    it (experimental).** Provider `chatgpt` runs the assistant on the reader's
    own ChatGPT plan through OpenAI's «Sign in with ChatGPT» for open-source,
    locally run apps (a preview; developers.openai.com/siwc). Each install
    registers itself at the first sign-in and gets a client id per account
    (`src/main/chatgpt-oauth.ts`; the ids and this host's own are in the state
    file's `chatgptClient`), and requests go to the public
    `api.openai.com/v1/responses` with the access token as the bearer
    (`src/shared/ai-chat.ts`). Until 2026-12-23 it was Codex CLI's client and
    backend; that sign-in is removed at start and the reader is simply not
    signed in. The redirect is a port on `127.0.0.1`, and only a process that can
    listen on one receives it; an extension page cannot. So the extension never signs in itself: it uses the
    INSTALLED desktop app's sign-in through Chrome/Edge native messaging
    (`src/shared/native-host.ts` has the design, 2026-11-01). The browser starts
    the app on demand — it need not be open — as a windowless host that runs
    the request with the same `runProviderChat` and streams the deltas back
    (`src/main/native-host.ts`); no token, refresh or access, reaches the
    extension. Two steps, because Electron writes `\r\n` on stdout before any
    code runs and the browser reads the first four bytes as a length: the
    manifest names a launcher (resources\native-host\pdf-scholar-host.cmd on
    Windows; a shell script in userData/native-host on macOS/Linux) that runs
    the app in Node mode on a relay (`src/main/native-host-relay.ts`), which
    starts the app again as the host and drops everything before its ready
    marker. The sign-in bundle lives outside the state file, in
    userData/chatgpt-plan.bin (`src/main/chatgpt-store.ts`), and both
    processes renew it under one file lock (`src/main/chatgpt-renew.ts`,
    `file-lock.ts`) — the refresh token rotates, and two renewals from one
    bundle would leave the loser with a spent token that reads as signed out.
    The installed app writes the manifest and, on Windows, one HKCU key per
    browser at every start (`src/main/native-host-register.ts`; the NSIS
    uninstaller takes the keys back). It admits the two store IDs and any ID in
    userData/native-host-origins.json, where `npm run ext:local` puts the
    unpacked build's. The extension asks for `nativeMessaging` as an OPTIONAL
    permission from the «Bruk innloggingen fra skrivebordsappen» click, so no
    install-time warning changed; «Koble fra» gives it back and leaves the
    desktop's sign-in alone. One Chromium rule bit v0.82.0 the day it shipped:
    a context's `chrome.runtime` is built once, from the permissions held
    then, so the page that asks never gains `connectNative` — the request
    resolves true and the method stays undefined until a reload, which the
    extension read as «denied» right after the reader had allowed it (measured
    in Edge 2026-11-02). `extension-ai.ts` therefore reaches the method
    through a hidden frame of our own origin (`host-frame.html`), opened after
    the grant and kept for the page's life; a reloaded page has it directly.
    What does not work, by name: no app or the
    **Microsoft Store build** (its registry writes are virtualized and its
    executable cannot be started by another program — `ai-chatgpt-host-missing`,
    as for the MCP server), an unpackaged dev run (not registered), Linux
    without a keyring (the bundle lives in the app's memory only — the host
    finds none, `ai-chatgpt-desktop-signed-out`), a desktop not signed in
    (same code), the permission refused (`ai-chatgpt-host-denied`), versions
    that disagree on the protocol (`ai-chatgpt-host-outdated`). The web
    preview still reports `chatgpt.supported: false` and answers
    `ai-chatgpt-login-unsupported`. Every other surface — request shaping, the
    quote contract, citations — is the OpenAI Responses path unchanged, so
    nothing else differs but two: the model menu's warning on a model the plan
    lacks is the desktop's (only it can ask OpenAI for the account's list), and
    so is choosing among accounts. The sign-in is a preview OpenAI can change;
    the API-key provider stays the route that works on every platform. Covered
    by `npm run test:ai-chat` (address, headers, `store: false`, the fields a
    plan refuses, the named failures), `npm run test:chatgpt-signin` (the whole
    flow against a scripted OpenAI) and `npm run test:native-host` (framing, the relay, the
    manifest/registry/launchers, two processes renewing one bundle); a
    signed-in plan joins `npm run test:live`. The extension end to end in
    Edge is a hand check (docs/BROWSER-EXTENSION.md).
26. **A document's attachments open on the desktop; the browser targets
    download them.** Files embedded in a PDF — the catalog's `/EmbeddedFiles`
    and FileAttachment paperclips — are listed identically everywhere (the top
    of «Innhold», the «N vedlegg» toolbar chip, a bubble on the paperclip), from
    the same pdf.js reading (`src/renderer/src/attachments.ts`). What differs is
    the exit, because a web page cannot start a program: the desktop's «Åpne»
    opens a PDF attachment as a new tab here and an allow-listed type in the
    system's own program, from a temp copy that inherits the document's Mark of
    the Web (Windows; macOS's quarantine attribute and Linux have no equivalent
    we write — pure-JS rule, no native module); «Lagre …» is the native save
    dialog. The extension and the web preview offer «Last ned» instead — the
    browser marks the download as from the web itself, and its own download UI
    opens it — and that includes a PDF attachment: a blob-URL tab would be a
    document with no name and no file to save back to, where a download is a
    real file the extension then opens with both. «Lagre alle» picks a real
    folder on the desktop and in the extension (the directory picker); the web
    preview downloads the files one by one. Covered by `npm run test:attachments`
    (rules + reading) and `npm run test:attachments-desktop` (main's handlers).

27. **The .pdf FILE icon is the desktop's, and changeable on Windows installs
    only.** Issue #26: with PDF Scholar as the default reader, every PDF in a
    folder wore the app logo, which read as branding rather than a file type.
    The installers now register a document icon of their own
    (`scripts/pdf-document.svg` → `build/pdf.ico` for NSIS, `build/pdf.icns`
    for the macOS document type; electron-builder picks both up by name —
    red fold and red lines, red being the file type's colour everywhere). The
    gear menu's «Filikon i Utforsker» — three document colourings, each with
    or without the app's mark (the five non-default variants ship via
    `extraResources` to `resources\file-icons\`), the app
    logo, or an icon of your own (an .ico, or a square .png that main packs
    into one at 16/32/48/256 — only the sizes the source fills without
    upscaling) — rewrites the ProgId's `DefaultIcon` under
    `HKCU\Software\Classes`
    (`src/main/file-icon.ts`, via `reg.exe`, refreshed with `ie4uinit -show`)
    and is re-applied at startup because every upgrade rewrites it. The row is
    absent where the key is not ours to write: the **portable zip** registers
    no association; the **Store/MSIX** build's associations are virtualized
    and, since electron-builder's manifest carries no per-file-type logo, that
    build keeps the app icon on files until a custom manifest extension is
    verified; **macOS** document icons live inside the bundle (the shipped
    `.icns` applies, nothing to change at runtime); **Linux** gets the
    desktop's generic document icon (electron-builder: not supported); the
    **extension** has no files — there the same row is «Ikon på fanen», the
    icon on the BROWSER TAB (`src/renderer/src/tab-icon.ts`, Emil
    2026-10-09): the six variants from the same renders (16/32 px copies in
    `src/renderer/src/assets/tab-icons/`), the app logo (the default — the
    extension icon the tab always wore), or a square picture of 16 px or more,
    kept inline in settings as a 64 px PNG since there is no file to point
    at. The desktop has no browser tab and keeps the Explorer row. Covered by
    `npm run test:file-icon` (CI).

28. **The library's grid of first pages draws a missing picture from a LOCAL
    file only.** Issue #28: «Nylig lest» as a grid of first pages, identical
    everywhere — the viewer pictures page 1 of the document it has open
    (`src/renderer/src/recent-thumbs.ts`, only while the grid is chosen), and
    the grid draws, once, the entries opened before that. The drawing reads
    the file again, and that is where the platforms part: desktop recents are
    all files on disk (`recent-thumbs:read` in main, ≤ 50 MB, never through
    `loadPdf`, which would file the document as just opened); the extension
    reads back only a `file://` recent (`thumbReadableInExtension`) — a URL
    would be downloaded again, possibly from behind a login, and a picked
    (`fsa:`) file needs a permission only a click can grant. Those keep a
    placeholder until they are next opened, which takes the picture the
    ordinary way. Storage differs by backend only: files beside the state
    file on the desktop (`src/main/recent-thumbs.ts`), IndexedDB in the
    extension (`src/renderer/src/extension-recent-thumbs.ts`;
    `chrome.storage.local` is JSON and shares its 10 MB with the keys), none
    in the web preview, which has no recents. Covered by
    `npm run test:recent-thumbs` (CI) and `npm run test:recents-grid` (desktop).

29. **Pinned tabs and the restored session are the desktop's; the browser keeps
    its own.** (issue #29, 2026-10-10) The desktop's tab strip pins tabs and
    reopens each window's tabs at launch (the rules in `src/shared/session.ts`,
    main's per-window record in `src/main/index.ts`). The extension shows one
    document per browser tab and has no strip of its own, so the browser's own
    pinning and «continue where you left off» do that job there — and the gear
    menu's «Åpne fanene fra forrige gang» is absent. The library's pin, remove
    and three grid sizes are identical everywhere (`src/shared/recents.ts`), with
    one desktop footnote: removing an entry leaves the OS's own recent-documents
    list (the Windows Jump List, the macOS Dock menu) alone, because Electron can
    only clear that list whole. The library's folders and search (2026-12-11,
    `src/shared/library-folders.ts`) are identical everywhere too: the folders
    live in the state file on the desktop and in `chrome.storage` in the
    extension, and both stores apply every change through the same rule.
    «Bla side for side» is renderer-only and
    identical everywhere. The strip's own ways in (2026-10-28) are the
    desktop's for the same reason: the sideways-scrolling strip, «Alle faner»
    with its search on Ctrl+Shift+A and Ctrl+1–9 — the browser has its own tab
    search and numbered tabs on the very same chords. Ctrl+Shift+C (copy the
    document's path) is desktop-only too: in Edge and Chrome it is the
    browser's element picker, and the extension's document menu carries
    «Kopier sti» instead. Tab groups (2026-10-29, `src/shared/tab-groups.ts`)
    are the strip's too: Edge and Chrome group their own tabs, and an
    extension document is one of those. Covered by `npm run test:session`,
    `test:tab-groups` and
    `test:recent-thumbs` (CI), and by `test:session-desktop`, `test:recents-grid`
    and `test:paged` (desktop session).
30. **A document that changes on disk follows the file on the desktop only.**
    (issue #41, 2026-10-13) main watches every open document's folder
    (`src/main/index.ts`, «Files changing on disk»), waits for the write to
    finish and ignores its own saves; `App.tsx` reloads a clean tab in place
    with a notice and offers a tab with unsaved marks the reload in a bar. The
    extension reads a `file://` or `http(s)://` URL once and has no watcher to
    hand it — Chromium exposes none for either — so there a changed file is
    re-opened by hand (the tab's reload), exactly as Edge's own viewer has it.
    `onFileChangedOnDisk` is a no-op in `bridge.ts`. Covered by
    `npm run test:disk-reload` (desktop session).

31. **The AI conversation history is parity-identical by contract; only the
    store underneath differs.** (issue #46, 2026-10-22) Every platform keeps
    every conversation a document has had — nothing evicted — and the panel's
    history view searches across all documents and opens another document on
    a conversation picked there. The contract is `PdfxApi.getConversations` /
    `setConversations` / `listConversations` / `onConversationsChanged`, the
    rules `src/shared/chat-history.ts`. Desktop: one JSON file per document
    under `userData/chats` (`src/main/chat-history.ts`), other windows told
    over IPC. Extension: an IndexedDB record per document
    (`src/renderer/src/extension-chat-history.ts` — chrome.storage.local is
    capped at 10 MB and a conversation carries page images), other tabs told
    over a BroadcastChannel. dev:web: localStorage, the `storage` event.
    What the old localStorage store held (ten per document, thirty documents)
    is imported once on first read (`chat-store.ts`). One genuine
    divergence: a conversation picked for a document that is not open opens
    the document as a TAB on the desktop (App's `openPath`) and in the
    detached assistant or the extension as a new window/tab (`newWindow`) —
    the handoff itself (`pdfx-open-conversation` in localStorage) is the same
    everywhere. A document opened with a password has its conversations
    stored without images on every platform (the renderer strips them before
    the one write path; desktop's main strips them again when it holds the
    password). The cross-document list never reads the images either:
    desktop's main keeps a summary per file, re-read only when the file's
    mtime or size changes; the extension writes a summary record beside each
    document in the same IndexedDB transaction (database v2; v1 records get
    theirs on the first listing). Covered by `npm run test:chat-history`
    (rules + desktop store).

32. **A moved or renamed file keeps its records on the desktop and for a
    `file://` document in the extension; a URL and a picked file do not.**
    (issue #46, 2026-10-22) The rule (`src/shared/doc-identity.ts`) moves a
    path's conversations, bookmarks, position and pinned recents entry to the
    new path of a document with the same /ID[0] — but only from a path whose
    file is known to be GONE. Desktop asks the file system. The extension can
    know that only for a `file://` URL with file access granted (a fetch that
    fails); an `http(s)` URL that fails may just be offline, and an `fsa:`
    handle needs a gesture to read, so both read as present and nothing moves
    from them. dev:web cannot tell at all and never rebinds (`docIdentity`
    resolves `[]` in `bridge.ts`). Covered by `npm run test:doc-identity`
    (rule + /ID[0] through both save paths) and `test:identity-desktop`.
    The library's «Dokumenter som ikke finnes lenger» (`goneDocuments` /
    `forgetDocuments`) uses the same «gone»: on the desktop every absolute
    path main keeps anything for, in the extension a `file://` path with
    file access, in dev:web nothing (the row reads «Alle dokumentene finnes»).
    Forgetting is bookkeeping and identical everywhere — conversations,
    position, bookmarks, fingerprint, recents entry and picture — and never
    touches a draft with unsaved marks. The rest of the «Samtaler» view
    (search, reading, the other three tidyings, Markdown/JSON export through
    `saveTextFile`) is the same renderer code on every platform. The search
    over every document runs where the store is: in main on the desktop
    (`chats:search` over its cached summaries — a window receives the hits,
    never the text of every conversation), in the page itself in the
    extension and dev:web, where the store already lives. The library's
    badge, sort, filters and the source chip that opens its document on
    the cited passage are renderer code, identical everywhere; the
    «Filen finnes ikke» tag reads the same «gone» as above, so dev:web never
    shows it. Attaching earlier conversations and local files as context
    (the composer's paperclip, `src/shared/conversation-context.ts` and
    `src/shared/file-context.ts`) is renderer code too, identical
    everywhere: the blocks ride in the system prompt of whichever provider,
    a file is read in the renderer (a PDF through pdf.js, a text file as
    text — no main-process path, so the extension has it the same), and
    «Bekreft før deling» counts an attached conversation's document like
    the open one and names each attached file.

33. **AI tools outside the app (MCP) reach the desktop's notes only; every
    platform has «Kopier for KI».** (2026-10-29) The MCP server
    (`src/main/mcp-server.ts`, setup in `docs/MCP.md`) is a process an AI
    tool starts on its own — the app's executable with
    `ELECTRON_RUN_AS_NODE=1` on a script main keeps in `userData/mcp` — and
    reads two stores in userData: the conversations and each document's
    notes (`userData/notes`, written by the viewer as marks settle,
    `src/shared/research-notes.ts`). An extension has no process another
    program could start and no such folder, so `setDocNotes` is a no-op
    there and in dev:web, `mcpStatus`/`mcpPolicy` answer null, the
    settings menu offers no «KI-verktøy» entry and the Merknader tab draws
    no «Deles med KI-verktøy» line; nor is the quiet pass over the recents
    run (`notesBackfillTargets` answers []). What may be shared — one
    switch per tool (Claude, Codex, other), all off until the reader turns
    one on, and the documents and folders kept out — lives in the state
    file's own `mcp` key (`shared/mcp.ts`), which the server reads on every
    call; a folder kept out compares without case on Windows and macOS and
    with it on Linux, as their file systems do. Codex's config.toml lives
    under `CODEX_HOME` or `~/.codex` on every OS alike. The Merknader tab's «Kopier for KI» is renderer code and
    identical everywhere (the extension reads its conversations from
    IndexedDB like the panel does). Within the desktop: Windows (installer
    and portable zip), macOS and Linux connect alike — on Linux the
    AppImage's own path is what a tool is told to start (`APPIMAGE`), since
    the mount it runs from moves on every launch. The **Microsoft Store
    build cannot connect**: an MSIX app has no execution alias another
    program could start, and its userData is virtualized away from the path
    the entry would name; the group says so instead (`mcp-unsupported`).
    Claude Desktop is found at `%APPDATA%\Claude` and in an MSIX install's
    virtualized copy, `~/Library/Application Support/Claude` on macOS and
    `~/.config/Claude` on Linux. Covered by `npm run test:research-notes`
    (rules, store, the four tools, the config merge, the bundled script
    over stdio by Node and by Electron in Node mode) and
    `test:notes-desktop` (the real app writing a record the shipped script
    then finds).

34. **The AI's default answer language reads the OS's language list on the
    desktop and the browser's in the extension.** (2026-10-30, issue #75)
    The answer-language rule itself is renderer code and identical
    everywhere (`src/renderer/src/ai.ts`): the reader's own words decide
    where they typed, and a chip, the summary or the passage search fall
    back to a default (`src/shared/answer-language.ts`) — the interface
    language, or the system's first language when the interface is English
    only because we have no dictionary for it. «The system» is
    `app.getPreferredSystemLanguages()` on the desktop (`systemLanguages` in
    `PdfxApi`), which also names a language Chromium ships no translation
    for, where `navigator.language` already reads en-US; a page cannot ask
    the OS, so the extension and dev:web read `navigator.languages` — the
    list the reader set in Edge or Chrome, whose first entry is the
    browser's own interface language. Covered by
    `npm run test:answer-language`.

35. **The reading font's «Velg …» list comes with no dialog on the desktop
    and behind the browser's one prompt in the extension.** (2026-10-27,
    `docs/TYPOGRAPHY.md` § 5) Both ask Chromium's Local Font Access API
    (`queryLocalFonts`) from the same renderer code, on that click only.
    Electron passes it through with no permission handler in main and no UI;
    Edge/Chrome show their own permission bubble, named after the extension,
    once per origin — a Block there comes back as an empty list, which the
    renderer reads through the permission state and answers with the common
    faces that measure as installed plus one hint line. The chips under the
    field as the name is typed share that list but never prompt: Chromium's
    list where the state already reads granted (the desktop; the extension
    once allowed), the measured faces otherwise. dev:web on localhost gets
    the browser's prompt like the extension; on any origin without the API
    the button is not drawn and the chips are the measured faces. The typed
    name — the baseline — is identical everywhere.

36. **«Name on annotations» starts filled in on the desktop only** (Simen's
    wish, 2026-11-23; `src/main/system-user-name.ts`, rules in
    `src/shared/annot-author.ts`). On a profile's first start main asks the
    system who is reading — on Windows the name Office signs Word comments
    with, then the local account's full name, then the login name; macOS
    `id -F`; Linux the GECOS field — and puts it in the field ONCE: a name
    already typed is kept, and a field cleared afterwards stays empty. The
    extension has no way to ask (no permission names the OS user) and dev:web
    neither, so there the field starts empty as before. Typing a name works
    identically everywhere.

37. **«Les sammen» — an AI tool pointing at a passage in the running app —
    is desktop-only, and how the window comes up is measured on Windows
    alone.** (2026-11-24; `src/shared/tool-bridge.ts`,
    `src/main/tool-bridge.ts`.) It rides on the MCP server of §33, so it
    exists exactly where that does: not in the extension or dev:web
    (`onToolRequest` is a no-op there, `toolSessions` answers [], and the
    right panel draws no «Henvisninger» tab), and not in the
    **Microsoft Store build**, which no program can start a server for — main
    never listens there. The app listens on a named pipe on Windows
    (`\\.\pipe\pdf-scholar-bridge-<hash of userData>`) and on a socket
    file inside userData on macOS and Linux (`tool-bridge.sock`; a stale one
    is unlinked before the bind, which the single-instance lock makes safe).
    Bringing the window up: on **Windows** it is made topmost for an instant
    (`setAlwaysOnTop` on, `moveTop`, off), which puts it above the app in
    front without taking the keyboard — measured on Windows 11 against
    Claude's app in the foreground, where `moveTop` + `focus` did nothing
    at all and `isFocused()` still answered true; a minimized window is
    brought back with `showInactive` while it is made unfocusable for that
    moment (`setFocusable(false)` … `true`), since `restore` took the
    foreground and so did a plain `showInactive` in two runs of three — at
    the price of Electron taking the window out of the taskbar and putting
    it back, which can move an unpinned app's button to the end.
    On **macOS and Linux** it is `showInactive` + `moveTop`, which is what
    the APIs promise and has NOT been measured — whether a window manager
    honours it is a hand check on those platforms before the feature is
    claimed there. The MCP server starts the app when it is not running: the
    executable it was itself started with, minus the Node-mode variable (the
    AppImage by `APPIMAGE`); never from a developer run. The portable zip's
    own userData gives it its own pipe. Covered by `npm run
    test:tool-bridge` (the rules, the store, the three tools over a real
    pipe, every OS) and `test:bridge-desktop` (the real app; Windows run).
    The link in an answer is a **Claude Code plugin** of its own, «Show your
    work» (github.com/emilmsh/show-your-work; it replaced the
    `pdf-scholar-buttons` plugin this repository shipped with 0.87.0):
    Claude Code only, in its terminal and in the desktop app's Code tab alike,
    and WINDOWS only for now — it drives Office through COM and starts this
    app's server from its Windows install path. Codex and any other tool get
    the numbers in the answer and the list in the app, which is the whole
    feature without the shortcut.

38. **The unpinned toolbar answers to a pointer in the empty part of the tab
    strip — stays out for it, comes out once it rests there — where the
    system says where the pointer is** (issue #224, `window:pointer` in main).
    The empty part of the tab strip is the window's title bar to the system,
    and the page gets no mouse events there, so main is asked. Windows is
    where that was measured; macOS and X11 answer the same call, not tried.
    **Wayland** tells no program where the pointer is, so there the toolbar
    tucks after its usual wait, and only a rest over a tab or the top of the
    page brings it out. The extension has no title bar of its own:
    nothing to lose the pointer in.
39. **Saving over a read-only file asks first, on the desktop only**
    (PR #235). Windows reads the file's read-only attribute, macOS and Linux
    the owner's write bit; «Save to original» clears it, and nothing else about
    who may read the file changes. The extension writes through the browser,
    which refuses such a file itself.
40. **The command palette offers what its platform can do**
    (`src/renderer/src/components/CommandPalette.tsx`). The same window, the
    same search and the same keys everywhere (Ctrl/Cmd+Shift+P, F1). The
    extension has no tab strip and no shell commands of its own, so those are
    not in its list. In Edge and Chrome Ctrl+Shift+P is also the system's
    print dialog: the extension's page asks for the chord first and stops it
    there, but whether the browser lets go of it is NOT yet tried in either.
    The gear menu's row opens the palette without a key. «Show where it is»
    (`locate.ts`) is offered for what has a control in the window at hand: the
    library has no toolbar, so most rows have no place to show there.
41. **Ctrl+W closes the column in split view, in the app only** (Cmd+W on
    macOS). The column the reader is in goes and the tab stays; with one
    column left it closes the tab. In the extension the browser keeps the key
    for its own tab and the page never gets to answer it: there `s` or the
    column's own button closes the split.

## Tablet trial

Not a shipped target: `npm run build:tablet` writes the renderer to
`dist-tablet/` as static files, to find out on real devices whether reading and
writing with a pen on an iPad or an Android tablet is good enough to build on.
No release carries it and no listing mentions it.

- **Library and saving** (`web-tablet-api.ts`, `web-documents.ts`): neither
  system lets a web page open the same file again by itself, so a document is
  copied into the browser when it is opened and lives there with its marks.
  Marks reach a draft by themselves; Save writes the library's copy, and «save
  a copy» hands the file out. The file it came from is never changed.
- **Pen** (`pen-input.ts`, `pen-select.ts`): the desktop holds the page still by
  hearing the pen before it lands. Only newer iPads report that, so on the rest
  the touch itself is cancelled when WebKit says it is a stylus. What a pen does
  once it is down is the same code as on the desktop.
- **Long press** (`touch-context-menu.ts`): Safari on an iPad sends no
  `contextmenu` for a finger, so the app sends it itself; Android does as
  Windows does.
- **One window**: new window, show in folder and copy path are not offered.
- **Toolbar**: the pen's tools fold last, and the zoom buttons are left out
  since two fingers zoom; they come back when a mouse is used. The layout goes by the system, not by touch, so a
  Surface keeps the desktop's.
- **Browsers**: Safari on iPadOS 18 and later. The build takes pdf.js's legacy
  files and Tesseract without relaxed SIMD for its sake.
- **Missing**: the assistant, printing and updates.
- **Limits**: a page's canvas stays under 16.8 million pixels, and the document
  must fit in the browser's memory.

## Maintenance rules

- **Everything is reachable by finger AND by mouse** (Emil, 2027-01-02):
  nothing may be locked away or vanish because of the input device at hand. No
  button that only hovering reveals, no gesture one of them lacks as the only
  way to something. `test:input-parity` holds the rule in CI, and an exception
  is listed there with its other way.
- **CI is the parity backbone**: `.github/workflows/ci.yml` builds, typechecks,
  engine-tests and packages on windows/macos/ubuntu for every push. A red
  non-Windows job is release-blocking, same as Windows.
- Releases are built by `.github/workflows/release.yml` (tag `v*` → draft
  release with all artifacts). Local `npm run dist` stays Windows-only for dev.
- New keyboard shortcuts are registered in `src/renderer/src/keymap.ts` (never
  as a fresh `e.key` branch): a command id, a label key, and default chords
  written with `mod`. Use a literal `ctrl` only where the Ctrl-on-mac exception
  applies, and say why at the entry.
- `process.platform` checks live in the main process; the renderer uses
  `src/renderer/src/platform.ts`.
- **No new native Node modules** — pure JS/WASM is what makes free
  cross-platform builds (and the MIT audit) possible.
- Paths: main process uses `node:path`; the renderer treats paths as opaque
  strings (never split on `\` or `/`).
- Fonts: every `font-family` stack must end in a generic family and not assume
  Windows fonts exist (Segoe → `system-ui`, Consolas → `monospace`, …).
- Dev scripts may be Windows-only (e.g. `scripts/pack-extension.mjs`); anything
  CI or users depend on must be portable.
- **Nothing in the app may build on what only one system has** (Emil,
  2026-11-25). The first thing that exists on Windows alone is outside the
  app: «Show your work», the Claude Code plugin that opens Word, Excel and
  PowerPoint at a cited passage (github.com/emilmsh/show-your-work). The
  rules that follow from it:
  - The app works the same with and without the plugin, on every system. A
    feature of the app never requires it, and no screen, string or setting in
    the app assumes it is there.
  - What the plugin asks of the app goes through the app's public MCP tools
    (`show_passage` with a caller's `number`, the script's `--session`).
    Those are built and tested for every system, like any other tool — never
    a Windows-only entry point added for the plugin's sake.
  - A capability that can only be built for one system is built OUTSIDE the
    app, or behind one seam with a listed divergence here, and is named as
    that system's wherever it is offered. It is never a silent default the
    other systems fall short of.
  - Before work starts on something that leans on another program (Office, a
    browser, a system service), ask first which systems it can exist on. If
    the answer is «one», it belongs in the plugin, not in the app.
- Review-time check: run the `platform-parity` skill over a diff that touches
  keyboard handling, window chrome, paths, packaging or dependencies.
