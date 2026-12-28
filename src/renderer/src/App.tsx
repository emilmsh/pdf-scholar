import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  CloseOutcome,
  FilePayload,
  ManualUpdateChannel,
  ReadingPosition,
  RecentFile,
  SessionWindow,
  Settings,
  TabGroup,
  ThemeMode
} from '../../shared/types'
import {
  activeAfterClose,
  activeAfterCollapse,
  addTabsToGroup,
  groupTabs,
  insertOpened,
  isHidden,
  moveGroup,
  nextGroupColor,
  normalizeGroups,
  placeTab,
  removeTabsFromGroups,
  stepTab,
  type TabDropTarget,
  ungroup,
  visibleTabs
} from '../../shared/tab-groups'
import { BREW_UPGRADE_COMMAND, RELEASES_PAGE_URL } from '../../shared/update-channel'
import { bridge, isElectron } from './bridge'
import { answerToolRequest, pathKey, registerToolShell } from './tool-bridge'
import { movedFromLabel, positionFor, reportIdentity } from './doc-identity'
import { errorText, setLanguage, t, useLang } from './i18n'
import { commandForEvent, isKeyboardCaptured, setKeymapOverrides } from './keymap'
import type { CommandId } from './keymap'
import { registerCommandHost } from './command-host'
import { isDarkMode, themeFor } from '../../shared/themes'
import { MODE_LABELS, themeLabel } from './components/ThemePicker'
import { applyTheme, themeLook } from './theme-tune'
import { applyReadingFont, loadReadingFont } from './reading-font'
import { applyTabIcon } from './tab-icon'
import { createDocRegistry } from './doc-registry'
import { emitLocalDocEvent } from './local-doc-events'
import { browserCurrentBytes } from './annotation-engine-browser'
import PdfViewer from './components/PdfViewer'
import News from './components/News'
import CommandPalette from './components/CommandPalette'
import AiToolsDialog, { onOpenAiTools } from './components/AiToolsDialog'
import { runNotesBackfill } from './notes-backfill'
import TabBar from './components/TabBar'
import Welcome from './components/Welcome'
import { DEFAULT_SETTINGS as FALLBACK_SETTINGS } from '../../shared/defaults'

interface OpenTab {
  id: string
  payload: FilePayload
  initialPosition: ReadingPosition | null
  /** Bumped when the file is re-opened with fresh bytes (e.g. from Explorer
   *  after an external update) — keys the viewer so it remounts and reloads */
  epoch: number
  /** A DIFFERENT file shown in this tab's second split column («Åpne i delt
   *  visning»). null = the split, if open, shows `payload` — exactly the
   *  behaviour the split always had. The same path may simultaneously be open
   *  as its own tab: main keeps one draft per path, the local doc bus keeps
   *  the two views converged, and docRegistry keeps the bookkeeping honest. */
  splitDoc: { payload: FilePayload; initialPosition: ReadingPosition | null } | null
  /** «Dupliser fane» (issue #53): this tab was opened as a second view of a
   *  document already on screen in this window, so the viewer must not call
   *  the draft it loads a recovery. The same three mechanisms as the split
   *  column carry it: one draft per path in main, the local doc bus between
   *  the tabs, and docRegistry's count in front of main's per-path Set. */
  draftOnScreen?: boolean
  /** Bumped when «Åpne i delt visning» names this tab's OWN document — the
   *  same-file split, which only the tab's viewer can open */
  sameSplitNonce: number
  /** Pinned (issue #29): kept at the strip's start, no close cross, and back
   *  at every launch whatever restoreSession says */
  pinned: boolean
  /** The file changed on disk while this tab holds unsaved marks (issue #41):
   *  a bar offers the reload, the marks stay until the reader decides */
  staleOnDisk?: boolean
  /** Restored from the last session and not shown yet (issue #29): `payload`
   *  holds the path and name but no bytes, no viewer is mounted, and main has
   *  not been told the document is open. The first time the tab is shown its
   *  file is read — so a long session costs a row of names at launch, not a
   *  row of parsed documents. See takeLazy for how it stops being lazy. */
  lazy: boolean
  /** Where the viewer is asked to go: a split column on this document closed
   *  and left its place to the tab. Null until then. */
  goTo?: { page: number; offset: number } | null
  /** The tab group it belongs to (src/shared/tab-groups.ts), if any */
  groupId?: string | null
}

let groupCounter = 0
/** How long a noted opener stays the opener of the next new tab */
const OPENER_WINDOW_MS = 5000

/** The file name a restored tab shows before its file is read — what
 *  readFile will name it too */
function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}


let tabCounter = 0

/** Refcounted wrapper around main's per-window open-document Set — a path can
 *  be on screen twice in one window (its own tab + another tab's split pane),
 *  and main must hear docClosed only when the LAST viewer goes away. One per
 *  window: each window is its own renderer process, so module scope is right. */
const docRegistry = createDocRegistry(
  (path) => bridge.docOpened(path),
  (path) => bridge.docClosed(path)
)

/** App-level draft retirements (discard flows) travel the local bus too, so a
 *  split pane showing the same path re-reads instead of showing dead marks. */
const discardDraft = async (path: string): Promise<void> => {
  await bridge.docDiscard(path)
  emitLocalDocEvent(path, 'draft-ended', null)
}

/** A copyable shell command inside the update notice. macOS only in practice:
 *  that build detects updates but can't install them (docs/PLATFORMS.md §1), so
 *  the command IS the action — it stays selectable as well as one-click copyable. */
function UpdateCommand({ command }: { command: string }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const id = window.setTimeout(() => setCopied(false), 1600)
    return () => window.clearTimeout(id)
  }, [copied])
  return (
    <div className="update-toast-cmd">
      <code>{command}</code>
      <button
        className="update-toast-copy"
        onClick={() => {
          navigator.clipboard?.writeText(command).then(
            () => setCopied(true),
            () => {} // clipboard denied — the text is still there to select
          )
        }}
      >
        {copied ? t('update.copied') : t('update.copy')}
      </button>
    </div>
  )
}

