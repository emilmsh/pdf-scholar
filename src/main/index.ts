import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  powerSaveBlocker,
  screen,
  shell
} from 'electron'
import { isDarkMode } from '../shared/themes'
import { copyFileSync, existsSync, mkdirSync, readFileSync, watch, writeFileSync } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { access, open, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type {
  AiCitationTarget,
  AnnotateRequest,
  CitationAbstract,
  CloseOutcome,
  DeleteAnnotationRequest,
  FileError,
  FilePayload,
  GoneDocument,
  ModifyAnnotationRequest,
  DocBookmark,
  ReadingPosition,
  RecentFile,
  RecentThumb,
  RecentThumbView,
  SessionTab,
  SessionWindow,
  SetFormFieldRequest,
  TabGroup,
  Settings,
  TabDropResult
} from '../shared/types'
import { buildAssistantHash } from '../shared/viewer-url'
import { devOnlyDir, registerAiIpc } from './ai'
import {
  applyAnnotation,
  deleteAnnotation,
  dropAnnotations,
  flushAllAnnotations,
  flushAnnotations,
  forgetPassword,
  passwordFor,
  readSignatures,
  rememberPassword,
  setFormField,
  updateAnnotation
} from './annotation-engine-embedpdf'
import { ATTACHMENT_ERRORS, ENGINE_ERRORS } from '../shared/engine-errors'
import {
  attachmentExtension,
  canOpenAttachment,
  cleanAttachmentName,
  isPdfAttachment
} from '../shared/attachments'
import { stageAttachment, tempRoot as attachmentTempRoot, writeAttachmentsInto, writeSavedAttachment } from './attachments'
import {
  restorePlan,
  sanitizeSessionWindow,
  type SessionBounds,
  type StoredSessionWindow
} from '../shared/session'
import {
  copyWritable,
  discardDraft,
  draftPathFor,
  ensureDraft,
  hasDraft,
  isReadOnly,
  readPathFor,
  saveDraft,
  wasModifiedExternally
} from './drafts'
import {
  addRecent,
  fileRecentEntry,
  getBookmarks,
  getState,
  libraryFolderChange,
  mergeSettings,
  pinRecentEntry,
  removeRecentEntry,
  restoreRecentEntry,
  saveState,
  claimNewsSince,
  seedAnnotAuthor,
  setBookmarks,
  setPosition
} from './storage'
import { systemUserName } from './system-user-name'
import { initUpdater } from './updater'
import { dialogLanguage } from './dialog-language'
import { toLongPath } from './long-path'
import { applyPortableUserData } from './portable'
import { reapplyFileIconAtStartup, registerFileIconIpc } from './file-icon'
import { zoteroInfo, zoteroSelectUrlFor } from './zotero'
import { doiCite } from './doi'
import { citationAbstract } from './abstract'
import { citationStyleOrDefault } from '../shared/citation-style'
import { RECENT_THUMB_READ_MAX_BYTES } from '../shared/recent-thumbs'
import { createRecentThumbStore } from './recent-thumbs'
import { createChatHistoryStore } from './chat-history'
import type { StoredConversation } from '../shared/chat-history'
import { docNameFromPath, sanitizeConversations, searchConversations, toMeta, withoutImages } from '../shared/chat-history'
import { excludedBy, sharesWithAny, type McpDocument } from '../shared/mcp'
import { rebindIdentity, validFingerprint } from '../shared/doc-identity'
import { createNotesStore } from './notes-store'
import { sanitizeDocNotes } from '../shared/research-notes'
import { refreshMcpScriptAtStartup, registerMcpIpc } from './mcp-connect'
import { registerToolBridgeIpc, syncToolBridge, type ToolBridgeContext } from './tool-bridge'
import { isNativeHostChild } from '../shared/native-host'
import { runNativeHost } from './native-host'
import { registerNativeHostAtStartup } from './native-host-register'

// The portable zip keeps its state beside the exe. Before ANY path is read —
// the migration below, the single-instance lock, the state file, drafts.
applyPortableUserData()

// One-time migration: renaming the app PDFX → PDF Scholar moved userData;
// carry the state file over so recents, positions and encrypted AI keys
// survive (DPAPI keys stay decryptable — same Windows user).
function migrateUserData(): void {
  try {
    const dir = app.getPath('userData')
    const target = join(dir, 'pdfx-state.json')
    if (existsSync(target)) return
    const legacy = join(dirname(dir), 'PDFX', 'pdfx-state.json')
    if (existsSync(legacy)) {
      mkdirSync(dir, { recursive: true })
      copyFileSync(legacy, target)
    }
  } catch {
    /* a fresh start is an acceptable fallback */
  }
}
migrateUserData()

// A .pdf path passed on the command line (double-click in Explorer / "Open with")
// for the very first window; per-window paths live in pendingPaths below.
let firstPending: string | null = pathFromArgv(process.argv)
/** webContents.id → a .pdf path the renderer should open once it asks */
const pendingPaths = new Map<number, string>()
/** webContents.id → original paths of documents open in that window (for
 *  the unsaved-changes guard on window close) */
const openDocs = new Map<number, Set<string>>()
/** Windows allowed to close without re-running the unsaved-changes guard */
const forceClose = new Set<number>()

// ---------- The session: which tabs each window had (issue #29) ----------
// Main does not know what a tab is; the renderers say. Each document window
// reports its strip on every change (session:set), and the record is written
// to pdfx-state.json at the three moments that decide what the next launch
// sees: the app quitting with windows open (all of them come back), the LAST
// window closing (its tabs come back), and one of several windows closing
// (it leaves the session — the reader closed it on purpose). The rules for
// reading the record back are in shared/session.ts.

/** webContents.id → the tabs that window should reopen once its renderer asks */
const pendingSessions = new Map<number, SessionWindow>()
/** webContents.id → that window's strip as its renderer last reported it */
const sessionWindows = new Map<
  number,
  { win: BrowserWindow; tabs: SessionTab[]; active: number; groups?: TabGroup[]; bounds?: SessionBounds }
>()
/** Set when the app quits with windows still open: the session was written
 *  whole at that moment, and the windows closing after it must not shrink it.
 *  Reset when a close is called off (an unsaved-changes prompt cancelled). */
let sessionQuitting = false
let sessionWriteTimer: NodeJS.Timeout | null = null

function boundsOf(win: BrowserWindow): SessionBounds | undefined {
  if (win.isDestroyed()) return undefined
  return { ...win.getNormalBounds(), ...(win.isMaximized() ? { maximized: true } : {}) }
}

function writeSession(): void {
  if (sessionWriteTimer) clearTimeout(sessionWriteTimer)
  sessionWriteTimer = null
  const windows: StoredSessionWindow[] = []
  for (const w of sessionWindows.values()) {
    if (w.tabs.length === 0) continue
    const bounds = boundsOf(w.win) ?? w.bounds
    windows.push({
      tabs: w.tabs,
      active: w.active,
      ...(w.groups?.length ? { groups: w.groups } : {}),
      ...(bounds ? { bounds } : {})
    })
  }
  getState().session = { windows }
  saveState()
}

/** The state file is written whole, so a strip changing tab by tab is
 *  gathered into one write */
function scheduleSessionWrite(): void {
  if (sessionWriteTimer) clearTimeout(sessionWriteTimer)
  sessionWriteTimer = setTimeout(writeSession, 1000)
}

/** A path worth reopening: absolute, and not one of our own temp copies (an
 *  attachment opened from a filing — that copy is the filing's to make) */
function sessionPathPlausible(path: string): boolean {
  return isAbsolute(path) && !path.startsWith(attachmentTempRoot())
}

/** Which of these files still exist. A path that does not answer in time —
 *  an offline network drive — counts as there: the tab says so if it fails
 *  when shown, which beats holding the launch for a drive's timeout. */
async function existingFiles(paths: string[], timeoutMs = 800): Promise<Set<string>> {
  const found = await Promise.all(
    paths.map((p) =>
      Promise.race([
        stat(p).then(
          (info) => info.isFile(),
          () => false
        ),
        new Promise<boolean>((done) => setTimeout(() => done(true), timeoutMs))
      ]).then((ok) => (ok ? p : null))
    )
  )
  return new Set(found.filter((p): p is string => p !== null))
}

/** The windows to open at launch, from the stored session */
async function sessionRestorePlan(): Promise<StoredSessionWindow[]> {
  const state = getState()
  const stored = state.session ?? { windows: [] }
  const paths = [...new Set(stored.windows.flatMap((w) => w.tabs.map((t) => t.path)))].filter(
    sessionPathPlausible
  )
  if (paths.length === 0) return []
  const exists = await existingFiles(paths)
  return restorePlan(stored, state.settings.restoreSession !== false, (p) => exists.has(p))
}

/** Native-dialog strings following the app language setting */
function dialogStrings(): {
  buttons: string[]
  message(name: string): string
  messageMany(count: number): string
  detail: string
  saveFailedTitle: string
  saveFailedDetail(names: string): string
} {
  const lang = dialogLanguage()
  if (lang === 'nb') {
    return {
      buttons: ['Lagre', 'Ikke lagre', 'Avbryt'],
      message: (name) => `Vil du lagre endringene i «${name}»?`,
      messageMany: (count) => `Vil du lagre endringene i ${count} dokumenter?`,
      detail: 'Endringene går tapt hvis du ikke lagrer dem.',
      saveFailedTitle: 'Lagringen mislyktes',
      saveFailedDetail: (names) =>
        `Kunne ikke lagre ${names}. Endringene er beholdt, og dokumentet er fortsatt åpent.`
    }
  }
  if (lang === 'zh') {
    return {
      buttons: ['保存', '不保存', '取消'],
      message: (name) => `是否保存对“${name}”的更改？`,
      messageMany: (count) => `是否保存对 ${count} 个文档的更改？`,
      detail: '如果不保存，更改将丢失。',
      saveFailedTitle: '保存失败',
      saveFailedDetail: (names) => `无法保存 ${names}。更改已保留，文档仍处于打开状态。`
    }
  }
  return {
        buttons: ['Save', "Don't save", 'Cancel'],
        message: (name) => `Do you want to save the changes to “${name}”?`,
        messageMany: (count) => `Do you want to save the changes to ${count} documents?`,
        detail: 'Your changes will be lost if you don’t save them.',
        saveFailedTitle: 'Save failed',
        saveFailedDetail: (names) =>
          `Could not save ${names}. Your changes were kept and the document is still open.`
      }
}

/** Native prompt for a path whose draft is stale relative to disk — shared by
 *  doc:confirm-external-update (re-opening a stale path) and doc:confirm-close
 *  (choosing "Lagre" on a tab whose file changed since editing began). Never
 *  touches the file itself; callers act on the verdict. */
async function askExternalUpdateVerdict(
  parent: BrowserWindow,
  path: string
): Promise<'save' | 'discard' | 'cancel'> {
  const lang = dialogLanguage()
  const s =
    lang === 'nb'
      ? {
          buttons: ['Lagre kopi', 'Ikke lagre', 'Avbryt'],
          message: `«${basename(path)}» er endret utenfor appen`,
          detail:
            'Du har ulagrede merker i den gamle versjonen. Lagre dem som en kopi før den nye versjonen lastes inn?'
        }
      : lang === 'zh'
        ? {
            buttons: ['保存副本', '不保存', '取消'],
            message: `“${basename(path)}”已在应用外被修改`,
            detail: '旧版本中有未保存的标注。是否在加载新版本之前将其另存为副本？'
          }
        : {
            buttons: ['Save a copy', "Don't save", 'Cancel'],
            message: `"${basename(path)}" has changed outside the app`,
            detail:
              'You have unsaved marks in the old version. Save them as a copy before the new version loads?'
          }
  const { response } = await dialog.showMessageBox(parent, {
    type: 'question',
    buttons: s.buttons,
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    message: s.message,
    detail: s.detail
  })
  if (response === 0) return 'save'
  if (response === 1) return 'discard'
  return 'cancel'
}

/** Asked before a read-only original is written over: somebody marked it so, or
 *  a program did (WeChat marks every file it receives). Never touches the file. */
async function askReadOnlyVerdict(
  parent: BrowserWindow,
  path: string
): Promise<'copy' | 'overwrite' | 'cancel'> {
  const lang = dialogLanguage()
  const s =
    lang === 'nb'
      ? {
          buttons: ['Lagre kopi', 'Lagre i originalen', 'Avbryt'],
          message: `«${basename(path)}» er skrivebeskyttet`,
          detail:
            'Lagre merkene i en kopi og la originalen være, eller fjern skrivebeskyttelsen og lagre i originalen?'
        }
      : lang === 'zh'
        ? {
            buttons: ['保存副本', '保存到原文件', '取消'],
            message: `“${basename(path)}”是只读文件`,
            detail: '将标注保存到副本并保留原文件，还是取消只读属性并保存到原文件？'
          }
        : {
            buttons: ['Save a copy', 'Save to original', 'Cancel'],
            message: `"${basename(path)}" is read-only`,
            detail:
              'Save your marks to a copy and leave the original as it is, or remove the read-only protection and save to the original?'
          }
  const { response } = await dialog.showMessageBox(parent, {
    type: 'question',
    buttons: s.buttons,
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    message: s.message,
    detail: s.detail
  })
  return response === 0 ? 'copy' : response === 1 ? 'overwrite' : 'cancel'
}

function pathFromArgv(argv: string[]): string | null {
  const arg = argv.slice(1).find((a) => !a.startsWith('-') && a.toLowerCase().endsWith('.pdf'))
  return arg ? toLongPath(resolve(arg)) : null
}

/** The window an IPC event came from, or the currently focused one */
/** Native window-controls overlay colors — MUST mirror the --bg-titlebar /
 *  --text values of app.css's day and night blocks. The renderer re-syncs on
 *  theme change; this map only styles the very first frame. */
const TITLEBAR_COLORS = {
  light: { color: '#ededf0', symbolColor: '#1d1d1f' },
  dark: { color: '#21211f', symbolColor: '#eeece2' }
}

function initialTitleBarColors(): { color: string; symbolColor: string } {
  const dark = isDarkMode(getState().settings.themeMode, nativeTheme.shouldUseDarkColors)
  return dark ? TITLEBAR_COLORS.dark : TITLEBAR_COLORS.light
}

function windowFor(e?: { sender: Electron.WebContents }): BrowserWindow | null {
  if (e) {
    const w = BrowserWindow.fromWebContents(e.sender)
    if (w) return w
  }
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
}

// Started as the extension's native host (native-host.ts, through the relay
// the browser runs): before the single-instance lock, so a running app is
// never asked, and nothing below — windows, updater, session — runs
const hostLaunch = isNativeHostChild(process.argv)
const gotLock = !hostLaunch && app.requestSingleInstanceLock()
if (hostLaunch) {
  runNativeHost()
} else if (!gotLock) {
  app.quit()
} else {
  // A second launch (e.g. "Open with" from Explorer) opens the document as a
  // new TAB in the existing window — a new window is an explicit choice via
  // the tab strip's ⧉ button or the tab context menu, never the default.
  app.on('second-instance', (_event, argv) => {
    const path = pathFromArgv(argv)
    const w = windowFor()
    if (!w) {
      createWindow(path ?? undefined)
      return
    }
    if (w.isMinimized()) w.restore()
    w.focus()
    if (path) w.webContents.send('open-path', path)
  })

  // macOS delivers Finder double-clicks / "Open with" via open-file, not argv.
  // Must be registered before 'ready' to catch the launch document.
  app.on('open-file', (event, path) => {
    event.preventDefault()
    if (!app.isReady()) {
      firstPending = path
      return
    }
    const w = windowFor()
    if (!w) {
      createWindow(path)
      return
    }
    if (w.isMinimized()) w.restore()
    w.focus()
    w.webContents.send('open-path', path)
  })

  // Main owns every file write. A rejection escaping an IPC handler used to
  // disappear entirely — no handler existed — which is precisely the class of
  // failure that loses annotations while looking like nothing happened. This
  // does not swallow anything; it makes it findable in the log.
  process.on('unhandledRejection', (reason) => {
    console.error('[pdfx] unhandled rejection in main:', reason)
  })
  process.on('uncaughtException', (err) => {
    console.error('[pdfx] uncaught exception in main:', err)
  })

  app.whenReady().then(async () => {
    app.setAppUserModelId('no.emil.pdfx')
    console.log('[pdfx] annotation engine: embedpdf (MIT)')
    // Show the "Recent" category (fed by app.addRecentDocument) in the
    // taskbar Jump List
    if (process.platform === 'win32') {
      try {
        app.setJumpList([{ type: 'recent' }])
      } catch {
        /* Jump List is cosmetic — never block startup on it */
      }
    }
    // macOS: without an application menu the standard Cmd shortcuts
    // (copy/paste/quit/hide) are dead. Keep it minimal — File/tab shortcuts
    // (Cmd+O/W/T…) are handled by the renderer's keydown listeners, and the
    // default Window menu omits the Close role on macOS so Cmd+W keeps closing
    // the active TAB, not the window. Windows/Linux keep the hidden default
    // menu (autoHideMenuBar) untouched.
    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          { role: 'appMenu' },
          { role: 'editMenu' },
          // Register the native Window menu so macOS supplies its window list
          // and system sizing/tiling commands.
          { role: 'windowMenu' }
        ])
      )
    }
    registerIpc()
    initUpdater()
    applyKeepAwake(getState().settings.keepAwake)
    // The installer rewrites the .pdf DefaultIcon on every upgrade — put a
    // non-default choice back (compares first, so a quiet start stays quiet)
    reapplyFileIconAtStartup()
    // A connected AI tool runs the MCP script from userData — keep it the
    // version of the app that is running
    refreshMcpScriptAtStartup()
    // Where Chrome/Edge find the host the extension borrows the ChatGPT
    // sign-in through — compared first, so a quiet start writes nothing
    registerNativeHostAtStartup()
    // The last session's windows (issue #29). The extra windows open first so
    // the one holding a file from the command line ends up in front.
    // «Navn på merknader» filled from the system on a profile's first start
    // (once — shared/annot-author.ts), beside the session plan so the first
    // window already reads it. Every start after that skips it untouched.
    const [plan] = await Promise.all([
      sessionRestorePlan().catch((err) => {
        console.error('[pdfx] session not restored:', err)
        return [] as StoredSessionWindow[]
      }),
      seedAnnotAuthor(systemUserName).catch((err) => console.error('[pdfx] author not seeded:', err))
    ])
    for (const extra of plan.slice(1)) createWindow(null, extra)
    createWindow(firstPending, plan[0])
    firstPending = null

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    // macOS convention: the app stays in the Dock; 'activate' reopens a window
    if (process.platform !== 'darwin') app.quit()
  })

  // Quit can land inside the debounce window of the engines' document caches —
  // hold the quit once, flush everything to disk, then resume quitting.
  let quitFlushed = false
  app.on('before-quit', (event) => {
    // Quitting with windows open (Cmd+Q, an update restart): every window's
    // strip is the session. After the last window closed there is nothing
    // left here, and that window already wrote its own.
    if (!sessionQuitting && sessionWindows.size > 0) {
      sessionQuitting = true
      writeSession()
    }
    if (quitFlushed) return
    quitFlushed = true
    event.preventDefault()
    void flushAllAnnotations().finally(() => app.quit())
  })
}

