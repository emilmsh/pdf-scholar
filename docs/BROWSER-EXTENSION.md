# Browser-extension target

A parallel packaging of PDF Scholar as a Chromium (Edge/Chrome) **WebExtension**,
developed in tandem with the native Electron app. The goal: the same reader and
annotator, but integrated into the browser's own tab system — open a PDF and it
becomes a normal browser tab, exactly like Edge's built-in viewer, only with our
features on top. Set the extension's browser as the default PDF app and
double-clicking a PDF in File Explorer opens it in PDF Scholar instead of the
built-in reader.

This document explains the architecture, what has parity with the native app,
what is deliberately adapted for the browser, and how to build/load it.

## Why this is cheap to maintain alongside the app

The renderer is already platform-agnostic. Every platform call goes through a
single interface, `PdfxApi` (`src/shared/types.ts`), resolved at runtime in
`src/renderer/src/bridge.ts`:

```
             ┌──────────────── shared core (React renderer) ────────────────┐
             │     PdfViewer, annotation overlay, AI, themes, search, i18n   │
             └──────────────────────────┬───────────────────────────────────┘
                                        │  window.api : PdfxApi   (the seam)
        ┌───────────────────────────────┼───────────────────────────────┐
   Electron main/preload         web fallback (bridge.ts)         WebExtension
   (native app)                  (plain-browser dev preview)      (this target)
```

The extension is a **third implementation of `PdfxApi`**, not a fork. The only
renderer additions are new, additive files; `bridge.ts` gained one selection
branch. When a renderer feature is added, both targets get it for free unless it
touches a `PdfxApi` method, in which case the compiler forces both to implement
it.

## Files

| Path | Role |
|------|------|
| `src/extension/manifest.json` | MV3 manifest |
| `src/extension/background.ts`  | Service worker: registers the PDF→viewer redirect rule |
| `src/extension/viewer.html`    | The extension page each PDF tab loads |
| `src/renderer/src/extension-main.tsx` | React entry for the viewer page |
| `src/renderer/src/ExtensionApp.tsx`   | Single-document shell (no in-app TabBar) |
| `src/renderer/src/extension-api.ts`   | `PdfxApi` over `chrome.*` + File System Access |
| `src/renderer/src/chrome.d.ts`        | Minimal ambient `chrome.*` types (no new dep) |
| `config/vite.extension.config.ts`     | Builds `dist-extension/` |
| `config/tsconfig.extension.json`      | Typecheck for the background worker |

`ExtensionApp` mirrors the chrome around the viewer in `App.tsx` (theme
resolution, settings, fullscreen, language). Once the tab-mode work in `App.tsx`
lands, the shared parts are the natural thing to extract into a common
`<AppShell>` so the two shells converge instead of drifting.

## How PDF interception works

> **The parity bar is Edge's own reader.** Whatever the built-in viewer opens, our
> viewer opens; whatever it hands to the download manager, we hand over too; and
> where it *would* have rendered a document that we cannot fetch, the user still
> ends up reading the document — we give the tab back rather than show an error the
> built-in viewer would never have shown. Owner's rule (2026-07-26): "hvis edge
> ikke åpner det, trenger ikke vi heller." Every trade-off below follows from it.

`background.ts` registers dynamic `declarativeNetRequest` rules that redirect a
main-frame PDF navigation to
`chrome-extension://<id>/viewer.html?rawfile=<original-url>`. The rules are
dynamic because the redirect target embeds the extension's own origin, only known
at runtime via `chrome.runtime.getURL`; `regexSubstitution` folds the matched URL
in as the `?rawfile=` param. `extension-api.ts:getPendingPath` reads that param
and the shell opens the document — the same "pending path" pattern the Electron
app uses for a freshly spawned window.

A PDF announces itself in two different ways, and covering only the first leaves
half the web with the browser's own reader:

| | Rule 1 | Rule 2 |
|---|---|---|
| Matches on | URL ends in `.pdf` | response `content-type: application/pdf` |
| Decided | before the request is sent | when the response headers arrive |
| Covers | most direct links, `file://` | arXiv `/pdf/2401.12345`, SSRN `Delivery.cfm`, DOI resolvers, Drive, `?download=1` endpoints |
| Needs | — | Chrome/Edge 128+ (`responseHeaders` conditions) |