export default function App(): React.JSX.Element {
  useLang()
  const [tabs, setTabs] = useState<OpenTab[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId
  /** The library is a PLACE, not the absence of documents (Emil, 2026-08-09).
   *
   *  It used to be neither: the button called «back to the library» was wired
   *  to closeTab, so with several documents open it closed one and landed you
   *  in the next, and with one open it closed that and the library appeared
   *  only because nothing was left. Going home cost you a document every time,
   *  and the open ones were invisible from there.
   *
   *  So this is a view flag, and NOT `activeId = null`: the active tab has to
   *  be remembered while you are away, or coming back would have to guess
   *  which document you meant. Every PdfViewer stays MOUNTED behind the library
   *  — `.tab-view` is absolute + visibility, never unmounted — so scroll
   *  position, zoom, split, panels and unsaved drafts are all still there when
   *  you return. Nothing is restored because nothing was torn down. */
  const [atLibrary, setAtLibrary] = useState(false)
  /** Same reason activeIdRef exists: the window-level key handler is bound once
   *  and would otherwise close over the flag's first value forever. */
  const atLibraryRef = useRef(atLibrary)
  atLibraryRef.current = atLibrary
  /** Go to a document. The ONE way a tab becomes active, so no caller can
   *  activate one while the library is still covering it. */
  const goToTab = useCallback((id: string) => {
    setActiveId(id)
    setAtLibrary(false)
  }, [])
  const [recents, setRecents] = useState<RecentFile[]>([])
  const [settings, setSettingsState] = useState<Settings>(FALLBACK_SETTINGS)
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  )
  const [error, setError] = useState<string | null>(null)
  /** «Dag» / «Sepia» / … flashed briefly when 'd' cycles the reading mode.
   *  The keyboard path needs it: the menu shows its own selection state, but a
   *  keypress recolours the page with nothing saying which mode you landed in
   *  (Emil, 2026-09-02). App-level like the shortcut itself, so it also works
   *  from the library. */
  const [themeToast, setThemeToast] = useState<string | null>(null)
  /** Bumped by Ctrl+Shift+A: the strip opens (or closes) «Alle faner» */
  const [tabListSignal, setTabListSignal] = useState(0)
  const themeToastTimerRef = useRef<number | null>(null)
  /** The same pill for any one-line app-level notice */
  const flashNotice = useCallback((text: string, ms: number) => {
    setThemeToast(text)
    if (themeToastTimerRef.current) window.clearTimeout(themeToastTimerRef.current)
    themeToastTimerRef.current = window.setTimeout(() => setThemeToast(null), ms)
  }, [])
  const flashThemeName = useCallback((name: string) => flashNotice(name, 1400), [flashNotice])
  useEffect(
    () => () => {
      if (themeToastTimerRef.current) window.clearTimeout(themeToastTimerRef.current)
    },
    []
  )
  /** Active tab is in presentation mode → tuck the tab bar too */
  const [presenting, setPresenting] = useState(false)
  /** Tab ids with unsaved annotation changes (save model) */
  const [dirtyTabs, setDirtyTabs] = useState<ReadonlySet<string>>(new Set())
  const dirtyTabsRef = useRef(dirtyTabs)
  dirtyTabsRef.current = dirtyTabs

  const setTabDirty = useCallback((id: string, dirty: boolean) => {
    setDirtyTabs((prev) => {
      if (prev.has(id) === dirty) return prev
      const next = new Set(prev)
      if (dirty) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  /** Tab ids whose SPLIT document (a different file in the second column) has
   *  unsaved changes — tracked apart from dirtyTabs because closing must be
   *  able to prompt for each document by name. */
  const [splitDirtyTabs, setSplitDirtyTabs] = useState<ReadonlySet<string>>(new Set())
  const splitDirtyTabsRef = useRef(splitDirtyTabs)
  splitDirtyTabsRef.current = splitDirtyTabs

  const setSplitTabDirty = useCallback((id: string, dirty: boolean) => {
    setSplitDirtyTabs((prev) => {
      if (prev.has(id) === dirty) return prev
      const next = new Set(prev)
      if (dirty) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  const tabsRef = useRef(tabs)
  tabsRef.current = tabs
  /** The window's tab groups (src/shared/tab-groups.ts). The members are the
   *  tabs carrying a group's id; the group's place in the strip is theirs. */
  const [tabGroups, setTabGroups] = useState<TabGroup[]>([])
  const tabGroupsRef = useRef(tabGroups)
  tabGroupsRef.current = tabGroups
  /** The tab that is about to open a document as a tab of its own (an
   *  attachment: main stages the copy and sends the path back as an ordinary
   *  open), so the new tab can join its group. Stale after a few seconds — a
   *  file opened from Explorer later is not the opener's. */
  const openerRef = useRef<{ tabId: string; at: number } | null>(null)
  // Every path that changes the strip — a close, a pin, a drop from another
  // window — is mended here rather than taught the group rules one by one: a
  // pinned tab or a member cut off from its run leaves its group, an empty
  // group goes
  useEffect(() => {
    const norm = normalizeGroups(tabs, tabGroups)
    if (norm.tabs !== tabs) setTabs(norm.tabs)
    if (norm.groups !== tabGroups) setTabGroups(norm.groups)
  }, [tabs, tabGroups])
  // The tab being read is never folded away: reaching one in a folded group —
  // from «Alle faner», a citation chip, a file opened again — unfolds it
  useEffect(() => {
    if (atLibrary) return
    const tab = tabs.find((x) => x.id === activeId)
    if (!tab || !isHidden(tab, tabGroups)) return
    setTabGroups((prev) => prev.map((g) => (g.id === tab.groupId ? { ...g, collapsed: false } : g)))
  }, [tabs, tabGroups, activeId, atLibrary])
  /** Every tab showing `path` — since «Dupliser fane» (issue #53) there can
   *  be more than one, and whatever happens to the document (fresh bytes
   *  from Explorer, a change on disk, a retired draft) happens to all of
   *  them. The active tab comes first, so «focus the tab» stays where the
   *  reader is. */
  const tabsOn = useCallback((path: string): OpenTab[] => {
    const all = tabsRef.current.filter((t) => t.payload.path === path)
    const i = all.findIndex((t) => t.id === activeIdRef.current)
    return i > 0 ? [all[i], ...all.slice(0, i), ...all.slice(i + 1)] : all
  }, [])
  /** Same pattern: the shell key handler is bound once per dep change and
   *  must read the CURRENT theme when cycling, not the one at bind time. */
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const systemDarkRef = useRef(systemDark)
  systemDarkRef.current = systemDark
  /** The 'd' key's memory of having LEFT auto: the mode its press set. If the
   *  mode is still that one at the next press, the key may go home to auto; a
   *  mode picked from the menu in between ends it. */
  const leftAutoRef = useRef<ThemeMode | null>(null)

  const look = useMemo(
    () => themeLook(settings, systemDark),
    [settings.themeMode, settings.lightTheme, settings.darkTheme, settings.whitePage, settings.themeTune, systemDark]
  )

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const onChange = (e: MediaQueryListEvent): void => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // The theme: app.css's block by data-theme, plus the theme's own page and
  // chrome as inline variables on <html> that beat it by cascade — every
  // consumer reads the variables, so one write recolours them all. The native
  // window-controls overlay follows.
  // The reading font, once at start: a renderer-only preference read from
  // the same store the menu writes, so every window of the app agrees with it
  useEffect(() => {
    applyReadingFont(loadReadingFont())
  }, [])
  useEffect(() => {
    applyTheme(look)
    bridge.setTitleBarColors(...look.titleBar)
  }, [look])

  // OS fullscreen hides the titlebar strip (the native controls hide too)
  const [fullscreen, setFullscreen] = useState(false)
  useEffect(() => bridge.onFullScreen(setFullscreen), [])
  /** Is the active viewer showing its toolbar? In fullscreen the tab strip
   *  rides along with it, so reaching for the top brings the whole of the
   *  chrome back at once instead of half of it. */
  const [chromeVisible, setChromeVisible] = useState(true)

  // Auto-update (Electron only). Checks run quietly in main, but downloading
  // is the user's decision: available → "Last ned" button → downloading (with
  // progress) → ready → "Start på nytt nå" (or it installs on quit).
  // Closing the notice about a version skips that version (updateSkip); a
  // download under way still announces itself, and install-on-quit still happens.
  // 'manual' is the macOS terminus: detected, but we can't install it, so the
  // notice hands over the command instead of a button that would do nothing.
  const [update, setUpdate] = useState<
    | { phase: 'available'; version: string }
    | { phase: 'downloading'; version: string; percent: number }
    | { phase: 'ready'; version: string }
    | { phase: 'manual'; version: string; channel: ManualUpdateChannel }
    | null
  >(null)
  /** ✕ on these two says no to the version; on the others it only tidies up */
  const skippable = update?.phase === 'available' || update?.phase === 'manual'
  useEffect(() => bridge.onUpdateAvailable((version) => {
    setUpdate((prev) => (prev && prev.phase !== 'available' ? prev : { phase: 'available', version }))
  }), [])
  useEffect(() => bridge.onUpdateProgress((percent) => {
    setUpdate((prev) =>
      prev && prev.phase !== 'ready' ? { phase: 'downloading', version: prev.version, percent } : prev
    )
  }), [])
  useEffect(() => bridge.onUpdateReady((version) => setUpdate({ phase: 'ready', version })), [])
  useEffect(() => bridge.onUpdateManual((version, channel) =>
    setUpdate({ phase: 'manual', version, channel })
  ), [])

  // Keep the i18n store in sync with the language setting
  useEffect(() => {
    setLanguage(settings.language)
  }, [settings.language])

  // In a plain browser (the web preview) the page is a tab too, and wears the
  // icon the extension's gear menu picks; Electron has no tab to put it on
  useEffect(() => {
    if (!isElectron) applyTabIcon(settings.tabIcon, settings.tabIconImage)
  }, [settings.tabIcon, settings.tabIconImage])

  // Same for the keyboard map: the key handlers are not components, so the
  // rebound shortcuts are mirrored into keymap.ts's own store where they can be
  // read synchronously from a keydown listener.
  useEffect(() => {
    setKeymapOverrides(settings.keymap)
  }, [settings.keymap])

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettingsState((prev) => ({ ...prev, ...patch }))
    bridge.setSettings(patch)
  }, [])

  const refreshRecents = useCallback(() => {
    bridge.getRecents().then(setRecents)
  }, [])

  // ---------- Tabs ----------

  /** Paths of the tabs closed this session, most recent last — what
   *  Ctrl+Shift+T walks back through. Session-scoped on purpose: after a
   *  restart the recents list is the memory, and the command falls back to it. */
  const closedPathsRef = useRef<string[]>([])

  /** Ids of the tabs still lazy (see OpenTab.lazy). Kept beside the state
   *  because two paths can race to give a restored tab its document — the
   *  tab being shown, and the same file opened from Explorer or the library —
   *  and only one may register it with main: takeLazy answers true exactly
   *  once, synchronously, to whichever gets there first. */
  const lazyIdsRef = useRef(new Set<string>())
  const takeLazy = (id: string): boolean => lazyIdsRef.current.delete(id)

  const reallyCloseTab = useCallback((id: string) => {
    // A lazy tab never told main its document was open, so it has nothing to
    // release — and a load still in flight for it must find it gone
    lazyIdsRef.current.delete(id)
    setTabs((prev) => {
      const index = prev.findIndex((t) => t.id === id)
      const closing = prev[index]
      if (closing) {
        if (!closing.lazy) docRegistry.release(closing.payload.path)
        // The split column's document is a viewer of its own path too
        if (closing.splitDoc) docRegistry.release(closing.splitDoc.payload.path)
      }
      const next = prev.filter((t) => t.id !== id)
      setActiveId((current) => {
        if (current !== id) return current
        // Its neighbour — passing over tabs folded away in a group
        return activeAfterClose(next, tabGroupsRef.current, index)
      })
      return next
    })
    setDirtyTabs((prev) => {
      if (!prev.has(id)) return prev
      const next = new Set(prev)
      next.delete(id)
      return next
    })
    setSplitDirtyTabs((prev) => {
      if (!prev.has(id)) return prev
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }, [])

  /** Browser stand-in for the desktop's native save/discard/cancel prompt:
   *  an in-app dialog with the same three verdicts and the same wording. */
  const [confirmState, setConfirmState] = useState<{
    name: string
    resolve(verdict: 'save' | 'discard' | 'cancel'): void
  } | null>(null)

  /** Platform-neutral unsaved-changes prompt. Electron shows the native dialog
   *  (main performs the save itself); the browser shows the in-app dialog and
   *  performs the save here — serialize the live document, then overwrite the
   *  local file or open the save picker. A cancelled picker cancels the close
   *  (the browser CAN still cancel at that stage; losing the marks would be
   *  worse than desktop, which has no picker step). */
  const confirmCloseVerdict = useCallback(
    async (path: string, name: string): Promise<CloseOutcome> => {
      if (isElectron) return bridge.docConfirmClose(path)
      const verdict = await new Promise<'save' | 'discard' | 'cancel'>((resolve) =>
        setConfirmState({ name, resolve })
      )
      setConfirmState(null)
      if (verdict !== 'save') return { verdict }
      const bytes = await browserCurrentBytes(path)
      if (!bytes) return { verdict: 'cancel' }
      const result = await bridge.saveDocumentBytes(path, name, bytes)
      // A cancelled picker (null) is the user's own choice and needs no
      // message; a real write failure must not pass for a cancel in silence.
      if (!result) return { verdict: 'cancel' }
      if ('error' in result) return { verdict: 'cancel', error: result.error }
      return { verdict: 'save' }
    },
    []
  )

  /** A save the user asked for that did not happen. Keeping the document open
   *  is the right recovery, but only once they know why it stayed open. */
  const reportCloseFailure = useCallback((outcome: CloseOutcome): void => {
    if (outcome.error) setError(t('app.saveFailed', { error: outcome.error }))
  }, [])

  /** Browser stand-in for the external-update prompt below — same three
   *  verdicts, wording tailored to "the file changed under your feet". */
  const [externalUpdateState, setExternalUpdateState] = useState<{
    name: string
    resolve(verdict: 'save' | 'discard' | 'cancel'): void
  } | null>(null)

  /** Asks what to do when re-opening a path whose tab has unsaved marks AND
   *  the file on disk has changed since — a plain reload would silently drop
   *  the annotated draft. Unlike confirmCloseVerdict, 'save' here always
   *  means "save a copy" (a destination picker, never overwrite `path` in
   *  place — it now holds someone else's content). A cancelled/failed copy
   *  save downgrades to 'cancel' so the caller keeps the old tab untouched. */
  const confirmExternalUpdateVerdict = useCallback(
    async (path: string, name: string): Promise<'save' | 'discard' | 'cancel'> => {
      let verdict: 'save' | 'discard' | 'cancel'
      if (isElectron) {
        verdict = await bridge.docConfirmExternalUpdate(path)
      } else {
        verdict = await new Promise<'save' | 'discard' | 'cancel'>((resolve) =>
          setExternalUpdateState({ name, resolve })
        )
        setExternalUpdateState(null)
      }
      if (verdict !== 'save') return verdict
      const bytes = isElectron ? new Uint8Array() : await browserCurrentBytes(path)
      if (!bytes) return 'cancel'
      const result = await bridge.saveFileAs(name, bytes, path)
      if (!result || 'error' in result) return 'cancel'
      return 'save'
    },
    []
  )

  const openPayload = useCallback(
    async (payload: FilePayload) => {
      const twins = tabsOn(payload.path)
      const existing = twins[0]
      if (existing) {
        setError(null)
        // A restored tab opened from outside before it was ever shown: these
        // bytes are its first, so this is where main hears of it — taken now,
        // before the tab is shown, so the lazy loader does not read it again
        // (a lazy tab is alone on its path: the session holds one per path)
        const wasLazy = takeLazy(existing.id)
        // The file may have changed on disk since the tab loaded (opening an
        // updated PDF from Explorer, or dropping a same-named file, must never
        // show stale bytes). Reload with the fresh payload — unless the tab
        // has unsaved annotations, which must not be lost to an external
        // update without the user getting a chance to keep them as a copy.
        // Duplicates share the draft, so one of them dirty is all of them.
        if (twins.some((t) => dirtyTabsRef.current.has(t.id))) {
          const verdict = await confirmExternalUpdateVerdict(
            existing.payload.path,
            existing.payload.name
          )
          if (verdict === 'cancel') {
            goToTab(existing.id)
            return
          }
          await discardDraft(existing.payload.path)
          for (const t of twins) setTabDirty(t.id, false)
        }
        goToTab(existing.id)
        const initialPosition = await positionFor(payload)
        if (wasLazy) docRegistry.acquire(payload.path)
        const ids = new Set(twins.map((t) => t.id))
        setTabs((prev) =>
          prev.map((t) =>
            ids.has(t.id)
              ? { ...t, payload, initialPosition, epoch: t.epoch + 1, lazy: false }
              : t
          )
        )
        return
      }
      const initialPosition = await positionFor(payload)
      // A moved or renamed file whose records just followed it (issue #46):
      // say so once, so a history that appears out of nowhere is explained
      void reportIdentity(payload).then((from) => {
        if (from.length > 0)
          flashNotice(t('app.identityRebound', { from: movedFromLabel(from[0], payload) }), 3600)
      })
      const tab: OpenTab = {
        id: `tab-${++tabCounter}`,
        payload,
        initialPosition,
        epoch: 0,
        splitDoc: null,
        sameSplitNonce: 0,
        pinned: false,
        lazy: false
      }
      docRegistry.acquire(payload.path)
      // Opened from a tab a moment ago (an attachment): into that tab's group
      const opener = openerRef.current
      openerRef.current = null
      const openerId = opener && Date.now() - opener.at < OPENER_WINDOW_MS ? opener.tabId : null
      setTabs((prev) => insertOpened(prev, tab, openerId))
      goToTab(tab.id)
      setError(null)
    },
    [confirmExternalUpdateVerdict, setTabDirty, goToTab, flashNotice, tabsOn]
  )

  /** Called by the viewer when Save/Ctrl+S finds the file changed outside the
   *  app since editing began — the same menu as re-opening a stale path, just
   *  reached from the other direction. 'save' has already flushed the old
   *  draft into a copy by the time this resolves; 'save' and 'discard' both
   *  retire the draft and reload the tab with the fresh external bytes so
   *  there is nothing stale left to (over)write. */
  const handleSaveExternalConflict = useCallback(
    async (path: string, name: string): Promise<'save' | 'discard' | 'cancel'> => {
      const verdict = await confirmExternalUpdateVerdict(path, name)
      if (verdict === 'cancel') return verdict
      const twins = tabsOn(path)
      await discardDraft(path)
      for (const t of twins) setTabDirty(t.id, false)
      const result = await bridge.readFile(path)
      if (twins.length > 0 && !('error' in result)) {
        const initialPosition = await positionFor(result)
        const ids = new Set(twins.map((t) => t.id))
        setTabs((prev) =>
          prev.map((t) =>
            ids.has(t.id) ? { ...t, payload: result, initialPosition, epoch: t.epoch + 1 } : t
          )
        )
      }
      return verdict
    },
    [confirmExternalUpdateVerdict, setTabDirty, goToTab, tabsOn]
  )

  /** May the split column's document go? The same unsaved-changes guard a tab
   *  close runs, but only when this pane is the LAST viewer of the path in
   *  this window — a tab still showing the same file keeps the draft alive, so
   *  there is nothing to ask about yet. Asking is separated from the teardown
   *  so a REPLACEMENT can ask first and swap the documents in one commit. */
  const guardSplitDoc = useCallback(
    async (tabId: string): Promise<boolean> => {
      const tab = tabsRef.current.find((t) => t.id === tabId)
      const split = tab?.splitDoc
      if (!tab || !split) return true
      const path = split.payload.path
      if (docRegistry.count(path) <= 1 && splitDirtyTabsRef.current.has(tabId)) {
        const outcome = await confirmCloseVerdict(path, split.payload.name)
        if (outcome.verdict === 'cancel') {
          reportCloseFailure(outcome)
          return false
        }
      }
      return true
    },
    [confirmCloseVerdict, reportCloseFailure]
  )

  /** Close the split column's document and let the column go with it.
   *  Resolves to whether the pane actually closed. */
  const closeSplitDoc = useCallback(
    async (tabId: string): Promise<boolean> => {
      const tab = tabsRef.current.find((t) => t.id === tabId)
      const split = tab?.splitDoc
      if (!tab || !split) return true
      if (!(await guardSplitDoc(tabId))) return false
      docRegistry.release(split.payload.path)
      setSplitTabDirty(tabId, false)
      setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, splitDoc: null } : t)))
      return true
    },
    [guardSplitDoc, setSplitTabDirty]
  )

  /** «Åpne i delt visning»: show `path` in the second column of `hostTabId`.
   *  Fresh readFile — main resolves any existing draft behind it, so the pane
   *  shows the file's live edited state. The source tab (if any) stays open:
   *  same model as two windows on one file, one draft in main, views converge
   *  over the doc buses. */
  const openInSplit = useCallback(
    async (hostTabId: string, path: string, picked?: FilePayload): Promise<boolean> => {
      const host = tabsRef.current.find((t) => t.id === hostTabId)
      if (!host) return false
      // Same file as the host document: the plain same-file split, which only
      // the viewer can open — asked for through the tab's nonce
      if (host.payload.path === path) {
        setTabs((prev) =>
          prev.map((t) => (t.id === hostTabId ? { ...t, sameSplitNonce: t.sameSplitNonce + 1 } : t))
        )
        goToTab(hostTabId)
        return true
      }
      if (host.splitDoc) {
        if (host.splitDoc.payload.path === path) {
          goToTab(hostTabId)
          return true
        }
        // Replacing a foreign split ASKS first, but does not tear the column
        // down: the outgoing document leaves in the same commit the new one
        // arrives in (below), so the column never blinks out to full width and
        // straight back.
        if (!(await guardSplitDoc(hostTabId))) return false
      }
      const result = picked ?? (await bridge.readFile(path))
      if ('error' in result) {
        setError(t('app.openFailed', { error: errorText(result) }))
        return false
      }
      const initialPosition = await positionFor(result)
      // Re-read the tab: the guard and the read are awaits, and the split may
      // have been closed under us in the meantime
      const outgoing = tabsRef.current.find((t) => t.id === hostTabId)?.splitDoc
      docRegistry.acquire(path)
      if (outgoing) {
        docRegistry.release(outgoing.payload.path)
        setSplitTabDirty(hostTabId, false)
      }
      setTabs((prev) =>
        prev.map((t) =>
          t.id === hostTabId ? { ...t, splitDoc: { payload: result, initialPosition } } : t
        )
      )
      goToTab(hostTabId)
      return true
    },
    [guardSplitDoc, setSplitTabDirty, goToTab]
  )

  /** «Annen fil …» under «Åpne i delt visning» in the view menu: pick a PDF and
   *  show it in the host tab's split column */
  const openOtherInSplit = useCallback(
    async (hostTabId: string) => {
      const result = await bridge.openFileDialog()
      if (!result) return
      if ('error' in result) {
        setError(t('app.openFailed', { error: errorText(result) }))
        return
      }
      await openInSplit(hostTabId, result.path, result)
    },
    [openInSplit]
  )

  /** Closing pane A while pane B shows a different file: the reader is keeping
   *  the OTHER document, so it takes over the tab. If it already has a tab of
   *  its own, the host tab simply closes and that tab comes forward. */
  const promoteSplitDoc = useCallback(
    async (tabId: string) => {
      const tab = tabsRef.current.find((t) => t.id === tabId)
      const split = tab?.splitDoc
      if (!tab || !split) return
      const yTab = tabsRef.current.find(
        (t) => t.id !== tabId && t.payload.path === split.payload.path
      )
      if (yTab) {
        // closeTabAwait handles both documents' guards (split prompt is
        // skipped — Y's own tab keeps its draft alive)
        const closed = await closeTabAwaitRef.current(tabId)
        if (closed) goToTab(yTab.id)
        return
      }
      // The host document leaves this window — guard its draft if this viewer
      // is the last one showing it
      if (dirtyTabsRef.current.has(tabId) && docRegistry.count(tab.payload.path) <= 1) {
        const outcome = await confirmCloseVerdict(tab.payload.path, tab.payload.name)
        if (outcome.verdict === 'cancel') {
          reportCloseFailure(outcome)
          return
        }
      }
      const result = await bridge.readFile(split.payload.path)
      if ('error' in result) return
      const initialPosition = await positionFor(result)
      docRegistry.release(tab.payload.path)
      // The pane's acquire on Y carries over to the tab — no registry change
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tabId
            ? { ...t, payload: result, initialPosition, epoch: t.epoch + 1, splitDoc: null }
            : t
        )
      )
      setTabDirty(tabId, false)
      setSplitTabDirty(tabId, false)
    },
    [confirmCloseVerdict, reportCloseFailure, setTabDirty, setSplitTabDirty, goToTab]
  )

  /** Ctrl+W in pane A while pane B shows a different file: only the column
   *  closes. That file comes forward in its own tab, at the place the column
   *  stood, and the host's document keeps its tab. Nothing leaves the window,
   *  so there is nothing to ask about. */
  const splitDocToTab = useCallback(
    async (hostId: string) => {
      const split = tabsRef.current.find((t) => t.id === hostId)?.splitDoc
      if (!split) return
      const path = split.payload.path
      const own = tabsRef.current.find((t) => t.id !== hostId && t.payload.path === path)
      let payload = split.payload
      if (!own || lazyIdsRef.current.has(own.id)) {
        const result = await bridge.readFile(path)
        if ('error' in result) {
          setError(t('app.openFailed', { error: errorText(result) }))
          return
        }
        payload = result
      }
      const place = await positionFor(payload)
      // The split may have been closed under us in the meantime
      if (tabsRef.current.find((t) => t.id === hostId)?.splitDoc !== split) return
      const closeColumn = (list: OpenTab[]): OpenTab[] =>
        list.map((t) => (t.id === hostId ? { ...t, splitDoc: null } : t))
      const dirty = splitDirtyTabsRef.current.has(hostId)
      setSplitTabDirty(hostId, false)
      if (own && !takeLazy(own.id)) {
        // Its tab is a viewer of its own; the column's registration goes
        docRegistry.release(path)
        const goTo = place ? { page: place.page, offset: place.offset } : null
        setTabs((prev) => closeColumn(prev).map((t) => (t.id === own.id ? { ...t, goTo } : t)))
        goToTab(own.id)
        return
      }
      // No live tab yet: the column's registration carries over to the one it
      // gets — a restored tab never shown, or a new one beside the host
      const shown = { payload, initialPosition: place, lazy: false, draftOnScreen: true }
      const id = own?.id ?? `tab-${++tabCounter}`
      setTabs((prev) => {
        const list = closeColumn(prev)
        if (own) return list.map((t) => (t.id === id ? { ...t, ...shown } : t))
        const i = list.findIndex((t) => t.id === hostId)
        if (i === -1) return prev
        const host = list[i]
        const tab: OpenTab = {
          id,
          ...shown,
          epoch: 0,
          splitDoc: null,
          sameSplitNonce: 0,
          pinned: false,
          groupId: host.pinned ? null : (host.groupId ?? null)
        }
        const at = host.pinned ? list.filter((t) => t.pinned).length : i + 1
        return [...list.slice(0, at), tab, ...list.slice(at)]
      })
      if (dirty) setTabDirty(id, true)
      goToTab(id)
    },
    [setTabDirty, setSplitTabDirty, goToTab]
  )
  /** Ctrl+W's first ask: the viewer in front closes its column, if split */
  const closeColumnRef = useRef<(() => boolean) | null>(null)

  /** Close with the unsaved-changes prompt when the tab is dirty. Resolves to
   *  whether the tab actually went away, so a bulk close can ask about one tab at
   *  a time instead of stacking a dialog per dirty document. */
  const closeTabAwait = useCallback(
    async (id: string): Promise<boolean> => {
      const tab = tabsRef.current.find((t) => t.id === id)
      if (!tab) return false
      // The split column's document first, sequentially — two unsaved
      // documents must not stack two dialogs (same rule closeTabs follows)
      if (tab.splitDoc && !(await closeSplitDoc(id))) return false
      // The draft is the path's, not the tab's: while another view of the
      // document stays open (a duplicated tab, another tab's split column)
      // the marks go nowhere, so there is nothing to ask about. The LAST view
      // to go is the one that asks.
      if (dirtyTabsRef.current.has(id) && docRegistry.count(tab.payload.path) <= 1) {
        const outcome = await confirmCloseVerdict(tab.payload.path, tab.payload.name)
        if (outcome.verdict === 'cancel') {
          reportCloseFailure(outcome)
          return false
        }
      }
      // Recorded here and not in reallyCloseTab: that runs inside a state
      // updater, which React may call twice
      closedPathsRef.current.push(tab.payload.path)
      reallyCloseTab(id)
      return true
    },
    [reallyCloseTab, confirmCloseVerdict, reportCloseFailure, closeSplitDoc]
  )
  /** promoteSplitDoc needs closeTabAwait, which is declared after it — the ref
   *  breaks the cycle the same way the viewer's late-bound refs do. */
  const closeTabAwaitRef = useRef<(id: string) => Promise<boolean>>(() => Promise.resolve(false))
  closeTabAwaitRef.current = closeTabAwait

  const closeTab = useCallback(
    (id: string) => {
      void closeTabAwait(id)
    },
    [closeTabAwait]
  )

  /** "Close other tabs" / "Close tabs to the right". Sequential on purpose: with
   *  two unsaved documents, firing both closes at once would stack two save
   *  dialogs on top of each other. Cancelling one keeps that tab and moves on to
   *  the next — the ask was to close the others, not to give up on all of them. */
  const closeTabs = useCallback(
    async (ids: string[]) => {
      for (const id of ids) await closeTabAwait(id)
    },
    [closeTabAwait]
  )

  /** Drag a tab to where the pointer is (placeTab in tab-groups.ts): beside a
   *  tab, before or after a group's chip, or past the last tab — which also
   *  decides its group, so a drag takes a tab into a group and out of it.
   *  Pinned tabs move among themselves and the rest among themselves. */
  const placeTabAt = useCallback((id: string, target: TabDropTarget) => {
    setTabs((prev) => placeTab(prev, tabGroupsRef.current, id, target))
  }, [])

  /** Pin a tab (it joins the end of the pinned run, leaving any group) or let
   *  it go (it heads the rest) — browsers' rule, so the tab moves as little
   *  as it can */
  const pinTab = useCallback((id: string, pinned: boolean) => {
    setTabs((prev) => {
      const tab = prev.find((t) => t.id === id)
      if (!tab || tab.pinned === pinned) return prev
      const rest = prev.filter((t) => t.id !== id)
      const at = rest.filter((t) => t.pinned).length
      return [...rest.slice(0, at), { ...tab, pinned, groupId: null }, ...rest.slice(at)]
    })
  }, [])

  /** Tab groups, from the tab menu and the group's chip. A new group opens
   *  its chip's editor so it can be named at once (`editGroupSignal`). */
  const [editGroupSignal, setEditGroupSignal] = useState<{ id: string; n: number } | null>(null)
  // Each takes the tabs the menu was opened on: one, or the Ctrl/Shift+click
  // selection — grouped, added or let go in one step
  const newTabGroup = useCallback((tabIds: string[]) => {
    // Unique past a restart too: a restored session brings its own ids
    const id = `group-${Date.now().toString(36)}-${++groupCounter}`
    setTabGroups((prev) => [...prev, { id, name: '', color: nextGroupColor(prev), collapsed: false }])
    setTabs((prev) => groupTabs(prev, tabIds, id))
    setEditGroupSignal((s) => ({ id, n: (s?.n ?? 0) + 1 }))
  }, [])
  const addTabsToTabGroup = useCallback((tabIds: string[], groupId: string) => {
    setTabs((prev) => addTabsToGroup(prev, tabIds, groupId))
  }, [])
  const removeTabsFromTabGroups = useCallback((tabIds: string[]) => {
    setTabs((prev) => removeTabsFromGroups(prev, tabIds))
  }, [])
  const updateTabGroup = useCallback((groupId: string, patch: Partial<Pick<TabGroup, 'name' | 'color'>>) => {
    setTabGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, ...patch } : g)))
  }, [])
  /** Fold a group away, or open it. Folding the group being read shows the
   *  nearest tab outside it — the library when there is none. */
  const toggleTabGroup = useCallback((groupId: string) => {
    const groups = tabGroupsRef.current
    const group = groups.find((g) => g.id === groupId)
    if (!group) return
    if (!group.collapsed && !atLibraryRef.current) {
      const next = activeAfterCollapse(tabsRef.current, groups, groupId, activeIdRef.current)
      if (next === null) setAtLibrary(true)
      else if (next !== activeIdRef.current) setActiveId(next)
    }
    setTabGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, collapsed: !g.collapsed } : g)))
  }, [])
  const ungroupTabs = useCallback((groupId: string) => {
    setTabs((prev) => ungroup(prev, groupId))
  }, [])
  /** A group's chip dragged over a tab: the whole group moves past it */
  const moveTabGroup = useCallback((groupId: string, targetId: string) => {
    setTabs((prev) => moveGroup(prev, groupId, targetId))
  }, [])

  /** The path of the tab this window is dragging right now, if any. The native
   *  file drag delivers drops to THIS window too — released over the strip or
   *  the toolbar after a reorder — and that drop must not read as «open this
   *  file»: openPath would re-read a document that is already on screen. */
  const tabDragPathRef = useRef<string | null>(null)

  // A MOUSE drag of a tab: main runs a native file drag (the tab drops
  // wherever a file can — another PDF Scholar window, a browser's upload
  // field, an e-mail), and answers 'window' once another of our windows
  // reports the file landed. Then the source tab closes WITHOUT the discard
  // prompt: its unsaved draft (kept on disk, keyed by path in main) travels
  // with the document — the target opens the same path and picks the draft
  // back up. Anywhere else the tab simply stays.
  const dragTabFile = useCallback(
    async (id: string, path: string) => {
      tabDragPathRef.current = path
      try {
        const verdict = await bridge.dragTabFile(path)
        if (verdict === 'window') reallyCloseTab(id)
      } finally {
        tabDragPathRef.current = null
      }
    },
    [reallyCloseTab]
  )

  // A touch/pen drag of a tab ended (the in-window HTML5 drag): main places
  // it from the cursor — another window (merge) or the desktop (tear off into
  // a new one). The same draft-by-path rule lets the source close without the
  // discard prompt.
  const moveTabOut = useCallback(
    async (id: string, path: string) => {
      const verdict = await bridge.tabDropAtCursor(path)
      if (verdict === 'window' || verdict === 'new') reallyCloseTab(id)
    },
    [reallyCloseTab]
  )

  const moveToNewWindow = useCallback(
    (id: string, path: string) => {
      bridge.newWindow(path)
      reallyCloseTab(id)
    },
    [reallyCloseTab]
  )

  /** Explicit reload from the tab context menu: re-read the file from disk and
   *  remount the viewer. Unsaved annotations go through the same save/discard/
   *  cancel dialog as closing — an explicit reload may drop them, silence not. */
  const reloadTab = useCallback(
    async (id: string, path: string) => {
      if (dirtyTabsRef.current.has(id)) {
        const tab = tabsRef.current.find((t) => t.id === id)
        const outcome = await confirmCloseVerdict(path, tab?.payload.name ?? path)
        if (outcome.verdict === 'cancel') {
          reportCloseFailure(outcome)
          return
        }
        setTabDirty(id, false) // saved or discarded — the remounted viewer starts clean
      }
      const result = await bridge.readFile(path)
      if ('error' in result) {
        setError(t('app.openFailed', { error: errorText(result) }))
        return
      }
      const initialPosition = await positionFor(result)
      if (takeLazy(id)) docRegistry.acquire(result.path)
      setTabs((prev) =>
        prev.map((t) =>
          t.id === id ? { ...t, payload: result, initialPosition, epoch: t.epoch + 1, lazy: false } : t
        )
      )
      goToTab(id)
    },
    [setTabDirty, confirmCloseVerdict, reportCloseFailure, goToTab]
  )

  // ---------- Files changing on disk (issue #41) ----------
  //
  // main watches every open document's folder and says when the file's bytes
  // changed under us (a LaTeX build, a sync client, another program's save).
  // A tab without unsaved marks reloads where it stands, with a word about it;
  // a tab with unsaved marks gets a bar instead — its marks are the reader's
  // and go nowhere until they decide (the same copy/discard choice as
  // re-opening the path from Explorer). A tab restored but never shown reads
  // fresh bytes when it is shown, so it needs nothing. The browser preview and
  // the extension have no file watcher: there a path is re-opened by hand.
  const reloadFromDisk = useCallback(
    async (id: string, path: string, quiet: boolean) => {
      const result = await bridge.readFile(path)
      if ('error' in result) {
        // Still being written, or gone: keep the old bytes and offer the bar,
        // so the reader can try again rather than lose the page they were on
        setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, staleOnDisk: true } : t)))
        return
      }
      const initialPosition = await positionFor(result)
      setTabs((prev) =>
        prev.map((t) =>
          t.id === id
            ? { ...t, payload: result, initialPosition, epoch: t.epoch + 1, staleOnDisk: false }
            : t
        )
      )
      if (quiet) flashNotice(t('app.reloadedFromDisk', { name: result.name }), 2600)
    },
    [flashNotice]
  )
  const onFileChangedOnDisk = useCallback(
    (path: string) => {
      const twins = tabsOn(path).filter((t) => !t.lazy)
      if (twins.length === 0) return
      // One draft per path: a mark in any of the tabs is a mark in all, so
      // every one of them gets the bar — and the reload below reaches them
      // all, the notice shown once
      if (twins.some((t) => dirtyTabsRef.current.has(t.id))) {
        const ids = new Set(twins.map((t) => t.id))
        setTabs((prev) => prev.map((t) => (ids.has(t.id) ? { ...t, staleOnDisk: true } : t)))
        return
      }
      twins.forEach((tab, i) => void reloadFromDisk(tab.id, path, i === 0))
    },
    [reloadFromDisk, tabsOn]
  )
  useEffect(() => bridge.onFileChangedOnDisk(onFileChangedOnDisk), [onFileChangedOnDisk])
  /** The bar's «Last inn på nytt» on a tab holding unsaved marks */
  const reloadStaleTab = useCallback(
    async (id: string) => {
      const tab = tabsRef.current.find((t) => t.id === id)
      if (!tab) return
      const twins = tabsOn(tab.payload.path)
      if (twins.some((t) => dirtyTabsRef.current.has(t.id))) {
        const verdict = await confirmExternalUpdateVerdict(tab.payload.path, tab.payload.name)
        if (verdict === 'cancel') return
        await discardDraft(tab.payload.path)
        for (const t of twins) setTabDirty(t.id, false)
      }
      // The bar stood on every tab of the path; the answer reloads them all
      for (const t of twins) await reloadFromDisk(t.id, tab.payload.path, false)
    },
    [confirmExternalUpdateVerdict, setTabDirty, reloadFromDisk, tabsOn]
  )

  /** «Save a copy» semantics: continue working in the copy. The edits were
   *  just flushed INTO the new file, so swap this tab over to it (the viewer
   *  remounts on the fresh bytes) and silently drop the original's draft —
   *  the whole point of saving a copy is that the original stays untouched,
   *  and a surviving draft would resurrect the edits on its next open. */
  const adoptSavedCopy = useCallback(
    async (id: string, newPath: string) => {
      const tab = tabsRef.current.find((t) => t.id === id)
      if (!tab) return
      const oldPath = tab.payload.path
      // The save dialog may have overwritten a file that is open in OTHER
      // tabs: that document was just replaced wholesale, so retire those tabs
      // (and any draft of its previous content) before this tab takes over
      // the path. Not when the copy went onto this tab's own path — its
      // duplicates show the same document and simply take the new bytes.
      const others = tabsRef.current.filter((t) => t.id !== id && t.payload.path === newPath)
      if (others.length > 0 && newPath !== oldPath) {
        await discardDraft(newPath)
        for (const other of others) reallyCloseTab(other.id)
      }
      const result = await bridge.readFile(newPath)
      if ('error' in result) return // the copy is safely on disk; stay on the original
      await discardDraft(oldPath)
      if (oldPath !== newPath) {
        docRegistry.release(oldPath)
        docRegistry.acquire(newPath)
      }
      const initialPosition = await positionFor(result)
      const ids = new Set([id, ...(newPath === oldPath ? others.map((t) => t.id) : [])])
      setTabs((prev) =>
        prev.map((t) =>
          ids.has(t.id) ? { ...t, payload: result, initialPosition, epoch: t.epoch + 1 } : t
        )
      )
      for (const tabId of ids) setTabDirty(tabId, false)
    },
    [reallyCloseTab, setTabDirty]
  )

  const cycleTab = useCallback((delta: number) => {
    // Ctrl+Tab from the library goes BACK INTO the documents rather than
    // cycling invisibly behind it — with one open it is the only one, so the
    // early return below would otherwise make the key do nothing at all.
    if (tabsRef.current.length > 0) setAtLibrary(false)
    setActiveId((current) => {
      // The tabs the strip shows: a folded group is passed over
      const list = visibleTabs(tabsRef.current, tabGroupsRef.current)
      if (list.length < 2) return current
      const index = list.findIndex((t) => t.id === current)
      return list[(index + delta + list.length) % list.length].id
    })
  }, [])

  const openPath = useCallback(
    async (path: string) => {
      const twins = tabsOn(path)
      const existing = twins[0]
      if (existing && twins.some((t) => dirtyTabsRef.current.has(t.id))) {
        const verdict = await confirmExternalUpdateVerdict(path, existing.payload.name)
        if (verdict === 'cancel') {
          // Unsaved annotations trump the external update — just focus the tab
          goToTab(existing.id)
          return
        }
        // 'save' (copy flushed elsewhere) or 'discard': the old draft is no
        // longer needed — drop it and fall through to load the fresh bytes.
        await discardDraft(path)
        for (const t of twins) setTabDirty(t.id, false)
      }
      // Existing-but-clean tabs fall through: re-read so an externally updated
      // file shows its latest bytes (openPayload swaps them into the tab).
      const result = await bridge.readFile(path)
      if ('error' in result) {
        if (existing) {
          goToTab(existing.id) // file gone/busy — keep showing what we have
          return
        }
        setError(t('app.openFailed', { error: errorText(result) }))
        return
      }
      await openPayload(result)
    },
    [openPayload, confirmExternalUpdateVerdict, setTabDirty, goToTab, tabsOn]
  )

  /** «Dupliser fane» (issue #53): a second tab on the same document, beside
   *  the first and at the place it stands — the way a browser duplicates a
   *  tab. The bytes are read afresh so the copy opens on the draft's live
   *  state (main resolves the draft behind readFile); from there the local
   *  doc bus keeps the two converged, the registry counts the second viewer
   *  without a word to main, and the draft stays the path's: dirty in one
   *  means dirty in both, and closing one asks nothing while the other
   *  stands. The copy is never pinned, and lands after the pinned group when
   *  its source is. A session restore folds duplicates back into one tab
   *  (session.ts keeps one per path). */
  const duplicateTab = useCallback(
    async (id: string) => {
      const source = tabsRef.current.find((t) => t.id === id)
      if (!source || source.lazy) return
      const path = source.payload.path
      const result = await bridge.readFile(path)
      if ('error' in result) {
        setError(t('app.openFailed', { error: errorText(result) }))
        return
      }
      // The source's position is saved on a short debounce and flushed when
      // it leaves the foreground — read AFTER the file, so a scroll just
      // before the ask has landed
      const initialPosition = await positionFor(result)
      const tab: OpenTab = {
        id: `tab-${++tabCounter}`,
        payload: result,
        initialPosition,
        epoch: 0,
        splitDoc: null,
        sameSplitNonce: 0,
        pinned: false,
        lazy: false,
        draftOnScreen: true,
        // Beside its source, so in its source's group
        groupId: source.pinned ? null : (source.groupId ?? null)
      }
      docRegistry.acquire(path)
      setTabs((prev) => {
        const i = prev.findIndex((x) => x.id === id)
        if (i === -1) return prev
        const at = prev[i].pinned ? prev.filter((x) => x.pinned).length : i + 1
        return [...prev.slice(0, at), tab, ...prev.slice(at)]
      })
      if (dirtyTabsRef.current.has(id)) setTabDirty(tab.id, true)
      goToTab(tab.id)
      setError(null)
    },
    [setTabDirty, goToTab]
  )

  /** Ctrl+Shift+T: the tab closed most recently comes back. A closed path that
   *  is on screen again already (reopened from the library, say) is skipped
   *  rather than focused — the ask was for the one that is gone. With nothing
   *  left to walk back through, the most recent file not on screen opens: the
   *  same list the library shows, so the command means something right after
   *  a restart too. */
  const reopenClosedTab = useCallback(async () => {
    const open = new Set(tabsRef.current.map((t) => t.payload.path))
    let path: string | undefined
    while ((path = closedPathsRef.current.pop()) !== undefined) {
      if (!open.has(path)) break
    }
    if (path === undefined) {
      const list = await bridge.getRecents()
      path = list.find((r) => !open.has(r.path))?.path
    }
    if (path !== undefined) await openPath(path)
  }, [openPath])

  const openDialog = useCallback(async () => {
    const result = await bridge.openFileDialog()
    if (!result) return
    if ('error' in result) {
      setError(t('app.openFailed', { error: errorText(result) }))
      return
    }
    await openPayload(result)
  }, [openPayload])

  /** The last session's tabs (issue #29, desktop), all lazy: names in the
   *  strip, nothing read until each is shown. The tab that was showing is
   *  shown again — unless a file named at launch is about to take the front,
   *  in which case nothing is: the launch reads one document either way, as a
   *  launch without a session would. */
  const restoreTabs = useCallback(
    (session: SessionWindow, show: boolean) => {
      const restored: OpenTab[] = session.tabs.map((s) => {
        const id = `tab-${++tabCounter}`
        lazyIdsRef.current.add(id)
        return {
          id,
          payload: { path: s.path, name: baseName(s.path), data: new Uint8Array() },
          initialPosition: null,
          epoch: 0,
          splitDoc: null,
          sameSplitNonce: 0,
          pinned: s.pinned === true,
          lazy: true,
          groupId: s.group ?? null
        }
      })
      if (restored.length === 0) return
      // The session's groups beside any this window has already
      if (session.groups?.length) {
        const have = new Set(tabGroupsRef.current.map((g) => g.id))
        setTabGroups((prev) => [...prev, ...session.groups!.filter((g) => !have.has(g.id))])
      }
      // Mirrored into the ref at once: a file named on the command line is
      // opened right after this, and openPayload must see these tabs to reuse
      // one rather than open the same document twice
      tabsRef.current = [...restored, ...tabsRef.current]
      setTabs((prev) => [...restored, ...prev])
      if (show) goToTab((restored[session.active] ?? restored[0]).id)
    },
    [goToTab]
  )

  /** Whether this window has taken its pending session yet. Until then its
   *  strip is not reported to main: the empty strip of a window still booting
   *  would overwrite the very session it is about to restore. */
  const [sessionTaken, setSessionTaken] = useState(false)

  useEffect(() => {
    bridge.getSettings().then(setSettingsState)
    refreshRecents()
    void (async () => {
      const session = await bridge.getPendingSession().catch(() => null)
      const path = await bridge.getPendingPath()
      if (session) restoreTabs(session, path === null)
      setSessionTaken(true)
      if (path) await openPath(path)
    })()
    return bridge.onOpenPath((path) => openPath(path))
  }, [refreshRecents, openPath, restoreTabs])

  // A restored tab being shown for the first time: read its file now. A file
  // that is gone closes its tab and says so; a tab closed (or opened from
  // elsewhere) while the read was out simply keeps what it has.
  const lazyLoadingRef = useRef(new Set<string>())
  useEffect(() => {
    if (atLibrary) return
    const tab = tabs.find((x) => x.id === activeId)
    // Lazy in the state but already taken: openPayload has its bytes in hand
    if (!tab?.lazy || !lazyIdsRef.current.has(tab.id) || lazyLoadingRef.current.has(tab.id)) return
    const { id } = tab
    lazyLoadingRef.current.add(id)
    void (async () => {
      const result = await bridge.readFile(tab.payload.path)
      if ('error' in result) {
        lazyLoadingRef.current.delete(id)
        if (!lazyIdsRef.current.has(id)) return
        reallyCloseTab(id)
        setError(t('app.openFailed', { error: errorText(result) }))
        return
      }
      const initialPosition = await positionFor(result)
      lazyLoadingRef.current.delete(id)
      if (!takeLazy(id)) return
      docRegistry.acquire(result.path)
      setTabs((prev) =>
        prev.map((x) => (x.id === id ? { ...x, payload: result, initialPosition, lazy: false } : x))
      )
    })()
  }, [tabs, activeId, atLibrary, reallyCloseTab])

  // Report the strip to main for the next launch (desktop; the bridge drops it
  // elsewhere). Debounced while the strip changes, and sent at once when the
  // window goes, so the last tab closed before closing the window counts.
  useEffect(() => {
    if (!isElectron || !sessionTaken) return
    const snapshot = (): SessionWindow => ({
      tabs: tabs.map((x) =>
        x.pinned
          ? { path: x.payload.path, pinned: true }
          : x.groupId
            ? { path: x.payload.path, group: x.groupId }
            : { path: x.payload.path }
      ),
      active: Math.max(0, tabs.findIndex((x) => x.id === activeId)),
      ...(tabGroups.length > 0 ? { groups: tabGroups } : {})
    })
    const timer = window.setTimeout(() => bridge.setSessionTabs(snapshot()), 300)
    const flush = (): void => bridge.setSessionTabs(snapshot())
    window.addEventListener('beforeunload', flush)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('beforeunload', flush)
    }
  }, [tabs, tabGroups, activeId, sessionTaken])

  // A detached assistant asked for a citation in one of our documents: bring
  // that document's tab forward (and leave the library). The mounted viewer's
  // own subscription performs the jump and answers for it — this one always
  // returns false so it can never ack a jump nobody displayed.
  useEffect(
    () =>
      bridge.onAssistantJumpRequest((path) => {
        const tab = tabsOn(path)[0] // the active one when the path has twins
        if (tab) goToTab(tab.id)
        return false
      }),
    [goToTab, tabsOn]
  )

  // «Les sammen» (tool-bridge.ts): this window answers what an AI tool asks
  // of its documents. Registering is what tells main it can — a detached
  // assistant window never mounts this.
  useEffect(() => {
    const offShell = registerToolShell({
      front: (path) => {
        const tab = tabsRef.current.find((t) => pathKey(t.payload.path) === pathKey(path))
        if (tab) goToTab(tab.id)
        return !!tab
      },
      open: async (path) => {
        await openPath(path)
      },
      // The library in front is no document in front
      activePath: () =>
        atLibraryRef.current ? null : (tabsRef.current.find((t) => t.id === activeIdRef.current)?.payload.path ?? null)
    })
    const offRequests = bridge.onToolRequest(answerToolRequest)
    return () => {
      offRequests()
      offShell()
    }
  }, [goToTab, openPath])

  // Refresh recents whenever the library comes into view — the last tab
  // closing, or simply walking back to it. Reading a document is exactly what
  // changes this list, so arriving with the version from an hour ago would
  // show a stale «recent» every time.
  useEffect(() => {
    if (atLibrary || tabs.length === 0) refreshRecents()
  }, [atLibrary, tabs.length, refreshRecents])

  // Shell-level commands (tabs, windows, opening a file). Which keys reach
  // them is keymap.ts's business — this only says what each command does. The
  // shipped bindings are the ones they always had: Ctrl+Tab cycles (Ctrl on mac
  // too, Cmd+Tab being the OS app switcher), Cmd/Ctrl+W closes, Cmd/Ctrl+O opens.
  // False = nothing was done, and the key is left to whoever else wants it.
  const runShellCommand = useCallback((command: CommandId): boolean => {
    const moveActiveTab = (delta: -1 | 1): boolean => {
      const id = activeIdRef.current
      if (!id || !tabsRef.current.some((t) => t.id === id)) return false
      // One step, into and out of groups as the browsers do (stepTab)
      setTabs((prev) => stepTab(prev, tabGroupsRef.current, id, delta))
      return true
    }
    switch (command) {
      case 'tab.next':
        cycleTab(1)
        return true
      case 'tab.prev':
        cycleTab(-1)
        return true
      case 'tab.close':
        // Read the active id from a ref, not a setActiveId updater: closing runs
        // its own setActiveId to pick the neighbour, and returning `current` from
        // an outer updater would clobber that and leave no active tab.
        // Nothing to close from the library: activeId still names the document
        // you will return to, and closing it from there would shut a document
        // you are not even looking at.
        // In split view the column the reader is in goes first, and the tab
        // stays.
        if (activeIdRef.current && !atLibraryRef.current && !closeColumnRef.current?.())
          closeTab(activeIdRef.current)
        return true
      case 'tab.reopen':
        void reopenClosedTab()
        return true
      case 'window.new':
        bridge.newWindow()
        return true
      case 'file.open':
        void openDialog()
        return true
      // Light ↔ dark, each in its own theme. App-level, not the viewer's
      // switch: the theme is an app setting and the key must work with no
      // document open. 'auto' is not a third stop — it always shows one of
      // the two, so a stop for it would be a press that changes nothing on
      // screen. The key LEAVES auto for the half auto is not showing, and the
      // press that would land on the half it does show goes home to it.
      case 'view.cycleTheme': {
        const s = settingsRef.current
        const systemDark = systemDarkRef.current
        const dark = !isDarkMode(s.themeMode, systemDark)
        const flipped: ThemeMode = dark ? 'dark' : 'light'
        const home = leftAutoRef.current === s.themeMode && dark === systemDark
        const next = home ? 'auto' : flipped
        leftAutoRef.current = s.themeMode === 'auto' ? flipped : null
        updateSettings({ themeMode: next })
        flashThemeName(`${t(MODE_LABELS[next])} · ${themeLabel(themeFor(s, dark))}`)
        return true
      }
      // Moving the active tab — the browser shortcut for the same thing
      case 'tab.moveLeft':
        return moveActiveTab(-1)
      case 'tab.moveRight':
        return moveActiveTab(1)
      case 'tab.pin': {
        const id = activeIdRef.current
        const tab = tabsRef.current.find((x) => x.id === id)
        if (!tab || atLibraryRef.current) return false
        pinTab(tab.id, !tab.pinned)
        return true
      }
      case 'tab.duplicate': {
        const id = activeIdRef.current
        if (!id || atLibraryRef.current) return false
        void duplicateTab(id)
        return true
      }
      case 'tab.search':
        if (tabsRef.current.length === 0) return false
        setTabListSignal((n) => n + 1)
        return true
      case 'tab.goto1':
      case 'tab.goto2':
      case 'tab.goto3':
      case 'tab.goto4':
      case 'tab.goto5':
      case 'tab.goto6':
      case 'tab.goto7':
      case 'tab.goto8':
      case 'tab.last': {
        // A number past the last tab does nothing, as in the browsers. The
        // numbers count the tabs the strip shows.
        const list = visibleTabs(tabsRef.current, tabGroupsRef.current)
        const target = command === 'tab.last' ? list[list.length - 1] : list[Number(command.slice('tab.goto'.length)) - 1]
        if (!target) return false
        goToTab(target.id)
        return true
      }
      case 'doc.copyPath': {
        const tab = tabsRef.current.find((x) => x.id === activeIdRef.current)
        if (!tab || atLibraryRef.current) return false
        void navigator.clipboard
          ?.writeText(tab.payload.path)
          .then(() => flashNotice(t('doc.pathCopied'), 1400))
          .catch(() => {})
        return true
      }
      default:
        // Every other command belongs to the viewer, which has its own listener
        return false
    }
  }, [cycleTab, closeTab, reopenClosedTab, duplicateTab, openDialog, pinTab, updateSettings, flashThemeName, flashNotice, goToTab])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      // The shortcuts dialog is recording a chord — every key belongs to it
      if (isKeyboardCaptured()) return
      const tag = (e.target as HTMLElement | null)?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA'
      const command = commandForEvent(e, typing)
      // A key held a moment too long must not take the tab after the column
      if (command === 'tab.close' && e.repeat) {
        e.preventDefault()
        return
      }
      if (command && runShellCommand(command)) e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [runShellCommand])

  // The same commands, for the palette
  useEffect(
    () =>
      registerCommandHost({
        can: (id) => {
          const inDocument = !atLibraryRef.current && tabsRef.current.some((x) => x.id === activeIdRef.current)
          switch (id) {
            case 'file.open':
            case 'window.new':
            case 'tab.reopen':
            case 'view.cycleTheme':
              return true
            case 'tab.search':
            case 'tab.last':
              return tabsRef.current.length > 0
            case 'tab.next':
            case 'tab.prev':
              return tabsRef.current.length > 1
            case 'tab.close':
            case 'tab.pin':
            case 'tab.duplicate':
            case 'tab.moveLeft':
            case 'tab.moveRight':
            case 'doc.copyPath':
              return inDocument
            default:
              return false
          }
        },
        run: (id) => void runShellCommand(id)
      }),
    [runShellCommand]
  )

  const onDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault()
      const file = e.dataTransfer.files[0]
      if (!file || !file.name.toLowerCase().endsWith('.pdf')) return
      const realPath = bridge.getPathForFile(file)
      if (realPath) {
        // Our own tab released over this window's chrome: the reorder already
        // happened live, and there is nothing to open
        if (realPath === tabDragPathRef.current) return
        // Tell main first — if this is a tab dragged over from another window,
        // that window is waiting to hear its tab arrived
        bridge.fileDropLanded(realPath)
        await openPath(realPath)
      } else {
        await openPayload({
          path: file.name,
          name: file.name,
          data: new Uint8Array(await file.arrayBuffer())
        })
      }
    },
    [openPath, openPayload]
  )

  // «Kompatible KI-verktøy» — one dialog per window, opened from any tab's
  // gear menu or Merknader tab (AiToolsDialog.tsx)
  const [aiTools, setAiTools] = useState<{ path: string | undefined } | null>(null)
  useEffect(() => onOpenAiTools((path) => setAiTools({ path })), [])
  // Marks of papers not opened since notes were kept, read quietly once the
  // window has settled — main hands out nothing while no tool may read
  useEffect(() => {
    if (!isElectron) return undefined
    const id = window.setTimeout(() => void runNotesBackfill(), 15_000)
    return () => window.clearTimeout(id)
  }, [])

  return (
    <div className="app" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      {aiTools && <AiToolsDialog focusPath={aiTools.path} onClose={() => setAiTools(null)} />}
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button onClick={() => setError(null)} aria-label="Lukk">
            ✕
          </button>
        </div>
      )}
      {/* The reading mode 'd' just landed in — keyed so a rapid cycle replays
          the pop-in per step instead of one long static pill */}
      {themeToast && (
        <div key={themeToast} className="toast app-toast" role="status">
          {themeToast}
        </div>
      )}

      <TabBar
        tabs={tabs.map((t) => ({
          id: t.id,
          name: t.payload.name,
          path: t.payload.path,
          // Either document in the tab (its own, or the split column's other
          // file) having unsaved changes lights the dot
          dirty: dirtyTabs.has(t.id) || splitDirtyTabs.has(t.id),
          pinned: t.pinned,
          groupId: t.groupId ?? null
        }))}
        groups={tabGroups}
        editGroupSignal={editGroupSignal}
        onGroupNew={newTabGroup}
        onGroupAdd={addTabsToTabGroup}
        onGroupRemove={removeTabsFromTabGroups}
        onGroupUpdate={updateTabGroup}
        onGroupToggle={toggleTabGroup}
        onGroupUngroup={ungroupTabs}
        onReorderGroup={moveTabGroup}
        onGroupClose={(groupId) =>
          void closeTabs(tabsRef.current.filter((x) => x.groupId === groupId).map((x) => x.id))
        }
        // No tab is the current one while the library is showing — the strip
        // stays, so the open documents are visible and one click away from
        // there, but none of them is what you are looking at.
        activeId={atLibrary ? null : activeId}
        listSignal={tabListSignal}
        // Fullscreen tucks the strip — but reaching for the top brings it
        // back with the toolbar. Only worth it with MORE THAN ONE tab: with a
        // single document open the strip is a title bar, and revealing it adds
        // nothing to a reader who went fullscreen to be rid of exactly that.
        // At the library the strip is the only way back to a document, so it
        // is never tucked there.
        hidden={
          !atLibrary && (presenting || (fullscreen && (tabs.length < 2 || !chromeVisible)))
        }
        onSelect={goToTab}
        onClose={closeTab}
        onNewTab={() => void openDialog()}
        onNewWindow={() => bridge.newWindow()}
        onOpenInNewWindow={(path) => bridge.newWindow(path)}
        onShowInFolder={(path) => bridge.showInFolder(path)}
        // Fire-and-forget: zotero:// works without the local API, and the tab
        // menu has no hint surface — the save menu's Zotero section is where
        // failures get named.
        onShowInZotero={(path) => void bridge.zoteroSelect(path)}
        onTabDragFile={dragTabFile}
        onTabDragOut={(id, path) => void moveTabOut(id, path)}
        onPlaceTab={placeTabAt}
        onTogglePin={pinTab}
        onCloseMany={(ids) => void closeTabs(ids)}
        onMoveToNewWindow={moveToNewWindow}
        onReload={(id, path) => void reloadTab(id, path)}
        onDuplicate={(id) => void duplicateTab(id)}
        onOpenInSplit={(path) => {
          const host = activeIdRef.current
          if (host && !atLibraryRef.current) void openInSplit(host, path)
        }}
      />

      {/* One stack, always. The documents are NEVER unmounted to show the
          library — they are layers under it, hidden the same way an inactive
          tab is (`.tab-view` = absolute + visibility). That is the whole
          mechanism behind "go home and come back without losing your place":
          there is no place to restore, because the viewer never stopped
          existing. Unmounting here instead would throw away scroll position,
          zoom, the split, open panels and any unsaved draft. */}
      <div className="tab-views">
        {tabs.map((tab) => {
          const showing = tab.id === activeId && !atLibrary
          // A restored tab not shown yet has no document to mount; shown, it
          // is the empty page ground for the moment its file takes to read
          if (tab.lazy) {
            return (
              <div
                key={`${tab.id}:${tab.epoch}`}
                className={`tab-view tab-pending${showing ? ' active' : ''}`}
              />
            )
          }
          return (
            <div key={`${tab.id}:${tab.epoch}`} className={`tab-view${showing ? ' active' : ''}`}>
              {tab.staleOnDisk && (
                <div className="disk-change-bar" role="status">
                  <span>{t('app.changedOnDisk', { name: tab.payload.name })}</span>
                  <button className="btn-primary" onClick={() => void reloadStaleTab(tab.id)}>
                    {t('app.reloadFromDisk')}
                  </button>
                  <button
                    className="btn-secondary"
                    onClick={() =>
                      setTabs((prev) =>
                        prev.map((x) => (x.id === tab.id ? { ...x, staleOnDisk: false } : x))
                      )
                    }
                  >
                    {t('app.keepMine')}
                  </button>
                </div>
              )}
              <PdfViewer
                payload={tab.payload}
                initialPosition={tab.initialPosition}
                active={showing}
                settings={settings}
                look={look}
                onSettingsChange={updateSettings}
                onPresentationChange={setPresenting}
                onChromeVisible={setChromeVisible}
                onDirtyChange={(dirty) => setTabDirty(tab.id, dirty)}
                draftOnScreen={tab.draftOnScreen === true}
                onSavedAs={(path) => void adoptSavedCopy(tab.id, path)}
                onExternalSaveConflict={handleSaveExternalConflict}
                onClose={() => closeTab(tab.id)}
                onLeaveDocument={() => setAtLibrary(true)}
                splitDoc={tab.splitDoc}
                onSplitDirtyChange={(dirty) => setSplitTabDirty(tab.id, dirty)}
                onRequestCloseSplitDoc={() => closeSplitDoc(tab.id)}
                onRequestPromoteSplitDoc={() => void promoteSplitDoc(tab.id)}
                onRequestSplitDocToTab={() => void splitDocToTab(tab.id)}
                closeColumnRef={closeColumnRef}
                goTo={tab.goTo ?? null}
                onRequestOpenInSplit={(path) => openInSplit(tab.id, path)}
                sameSplitNonce={tab.sameSplitNonce}
                // This tab's own document included: picking it puts the
                // document in both columns (the same-file split)
                splitCandidates={
                  isElectron
                    ? tabs.map((o) => ({ name: o.payload.name, path: o.payload.path }))
                    : undefined
                }
                onRequestOpenOtherInSplit={isElectron ? () => void openOtherInSplit(tab.id) : undefined}
                onOpenPath={openPath}
                onOpeningFromHere={() => {
                  openerRef.current = { tabId: tab.id, at: Date.now() }
                }}
              />
            </div>
          )
        })}
        {/* With nothing open the library is not a choice, it is all there is */}
        {(atLibrary || tabs.length === 0) && (
          <div className="tab-view active">
            <Welcome
              recents={recents}
              onOpenDialog={openDialog}
              onOpenRecent={openPath}
              recentsView={settings.recentsView}
              onRecentsViewChange={(recentsView) => updateSettings({ recentsView })}
              recentsGridSize={settings.recentsGridSize}
              onRecentsGridSizeChange={(recentsGridSize) => updateSettings({ recentsGridSize })}
              onRecentsChange={setRecents}
            />
          </div>
        )}
      </div>
      <News quiet={!!update} />
      <CommandPalette settings={settings} look={look} onSettingsChange={updateSettings} />
      {isElectron && update && (
        <div className="update-toast" role="status">
          <div className="update-toast-text">
            {update.phase === 'available' && (
              <>
                <strong>{t('update.available')}</strong>
                <span>{t('update.availableBody', { version: update.version })}</span>
              </>
            )}
            {update.phase === 'downloading' && (
              <>
                <strong>{t('update.downloading')}</strong>
                <span>{t('update.downloadingBody', { version: update.version, percent: String(update.percent) })}</span>
              </>
            )}
            {update.phase === 'ready' && (
              <>
                <strong>{t('update.ready')}</strong>
                <span>{t('update.body', { version: update.version })}</span>
              </>
            )}
            {update.phase === 'manual' && (
              <>
                <strong>{t('update.available')}</strong>
                <span>
                  {update.channel === 'brew'
                    ? t('update.manualBrewBody', { version: update.version })
                    : t('update.manualDownloadBody', { version: update.version })}
                </span>
                {update.channel === 'brew' && <UpdateCommand command={BREW_UPGRADE_COMMAND} />}
              </>
            )}
          </div>
          {update.phase === 'manual' && update.channel === 'download' && (
            <button
              className="btn-primary"
              onClick={() => bridge.openExternal(RELEASES_PAGE_URL)}
            >
              {t('update.manualOpen')}
            </button>
          )}
          {update.phase === 'available' && (
            <button
              className="btn-primary"
              onClick={() => {
                bridge.updateDownload()
                setUpdate({ phase: 'downloading', version: update.version, percent: 0 })
              }}
            >
              {t('update.download')}
            </button>
          )}
          {update.phase === 'ready' && (
            <button className="btn-primary" onClick={() => bridge.updateRestart()}>
              {t('update.restartNow')}
            </button>
          )}
          <button
            className="update-toast-close"
            aria-label={t(skippable ? 'update.skipTip' : 'update.dismissTip')}
            title={t(skippable ? 'update.skipTip' : 'update.dismissTip')}
            onClick={() => {
              if (skippable) bridge.updateSkip(update.version)
              setUpdate(null)
            }}
          >
            ✕
          </button>
        </div>
      )}
      {confirmState && (
        <div className="confirm-overlay" onMouseDown={(e) => e.stopPropagation()}>
          <div className="confirm-dialog" role="alertdialog" aria-modal="true">
            <p className="confirm-message">
              {t('app.confirmCloseMessage', { name: confirmState.name })}
            </p>
            <p className="confirm-detail">{t('app.confirmCloseDetail')}</p>
            <div className="confirm-actions">
              <button className="btn-secondary" onClick={() => confirmState.resolve('cancel')}>
                {t('app.cancel')}
              </button>
              <button className="btn-secondary" onClick={() => confirmState.resolve('discard')}>
                {t('app.dontSave')}
              </button>
              <button className="btn-primary" autoFocus onClick={() => confirmState.resolve('save')}>
                {t('app.save')}
              </button>
            </div>
          </div>
        </div>
      )}
      {externalUpdateState && (
        <div className="confirm-overlay" onMouseDown={(e) => e.stopPropagation()}>
          <div className="confirm-dialog" role="alertdialog" aria-modal="true">
            <p className="confirm-message">
              {t('app.confirmExternalUpdateMessage', { name: externalUpdateState.name })}
            </p>
            <p className="confirm-detail">{t('app.confirmExternalUpdateDetail')}</p>
            <div className="confirm-actions">
              <button
                className="btn-secondary"
                onClick={() => externalUpdateState.resolve('cancel')}
              >
                {t('app.cancel')}
              </button>
              <button
                className="btn-secondary"
                onClick={() => externalUpdateState.resolve('discard')}
              >
                {t('app.dontSave')}
              </button>
              <button
                className="btn-primary"
                autoFocus
                onClick={() => externalUpdateState.resolve('save')}
              >
                {t('app.saveCopy')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
