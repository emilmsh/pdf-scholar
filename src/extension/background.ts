// Service worker for the PDF Scholar browser extension.
//
// Its one job is to make the browser hand PDF navigations to our viewer instead
// of the built-in reader, by redirecting the navigation to
//   chrome-extension://<id>/viewer.html?rawfile=<original-url>
//
// Two dynamic declarativeNetRequest rules, because a PDF announces itself in two
// different ways and covering only the first leaves half the web behind:
//   1. the URL ends in .pdf                      → matched before the request
//   2. the response says content-type: application/pdf → matched on the headers
// Rule 2 is what makes arXiv's /pdf/2401.12345, SSRN's Delivery.cfm and every
// "download" endpoint open in our reader. See each function for its trade-offs.
//
// The rules are registered dynamically (not as static rules) because the
// redirect target contains the extension's own origin, which is only known at
// runtime via chrome.runtime.getURL — a static rule can't express it, and
// regexSubstitution lets us fold the matched URL in as the ?rawfile= param.
// `rawfile` (not `file`) because regexSubstitution cannot percent-encode: the
// URL arrives verbatim and must be read back verbatim — see
// src/shared/viewer-url.ts for why parsing it as a query param loses signed and
// utm-tagged links.
//
// file:// interception additionally requires the user to enable "Allow access
// to file URLs" on the extension's details page; http(s) is covered by
// host_permissions in the manifest.
//
// The http(s) half can be switched OFF by the user («Åpne PDF-er fra nettet
// her» in the gear menu; src/renderer/src/extension-takeover.ts). A browser set
// to download PDFs rather than view them was being overridden by the redirect
// with no say in it (issue #16). Off, rule 1 narrows to file:// and rule 2 is
// removed; the storage listener below re-applies on every flip.

const URL_RULE_ID = 1
const CONTENT_TYPE_RULE_ID = 2

// Deliberately a literal, not an import from shared/viewer-url.ts: importing it
// makes rollup hoist the shared module into a hashed chunk that this worker then
// depends on, and the worker is the one component whose failure mode is "the
// extension silently does nothing". It stays self-contained; test:viewer-url
// asserts this literal still matches RAW_FILE_PARAM.
const RAW_FILE_PARAM = 'rawfile'

// Match http(s)/file URLs ending in .pdf, tolerating a trailing query/hash.
// \\0 in the substitution is the whole matched URL.
const PDF_URL_FILTER = '^(https?|file)://[^#]*\\.pdf(\\?[^#]*)?(#.*)?$'
// The same rule with the web half switched off: file:// documents only.
const FILE_URL_FILTER = '^file://[^#]*\\.pdf(\\?[^#]*)?(#.*)?$'

// chrome.storage.local key of the switch — a literal for the same reason as
// RAW_FILE_PARAM (this worker imports nothing); test:file-access pins that it
// matches extension-takeover.ts. Absent = on.
const K_WEB_TAKEOVER = 'pdfx-web-takeover'

async function webTakeoverEnabled(): Promise<boolean> {
  try {
    const got = await chrome!.storage!.local.get(K_WEB_TAKEOVER)
    return got[K_WEB_TAKEOVER] !== false
  } catch {
    return true
  }
}

// Rule 2 matches every http(s) navigation and lets the response's content-type
// decide, so the filter is deliberately wide; \\0 folds the URL in the same way.
const ANY_HTTP_FILTER = '^https?://.*'

function redirectToViewer(viewer: string): DnrRule['action'] {
  return { type: 'redirect', redirect: { regexSubstitution: `${viewer}?${RAW_FILE_PARAM}=\\0` } }
}

/** Rule 1 — the URL ends in .pdf. Decided *before* the request is sent, so the
 *  document is fetched exactly once and nothing reaches the server twice. This is
 *  the rule that must never fail to register. */
async function installUrlRule(viewer: string, web: boolean): Promise<void> {
  await chrome!.declarativeNetRequest!.updateDynamicRules({
    removeRuleIds: [URL_RULE_ID],
    addRules: [
      {
        id: URL_RULE_ID,
        priority: 1,
        action: redirectToViewer(viewer),
        condition: { regexFilter: web ? PDF_URL_FILTER : FILE_URL_FILTER, resourceTypes: ['main_frame'] }
      }
    ]
  })
}