**The http(s) half is the user's to switch off.** «Åpne PDF-er fra nettet her»
in the gear menu (extension only; `extension-takeover.ts`, key
`pdfx-web-takeover` in `chrome.storage.local`, absent = on). A browser set to
*download* PDFs rather than view them was being overridden by the redirect with
no say in it (issue #16, a reference tool opening a batch of articles). Off,
rule 1 narrows to `file://` and rule 2 is removed, so web PDFs go wherever the
browser was told to send them while the File Explorer story keeps working; the
worker listens on `storage.onChanged` and re-applies without a restart.
`test:file-access` pins that the worker and the renderer name the same key.

Rule 2 is registered in its own `updateDynamicRules` call and its failure is
swallowed: an older browser rejects the condition outright, and rule 1 must not
go down with it. Chrome evaluates it on the headers and then abandons the body,
so the document is not downloaded twice — but the request *has* reached the
server, which is why rule 2's scope is narrow:

- **GET only.** A PDF that is the answer to a POST cannot be re-fetched by the
  viewer (the body is gone), and the browser's reader renders it fine.
- **Not `Content-Disposition: attachment`.** That response is a download; saving
  it to disk is what the user asked for by clicking the link. It also stays
  openable in our reader afterwards — that is the File Explorer path.
- **`main_frame` only.** A PDF embedded in a page stays with the browser's
  plugin viewer; taking those over is a separate, much larger feature.
- A **single-use signed URL** can be spent by the time the viewer re-fetches it.
  That lands in the escape hatch below.

**Why `rawfile` and not `file`:** `regexSubstitution` cannot percent-encode, so
the document URL lands in the page URL *verbatim*. Read back with
`URLSearchParams` that is silently wrong — the `&` in
`report.pdf?utm_source=chatgpt.com&utm_medium=app` (or in any signed CDN link)
starts a new param and everything after it is lost, and `+` decodes to a space.
The distinct param name marks the value as "verbatim, to the end of the URL".
Links the app builds itself (the address-bar rewrite once a document opens, a
new tab) use the same raw form for any URL — not from necessity but for the
reader: `viewer.html?rawfile=https://emilmsh.github.io/papers/x.pdf` is the one
address the user can read, where the encoded `?file=https%3A%2F%2F…` is not
(and a `file:` URL, which the browser hands over already percent-encoded, would
show `Strøm` as `%25C3%25B8`). Only what the raw form cannot carry — a picked
file's `fsa:` key, a Windows path, a URL with `#` in it — goes into the encoded
`?file=`. A real URL in the address bar (`https://…/x.pdf` while our page shows)
is out of reach: Chromium allowlists `mime_types_handler` to its own PDF viewer,
and `history.replaceState` cannot leave the extension origin. Both forms are
parsed by `src/shared/viewer-url.ts`, gated by `npm run test:viewer-url`.

### Getting the bytes: the second fetch

The redirect discards the browser's own request, so the viewer page fetches the
URL again — and that fetch is *not* the navigation the site expected. It is
cross-site, so it carries no cookies, and anything behind a session, a paywall or
a bot check answers 401/403, or 200 with a sign-in page. `readFile` therefore
makes up to two attempts: the plain one, then a retry with
`credentials: 'include'` — the cookies the built-in viewer would have sent. A
body that is markup rather than a PDF is named as such (`doc.notPdf`) instead of
surfacing later as a pdf.js parse error, and the server's own
`Content-Disposition` name wins over anything the URL can suggest, so an arXiv
link is `2401.12345.pdf` and not a bare number in the library.

**When the site never answers.** A `fetch` that rejects outright — DNS, TLS, a
reset — is a different failure from a 403, and the two get different treatment
(`src/shared/insecure-retry.ts`, gated by `npm run test:insecure-retry`). A cookie
cannot fix a connection that never happened, so that retry is skipped; and if the
URL was `https:`, the error banner grows a second button, **«Prøv uten HTTPS»**,
which reopens the same URL over plaintext http.

The genre this exists for: an academic homepage on Plesk/IIS whose certificate
expired or was never bound, where port 443 resets the handshake and port 80 serves
the paper fine (`aguirregabiria.net`, 2026-08-08). Chrome and Edge silently
upgrade an http navigation to https and fall back when https will not connect —
but only for an upgrade *the browser itself* made, so a link written `https://`
just fails there too, and our redirect rule cannot tell the two apart by the time
it sees the URL.

That is exactly why this is an offer and never automatic. Retrying on our own
would put us below the browser on security — an attacker able to reset a
handshake could force plaintext — and above it on behaviour, invisibly. Dropping
the encryption is the reader's call; the button says what it costs, and no cookies
go with it. Note that the automatic hand-off below is *suppressed* for this case:
it navigates to an explicit https URL, so it is a dead end by construction, and
taking it would trade our banner for the browser's error page.

**The hand-off.** When even that fails, the tab goes back to the browser's own
reader: a session-scoped `allow` rule at a higher priority than both redirect
rules — Chrome re-applies matching `allow` rules in the response phase too —
steps them aside for that tab, and the tab navigates to the URL so the built-in
viewer takes it. Tab-scoped, not URL-scoped, on purpose: an anchored per-URL rule
misses the case this exists for, where the host answers with a redirect of its own
and rule 2 then grabs the *next* URL and drops the user back into the error they
were escaping. The cost is that this one tab prefers the built-in reader for the
rest of the session; a new tab gets our viewer back.

It runs **automatically** for the navigation that opened the tab — per the parity
bar, a PDF Edge would have shown must not become an error banner — and only for
that navigation: handing off while a document is open would take its unsaved
annotations along, so a failure from the recents list or a re-read keeps the banner
and its **"Åpne i nettleserens leser"** button. A `file://` failure also keeps the
banner: its cause is the one-time **"Allow access to file URLs"** toggle, and
silently routing around it would hide the fix forever. Because the automatic
hand-off is otherwise invisible, the reason is written to
`chrome.storage.local['pdfx-last-fallback']` before the page goes away — that key
is the first place to look when a PDF unexpectedly opens in Edge's viewer.

**Two kinds of "we don't open it", and only one of them is a gap.**

*Not a gap — the built-in viewer doesn't open it either:* `Content-Disposition:
attachment`, `application/octet-stream` and friends. Edge sends those to the
download manager, so we leave them alone; the file lands on disk and opens in our
reader from there (the File Explorer path). Nothing to chase.

*A real gap — Edge renders it and we cannot fetch it:* MV3 has no
`filterResponseData`, so the extension can never read the bytes the browser
already downloaded, and every path ends in "fetch it again". A PDF delivered as
the answer to a POST has no request we can repeat; a single-use signed link is
already spent; hotlink protection wants a `Referer` that `fetch` cannot set from
an extension page (a dNR `modifyHeaders` rule on our own request is the untested
next lever). These cannot be fixed inside the sandbox — which is exactly why the
hand-off above is automatic: the user still reads the document, in the viewer Edge
would have used anyway.

### Per-scheme notes

- **http(s) PDFs**: covered by `host_permissions`.
- **file:// PDFs** (the File Explorer double-click case): additionally require
  the user to enable **"Allow access to file URLs"** on the extension's details
  page. This is a one-time manual toggle Chromium reserves for the user; an
  extension cannot grant it to itself. Rule 2 is http(s)-only, so a local PDF
  without a `.pdf` name stays with the browser.

### Asking for "Allow access to file URLs"

A **store** install always arrives with that toggle off, and there is no way to
ask for it the way a permission is asked for: it appears in no install dialog and
in no prompt, because it is not a manifest permission at all. Left alone, the
File Explorer story is simply dead for every store user, silently — and the only
symptom is a PDF that opens in the browser's own reader, or an error banner
saying `Failed to fetch`. So the extension says it out loud, in three places
(`src/renderer/src/extension-file-access.ts` + `components/FileAccessNotice.tsx`):

1. **At install.** `onInstalled` with `reason === 'install'` opens one tab on the
   welcome screen — and only when `chrome.extension.isAllowedFileSchemeAccess()`
   says the access is missing, so re-loading an unpacked build that already has it
   opens nothing. Never on an update: a tab on every auto-update is the extension
   talking over the user's work.
2. **On the welcome screen**, as a dismissible card, for as long as the toggle is
   off. Nothing is broken yet at that point, so it stays quiet, and a dismissal is
   remembered in `chrome.storage.local['pdfx-file-access-dismissed']`.
3. **When a local PDF actually fails to open**, as the whole screen. `readFile`
   returns the named code `ext-file-access` (only when the browser *confirms* the
   toggle is off — with access granted, the same failure means what it says), and
   the shell shows the fix instead of the error, keeping the hand-off to the
   browser's own reader as an escape hatch. The tab re-probes on focus and opens
   the document by itself the moment the switch is flipped.

Two details the test (`npm run test:file-access`) pins, because both are
invisible until they are wrong in someone else's browser: the settings address is
`edge://extensions/?id=…` on Edge and `chrome://extensions/?id=…` everywhere else
(and the page can only be reached through `chrome.tabs.create` — Chromium blocks
extension pages from *linking* into its own UI, so when even that is refused the
notice prints the address to paste); and a probe that answers `null` means
"cannot tell", never "no access" — the same renderer runs on the desktop, where a
card about a browser toggle would be nonsense.

## Build & load

```
npm run build:ext      # → dist-extension/
npm run dev:ext        # rebuild on change (vite build --watch)
npm run ext:local      # build, then refresh the folder the browser has loaded
```

Then in `edge://extensions` (or `chrome://extensions`):

1. Enable **Developer mode**.
2. **Load unpacked** → select `dist-extension/`.
3. Open the extension's **Details** → enable **Allow access to file URLs** (for
   local PDFs).