/** Where an additional window should open: cascaded off the window it was
 *  opened FROM (not off the saved bounds from a previous session, which may sit
 *  behind a maximized window or on a display that is no longer attached), then
 *  clamped into that display's work area so it can never land off-screen.
 *  Returns null for the first window, which uses the remembered bounds. */
function cascadeBounds(
  source: BrowserWindow | null
): { x: number; y: number; width: number; height: number } | null {
  if (!source || source.isDestroyed()) return null
  const CASCADE = 34
  const at = source.getBounds()
  // Size from the NORMAL bounds: cascading a maximized window at full screen
  // size would cover the original completely and read as "nothing happened".
  const size = source.getNormalBounds()
  const width = Math.max(640, size.width)
  const height = Math.max(480, size.height)
  const area = screen.getDisplayNearestPoint({ x: at.x, y: at.y }).workArea
  const fit = (v: number, min: number, span: number, extent: number): number =>
    Math.max(min, Math.min(v, min + span - extent))
  return {
    x: fit(at.x + CASCADE, area.x, area.width, width),
    y: fit(at.y + CASCADE, area.y, area.height, height),
    width,
    height
  }
}

/** A remembered rect is only trusted back onto a display that still exists.
 *  Bounds saved while a window sat on a since-unplugged monitor reopen it
 *  fully off-screen — the assistant window shipped doing exactly that (closed
 *  at y −1209 on a display above the primary, reopened after undocking with
 *  nothing visible anywhere). Clamp into the work area of the closest live
 *  display, the same guard cascadeBounds gives new document windows. */