/** Rule 2 — the URL says nothing about the content: arXiv's /pdf/2401.12345,
 *  SSRN's Delivery.cfm, DOI resolvers, Drive, every "download" endpoint. Only the
 *  response's content-type can tell, which Chrome exposes to declarativeNetRequest
 *  from 128 on. Registered in its own call so an older browser, which rejects the
 *  condition outright, still keeps rule 1.
 *
 *  Chrome evaluates this once the response HEADERS arrive and then abandons the
 *  body, so the document is not downloaded twice — but the request has reached
 *  the server, which is why the scope is narrow:
 *  - GET only: a PDF that is the answer to a POST cannot be re-fetched by the
 *    viewer (the body is gone), and the browser's own reader renders it fine.
 *  - not an attachment: `Content-Disposition: attachment` means the browser saves
 *    the file, which is what the user asked for by clicking a download link.
 *  - main_frame only: a PDF embedded in a page stays with the browser's plugin.
 *  A single-use signed URL can still be spent by the time the viewer re-fetches
 *  it; that surfaces in the error banner's "open in the browser's reader". */
async function installContentTypeRule(viewer: string): Promise<void> {
  await chrome!.declarativeNetRequest!.updateDynamicRules({
    removeRuleIds: [CONTENT_TYPE_RULE_ID],
    addRules: [
      {
        id: CONTENT_TYPE_RULE_ID,
        priority: 1,
        action: redirectToViewer(viewer),
        condition: {
          regexFilter: ANY_HTTP_FILTER,
          resourceTypes: ['main_frame'],
          requestMethods: ['get'],
          // Trailing * so a charset parameter still matches.
          responseHeaders: [
            { header: 'content-type', values: ['application/pdf*', 'application/x-pdf*'] }
          ],
          excludedResponseHeaders: [{ header: 'content-disposition', values: ['attachment*'] }]
        }
      }
    ]
  })
}

async function installRedirectRules(): Promise<void> {
  if (!chrome?.declarativeNetRequest) return
  const viewer = chrome.runtime.getURL('viewer.html')
  const web = await webTakeoverEnabled()
  await installUrlRule(viewer, web)
  if (!web) {
    // Rule 2 only ever matches http(s), so off means gone — the browser's own
    // setting (view, or download) decides those navigations again.
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [CONTENT_TYPE_RULE_ID] })
    return
  }
  try {
    await installContentTypeRule(viewer)
  } catch {
    // Chrome < 128: no response-header conditions. PDFs whose URL does not end
    // in .pdf keep going to the browser's own viewer — a smaller feature set,
    // not a broken one.
  }
}

// The gear-menu switch lives in the viewer page's storage; re-apply on a flip.
chrome?.storage?.onChanged.addListener((changes, area) => {
  if (area === 'local' && K_WEB_TAKEOVER in changes) void installRedirectRules()
})

/** The install-time ask for «Gi tilgang til URL-adresser for fil».
 *
 *  A store install arrives with file:// access OFF and no way to request it:
 *  the toggle lives on the extension's own details page and only the user may
 *  flip it, so it appears in no install dialog and in no permission prompt. The
 *  File Explorer story — double-click a PDF, read it here — is therefore
 *  silently dead until someone says so out loud. One tab, once, at install:
 *  the welcome screen, whose access card is that sentence (Welcome.tsx).
 *
 *  Only when the browser confirms the access is missing — a re-load of an
 *  unpacked build that already has it gets no tab. If the probe is unavailable
 *  we ask anyway: a card the user can wave away beats a feature they never
 *  learn about. */
async function openInstallOnboarding(): Promise<void> {
  if (!chrome?.tabs) return
  try {
    if (await chrome.extension?.isAllowedFileSchemeAccess?.()) return
  } catch {
    // Older browser without the probe — fall through and show the card.
  }
  await chrome.tabs.create({ url: chrome.runtime.getURL('viewer.html'), active: true })
}

chrome?.runtime.onInstalled.addListener((details) => {
  void installRedirectRules()
  // 'install' only: an update fires here too, and a tab on every auto-update
  // would be the extension talking over the user's work.
  if (details.reason === 'install') {
    // A new install has no earlier version to be told the news since. The key
    // is K_NEWS_SEEN in shared/news.ts, a literal like RAW_FILE_PARAM; test:news holds them together.
    void chrome?.storage?.local.set({ 'pdfx-news-seen': chrome.runtime.getManifest().version })
    void openInstallOnboarding()
  }
})