4. To make double-click work: Windows **Settings → Apps → Default apps →** set
   `.pdf` to the extension's browser.

### Keeping the loaded folder current

**The loaded path is fixed, on purpose.** "Load unpacked" binds the browser to
one absolute path forever, and Chromium derives an unpacked extension's ID from
that path — move the folder and the browser sees a *different* extension:
`chrome.storage.local` (recents, reading positions, the AI API keys) starts
empty and "Allow access to file URLs" has to be granted again. So the folder to
point at is the **main working tree's** `dist-extension/`, and it stays that
folder.

That collides with git worktrees, which is where the staleness comes from: each
worktree builds into its own `dist-extension/`, so a build made in one leaves the
folder the browser watches untouched — the app can sit at 0.39.0 while the
browser still runs a build from weeks ago. `scripts/sync-extension-local.mjs`
mirrors a freshly built `dist-extension/` into the main tree's copy from wherever
it was built (copy first, delete stale after, so a browser reading mid-sync sees
a mixed build and never a missing one).

It runs by itself as `postbuild:ext`, so **any** local `build:ext` — including
the one inside `pack:ext` — refreshes the browser's folder. Two cases where it
stands down: on CI (`$CI`, which has no browser to serve), and when the build
comes from a branch other than `master`, since a half-finished feature build is
not what the browser should be handed silently. `npm run ext:local` overrides
that and pushes the current branch's build anyway; `--out <dir>` /
`PDFX_EXT_LOCAL_DIR` aim it somewhere else entirely.

