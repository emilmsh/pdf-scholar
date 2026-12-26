import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  AiChatRequest,
  AiCitation,
  AiCitationTarget,
  AiConfig,
  AiDeltaKind,
  AiProviderId,
  AnnotateRequest,
  DeleteAnnotationRequest,
  LibraryFolderOp,
  ManualUpdateChannel,
  ModifyAnnotationRequest,
  PdfxApi,
  DocBookmark,
  ReadingPosition,
  RecentFile,
  RecentThumb,
  SessionWindow,
  SetFormFieldRequest,
  Settings
} from '../shared/types'
import type { StoredConversation } from '../shared/chat-history'
import type { DocNotes } from '../shared/research-notes'
import type { McpPolicy, McpTarget } from '../shared/mcp'
import type { ToolSessionsChange, ViewReply, ViewRequest } from '../shared/tool-bridge'

const api: PdfxApi = {
  openFileDialog: () => ipcRenderer.invoke('dialog:open'),
  readFile: (path: string, opts?: { awaitSettled?: boolean }) =>
    ipcRenderer.invoke('file:read', path, opts),
  getRecents: () => ipcRenderer.invoke('recents:get'),
  getRecentThumbs: () => ipcRenderer.invoke('recent-thumbs:get'),
  setRecentThumb: (path: string, thumb: RecentThumb) =>
    ipcRenderer.send('recent-thumbs:set', path, thumb),
  readRecentForThumb: (path: string) => ipcRenderer.invoke('recent-thumbs:read', path),
  removeRecent: (path: string) => ipcRenderer.invoke('recents:remove', path),
  restoreRecent: (entry: RecentFile, index: number) =>
    ipcRenderer.invoke('recents:restore', entry, index),
  pinRecent: (path: string, pinned: boolean) => ipcRenderer.invoke('recents:pin', path, pinned),
  getLibraryFolders: () => ipcRenderer.invoke('library-folders:get'),
  libraryFolderOp: (op: LibraryFolderOp) => ipcRenderer.invoke('library-folders:op', op),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  getPosition: (path: string) => ipcRenderer.invoke('position:get', path),
  getBookmarks: (path: string) => ipcRenderer.invoke('bookmarks:get', path),
  getPendingPath: () => ipcRenderer.invoke('pending-path:get'),
  getPendingSession: () => ipcRenderer.invoke('pending-session:get'),
  setSessionTabs: (session: SessionWindow) => ipcRenderer.send('session:set', session),
  setPosition: (path: string, pos: ReadingPosition) => ipcRenderer.send('position:set', path, pos),
  setBookmarks: (path: string, bookmarks: DocBookmark[]) =>
    ipcRenderer.send('bookmarks:set', path, bookmarks),
  getConversations: (path: string) => ipcRenderer.invoke('chats:get', path),
  setConversations: (path: string, name: string, list: StoredConversation[]) =>
    ipcRenderer.invoke('chats:set', path, name, list),
  listConversations: () => ipcRenderer.invoke('chats:list'),
  searchConversations: (query: string) => ipcRenderer.invoke('chats:search', query),
  docIdentity: (path: string, name: string, fingerprint: string) =>
    ipcRenderer.invoke('identity:report', path, name, fingerprint),
  goneDocuments: () => ipcRenderer.invoke('library:gone'),
  forgetDocuments: (paths: string[]) => ipcRenderer.invoke('library:forget', paths),
  setDocNotes: (record: DocNotes) => ipcRenderer.invoke('notes:set', record),
  mcpStatus: () => ipcRenderer.invoke('mcp:status'),
  mcpConnect: (target: McpTarget, on: boolean) => ipcRenderer.invoke('mcp:connect', target, on),
  mcpPolicy: () => ipcRenderer.invoke('mcp:policy'),
  mcpSetPolicy: (patch: Partial<Pick<McpPolicy, 'excludedDocs' | 'excludedFolders' | 'live'>>) =>
    ipcRenderer.invoke('mcp:set-policy', patch),
  mcpPickFolder: () => ipcRenderer.invoke('mcp:pick-folder'),
  onToolRequest: (cb: (req: ViewRequest) => Promise<ViewReply>) => {
    const listener = (_e: unknown, id: number, req: ViewRequest): void => {
      void cb(req)
        .catch((): ViewReply => ({ ok: false, error: 'unreadable' }))
        .then((reply) => ipcRenderer.send('tool-bridge:reply', id, reply))
    }
    ipcRenderer.on('tool-bridge:request', listener)
    // Main asks only windows that said they answer
    ipcRenderer.send('tool-bridge:ready')
    return () => {
      ipcRenderer.removeListener('tool-bridge:request', listener)
    }
  },
  toolSessions: () => ipcRenderer.invoke('tool-sessions:list'),
  toolSession: (id: string) => ipcRenderer.invoke('tool-sessions:get', id),
  removeToolSession: (id: string) => ipcRenderer.invoke('tool-sessions:remove', id),
  removeToolEntries: (id: string, entryIds: string[]) =>
    ipcRenderer.invoke('tool-sessions:remove-entries', id, entryIds),
  onToolSessionsChanged: (cb: (change: ToolSessionsChange) => void) => {
    const listener = (_e: unknown, change: ToolSessionsChange): void => cb(change)
    ipcRenderer.on('tool-sessions:changed', listener)
    return () => {
      ipcRenderer.removeListener('tool-sessions:changed', listener)
    }
  },
  mcpDocuments: () => ipcRenderer.invoke('mcp:documents'),
  notesBackfillTargets: () => ipcRenderer.invoke('notes:backfill-targets'),
  onConversationsChanged: (cb: (path: string | null) => void) => {
    const listener = (_e: unknown, path: string): void => cb(path)
    ipcRenderer.on('chats:changed', listener)
    return () => {
      ipcRenderer.removeListener('chats:changed', listener)
    }
  },
  setSettings: (patch: Partial<Settings>) => ipcRenderer.send('settings:set', patch),
  annotate: (req: AnnotateRequest) => ipcRenderer.invoke('annotate', req),
  updateAnnotation: (req: ModifyAnnotationRequest) => ipcRenderer.invoke('annotation:update', req),
  deleteAnnotation: (req: DeleteAnnotationRequest) => ipcRenderer.invoke('annotation:delete', req),
  setFormField: (req: SetFormFieldRequest) => ipcRenderer.invoke('form:set-field', req),
  openExternal: (url: string) => ipcRenderer.send('shell:open-external', url),
  newWindow: (path?: string) => ipcRenderer.send('window:new', path),
  dragTabFile: (path: string) => ipcRenderer.invoke('tab:drag-file', path),
  tabDropAtCursor: (path: string) => ipcRenderer.invoke('tab:drop-at-cursor', path),
  pointerInWindow: () => ipcRenderer.invoke('window:pointer'),
  fileDropLanded: (path: string) => ipcRenderer.send('file:drop-landed', path),
  docOpened: (path: string) => ipcRenderer.send('doc:opened', path),
  docClosed: (path: string) => ipcRenderer.send('doc:closed', path),
  docUnlock: (path: string, password: string) => ipcRenderer.invoke('doc:unlock', path, password),
  docSignatures: (path: string) => ipcRenderer.invoke('doc:signatures', path),
  docIsDirty: (path: string) => ipcRenderer.invoke('doc:is-dirty', path),
  docWasModifiedExternally: (path: string) =>
    ipcRenderer.invoke('doc:was-modified-externally', path),
  docSave: (path: string) => ipcRenderer.invoke('doc:save', path),
  docConfirmClose: (path: string) => ipcRenderer.invoke('doc:confirm-close', path),
  docConfirmExternalUpdate: (path: string) =>
    ipcRenderer.invoke('doc:confirm-external-update', path),
  docDiscard: (path: string) => ipcRenderer.invoke('doc:discard', path),
  onAnnotationsChangedElsewhere: (cb: (path: string) => void) => {
    const listener = (_e: unknown, path: string): void => cb(path)
    ipcRenderer.on('annots:changed-elsewhere', listener)
    return () => {
      ipcRenderer.removeListener('annots:changed-elsewhere', listener)
    }
  },
  onDraftEndedElsewhere: (cb: (path: string) => void) => {
    const listener = (_e: unknown, path: string): void => cb(path)
    ipcRenderer.on('doc:draft-ended-elsewhere', listener)
    return () => {
      ipcRenderer.removeListener('doc:draft-ended-elsewhere', listener)
    }
  },
  onFileChangedOnDisk: (cb: (path: string) => void) => {
    const listener = (_e: unknown, path: string): void => cb(path)
    ipcRenderer.on('doc:changed-on-disk', listener)
    return () => {
      ipcRenderer.removeListener('doc:changed-on-disk', listener)
    }
  },
  printFile: (path: string) => ipcRenderer.invoke('file:print', path),
  saveTextFile: (defaultName: string, content: string | Uint8Array) =>
    ipcRenderer.invoke('file:save-text', defaultName, content),
  copyImage: (dataBase64: string) => ipcRenderer.invoke('clipboard:write-image', dataBase64),
  saveFileAs: (defaultName: string, data: Uint8Array, path?: string) =>
    ipcRenderer.invoke('file:save-as', path ?? '', defaultName, data),
  saveDocumentBytes: (path: string, name: string, data: Uint8Array) =>
    ipcRenderer.invoke('file:save-bytes', path, name, data),
  saveAttachment: (name: string, data: Uint8Array, docPath: string) =>
    ipcRenderer.invoke('attachment:save', name, data, docPath),
  saveAttachments: (files: { name: string; data: Uint8Array }[], docPath: string) =>
    ipcRenderer.invoke('attachment:save-all', files, docPath),
  openAttachment: (name: string, data: Uint8Array, docPath: string) =>
    ipcRenderer.invoke('attachment:open', name, data, docPath),
  showInFolder: (path: string) => ipcRenderer.send('shell:show-in-folder', path),
  zoteroInfo: (path: string, style?: string) => ipcRenderer.invoke('zotero:info', path, style),
  zoteroSelect: (path: string) => ipcRenderer.invoke('zotero:select', path),
  doiCite: (doi: string, style?: string) => ipcRenderer.invoke('doi:cite', doi, style),
  citationAbstract: (entry: string) => ipcRenderer.invoke('abstract:lookup', entry),
  setFullscreen: (on: boolean) => ipcRenderer.send('window:set-fullscreen', on),
  onFullScreen: (cb: (fullscreen: boolean) => void) => {
    const listener = (_e: unknown, fullscreen: boolean): void => cb(fullscreen)
    ipcRenderer.on('window:fullscreen', listener)
    return () => {
      ipcRenderer.removeListener('window:fullscreen', listener)
    }
  },
  setTitleBarColors: (color: string, symbolColor: string) =>
    ipcRenderer.send('window:titlebar-colors', color, symbolColor),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || null
    } catch {
      return null
    }
  },
  onOpenPath: (cb: (path: string) => void) => {
    const listener = (_e: unknown, path: string): void => cb(path)
    ipcRenderer.on('open-path', listener)
    return () => {
      ipcRenderer.removeListener('open-path', listener)
    }
  },
  getVersion: () => ipcRenderer.invoke('app:version'),
  newsClaim: () => ipcRenderer.invoke('app:news-claim'),
  systemLanguages: () => ipcRenderer.invoke('app:system-languages'),
  onUpdateAvailable: (cb: (version: string) => void) => {
    const listener = (_e: unknown, version: string): void => cb(version)
    ipcRenderer.on('update:available', listener)
    return () => {
      ipcRenderer.removeListener('update:available', listener)
    }
  },
  onUpdateProgress: (cb: (percent: number) => void) => {
    const listener = (_e: unknown, percent: number): void => cb(percent)
    ipcRenderer.on('update:progress', listener)
    return () => {
      ipcRenderer.removeListener('update:progress', listener)
    }
  },
  onUpdateReady: (cb: (version: string) => void) => {
    const listener = (_e: unknown, version: string): void => cb(version)
    ipcRenderer.on('update:ready', listener)
    return () => {
      ipcRenderer.removeListener('update:ready', listener)
    }
  },
  onUpdateManual: (cb: (version: string, channel: ManualUpdateChannel) => void) => {
    const listener = (_e: unknown, version: string, channel: ManualUpdateChannel): void =>
      cb(version, channel)
    ipcRenderer.on('update:manual', listener)
    return () => {
      ipcRenderer.removeListener('update:manual', listener)
    }
  },
  updateSupport: () => ipcRenderer.invoke('update:support'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateSkip: (version: string) => ipcRenderer.send('update:skip', version),
  updateDownload: () => ipcRenderer.send('update:download'),
  updateRestart: () => ipcRenderer.send('update:restart'),
  fileIconSupported: () => ipcRenderer.invoke('file-icon:supported'),
  setFileIcon: (choice) => ipcRenderer.invoke('file-icon:set', choice),
  aiGetConfig: () => ipcRenderer.invoke('ai:get-config'),
  aiSetConfig: (patch: Partial<AiConfig> & { keys?: Partial<Record<AiProviderId, string>> }) =>
    ipcRenderer.invoke('ai:set-config', patch),
  aiRefreshModels: (force?: boolean) => ipcRenderer.invoke('ai:refresh-models', force ?? false),
  aiChatgptLogin: (account) => ipcRenderer.invoke('ai:chatgpt-login', account),
  aiChatgptLogout: () => ipcRenderer.invoke('ai:chatgpt-logout'),
  aiChat: (request: AiChatRequest) => ipcRenderer.invoke('ai:chat', request),
  aiAbort: (requestId: number) => ipcRenderer.send('ai:abort', requestId),
  onAiDelta: (
    cb: (requestId: number, text: string, kind?: AiDeltaKind, citation?: AiCitation) => void
  ) => {
    const listener = (
      _e: unknown,
      requestId: number,
      text: string,
      kind?: AiDeltaKind,
      citation?: AiCitation
    ): void => cb(requestId, text, kind, citation)
    ipcRenderer.on('ai:delta', listener)
    return () => {
      ipcRenderer.removeListener('ai:delta', listener)
    }
  },
  openAssistant: (path: string) => ipcRenderer.send('window:assistant', path),
  assistantJumpToCitation: (path: string, target: AiCitationTarget) =>
    ipcRenderer.invoke('assistant:jump', path, target),
  onAssistantJumpRequest: (cb: (path: string, target: AiCitationTarget) => boolean) => {
    // Main already routed this to a window holding the document; the handled
    // flag only matters for the BroadcastChannel fallback outside Electron.
    const listener = (_e: unknown, path: string, target: AiCitationTarget): void => {
      cb(path, target)
    }
    ipcRenderer.on('assistant:jump-to', listener)
    return () => {
      ipcRenderer.removeListener('assistant:jump-to', listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