function onLiveDisplay(saved: { x: number; y: number; width: number; height: number }): {
  x: number
  y: number
  width: number
  height: number
} {
  const area = screen.getDisplayMatching(saved).workArea
  const width = Math.min(saved.width, area.width)
  const height = Math.min(saved.height, area.height)
  const fit = (v: number, min: number, span: number, extent: number): number =>
    Math.max(min, Math.min(v, min + span - extent))
  return {
    x: fit(saved.x, area.x, area.width, width),
    y: fit(saved.y, area.y, area.height, height),
    width,
    height
  }
}

function createWindow(openPath?: string | null, restore?: StoredSessionWindow): BrowserWindow {
  const state = getState()
  // A window coming back from the session stands where it stood (clamped onto
  // a display that still exists); every other window cascades as before
  const restored = restore?.bounds
  const cascade = restored
    ? null
    : cascadeBounds(BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null)
  // The only fix here that is a code change rather than a type one: Electron's
  // option type declares `x?: number` without `| undefined`, and "no saved
  // position" genuinely has to be expressed by LEAVING THE KEYS OUT — that is
  // what makes Electron centre a first window on the primary display. Passing
  // `x: undefined` did the same thing in practice, but the type is right to
  // insist, so the absence is now explicit.
  const source = restored ?? state.window
  const remembered =
    source?.x !== undefined && source?.y !== undefined
      ? onLiveDisplay({
          x: source.x,
          y: source.y,
          width: source.width,
          height: source.height
        })
      : null
  const position = cascade
    ? { x: cascade.x, y: cascade.y }
    : remembered
      ? { x: remembered.x, y: remembered.y }
      : {}

  const win = new BrowserWindow({
    width: cascade?.width ?? remembered?.width ?? source?.width ?? 1280,
    height: cascade?.height ?? remembered?.height ?? source?.height ?? 860,
    ...position,
    minWidth: 640,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#1c1c1e',
    // Edge-style: frameless with native window controls overlaying our
    // own titlebar strip (which hosts the document tabs). On macOS the
    // overlay is the traffic lights (left side, colors not configurable);
    // the strip insets itself via env(titlebar-area-*) on both platforms.
    titleBarStyle: 'hidden',
    titleBarOverlay:
      process.platform === 'darwin'
        ? { height: 36 }
        : { ...initialTitleBarColors(), height: 36 },
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 12, y: 10 } } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js')
    }
  })

  // Only the first window restores the maximized state — and a window coming
  // back from the session, which restores its own
  if (source?.maximized && !cascade) win.maximize()
  // Capture the id now: win.webContents throws "Object has been destroyed"
  // when read inside the 'closed' handler
  const wcId = win.webContents.id
  if (openPath) pendingPaths.set(wcId, openPath)
  if (restore) {
    pendingSessions.set(wcId, {
      tabs: restore.tabs,
      active: restore.active,
      ...(restore.groups ? { groups: restore.groups } : {})
    })
  }

  // Guard: the window can be closed before ready-to-show ever fires
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return
    win.show()
    // show() alone left the new window BEHIND the one it was opened from (the
    // owner's "visningen hopper ikke til det nye vinduet", and no obvious way
    // to reach it afterwards). Raise it above the others and hand it the
    // keyboard explicitly — the app is already the foreground process here, so
    // this is not a focus steal.
    win.moveTop()
    win.focus()
  })

  // Persist this window's bounds as the default for the next launch, and
  // guard against closing with unsaved annotation changes
  win.on('close', (event) => {
    if (win.isDestroyed()) return
    const bounds = win.getNormalBounds()
    getState().window = { ...bounds, maximized: win.isMaximized() }
    saveState()
    // The session's copy of where this window stood — 'closed' is too late
    const entry = sessionWindows.get(wcId)
    const stood = boundsOf(win)
    if (entry && stood) entry.bounds = stood

    if (forceClose.has(wcId)) return
    const dirty = [...(openDocs.get(wcId) ?? [])].filter(hasDraft)
    if (dirty.length === 0) return
    event.preventDefault()
    const s = dialogStrings()
    void dialog
      .showMessageBox(win, {
        type: 'question',
        buttons: s.buttons,
        defaultId: 0,
        cancelId: 2,
        noLink: true,
        message:
          dirty.length === 1 ? s.message(basename(dirty[0])) : s.messageMany(dirty.length),
        detail: s.detail
      })
      .then(async ({ response }) => {
        if (response === 2) {
          sessionQuitting = false // a quit this close was part of is off too
          return // Avbryt
        }
        // One unwritable document must not abandon the rest, and must not let
        // the window close over marks that never reached disk. Collect the
        // failures, save what can be saved, then report and stay open.
        const failed: string[] = []
        for (const path of dirty) {
          try {
            if (response === 0) {
              // "Lagre alle" would overwrite each `path` in place. Any document
              // whose file changed outside the app since editing began needs its
              // own decision (save the old marks as a copy, or drop them) — a
              // blind overwrite would clobber the newer external version. The
              // common case (nothing changed) shows no extra dialogs.
              const external = wasModifiedExternally(path)
              const readOnly = !external && isReadOnly(path)
              const over = readOnly ? await askReadOnlyVerdict(win, path) : null
              if (external || (over !== null && over !== 'overwrite')) {
                const nested = external
                  ? await askExternalUpdateVerdict(win, path)
                  : over === 'copy'
                    ? 'save'
                    : 'cancel'
                if (nested === 'cancel') {
                  sessionQuitting = false
                  return // abort the whole close, keep every draft
                }
                if (nested === 'save') {
                  await flushAnnotations(draftPathFor(path))
                  const result = await dialog.showSaveDialog(win, {
                    defaultPath: basename(path),
                    filters: [{ name: 'PDF', extensions: ['pdf'] }]
                  })
                  if (result.canceled || !result.filePath) {
                    sessionQuitting = false
                    return // cancelled picker aborts too
                  }
                  copyWritable(readPathFor(path), result.filePath)
                }
                // 'save' (copy written elsewhere) or 'discard': the draft is
                // spent and the original stays as it is on disk.
                await dropAnnotations(draftPathFor(path)).catch(() => {})
                discardDraft(path)
              } else {
                // Pending annotation writes may still sit in the engine cache.
                // Throwing (not flushDraft): saveDraft deletes the draft right
                // after, so a swallowed flush failure loses the newest marks.
                await flushAnnotations(draftPathFor(path))
                saveDraft(path, over === 'overwrite')
              }
            } else {
              // Drop cached changes FIRST so a late debounced flush can't
              // resurrect the draft file we're about to delete
              await dropAnnotations(draftPathFor(path)).catch(() => {})
              discardDraft(path)
            }
          } catch (err) {
            console.error(`[pdfx] close-time save failed for ${path}:`, err)
            failed.push(`«${basename(path)}» (${err instanceof Error ? err.message : String(err)})`)
          }
        }
        if (failed.length > 0) {
          // preventDefault still stands — say why, rather than looking frozen.
          sessionQuitting = false
          dialog.showErrorBox(s.saveFailedTitle, s.saveFailedDetail(failed.join(', ')))
          return
        }
        forceClose.add(wcId)
        if (!win.isDestroyed()) win.close()
      })
      .catch((err) => {
        // The dialog itself failed (or a throw escaped the loop). Never leave
        // the window silently refusing to close.
        console.error('[pdfx] unsaved-changes prompt failed:', err)
        dialog.showErrorBox(
          s.saveFailedTitle,
          s.saveFailedDetail(err instanceof Error ? err.message : String(err))
        )
      })
  })

  win.on('closed', () => {
    pendingPaths.delete(wcId)
    pendingSessions.delete(wcId)
    openDocs.delete(wcId)
    pruneWatchers()
    forceClose.delete(wcId)
    // The session (see sessionWindows): a quit already wrote every window; the
    // last window closing writes its own strip as the one to come back; one of
    // several closing drops out of it
    if (sessionWindows.has(wcId)) {
      const last = sessionWindows.size === 1
      if (!sessionQuitting && last) writeSession()
      sessionWindows.delete(wcId)
      if (!sessionQuitting && !last) writeSession()
    }
  })

  // The renderer hides its titlebar strip while in OS fullscreen
  win.on('enter-full-screen', () => {
    if (!win.isDestroyed()) win.webContents.send('window:fullscreen', true)
  })
  win.on('leave-full-screen', () => {
    if (!win.isDestroyed()) win.webContents.send('window:fullscreen', false)
  })

  // Open external links in the system browser, never inside the app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

// ---------- The detached assistant window ----------

/** docPath → its assistant window: detaching twice focuses the one that exists.
 *  These windows are chat-only — they never register in openDocs (no document
 *  is "open" in them for the unsaved-changes guard, and assistant:jump routing
 *  below relies on exactly that to find VIEWERS of a path, never assistants. */
const assistantWindows = new Map<string, BrowserWindow>()

function createAssistantWindow(path: string): BrowserWindow {
  const existing = assistantWindows.get(path)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.moveTop()
    existing.focus()
    return existing
  }
  const saved = getState().assistantWindow
  const remembered =
    saved && saved.x !== undefined && saved.y !== undefined
      ? onLiveDisplay({ x: saved.x, y: saved.y, width: saved.width, height: saved.height })
      : null
  const win = new BrowserWindow({
    // Its own remembered bounds under state.assistantWindow — a chat column is
    // not a document window, and neither one's size should leak into the other.
    width: remembered?.width ?? saved?.width ?? 460,
    height: remembered?.height ?? saved?.height ?? 760,
    ...(remembered ? { x: remembered.x, y: remembered.y } : {}),
    minWidth: 320,
    minHeight: 420,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#1c1c1e',
    // Same frameless chrome as the main window; the renderer's assistant shell
    // draws its own slim titlebar strip inset via env(titlebar-area-*).
    titleBarStyle: 'hidden',
    titleBarOverlay:
      process.platform === 'darwin'
        ? { height: 36 }
        : { ...initialTitleBarColors(), height: 36 },
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 12, y: 10 } } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js')
    }
  })
  assistantWindows.set(path, win)

  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return
    win.show()
    win.moveTop()
    win.focus()
  })
  // Bounds are tracked live and persisted on 'closed', NOT in a 'close'
  // handler: the panel's own ✕ closes this window via window.close() from the
  // renderer, and that teardown path skips the 'close' event entirely (found
  // by test:assistant — the native X fires it, the renderer route does not).
  // After 'closed' the window object cannot be measured, hence the tracking.
  let lastBounds = win.getNormalBounds()
  const rememberBounds = (): void => {
    if (!win.isDestroyed() && !win.isMinimized()) lastBounds = win.getNormalBounds()
  }
  win.on('resize', rememberBounds)
  win.on('move', rememberBounds)
  win.on('closed', () => {
    getState().assistantWindow = lastBounds
    saveState()
    if (assistantWindows.get(path) === win) assistantWindows.delete(path)
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) shell.openExternal(url)
    return { action: 'deny' }
  })

  const hash = buildAssistantHash(path)
  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'), { hash })
  }
  return win
}