Either way the browser reads the folder only on reload — the ⟳ on the card in
`edge://extensions`, or the next browser start.

## Parity matrix (as of this foundation)

| Capability | Native app | Extension | Notes |
|---|---|---|---|
| Render / navigate / zoom / search | ✅ | ✅ | Shared renderer, verified mounting in the extension bundle |
| Tab system | in-app TabBar | **browser tabs** | The intended adaptation — one PDF = one tab |
| Open from File Explorer | ✅ | ✅¹ | ¹ needs "Allow access to file URLs" + default-app setting |
| Themes / recoloring / i18n | ✅ | ✅ | Shared |
| Reading position / recents / settings | JSON store | `chrome.storage.local` | Parity, different backend |
| Annotation UI (draw, notes, shapes) | ✅ | ✅ | Overlay is renderer-side |
| **Persist annotations to disk** | ✅ | ✅¹ | ¹ real EmbedPDF pdfium writes in-page (`annotation-engine-browser.ts`); files opened via the in-app picker save silently over the original, URL/`file://` PDFs prompt once for a location — see roadmap for silent-overwrite full parity |
| AI chat / grounded citations | ✅ live | ✅ live¹ | ¹ real Anthropic/OpenAI/Azure + OpenAI-compatible endpoints, BYO key in `chrome.storage.local` (not encrypted — see roadmap); shares the provider core `src/shared/ai-chat.ts`. Compat endpoints are CORS-dependent here (docs/PLATFORMS.md pt. 14) |
| New window / side-by-side | native window | `chrome.tabs.create` | Adapted |
| Drag the document out as a file | tab drag (`startDrag`) | **sidebar document row** | Chromium's `DownloadURL` drag type from a `blob:` of the last-saved bytes (`doc-drag.ts`, `test:doc-drag`); another PDF Scholar tab opens the drop; finger and pen work here, mouse-only on the desktop — PLATFORMS.md pt. 22 |
| Print | ✅ | ✅ | Browser print |
| Files attached to the document | listed; **«Åpne»** (PDF → new tab, allow-listed types → system program) + «Lagre …» | listed; **«Last ned»** | Same list, chip and paperclip bubble from the shared pdf.js reading (`attachments.ts`); a page cannot start a program, so the extension downloads and the browser's download UI opens the file. «Lagre alle» uses the directory picker — PLATFORMS.md pt. 26 |