// Dynamic rules persist across service-worker restarts, but re-asserting on
// startup is cheap insurance against a partially-applied install.
void installRedirectRules()

// The toolbar icon. On a tab where the browser's own reader is showing a PDF it
// takes that document back into our viewer, in place; anywhere else it opens an
// empty viewer tab (welcome screen).
//
// The case this exists for is the hand-off (openInBrowserViewer in
// extension-api.ts): a host that answers the viewer's fetch with a bot check
// gets the tab handed to the browser, the user solves the check THERE, and the
// PDF that follows lands in the browser's reader, because the hand-off's allow
// rule keeps this tab away from our redirects for the rest of the session
// (Elsevier's pdf.sciencedirectassets.com, 2026-10-10). The check's clearance
// cookie is now in the jar, so the viewer's credentialed retry can usually
// fetch what it could not a minute ago. The same click serves a PDF that
// reached the browser's reader any other way (web takeover off, opened before
// install).
//
// Which tabs count: a URL our .pdf rule would have taken, or the very URL the
// last hand-off gave away (arXiv's /pdf/2401.12345 says nothing in its path).
// Anything else is an ordinary page and gets the welcome tab — fetching a web
// page to find out it is not a PDF would only end in an error banner.
//
// tab.url is ours to read without the "tabs" permission: host_permissions cover
// every http(s) and file:// page (see the NB below).
//
// NB: chrome.tabs.create needs NO "tabs" permission — that permission only gates
// the sensitive tab fields (url/pendingUrl/title/favIconUrl) on tabs we hold no
// host permission for. Chrome Web Store review rejected the extension for
// declaring it ("Purple Potassium", 2026-07-24); do not add it back.

// Literals for the same reason as RAW_FILE_PARAM; test:viewer-url pins both
// against extension-api.ts.
const K_LAST_FALLBACK = 'pdfx-last-fallback'
const K_TAKEN_BACK = 'pdfx-taken-back'

function withoutHash(url: string): string {
  const at = url.indexOf('#')
  return at < 0 ? url : url.slice(0, at)
}

async function isPdfInBrowserReader(url: string): Promise<boolean> {
  if (new RegExp(PDF_URL_FILTER).test(url)) return true
  if (!/^https?:/i.test(url)) return false
  try {
    const got = await chrome!.storage!.local.get(K_LAST_FALLBACK)
    const last = got[K_LAST_FALLBACK] as { url?: unknown } | undefined
    return typeof last?.url === 'string' && withoutHash(last.url) === withoutHash(url)
  } catch {
    return false
  }
}

async function takeBackIntoViewer(tab: ChromeTab): Promise<boolean> {
  const url = tab.url
  const dnr = chrome?.declarativeNetRequest
  if (tab.id == null || !url || !chrome?.tabs?.update || !(await isPdfInBrowserReader(url))) return false
  const tabId = tab.id
  // The tab's hand-off rule goes: the user just asked for our viewer here.
  try {
    const stale = ((await dnr?.getSessionRules?.()) ?? []).filter((r) => r.condition.tabIds?.includes(tabId))
    if (stale.length) await dnr?.updateSessionRules?.({ removeRuleIds: stale.map((r) => r.id) })
  } catch {
    // A rule left behind only means the NEXT navigation in this tab goes to the
    // browser's reader again; this one is addressed to the viewer directly.
  }
  // Tells the viewer this document was asked for by hand: if it still cannot be
  // fetched, show the banner (with its own «open in the browser's reader»)
  // instead of silently handing the tab straight back where the click came from.
  try {
    await chrome?.storage?.session?.set({ [K_TAKEN_BACK]: { tabId, url } })
  } catch {
    // Without the marker a failure hands back silently — the old behaviour.
  }
  // Straight to the viewer, in the same form the redirect rules produce: going
  // through the original URL would ask the server once more for nothing, and
  // would not reach us at all with the web takeover switched off.
  await chrome.tabs.update(tabId, { url: `${chrome.runtime.getURL('viewer.html')}?${RAW_FILE_PARAM}=${url}` })
  return true
}

chrome?.action?.onClicked.addListener((tab) => {
  void (async () => {
    if (await takeBackIntoViewer(tab).catch(() => false)) return
    if (chrome?.tabs) await chrome.tabs.create({ url: chrome.runtime.getURL('viewer.html'), active: true })
  })()
})