/** The write-engines cache open docs keyed on the DRAFT path and flush to
 *  disk on a debounce (see doc-cache.ts) — force the flush before any code
 *  path reads the draft's bytes. Logs instead of throwing: reading a briefly-
 *  stale draft beats failing the caller outright.
 *
 *  READ PATHS ONLY. Anything that then copies the draft over the original (or
 *  to a new destination) must call flushAnnotations directly and let it throw:
 *  saving stale bytes and reporting success loses the user's newest marks. */
async function flushDraft(originalPath: string): Promise<void> {
  try {
    await flushAnnotations(draftPathFor(originalPath))
  } catch (err) {
    console.error(`[pdfx] annotation flush failed for ${originalPath}:`, err)
  }
}

// A PDF handler is regularly launched BY the program still writing the file: a
// LaTeX rebuild, a download finishing, an app copying an attachment out of its
// own storage and opening it in the same breath. One read then returns a
// half-written file, which the parser can only call a broken PDF.
//
// The test is whether the file is WHOLE, not whether it has stopped moving: a
// copy that pauses for a moment looks settled by timestamps alone, and a
// truncated PDF is exactly what a paused copy leaves behind. Every complete PDF
// ends with an %%EOF marker, so waiting for one in the tail asks the real
// question. The mtime/size check on top of it catches the file still growing
// past an EOF that an earlier incremental save left mid-file.
//
// Only ever asked for on a retry — a first open never waits.
/** A 1×1 transparent PNG: the drag image of last resort (see tab:drag-file) */
const BLANK_PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

const SETTLE_POLL_MS = 120
const SETTLE_TIMEOUT_MS = 2000
/** Enough tail to hold the trailer and any junk a writer leaves after it */
const EOF_SCAN_BYTES = 2048

async function looksComplete(path: string): Promise<string | null> {
  try {
    const { size, mtimeMs } = await stat(path)
    const handle = await open(path, 'r')
    try {
      const length = Math.min(EOF_SCAN_BYTES, size)
      const tail = Buffer.alloc(length)
      await handle.read(tail, 0, length, Math.max(0, size - length))
      if (!tail.includes('%%EOF')) return null
    } finally {
      await handle.close()
    }
    return `${size}:${mtimeMs}`
  } catch {
    return null // gone, locked or unreadable: let the read itself report it
  }
}

async function waitUntilWhole(path: string): Promise<void> {
  let previous: string | null = null
  const deadline = Date.now() + SETTLE_TIMEOUT_MS
  for (;;) {
    const current = await looksComplete(path)
    if (current !== null && current === previous) return
    if (Date.now() >= deadline) return
    previous = current
    await new Promise((resolve) => setTimeout(resolve, SETTLE_POLL_MS))
  }
  // Timing out reads anyway: a writer this slow is better reported as a broken
  // file than waited on while the window sits empty.
}

// ---------- Files changing on disk (issue #41) ----------
//
// A document open in any window is watched for changes made outside the app —
// a LaTeX build, a sync client, another program's save — and the windows
// holding it are told, so a clean tab can reload and a tab with unsaved marks
// can offer to (App.tsx decides; main only reports). Watched through its
// FOLDER: an atomic replace (write a temp file, rename it over the original —
// what most writers do, our own saveDraft included) swaps the inode, and an
// inotify watch on the file itself dies with the old one. The per-path
// fingerprint (size:mtime, recorded at every read and every save of ours) is
// what separates a change from the noise: our own save, a touch, the same
// bytes written again. A write in progress is waited out by the same rule a
// torn open uses (waitUntilWhole), so the renderer never reads half a file.
const fileWatchers = new Map<string, { watcher: FSWatcher; timer: NodeJS.Timeout | null }>()
/** path → `size:mtimeMs` as we last read or wrote it */
const lastSeen = new Map<string, string>()
const WATCH_DEBOUNCE_MS = 300

async function fingerprintOf(path: string): Promise<string | null> {
  try {
    const { size, mtimeMs } = await stat(path)
    return `${size}:${mtimeMs}`
  } catch {
    return null
  }
}

/** Record the file as we last read or wrote it, so the watcher stays quiet
 *  about our own doing */
async function noteFileSeen(path: string): Promise<void> {
  const fp = await fingerprintOf(path)
  if (fp) lastSeen.set(path, fp)
}

async function announceDiskChange(path: string): Promise<void> {
  if (!fileWatchers.has(path)) return
  await waitUntilWhole(path)
  const fp = await fingerprintOf(path)
  // Gone (the renderer hears of that when it next reads), our own write, or a
  // touch that changed nothing we read: say nothing
  if (!fp || fp === lastSeen.get(path)) return
  lastSeen.set(path, fp)
  for (const [wcId, paths] of openDocs) {
    if (!paths.has(path)) continue
    const win = BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && !w.webContents.isDestroyed() && w.webContents.id === wcId
    )
    win?.webContents.send('doc:changed-on-disk', path)
  }
}

function watchFile(path: string): void {
  if (fileWatchers.has(path)) return
  const name = basename(path).toLowerCase()
  try {
    const entry: { watcher: FSWatcher; timer: NodeJS.Timeout | null } = {
      watcher: watch(dirname(path), (_event, changed) => {
        // The name is the file's on Windows and Linux; macOS may report null
        // for the folder itself, which the fingerprint check then settles
        if (typeof changed === 'string' && changed.toLowerCase() !== name) return
        if (entry.timer) clearTimeout(entry.timer)
        entry.timer = setTimeout(() => {
          entry.timer = null
          void announceDiskChange(path)
        }, WATCH_DEBOUNCE_MS)
      }),
      timer: null
    }
    // A folder that stops being watchable (a share that went away): no
    // reload, no crash — the next open reads fresh bytes anyway
    entry.watcher.on('error', () => stopWatching(path))
    fileWatchers.set(path, entry)
  } catch {
    // Cannot watch here (a network share, a folder without the right): the
    // document still opens, it just does not follow the file
  }
}

function stopWatching(path: string): void {
  const entry = fileWatchers.get(path)
  if (!entry) return
  if (entry.timer) clearTimeout(entry.timer)
  entry.watcher.close()
  fileWatchers.delete(path)
  lastSeen.delete(path)
}

/** Drop the watchers of paths no window holds any more */
function pruneWatchers(): void {
  const held = new Set<string>()
  for (const paths of openDocs.values()) for (const p of paths) held.add(p)
  for (const path of [...fileWatchers.keys()]) if (!held.has(path)) stopWatching(path)
}