## Roadmap — the remaining gaps

The remaining gaps share one root cause: the browser sandbox withholds
privileged operations (silent disk writes to arbitrary paths, secret keys at
rest) that the Electron **main process** performs freely today.

### 1. Annotation write-back — DONE (in-page engine), two refinements left
Annotation writes are live: the viewer page runs the same EmbedPDF pdfium WASM
engine as the desktop (`src/renderer/src/annotation-engine-browser.ts`), baking
annotations into an in-memory twin of the document via the shared
`src/shared/annotation-build.ts`, so both platforms produce identical bytes.
Persistence:

- **In-app "Open" (File System Access handle)**: `showOpenFilePicker` yields a
  writable handle → silent save over the original for the rest of the session
  (`extension-api.ts`: `handles` map, `saveDocumentBytes`).
- **URL / file:// double-click**: no automatic writable handle. First save shows
  one `showSaveFilePicker` dialog (pre-filled name); plain download as fallback.
- **Ctrl+S** saves over the current file whenever there are unsaved marks (the
  two cases above). With nothing to save it follows the source: an unchanged
  local file (`file://` or picked) does nothing, like the desktop app, while an
  unchanged http(s) PDF — which exists nowhere on disk — opens the same
  save-a-copy dialog the toolbar's copy button does. Either way the key never
  falls through to the browser's own Ctrl+S, which would offer to save the
  viewer page instead of the PDF.

Refinements for full parity:

- **Native messaging host**: a tiny companion binary the extension talks to via
  `chrome.runtime.connectNative`, with real filesystem access. This restores
  silent overwrite of any path — nearly the same privileged layer the Electron
  main process already is.
- **Huge files**: the in-page engine refuses documents over `WASM_SAFE_LIMIT`
  (300 MB — the wasm32 heap makes serialization impossible beyond that). The
  desktop routes these to its incremental appender; porting the appender to the
  browser closes this.

### 2. Live AI — DONE (first step), one gap left
Real Anthropic/OpenAI/Azure chat now runs directly from the viewer page
(`src/renderer/src/extension-ai.ts`), sharing the provider core with the
Electron app (`src/shared/ai-chat.ts` → `runProviderChat`). The CORS problem is
moot inside an extension for the named providers: the manifest
`host_permissions` let the page fetch those origins directly, and the Anthropic
SDK runs with `dangerouslyAllowBrowser`. This covers the compat family too —
the manifest's `http(s)://*/*` host permissions (already required for the
viewer takeover) exempt fetches to ANY host from CORS, user-typed endpoints
included; only a server that itself rejects foreign Origin headers can still
refuse, and that surfaces as the named `ai-endpoint-unreachable` error
(docs/PLATFORMS.md pt. 14).

**Key-at-rest safety** is a genuine divergence, not a gap that was left open.
Keys are encrypted with AES-GCM under a non-extractable WebCrypto key held in
IndexedDB (`src/renderer/src/extension-key-crypto.ts`) before they go into
`chrome.storage.local`; the UI reports this as `KeyStorageMode`
`'browser-nonextractable'` and states its limits verbatim. Be precise about those
limits: it defeats anything that merely READS the browser profile, but not code
running inside that profile — which can ask the browser to decrypt exactly as we
do — and Chrome makes no promise the AES key material is itself encrypted where
it is stored. An extension has no path to an OS key store, so this is the ceiling
here.

Full parity with the desktop's DPAPI/Keychain would route AI through the **same
native messaging host** as the annotation write-back above, which would own the
keys and make the calls — mirroring how keys never leave the Electron main
process today.

### 3. The ChatGPT plan — through the desktop app's native host (2026-11-01)
The first provider that does go through such a host. The extension cannot sign
in with ChatGPT itself (OpenAI sends the browser back to a port on 127.0.0.1), so it
borrows the installed desktop app's sign-in: the browser starts the app —
windowless, through a Node-mode relay — and the app runs the request and
streams the answer back. The tokens never reach the extension. Design, the
relay's reason to exist, the lock and what fails by which name:
docs/PLATFORMS.md pt. 25 and `src/shared/native-host.ts`. The permission
(`nativeMessaging`) is OPTIONAL, asked for from the settings button «Bruk
innloggingen fra skrivebordsappen» and given back by «Koble fra».

The same host is the natural place for the gaps above (silent overwrite, keys
in the OS key store) if they are ever closed — it exists now, registered by
every installed desktop app.

**Hand check before a release that touches it** (CI has no browser and no
signed-in plan; `npm run test:native-host` covers everything up to the pipes):

1. Install the desktop build (NSIS, not the Store), start it once, sign in with
   ChatGPT in its KI-innstillinger, and quit it.
   `reg query HKCU\Software\Microsoft\Edge\NativeMessagingHosts\no.emil.pdfscholar /ve`
   names `%APPDATA%\PDF Scholar\native-host\no.emil.pdfscholar.json`, whose
   `path` is `…\resources\native-host\pdf-scholar-host.cmd`.
2. For the unpacked build: `npm run ext:local` (it adds the unpacked ID to
   `native-host-origins.json`), start and quit the desktop app once more so
   the manifest admits it, then reload the extension in `edge://extensions`.
3. In the extension's KI-innstillinger, ChatGPT-abonnement → «Bruk
   innloggingen fra skrivebordsappen»: Edge asks once for permission to
   communicate with cooperating native applications; allow → the row reads
   «Logget inn som … via skrivebordsappen», and the model menu offers the
   ChatGPT group.
4. Ask a question on a document: the answer streams with citation chips, and
   no PDF Scholar window opens. Stop a long answer half-way: it stops, and
   Task Manager shows no PDF Scholar process left behind after a few seconds.
5. With the desktop app OPEN at the same time, ask again after the access
   token has expired (about an hour after the last use, or delete
   `chatgpt-plan.bin`'s neighbour `chatgpt-signin.lock` if one is left): both the app's and
   the extension's next question work — one renewal, nobody signed out.
6. «Koble fra» → the row offers the button again, and the desktop app is
   still signed in. Uninstall the desktop app → the extension's question says
   «Fant ikke PDF Scholar for skrivebordet …».

## Known limitations / watch-list

- The `file://` takeover fights the browser's built-in PDF viewer; this is the
  part most sensitive to browser version. Established viewer extensions
  (pdf.js's own) prove it works, but re-verify on major Edge/Chrome updates.
- MV3 service workers are short-lived — keep the background worker to rule
  registration only; never hold state there.
- Extension-page CSP is `script-src 'self'`; the build disables the
  module-preload polyfill so no inline script is emitted.