async function loadPdf(given: string, awaitSettled = false): Promise<FilePayload | FileError> {
  // The path returned below becomes the document's identity in the renderer and
  // is what every later save, draft and close is keyed by — so a Windows 8.3
  // alias handed to us by a launcher ("EFFECT~1.pdf") is replaced by the real
  // name here, once, for every way a file can be opened (issue #24).
  const path = toLongPath(given)
  try {
    // Recent annotation writes may still sit in the engine's cached doc —
    // flush so the bytes we hand the renderer include them
    await flushDraft(path)
    // A leftover draft means unsaved changes from a previous session —
    // load those bytes so the work is silently recovered
    if (awaitSettled) await waitUntilWhole(readPathFor(path))
    const data = await readFile(readPathFor(path))
    void noteFileSeen(path)
    const name = basename(path)
    addRecent(path, name)
    app.addRecentDocument(path)
    return { path, name, data: new Uint8Array(data) }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

function registerIpc(): void {
  registerAiIpc()
  ipcMain.handle('dialog:open', async (e) => {
    const parent = windowFor(e)
    if (!parent) return null
    const result = await dialog.showOpenDialog(parent, {
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
      properties: ['openFile']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return loadPdf(result.filePaths[0])
  })

  // Open a new top-level window, optionally loading a document — lets the user
  // place documents side by side or view two spots in one file at once
  ipcMain.on('window:new', (_e, path?: string) => {
    createWindow(typeof path === 'string' && path ? path : null)
  })

  // Detach the assistant into its own window (or focus the one it has)
  ipcMain.on('window:assistant', (_e, path: string) => {
    if (typeof path === 'string' && path) createAssistantWindow(path)
  })

  // A citation clicked in a detached assistant: hand it to a window SHOWING
  // the document and raise that window — the same restore/raise dance as
  // tab:drop-at-cursor. Viewers register in openDocs (doc:opened); assistant
  // windows never do, so this can only route to a real viewer. False when
  // nobody has the document open; the assistant offers to open it instead.
  ipcMain.handle('assistant:jump', (e, path: string, target: AiCitationTarget) => {
    for (const [wcId, paths] of openDocs) {
      if (wcId === e.sender.id || !paths.has(path)) continue
      const win = BrowserWindow.getAllWindows().find(
        (w) => !w.isDestroyed() && !w.webContents.isDestroyed() && w.webContents.id === wcId
      )
      if (!win) continue
      win.webContents.send('assistant:jump-to', path, target)
      if (win.isMinimized()) win.restore()
      win.moveTop()
      win.focus()
      return true
    }
    return false
  })

  // A tab is being dragged. The strip cancels its HTML5 drag and asks for
  // THIS instead: a native file drag of the document — the drag Explorer
  // starts — so the tab can be dropped wherever a file can (a browser's upload
  // field, an e-mail, a chat, a folder) and into another PDF Scholar window,
  // which takes it through its ordinary file-drop handler like any PDF from
  // the OS: same hint, same «which column» targeting. Emil, 2026-09-17:
  // dragging a tab into another window should work like a file upload.
  //
  // startDrag returns when the OS drop is over (a nested message loop on
  // Windows/Linux). The receiving window's renderer then reports the landing
  // through file:drop-landed a few ms later — that report, not the cursor
  // position, is what tells the source its tab arrived and may close: a
  // drop on the target's window-controls overlay never reaches its DOM, and a
  // cursor test alone would have closed a tab nothing took. The document's
  // draft (unsaved annotations) is keyed by path in main, so it travels with
  // the path — the target picks it back up, the source closes without asking.
  //
  // Dropping outside every window is the OS's business now (Explorer copies,
  // a browser uploads) — the tear-off into a fresh window lives in the tab
  // menu («Flytt til nytt vindu»), since nothing tells us whether the drop was
  // accepted by someone else. On macOS the native drag may return before the
  // drop; the landing report then finds no drag in flight and the source keeps
  // its tab (a copy, not a move) — see docs/PLATFORMS.md.
  //
  // MOUSE ONLY. The OS drag loop (DoDragDrop on Windows) ends when the button
  // that was down at its start is released; called with no button down it
  // never returns, and this process is wedged for good — no IPC, no DevTools,
  // no way out but Task Manager (measured 2026-09-17: a synthetic dragstart
  // froze the built app). The strip therefore starts this only for a drag it
  // saw begin with a mouse button; touch, pen and anything synthetic keep the
  // HTML5 drag and tab:drop-at-cursor below. Nothing here can check the
  // button — Electron has no API for it — so that gate is the whole guard.
  let tabDragInFlight: { path: string; sourceId: number; landed: boolean } | null = null
  ipcMain.on('file:drop-landed', (e, path: string) => {
    const flight = tabDragInFlight
    if (flight && flight.path === path && flight.sourceId !== e.sender.id) flight.landed = true
  })
  ipcMain.handle('tab:drag-file', async (e, path: string): Promise<TabDropResult> => {
    const source = BrowserWindow.fromWebContents(e.sender)
    const flight = { path, sourceId: e.sender.id, landed: false }
    tabDragInFlight = flight
    try {
      // The OS icon for the file, as Explorer would show it; startDrag refuses
      // an empty image, so a 1×1 pixel stands in if the shell has none
      const icon = await app.getFileIcon(path, { size: 'normal' }).catch(() => nativeImage.createEmpty())
      e.sender.startDrag({
        file: path,
        icon: icon.isEmpty() ? nativeImage.createFromDataURL(BLANK_PIXEL) : icon
      })
      const pt = screen.getCursorScreenPoint()
      const inBounds = (win: BrowserWindow): boolean => {
        const b = win.getBounds()
        return pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height
      }
      const overAnother = BrowserWindow.getAllWindows().some(
        (w) => w !== source && !w.isDestroyed() && !w.isMinimized() && inBounds(w)
      )
      // The target's drop event, its path lookup and the report are all
      // asynchronous relative to the drag's end — give them a moment
      if (overAnother) {
        const deadline = Date.now() + 800
        while (!flight.landed && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25))
      }
      if (flight.landed) return 'window'
      if (source && !source.isDestroyed() && inBounds(source)) return 'same'
      return 'outside'
    } catch (err) {
      console.warn('tab:drag-file failed', err)
      return 'same'
    } finally {
      if (tabDragInFlight === flight) tabDragInFlight = null
    }
  })

  // The in-window HTML5 drag ended (touch, pen — whatever the native file drag
  // above may not take). HTML5 drag events don't cross OS window boundaries, so
  // main hit-tests the OS cursor against every window's bounds and decides
  // where the document goes: another window merges it (open-path), the desktop
  // tears it off into a fresh window, the source window is a no-op (the
  // reorder / same-file split already happened in the renderer). The draft
  // travels by path exactly as for the native drag.
  ipcMain.handle('tab:drop-at-cursor', (e, path: string): TabDropResult => {
    const source = BrowserWindow.fromWebContents(e.sender)
    const pt = screen.getCursorScreenPoint()
    const inBounds = (win: BrowserWindow): boolean => {
      const b = win.getBounds()
      return pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height
    }
    const target = BrowserWindow.getAllWindows().find(
      (w) => w !== source && !w.isDestroyed() && !w.isMinimized() && inBounds(w)
    )
    if (target) {
      if (!target.webContents.isDestroyed()) target.webContents.send('open-path', path)
      if (target.isMinimized()) target.restore()
      target.moveTop()
      target.focus()
      return 'window'
    }
    if (source && !source.isDestroyed() && inBounds(source)) return 'same'
    createWindow(path)
    return 'new'
  })

  // Where the mouse is in the window that asks, in its page's CSS pixels (the
  // unpinned toolbar, issue #224: over the empty part of the tab strip the
  // page gets no mouse events, so it cannot tell that from outside the window).
  // Wayland tells no program where the pointer is — Electron answers with the
  // screen's corner there, which would read as «resting in the strip».
  const pointerUnknown = process.platform === 'linux' && !!process.env.WAYLAND_DISPLAY
  ipcMain.handle('window:pointer', (e): { x: number; y: number } | null => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (pointerUnknown || !win || win.isMinimized() || !win.isVisible()) return null
    const pt = screen.getCursorScreenPoint()
    const b = win.getContentBounds()
    const x = pt.x - b.x
    const y = pt.y - b.y
    if (x < 0 || y < 0 || x >= b.width || y >= b.height) return null
    const zoom = e.sender.getZoomFactor()
    return { x: x / zoom, y: y / zoom }
  })

  ipcMain.handle('file:read', (_e, path: string, opts?: { awaitSettled?: boolean }) =>
    loadPdf(path, opts?.awaitSettled === true)
  )

  ipcMain.handle('recents:get', () => getState().recents)

  // The library's grid pictures (issue #28). Every handler checks the path
  // against the recents: that list is the only thing a picture belongs to, and
  // it keeps the byte read below from being a general «read any file» channel.
  const recentThumbs = createRecentThumbStore(join(app.getPath('userData'), 'recent-thumbs'))
  const isRecent = (path: unknown): path is string =>
    typeof path === 'string' && getState().recents.some((r) => r.path === path)

  ipcMain.handle('recent-thumbs:get', async (): Promise<Record<string, RecentThumbView>> => {
    const { recents, positions } = getState()
    const paths = recents.map((r) => r.path)
    await recentThumbs.prune(paths)
    const stored = await recentThumbs.get(paths)
    const out: Record<string, RecentThumbView> = {}
    for (const [path, thumb] of Object.entries(stored)) {
      const page = positions[path]?.page
      out[path] = page === undefined ? thumb : { ...thumb, page }
    }
    return out
  })

  // Keeping the list tidy (issue #29). A removal takes the picture with it at
  // once — the grid's own prune runs only while the grid is shown, and an entry
  // taken out of the LIST view must not leave its page 1 on disk.
  ipcMain.handle('recents:remove', async (_e, path: unknown): Promise<RecentFile[]> => {
    if (typeof path !== 'string') return getState().recents
    const recents = removeRecentEntry(path)
    await recentThumbs.forget(path).catch(() => {})
    return recents
  })
  ipcMain.handle('recents:restore', (_e, entry: RecentFile, index: unknown): RecentFile[] =>
    restoreRecentEntry(entry, typeof index === 'number' ? index : 0)
  )
  ipcMain.handle('recents:pin', (_e, path: unknown, pinned: unknown): RecentFile[] =>
    typeof path === 'string' ? pinRecentEntry(path, pinned === true) : getState().recents
  )
  // The library's folders (shared/library-folders.ts) — the op is checked there
  ipcMain.handle('library-folders:get', () => getState().libraryFolders)
  ipcMain.handle('library-folders:op', (_e, op: unknown) => libraryFolderChange(op))

  ipcMain.on('recent-thumbs:set', (_e, path: unknown, thumb: RecentThumb) => {
    if (!isRecent(path)) return
    recentThumbs.set(path, thumb).catch((err) => console.error('pdfx: recent thumb not stored', err))
  })

  // Not loadPdf: that files the document as just opened (recents order, the
  // OS jump list), and the grid reading a picture is not the reader opening it.
  // The draft is read when there is one — it is what opening the file shows.
  ipcMain.handle('recent-thumbs:read', async (_e, path: unknown): Promise<Uint8Array | null> => {
    if (!isRecent(path)) return null
    try {
      const file = readPathFor(path)
      const info = await stat(file)
      if (!info.isFile() || info.size > RECENT_THUMB_READ_MAX_BYTES) return null
      return new Uint8Array(await readFile(file))
    } catch {
      return null
    }
  })

  ipcMain.handle('settings:get', () => getState().settings)

  registerFileIconIpc(windowFor)
  // «Les sammen» (tool-bridge.ts): listens only while its switch and some
  // tool's are on — a change in the dialog starts or stops it at once
  const toolBridge: ToolBridgeContext = { createWindow: () => createWindow() }
  registerMcpIpc(windowFor, (policy) => void syncToolBridge(toolBridge, policy))
  registerToolBridgeIpc(toolBridge)

  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('app:news-claim', () => claimNewsSince())

  // The OS's own language list, not app.getLocale(): Chromium falls back to
  // en-US for a language it ships no translation for, and the AI's default
  // answer language (shared/answer-language.ts) is meant to see past that
  ipcMain.handle('app:system-languages', (): string[] => {
    try {
      const preferred = app.getPreferredSystemLanguages()
      if (preferred.length) return preferred
    } catch {
      // fall through to the app locale
    }
    return [app.getLocale()]
  })

  ipcMain.handle('position:get', (_e, path: string) => getState().positions[path] ?? null)

  ipcMain.handle('bookmarks:get', (_e, path: string) => getBookmarks(path))

  ipcMain.handle('pending-path:get', (e) => {
    const id = e.sender.id
    const path = pendingPaths.get(id) ?? null
    pendingPaths.delete(id)
    return path
  })

  // Pulled, like the pending path: a push before the renderer listens is lost
  ipcMain.handle('pending-session:get', (e): SessionWindow | null => {
    const id = e.sender.id
    const session = pendingSessions.get(id) ?? null
    pendingSessions.delete(id)
    return session
  })

  ipcMain.on('session:set', (e, raw: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || win.isDestroyed()) return
    const clean = sanitizeSessionWindow(raw)
    const prev = sessionWindows.get(e.sender.id)
    sessionWindows.set(e.sender.id, {
      win,
      tabs: clean?.tabs ?? [],
      active: clean?.active ?? 0,
      ...(clean?.groups ? { groups: clean.groups } : {}),
      ...(prev?.bounds ? { bounds: prev.bounds } : {})
    })
    if (!sessionQuitting) scheduleSessionWrite()
  })

  ipcMain.on('position:set', (_e, path: string, pos: ReadingPosition) => setPosition(path, pos))

  ipcMain.on('bookmarks:set', (_e, path: string, bookmarks: DocBookmark[]) =>
    setBookmarks(path, bookmarks)
  )

  // The AI conversations (issue #46): one file per document under
  // userData/chats (src/main/chat-history.ts). A write is awaited by the
  // renderer, and every OTHER window hears of it — a docked panel and a
  // detached assistant edit the same history, and the cross-document view
  // in any window lists it.
  const chats = createChatHistoryStore(join(app.getPath('userData'), 'chats'))
  ipcMain.handle('chats:get', (_e, path: unknown): Promise<StoredConversation[]> =>
    typeof path === 'string' && path ? chats.get(path) : Promise.resolve([])
  )
  ipcMain.handle('chats:set', async (e, path: unknown, name: unknown, list: unknown): Promise<void> => {
    if (typeof path !== 'string' || !path) return
    // The renderer strips a password-protected document's images before it
    // writes; main holds that line too whenever it knows the document was
    // unlocked this session — the same belt-and-braces as the picture store
    const clean = sanitizeConversations(list)
    const stored = passwordFor(path) !== undefined ? withoutImages(clean) : clean
    await chats.set(path, typeof name === 'string' ? name : '', stored)
    for (const w of BrowserWindow.getAllWindows()) {
      if (w.isDestroyed() || w.webContents.isDestroyed() || w.webContents.id === e.sender.id) continue
      w.webContents.send('chats:changed', path)
    }
  })
  // The list a window receives carries no conversation text, and the search
  // runs here over main's cached summaries: 5 000 conversations' text is
  // ~22 MB that every listing used to send across (measured 2026-10-23)
  ipcMain.handle('chats:list', async () => (await chats.list()).map(toMeta))
  ipcMain.handle('chats:search', async (_e, query: unknown) =>
    searchConversations(await chats.list(), typeof query === 'string' ? query.slice(0, 500) : '')
  )

  // Each document's notes, written by the viewer once its marks settle
  // (shared/research-notes.ts) — what the MCP server reads besides the
  // conversations. A document unlocked this session is recorded as locked
  // whatever the renderer sent: its words do not go on disk in the clear.
  const notes = createNotesStore(join(app.getPath('userData'), 'notes'))
  /** The file a record is built from, as `mtime:size` — null when unreadable */
  const fileStamp = async (path: string): Promise<string | null> => {
    try {
      const info = await stat(readPathFor(path))
      return info.isFile() ? `${info.mtimeMs}:${info.size}` : null
    } catch {
      return null
    }
  }
  ipcMain.handle('notes:set', async (_e, record: unknown): Promise<void> => {
    const doc = sanitizeDocNotes(record)
    // An attachment opened from a filing is our own temp copy — its notes
    // would name a file the reader never kept
    if (!doc || doc.path.startsWith(attachmentTempRoot())) return
    await notes.set(passwordFor(doc.path) !== undefined ? { ...doc, locked: true, notes: [] } : doc)
    const stamp = await fileStamp(doc.path)
    if (stamp) {
      getState().notesScanned[doc.path] = stamp
      saveState()
    }
  })

  // The quiet pass over the recents (src/renderer/src/notes-backfill.ts): a
  // document read before notes were kept, or changed since its record was
  // built, has its marks read once from the file — only while some tool may
  // read, never one kept out, each handed out once per session so two
  // windows never read the same file
  const backfillHandedOut = new Set<string>()
  ipcMain.handle('notes:backfill-targets', async (): Promise<{ path: string; name: string }[]> => {
    const state = getState()
    if (!sharesWithAny(state.mcp)) return []
    const foldCase = process.platform !== 'linux'
    const recentPaths = new Set(state.recents.map((r) => r.path))
    // Stamps of documents that have left the recents are not kept
    for (const p of Object.keys(state.notesScanned)) if (!recentPaths.has(p)) delete state.notesScanned[p]
    const out: { path: string; name: string }[] = []
    for (const r of state.recents) {
      if (backfillHandedOut.has(r.path) || excludedBy(r.path, state.mcp, foldCase)) continue
      if (r.path.startsWith(attachmentTempRoot())) continue
      const stamp = await fileStamp(r.path)
      if (!stamp || state.notesScanned[r.path] === stamp) continue
      backfillHandedOut.add(r.path)
      out.push({ path: r.path, name: r.name })
    }
    return out
  })

  // The panel's list of what may be shared: every document with notes or
  // conversations, and whether it is kept out. The paths stay in the app.
  ipcMain.handle('mcp:documents', async (): Promise<McpDocument[]> => {
    const policy = getState().mcp
    const foldCase = process.platform !== 'linux'
    const [records, summaries] = await Promise.all([notes.all(), chats.list()])
    const byPath = new Map<string, McpDocument>()
    const docOf = (path: string, name: string): McpDocument => {
      let d = byPath.get(path)
      if (!d) {
        d = { path, name, notes: 0, conversations: 0, updatedAt: 0, locked: false, excluded: excludedBy(path, policy, foldCase) }
        byPath.set(path, d)
      }
      return d
    }
    for (const n of records) {
      const d = docOf(n.path, n.name)
      d.notes = n.notes.length
      d.locked = n.locked === true
      d.updatedAt = Math.max(d.updatedAt, n.updatedAt)
      if (n.title) d.title = n.title
    }
    for (const s of summaries) {
      const d = docOf(s.docPath, s.docName || docNameFromPath(s.docPath))
      d.conversations++
      d.updatedAt = Math.max(d.updatedAt, s.updatedAt)
    }
    return [...byPath.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  })

  // A document's identity across a move (issue #46; shared/doc-identity.ts):
  // the renderer reports the /ID[0] it read from the bytes, main records it
  // and carries over the records of any other path with the same fingerprint
  // whose file is gone. Every store involved is main's own, so the move is
  // one place's work and the renderer's position read waits for it.
  ipcMain.handle(
    'identity:report',
    async (_e, path: unknown, name: unknown, fingerprint: unknown): Promise<string[]> => {
      if (typeof path !== 'string' || !path || !validFingerprint(fingerprint)) return []
      const state = getState()
      const result = await rebindIdentity(path, typeof name === 'string' ? name : '', fingerprint, state.fingerprints, {
        exists: (p) => access(p).then(() => true, () => false),
        position: {
          get: async (p) => state.positions[p] ?? null,
          set: async (p, pos) => {
            if (pos) state.positions[p] = pos
            else delete state.positions[p]
          }
        },
        bookmarks: {
          get: async (p) => getBookmarks(p),
          set: async (p, list) => setBookmarks(p, list)
        },
        conversations: {
          get: (p) => chats.get(p),
          set: (p, n, list) => chats.set(p, n, list)
        },
        recents: {
          takeOut: async (p) => {
            const entry = state.recents.find((r) => r.path === p)
            if (!entry) return { pinned: false }
            removeRecentEntry(p)
            await recentThumbs.forget(p)
            return { pinned: entry.pinnedAt !== undefined, folders: entry.folders ?? [] }
          },
          pin: async (p) => {
            pinRecentEntry(p, true)
          },
          file: async (p, ids) => {
            fileRecentEntry(p, ids)
          }
        }
      })
      state.fingerprints = result.map
      saveState()
      // The notes are the file's own marks, which the viewer writes again
      // under the new path — the old path's record only names a file gone
      for (const from of result.from) await notes.remove(from)
      if (result.from.length > 0) {
        for (const w of BrowserWindow.getAllWindows()) {
          if (!w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send('chats:changed', path)
        }
      }
      return result.from
    }
  )

  // The library's tidying (issue #46): documents whose file is gone, across
  // every store main keeps per path, and forgetting them. A draft with unsaved
  // marks is NOT touched — that is work, not bookkeeping, and the reader can
  // still save it as a copy from its tab.
  const tellAllWindows = (): void => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send('chats:changed', null)
    }
  }
  ipcMain.handle('library:gone', async (): Promise<GoneDocument[]> => {
    const state = getState()
    const summaries = await chats.list()
    const counts = new Map<string, { name: string; n: number }>()
    for (const s of summaries) {
      const c = counts.get(s.docPath) ?? { name: s.docName, n: 0 }
      c.n++
      counts.set(s.docPath, c)
    }
    const paths = new Set<string>([
      ...counts.keys(),
      ...Object.keys(state.positions),
      ...Object.keys(state.bookmarks),
      ...Object.keys(state.fingerprints),
      ...state.recents.map((r) => r.path)
    ])
    const out: GoneDocument[] = []
    for (const p of [...paths].sort()) {
      // Only a real file path can be known gone; anything else (a URL handed
      // to the app, a garbage key) is left alone
      if (!isAbsolute(p)) continue
      if (await access(p).then(() => true, () => false)) continue
      const recent = state.recents.find((r) => r.path === p)
      out.push({
        path: p,
        name: counts.get(p)?.name ?? recent?.name ?? basename(p),
        conversations: counts.get(p)?.n ?? 0,
        other: p in state.positions || p in state.bookmarks || !!recent
      })
    }
    return out
  })
  ipcMain.handle('library:forget', async (_e, paths: unknown): Promise<void> => {
    if (!Array.isArray(paths)) return
    const state = getState()
    for (const p of paths) {
      if (typeof p !== 'string' || !p) continue
      await chats.set(p, '', [])
      await notes.remove(p)
      delete state.positions[p]
      delete state.fingerprints[p]
      if (p in state.bookmarks) setBookmarks(p, [])
      if (state.recents.some((r) => r.path === p)) {
        removeRecentEntry(p)
        await recentThumbs.forget(p)
      }
    }
    saveState()
    tellAllWindows()
  })

  ipcMain.on('settings:set', (_e, patch: Partial<Settings>) => {
    const state = getState()
    state.settings = mergeSettings(state.settings, patch)
    saveState()
    applyKeepAwake(state.settings.keepAwake)
  })

  // Annotation writes go to the draft copy, never the original (save model).
  //
  // There is exactly ONE draft per path, shared by every window that has the
  // document open, so the file side of "two windows editing the same PDF" is
  // already single-instance: both write into the same draft and either window's
  // Save flushes all of it. What the other windows lack is the knowledge that
  // it happened — hence the broadcast. They re-read the draft rather than
  // replaying a patch, so their view can never drift from what will be saved.
  const notifyOtherWindows = (
    senderId: number,
    path: string,
    channel: 'annots:changed-elsewhere' | 'doc:draft-ended-elsewhere' = 'annots:changed-elsewhere'
  ): void => {
    for (const [wcId, paths] of openDocs) {
      if (wcId === senderId || !paths.has(path)) continue
      const win = BrowserWindow.getAllWindows().find(
        (w) => !w.isDestroyed() && !w.webContents.isDestroyed() && w.webContents.id === wcId
      )
      win?.webContents.send(channel, path)
    }
  }

  /** The shared draft is gone (saved, or discarded): every other window holding
   *  this path still shows "unsaved changes" for work that is now either on disk
   *  or thrown away. Tell them, or they keep offering to save nothing — and on a
   *  discard they would go on showing marks the document no longer has. */
  const notifyDraftEnded = (senderId: number, path: string): void =>
    notifyOtherWindows(senderId, path, 'doc:draft-ended-elsewhere')

  /** ensureDraft copies the original into userData/drafts on the first write and
   *  throws on a full disk, a read-only or vanished source, or a locked file.
   *  The engine layer below already converts its own throws into {error}; this
   *  wrapper makes the draft step behave the same, so the renderer gets one
   *  failure shape and never sees a rejected invoke. */
  const draftFor = (path: string): string | FileError => {
    try {
      return ensureDraft(path)
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }

  ipcMain.handle('annotate', async (e, req: AnnotateRequest) => {
    const path = draftFor(req.path)
    if (typeof path !== 'string') return path
    const result = await applyAnnotation({ ...req, path })
    if ('ok' in result) notifyOtherWindows(e.sender.id, req.path)
    return result
  })

  ipcMain.handle('annotation:update', async (e, req: ModifyAnnotationRequest) => {
    const path = draftFor(req.path)
    if (typeof path !== 'string') return path
    const result = await updateAnnotation({ ...req, path })
    if ('ok' in result) notifyOtherWindows(e.sender.id, req.path)
    return result
  })

  ipcMain.handle('annotation:delete', async (e, req: DeleteAnnotationRequest) => {
    const path = draftFor(req.path)
    if (typeof path !== 'string') return path
    const result = await deleteAnnotation({ ...req, path })
    if ('ok' in result) notifyOtherWindows(e.sender.id, req.path)
    return result
  })

  // Filling a form field edits the document exactly as an annotation write
  // does — same draft, same dirty state, same cross-window notification.
  ipcMain.handle('form:set-field', async (e, req: SetFormFieldRequest) => {
    const path = draftFor(req.path)
    if (typeof path !== 'string') return path
    const result = await setFormField({ ...req, path })
    if ('ok' in result) notifyOtherWindows(e.sender.id, req.path)
    return result
  })

  // ---------- Document lifecycle (save model) ----------

  ipcMain.on('doc:opened', (e, path: string) => {
    const set = openDocs.get(e.sender.id) ?? new Set<string>()
    set.add(path)
    openDocs.set(e.sender.id, set)
    watchFile(path)
  })

  ipcMain.on('doc:closed', (e, path: string) => {
    openDocs.get(e.sender.id)?.delete(path)
    pruneWatchers()
  })

  // The renderer unlocked an encrypted document; the write engine opens the
  // DRAFT of that path, which is a byte copy and therefore carries the same
  // encryption — so the password is remembered under the draft path the engine
  // will ask for. draftPathFor is pure string arithmetic: no draft is created
  // here, and none needs to exist yet.
  ipcMain.handle('doc:unlock', (_e, path: string, password: string) => {
    // Under BOTH names the engine may be asked to open this document by: the
    // draft (every annotation write) and the original (a signature read before
    // anything has been annotated). Same file, same encryption, and remembering
    // one but not the other fails whichever call happens to come first.
    rememberPassword(draftPathFor(path), password)
    rememberPassword(path, password)
  })

  // Read from the DRAFT when there is one: the draft is what the viewer shows,
  // and a signature the user is about to invalidate by annotating is still a
  // signature that is in the document in front of them.
  // readPathFor, not draftPathFor: a document with no unsaved changes has no
  // draft file at all, and reading signatures must not depend on the user
  // having annotated first.
  ipcMain.handle('doc:signatures', (_e, path: string) => readSignatures(readPathFor(path)))

  ipcMain.handle('doc:is-dirty', (_e, path: string) => hasDraft(path))

  // Checked by the renderer before Save/Ctrl+S: true when something outside
  // the app touched the original file after this session started annotating
  // it — proceeding with a plain in-place save would silently clobber that
  // external update with the (now stale-based) draft.
  ipcMain.handle('doc:was-modified-externally', (_e, path: string) => wasModifiedExternally(path))

  ipcMain.handle('doc:save', async (e, path: string) => {
    try {
      let overReadOnly = false
      if (hasDraft(path) && isReadOnly(path)) {
        const parent = windowFor(e)
        const verdict = parent ? await askReadOnlyVerdict(parent, path) : 'cancel'
        // The copy is the renderer's own «save a copy»: the tab goes on in it
        if (verdict !== 'overwrite') return { verdict }
        overReadOnly = true
      }
      // Persist pending cached annotation writes into the draft BEFORE it is
      // copied over the original. Throwing (not flushDraft) is deliberate:
      // silently saving a stale draft would lose the user's latest marks.
      await flushAnnotations(draftPathFor(path))
      saveDraft(path, overReadOnly)
      // Before the watcher's debounce runs out: this write is ours
      await noteFileSeen(path)
      notifyDraftEnded(e.sender.id, path)
      return { ok: true }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })

  // Shows the native save/discard/cancel prompt for one document and
  // performs the chosen action; the renderer only needs the verdict
  ipcMain.handle('doc:confirm-close', async (e, path: string): Promise<CloseOutcome> => {
    if (!hasDraft(path)) return { verdict: 'discard' }
    const parent = windowFor(e)
    if (!parent) return { verdict: 'discard' }
    const s = dialogStrings()
    const { response } = await dialog.showMessageBox(parent, {
      type: 'question',
      buttons: s.buttons,
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      message: s.message(basename(path)),
      detail: s.detail
    })
    if (response === 2) return { verdict: 'cancel' }
    if (response === 0) {
      // Everything below writes the user's marks somewhere. A failure here must
      // never read as success: report it and keep the document open with its
      // draft intact, which is exactly what the caller does for 'cancel'.
      try {
        // "Lagre" would overwrite `path` in place — but if it changed outside
        // the app since editing began, that write would clobber the newer
        // external version. Ask again, this time offering to preserve the old
        // annotated draft as a copy instead of silently losing one side or the
        // other.
        const external = wasModifiedExternally(path)
        const over = !external && isReadOnly(path) ? await askReadOnlyVerdict(parent, path) : null
        if (external || (over !== null && over !== 'overwrite')) {
          const nested = external
            ? await askExternalUpdateVerdict(parent, path)
            : over === 'copy'
              ? 'save'
              : 'cancel'
          if (nested === 'cancel') return { verdict: 'cancel' }
          if (nested === 'save') {
            await flushAnnotations(draftPathFor(path))
            const result = await dialog.showSaveDialog(parent, {
              defaultPath: basename(path),
              filters: [{ name: 'PDF', extensions: ['pdf'] }]
            })
            if (result.canceled || !result.filePath) return { verdict: 'cancel' }
            copyWritable(readPathFor(path), result.filePath)
          }
          // nested 'save' (copy safely written elsewhere) or 'discard' (user
          // gave up the old edits): either way the draft is spent, and the
          // original must stay untouched — the caller reloads it fresh.
          await dropAnnotations(draftPathFor(path)).catch(() => {})
          discardDraft(path)
          notifyDraftEnded(e.sender.id, path)
          return { verdict: 'discard' }
        }
        // Throwing (not flushDraft) is deliberate, same as doc:save: the draft
        // is about to be copied over the original and then deleted, so a
        // swallowed flush failure loses the newest marks for good.
        await flushAnnotations(draftPathFor(path))
        saveDraft(path, over === 'overwrite')
      } catch (err) {
        return { verdict: 'cancel', error: err instanceof Error ? err.message : String(err) }
      }
      notifyDraftEnded(e.sender.id, path)
      return { verdict: 'save' }
    }
    // Drop cached changes FIRST: a late debounced flush must not resurrect
    // the draft file we are about to delete
    await dropAnnotations(draftPathFor(path)).catch(() => {})
    discardDraft(path)
    notifyDraftEnded(e.sender.id, path)
    return { verdict: 'discard' }
  })

  // Shown when the renderer is about to re-open a path whose tab has an
  // unsaved draft AND the file on disk has changed underneath it. Question
  // only — 'save' tells the renderer to run the save-a-copy flow (which
  // shows its own destination picker) before discarding/reloading; this
  // handler must never touch the file itself, since path now holds someone
  // else's content and doc:save's overwrite-in-place would clobber it.
  ipcMain.handle('doc:confirm-external-update', async (e, path: string) => {
    const parent = windowFor(e)
    if (!parent) return 'discard'
    return askExternalUpdateVerdict(parent, path)
  })

  // Silent draft discard, no prompt. The renderer only calls this when the
  // edits are known to be safe elsewhere: «save a copy» flushed them into the
  // copy the tab is switching to, and the original must stay as it was.
  ipcMain.handle('doc:discard', async (e, path: string) => {
    notifyDraftEnded(e.sender.id, path)
    // Drop cached changes FIRST: a late debounced flush must not resurrect
    // the draft file we are about to delete
    await dropAnnotations(draftPathFor(path)).catch(() => {})
    discardDraft(path)
    // The draft this password belonged to is gone. Re-opening the document
    // asks for it again, which is the right amount of memory for a secret.
    forgetPassword(draftPathFor(path))
    forgetPassword(path)
  })

  ipcMain.on('shell:open-external', (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
  })

  // NOTE: shell:open-external stays restricted to http(s). v0.36.0 briefly had
  // a sibling channel that opened ms-settings:defaultapps for a settings entry;
  // the entry is gone (Emil, 2026-08-08) and so is the channel. If another
  // OS-scheme target ever earns its place, add it the same way — a named action
  // whose address is a constant HERE, never a URL the renderer supplies.
  ipcMain.on('shell:show-in-folder', (_e, path: string) => {
    if (typeof path === 'string' && existsSync(path)) shell.showItemInFolder(path)
  })

  // The Zotero handoff follows that same rule: the zotero:// URL is built HERE
  // from a validated 8-char item key derived from the document's own path —
  // the renderer supplies a path it already holds, never a URL. Metadata comes
  // from Zotero's local API on 127.0.0.1 (src/main/zotero.ts).
  // The style arrives as whatever the renderer sent; both clients accept only
  // a curated id and read anything else as APA (shared/citation-style.ts).
  ipcMain.handle('zotero:info', (_e, path: string, style?: unknown) =>
    typeof path === 'string' ? zoteroInfo(path, citationStyleOrDefault(style)) : null
  )
  ipcMain.handle('zotero:select', async (_e, path: string) => {
    const url = typeof path === 'string' ? zoteroSelectUrlFor(path) : null
    if (!url) return { error: 'not a Zotero storage path' }
    try {
      await shell.openExternal(url)
      return { ok: true }
    } catch {
      // No zotero:// handler on this machine — Zotero isn't installed (or its
      // protocol registration broke). Same remedy as «not running»: start it.
      return { error: 'no handler registered for zotero://', code: 'zotero-off' }
    }
  })
  // The DOI reserve for a file outside Zotero: the renderer hands over the DOI
  // it read from the document, the shared client validates it and asks doi.org
  // (src/main/doi.ts). Never a URL from the renderer, per the rule above.
  ipcMain.handle('doi:cite', (_e, doi: string, style?: unknown) =>
    typeof doi === 'string'
      ? doiCite(doi, citationStyleOrDefault(style))
      : { error: 'not a DOI', code: 'doi-unknown' }
  )
  // The abstract behind a citation (link preview, issue #31): the entry's
  // TEXT comes in; every request is built in src/shared/abstract.ts from four
  // fixed hosts, so renderer input never becomes a URL of its own.
  ipcMain.handle('abstract:lookup', async (_e, entry: unknown) => {
    if (typeof entry !== 'string') return { error: 'not an entry', code: 'abstract-unidentified' }
    // The screenshot run (scripts/shoot-screenshots.mjs) replays a recorded
    // abstract like it replays the assistant's answers, so the frame is the
    // same every run and needs no network. Keyless, so it records ITSELF:
    // the first run with the fixture dir set and no abstract.json fetches
    // live and writes the file. Dev-only, like the AI fixtures.
    const fixtureDir = devOnlyDir('PDFX_AI_FIXTURE')
    const fixture = fixtureDir ? join(fixtureDir, 'abstract.json') : null
    if (fixture && existsSync(fixture)) {
      try {
        return JSON.parse(readFileSync(fixture, 'utf8')) as CitationAbstract
      } catch {
        /* a broken recording: fetch instead */
      }
    }
    const result = await citationAbstract(entry)
    if (fixture && !('error' in result)) {
      try {
        writeFileSync(fixture, JSON.stringify(result, null, 2), 'utf8')
      } catch {
        /* recording is best-effort; the shot already has its abstract */
      }
    }
    return result
  })

  // «Kopier bilde»: the renderer hands over PNG bytes, main puts them on the
  // clipboard. Done here rather than with navigator.clipboard.write because
  // that one wants a live user activation the async crop render has usually
  // outlived — and because nativeImage lands a CF_DIB on the Windows
  // clipboard, which is what makes Word and PowerPoint paste a picture rather
  // than nothing at all.
  ipcMain.handle('clipboard:write-image', (_e, dataBase64: unknown) => {
    if (typeof dataBase64 !== 'string' || !dataBase64) return false
    try {
      const image = nativeImage.createFromBuffer(Buffer.from(dataBase64, 'base64'))
      if (image.isEmpty()) return false
      clipboard.writeImage(image)
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle('file:save-text', async (e, defaultName: string, content: string | Uint8Array) => {
    const parent = windowFor(e)
    if (!parent) return null
    const ext = extname(defaultName).replace('.', '') || 'txt'
    const result = await dialog.showSaveDialog(parent, {
      defaultPath: defaultName,
      filters: [{ name: ext === 'docx' ? 'Word' : ext.toUpperCase(), extensions: [ext] }]
    })
    if (result.canceled || !result.filePath) return null
    try {
      // A string writes as UTF-8; bytes (e.g. .docx) write verbatim
      await writeFile(result.filePath, typeof content === 'string' ? content : Buffer.from(content))
      return { path: result.filePath }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })

  // ---------- Files embedded in a document ----------
  // The name and the bytes come from the PDF by way of the renderer: the name
  // is cleaned here again and the type re-checked here (src/shared/
  // attachments.ts), never taken on trust from the UI that offered the button.
  const isBytes = (data: unknown): data is Uint8Array => data instanceof Uint8Array && data.length > 0

  ipcMain.handle('attachment:save', async (e, name: unknown, data: unknown, docPath: unknown) => {
    const parent = windowFor(e)
    if (!parent || typeof name !== 'string' || !isBytes(data)) return null
    const clean = cleanAttachmentName(name)
    const ext = attachmentExtension(clean)
    const result = await dialog.showSaveDialog(parent, {
      defaultPath: clean,
      filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : []
    })
    if (result.canceled || !result.filePath) return null
    try {
      await writeSavedAttachment(result.filePath, data, String(docPath ?? ''))
      return { path: result.filePath }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('attachment:save-all', async (e, files: unknown, docPath: unknown) => {
    const parent = windowFor(e)
    if (!parent || !Array.isArray(files)) return null
    const valid = files.filter(
      (f): f is { name: string; data: Uint8Array } =>
        !!f && typeof f.name === 'string' && isBytes(f.data)
    )
    if (valid.length === 0) return null
    const result = await dialog.showOpenDialog(parent, {
      properties: ['openDirectory', 'createDirectory']
    })
    const folder = result.filePaths[0]
    if (result.canceled || !folder) return null
    try {
      const count = await writeAttachmentsInto(folder, valid, String(docPath ?? ''))
      return { folder, count }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('attachment:open', async (e, name: unknown, data: unknown, docPath: unknown) => {
    if (typeof name !== 'string' || !isBytes(data)) return ATTACHMENT_ERRORS.unreadable
    if (!canOpenAttachment(name)) return ATTACHMENT_ERRORS.blocked
    try {
      const target = await stageAttachment(name, data, String(docPath ?? ''))
      // A PDF is read HERE, as a new tab in the window that asked — the same
      // way Acrobat keeps PDF attachments to itself instead of handing them to
      // whatever the system's PDF program happens to be.
      if (isPdfAttachment(name)) {
        const win = windowFor(e)
        if (!win || win.isDestroyed()) return { error: 'no window' }
        win.webContents.send('open-path', target)
        return { ok: true }
      }
      const failure = await shell.openPath(target)
      return failure ? { ...ATTACHMENT_ERRORS.noApp, error: failure } : { ok: true }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })

  // Save a copy of the open PDF wherever the user chooses. Prefer the on-disk
  // source (draft when there are unsaved edits, else the original) so the copy
  // carries annotations; fall back to the renderer's bytes for path-less docs.
  ipcMain.handle('file:save-as', async (e, path: string, defaultName: string, data: Uint8Array) => {
    const parent = windowFor(e)
    if (!parent) return null
    const result = await dialog.showSaveDialog(parent, {
      defaultPath: defaultName,
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (result.canceled || !result.filePath) return null
    try {
      if (path && existsSync(path)) {
        // Throwing (not flushDraft): the bytes are about to be copied, so a
        // swallowed flush failure would write a copy missing the newest marks.
        await flushAnnotations(draftPathFor(path))
        copyWritable(readPathFor(path), result.filePath)
      } else {
        await writeFile(result.filePath, Buffer.from(data))
      }
      return { path: result.filePath }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })

  // Browser save flow's byte-writer. Electron's own Save uses the in-process
  // engine (doc:save) instead, so this is only a safe fallback: overwrite the
  // given path when it exists, else prompt for a location.
  ipcMain.handle('file:save-bytes', async (e, path: string, name: string, data: Uint8Array) => {
    try {
      if (path && existsSync(path)) {
        await writeFile(path, Buffer.from(data))
        return { path }
      }
      const parent = windowFor(e)
      if (!parent) return null
      const result = await dialog.showSaveDialog(parent, {
        defaultPath: name,
        filters: [{ name: 'PDF', extensions: ['pdf'] }]
      })
      if (result.canceled || !result.filePath) return null
      await writeFile(result.filePath, Buffer.from(data))
      return { path: result.filePath }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.on('window:set-fullscreen', (e, on: boolean) => {
    windowFor(e)?.setFullScreen(!!on)
  })

  // Theme change: recolor the native window-controls overlay to match
  ipcMain.on('window:titlebar-colors', (e, color: string, symbolColor: string) => {
    const win = windowFor(e)
    if (!win || win.isDestroyed()) return
    try {
      win.setTitleBarOverlay({ color, symbolColor, height: 36 })
    } catch {
      /* not supported on this platform */
    }
  })

  // Print via a hidden window hosting Chromium's built-in PDF viewer: it
  // renders the file (with saved annotations) and drives the print dialog.
  ipcMain.handle('file:print', async (_e, path: string) => {
    try {
      // Chromium's PDF plugin would meet the encryption itself and put up an
      // unlock prompt in a window that is deliberately never shown — a hang
      // with no way out. Holding a password for this path is exactly the test
      // for "the user had to unlock this": an owner-password-only file has none
      // and prints fine. Say so instead.
      if (passwordFor(draftPathFor(path)) !== undefined) return ENGINE_ERRORS.printEncrypted
      // Print what the user just annotated — flush the engine cache first
      await flushDraft(path)
      const printWin = new BrowserWindow({
        show: false,
        webPreferences: { plugins: true }
      })
      // Print what the user sees: the draft when there are unsaved changes
      await printWin.loadURL(pathToFileURL(readPathFor(path)).href)
      // Give the PDF plugin a moment to finish rendering before printing
      await new Promise((resolve) => setTimeout(resolve, 700))
      return await new Promise((resolve) => {
        printWin.webContents.print({}, (success, failureReason) => {
          // The hidden window may already be gone if the app is quitting
          if (!printWin.isDestroyed()) printWin.destroy()
          resolve(success || failureReason === 'cancelled' ? { ok: true } : { error: failureReason })
        })
      })
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })
}

let keepAwakeId: number | null = null
function applyKeepAwake(on: boolean): void {
  if (on && keepAwakeId === null) {
    keepAwakeId = powerSaveBlocker.start('prevent-display-sleep')
  } else if (!on && keepAwakeId !== null) {
    powerSaveBlocker.stop(keepAwakeId)
    keepAwakeId = null
  }
}
