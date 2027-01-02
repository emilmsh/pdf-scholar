// AI assistant: the right-hand chat panel. What lives here is the conversation
// itself — messages, streaming, per-document history, the composer and its
// staged attachments. Everything else the AI surface needs sits in siblings:
//   ai-markdown.tsx    — markdown/LaTeX rendering of answers
//   ai-models.ts       — the provider/model catalogue
//   AiSettings.tsx     — the API-key manager (also used by the start screen)
//   AiModelMenu.tsx    — the header chip's model/effort popover
//   AiQuickPopover.tsx — the explain-selection bubble
// Those five are re-exported below, so PdfViewer and Welcome keep reaching the
// whole AI surface through this one module — don't remove the re-exports
// without updating them.
//
// Keys and API calls live in the main process; this component only sees the
// PdfxApi surface.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  AiCitation,
  AiConfigView,
  AiContentPart,
  AiImage,
  AiWebSearchMode
} from '../../../shared/types'
import { PROVIDER_PROFILES } from '../../../shared/ai-provider-profile'
import { appendDelta } from '../../../shared/ai-stream'
import { AI_ERRORS } from '../../../shared/engine-errors'
import { bridge } from '../bridge'
import { sendAiChat } from '../ai-under-the-hood'
import { isSharedWith, markSharedWith } from '../ai-sharing'
import {
  annotationsDefaultQuestion,
  annotationsQuestion,
  chatLanguageRule,
  chatSystem,
  scannedPagesNote,
  citationPage,
  excerptSystemNote,
  formatTokens,
  nextAiRequestId,
  prepareDocumentForRequest,
  resolveCitation,
  streamedAnswer,
  summaryPrompt,
  WAIT_HINT_S
} from '../ai'
import { charCitationsToQuotes } from '../ai-retrieval'
import type { OcrProgress } from '../ocr'
import { rememberRequestTokenLimit } from '../ai-token-limits'
import { errorDetail, errorText, t, useLang, locale } from '../i18n'
import type { ToolReference } from '../../../shared/tool-bridge'
import { passageTarget, pathKey, requestPassageOpen } from '../tool-bridge'
import { ToolReferencesView, useToolReferences } from './ToolReferences'
import { loadAiTextScale, saveAiTextScale, stepAiTextScale } from '../ai-text-scale'
import { bubblesWhileTyping } from '../keymap'
import type { AiDocument, ResolvedCitation, StreamCiting } from '../ai'
import type { PageText } from '../search'
import type { ChatMessage, ConversationHit, ConversationMeta, StoredConversation } from '../chat-store'
import {
  deleteConversation,
  listAllConversations,
  searchAllConversations,
  loadConversations,
  newConversationId,
  onConversationsChanged,
  requestConversationOpen,
  loadAsksOpen,
  saveAsksOpen,
  takeConversationFor,
  upsertConversation
} from '../chat-store'
import { searchConversations, splitSelectionAsks, summarizeConversations } from '../../../shared/chat-history'
import type { AttachedConversation } from '../../../shared/conversation-context'
import { MAX_CHARS_EACH, attachedBlock, capTranscript, splitConversationTags, transcript } from '../../../shared/conversation-context'
import { MAX_FILES, attachedFilesBlock, fileTokens } from '../../../shared/file-context'
import type { AttachedFile } from '../../../shared/file-context'
import { ATTACHABLE_ACCEPT, readAttachableFile } from '../attach-file'
import { estimateTokens } from '../ai-retrieval'
import ConversationPicker from './ConversationPicker'
import { conversationMarkdown } from '../chat-export'
import { useResizable } from '../useResizable'
import type { BoxSize } from '../useResizable'
import { AssistantBody } from './ai-markdown'
import { AiWaitNote, RetryAction, errorClass, keepsPartial } from './AiWaitNote'
import { useAiWait } from '../hooks/useAiWait'
import { modelSupportsImages, prettyModelName, providerLabels } from './ai-models'
import { UsageLimitAction } from './ChatgptUsage'
import { FallbackChip } from './FallbackChip'
import { AiSettings } from './AiSettings'
import { ModelQuickMenu } from './AiModelMenu'
import {
  IconChevronDown,
  IconComment,
  IconPaperclip,
  IconCopy,
  IconDetach,
  IconGlobe,
  IconGlobeOff,
  IconHistory,
  IconImage,
  IconPlus,
  IconSend,
  IconSnip,
  IconSparkle,
  IconStop,
  IconSummary
} from './icons'

// The AI surface's public face: importers get the panel, the key manager and the
// popover from here, whichever file they now live in.
export { AiSettings } from './AiSettings'
export { AiQuickPopover } from './AiQuickPopover'
export type { AiQuickState } from './AiQuickPopover'

const nextRequestId = nextAiRequestId

/** A passage as the origin chip names it: short, cut at a word */
const shortQuote = (q: string): string => {
  const one = q.replace(/\s+/g, ' ').trim()
  if (one.length <= 60) return one
  const cut = one.slice(0, 60)
  const space = cut.lastIndexOf(' ')
  return `${(space > 30 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** Max images per message and max long side before downscale — keeps request
 *  sizes and the localStorage chat store sane. */
const MAX_IMAGES = 4
const MAX_IMAGE_SIDE = 1400

/** Decode + downscale a pasted/picked image into an AiImage. JPEG stays JPEG
 *  (photos would balloon as PNG); everything else becomes PNG. */
async function fileToAiImage(file: Blob): Promise<AiImage | null> {
  try {
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, MAX_IMAGE_SIDE / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bmp.width * k))
    canvas.height = Math.max(1, Math.round(bmp.height * k))
    canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close()
    const jpeg = file.type === 'image/jpeg'
    const dataUrl = canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.85)
    return {
      mediaType: jpeg ? 'image/jpeg' : 'image/png',
      dataBase64: dataUrl.slice(dataUrl.indexOf(',') + 1)
    }
  } catch {
    return null
  }
}

const clampPage = (n: number, pageCount: number): number =>
  Number.isFinite(n) ? Math.min(Math.max(1, Math.round(n)), Math.max(1, pageCount)) : 1

/** "7" for one page, "7–10" for a run, "7, 9, 12" when they are not contiguous */
function pageListLabel(pages: number[]): string {
  if (pages.length === 0) return ''
  if (pages.length === 1) return String(pages[0])
  const contiguous = pages.every((p, i) => i === 0 || p === pages[i - 1] + 1)
  return contiguous ? `${pages[0]}–${pages[pages.length - 1]}` : pages.join(', ')
}

export interface EnsuredDocument {
  pages: PageText[]
  doc: AiDocument
  /** False for a scanned PDF: pdf.js extracts nothing, so `doc` is page markers
   *  and no more. The panel says so instead of asking a model about it. */
  hasText: boolean
}

type PanelMessage = ChatMessage

// ---------- Chat panel ----------

interface PanelProps {
  open: boolean
  docTitle: string
  docPath: string
  ensureDocument(): Promise<EnsuredDocument | null>
  /** Scanned pages being read by OCR. ensureDocument waits for them — the
   *  landing says why, and how far it has come. */
  ocrProgress?: OcrProgress | null
  /** OCR is on request and the scanned pages are not read yet: the no-text
   *  notice offers to read them */
  ocrOffer?: boolean
  onEnableOcr?(): void
  /** Bumped by the host when the document's text changed under the panel
   *  (OCR became allowed): the ensured document is read again */
  docEpoch?: number
  /** Whether the document currently has any annotations (gates the suggestion) */
  hasAnnotations: boolean
  /** Bumped by the viewer (sidebar ✦) to fire the annotations question */
  annotsAskId: number
  getAnnotationsText(): Promise<string | null>
  /** Bumped from outside (gear menu, search) to open the key settings view */
  openSettingsAskId: number
  /** `stays`: the passage is one an outside tool pointed at, and is marked
   *  until the reader clicks it away instead of flashing (PdfViewer) */
  onCitationClick(resolved: ResolvedCitation, stays?: boolean): void
  onClose(): void
  /** A page region snipped for the chat — staged as a composer attachment */
  chatSnip: { id: number; image: AiImage } | null
  onChatSnipConsumed(): void
  /** Arm the viewer's snip overlay with the chat as destination. Optional:
   *  only a host with a mounted viewer can offer it — the detached window
   *  omits it and the button simply is not rendered. */
  onRequestSnip?(): void
  /** Detach the chat into its own window/tab. Only the DOCKED host passes it
   *  (a detached window has nowhere further to go). */
  onDetach?(): void
  /** Whole pages rendered as images, for a document with no text layer. Staged
   *  like a snip: they land in the composer with an editable question, and the
   *  chip says exactly which pages will go along — nothing is sent by itself. */
  chatPages: { id: number; pages: number[]; images: AiImage[] } | null
  onChatPagesConsumed(): void
  onRequestPageImages(from: number, count: number): void
  /** True while those pages are rendering */
  pagesBusy: boolean
  /** The page the reader is on — the default for "read these pages" */
  currentPage: number
  /** Total pages, so the range field cannot ask for page 900 of 12 */
  pageCount: number
  /** Open ANOTHER document, for a conversation picked from the cross-document
   *  history (issue #46): the panel has recorded which conversation first
   *  (requestConversationOpen), and the panel that ends up showing the
   *  document picks it up. A tab here, a window or tab elsewhere. */
  onOpenElsewhere?(docPath: string): void
  /** Bumped by the host when a conversation handoff names this document and
   *  the panel is already mounted — the panel then takes it */
  conversationAskId?: number
  /** Whether the document was opened with a password. Its conversations are
   *  then stored WITHOUT images (shared/chat-history.ts withoutImages). A
   *  function, not a flag: the host learns it from a ref set mid-load. */
  isLocked?(): boolean
  /** Bumped by the host when an AI tool outside the app just showed a passage
   *  in this document (shared/tool-bridge.ts), or the reader pressed one of
   *  its references in another document's list: the panel shows the list of
   *  references */
  toolRefsAskId?: number
  /** Whether this panel may carry the «Henvisninger» tab: the docked panel
   *  does, the detached assistant window does not (the references point into
   *  the document, which that window does not show) */
  toolTab?: boolean
}

const suggestions = (): string[] => [t('ai.suggestion1'), t('ai.suggestion2'), t('ai.suggestion3')]

const chatTitle = (msgs: PanelMessage[]): string => {
  const first = msgs.find((m) => m.role === 'user') as Extract<PanelMessage, { role: 'user' }> | undefined
  const s = (first?.display ?? first?.text ?? '').replace(/\s+/g, ' ').trim()
  return s ? (s.length > 60 ? `${s.slice(0, 57)}…` : s) : t('ai.untitledChat')
}

export default function AiPanel({
  open,
  docTitle,
  docPath,
  ensureDocument,
  ocrProgress = null,
  ocrOffer = false,
  onEnableOcr,
  docEpoch = 0,
  hasAnnotations,
  annotsAskId,
  getAnnotationsText,
  openSettingsAskId,
  onCitationClick,
  onClose,
  chatSnip,
  onChatSnipConsumed,
  onRequestSnip,
  onDetach,
  chatPages,
  onChatPagesConsumed,
  onRequestPageImages,
  pagesBusy,
  currentPage,
  pageCount,
  onOpenElsewhere,
  conversationAskId = 0,
  isLocked,
  toolRefsAskId = 0,
  toolTab = false
}: PanelProps): React.JSX.Element | null {
  useLang()
  const [config, setConfig] = useState<AiConfigView | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showModelMenu, setShowModelMenu] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  /** True on the «Henvisninger» tab: what AI tools OUTSIDE the app pointed
   *  at (ToolReferences.tsx), a page of the panel beside the assistant and not
   *  inside its history (Emil, 2026-11-26) */
  const [showToolRefs, setShowToolRefs] = useState(false)
  const toolRefs = useToolReferences()
  const hasToolTab = toolTab && (toolRefs.references > 0 || toolRefs.live || showToolRefs)
  useEffect(() => {
    if (!toolRefsAskId || !toolTab) return
    setShowToolRefs(true)
    setShowModelMenu(false)
  }, [toolRefsAskId, toolTab])
  // The list open = everything in it seen, also what lands while it is open
  const { markSeen } = toolRefs
  useEffect(() => {
    if (showToolRefs && open) markSeen()
  }, [showToolRefs, open, toolRefs.references, markSeen])
  // The store is async (issue #46): the list arrives in the load effect below,
  // which also picks the newest conversation up as the panel's first view
  const [conversations, setConversations] = useState<StoredConversation[]>([])
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  /** Where the open conversation was asked, when the selection bubble began it */
  const activeOrigin = activeChatId ? conversations.find((c) => c.id === activeChatId)?.origin : undefined
  const docPathRef = useRef(docPath)
  docPathRef.current = docPath
  const [messages, setMessages] = useState<PanelMessage[]>([])
  /** The history view's search, and whether it spans every document */
  const [historyQuery, setHistoryQuery] = useState('')
  const [historyAll, setHistoryAll] = useState(false)
  /** «Fra markert tekst» unfolded in the history (issue #184) */
  const [asksOpen, setAsksOpen] = useState(loadAsksOpen)
  /** Every document's conversations, loaded when the view spans them (null =
   *  not loaded yet) */
  const [allConversations, setAllConversations] = useState<ConversationMeta[] | null>(null)
  /** The cross-document search's hits (searched where the store is), and
   *  the documents whose file is gone — both only while the view spans them */
  const [allHits, setAllHits] = useState<ConversationHit[] | null>(null)
  const [goneDocs, setGoneDocs] = useState<ReadonlySet<string>>(new Set())
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  /** The answer being streamed, as parts so its citation chips show while it
   *  is written (src/shared/ai-stream.ts) */
  const [streamParts, setStreamParts] = useState<AiContentPart[]>([])
  const streamText = streamParts.some((p) => p.text !== '')
  /** How the request in flight cites: through [KILDE …] markers in the text,
   *  and into which excerpt its char offsets point (null = the whole document) */
  const streamCiteRef = useRef<StreamCiting>({ contract: false, excerptDoc: null })
  // The model is reasoning (thinking deltas seen, no answer text yet)
  const [thinking, setThinking] = useState(false)
  // A slow provider and a hung one look identical for the first few seconds —
  // and the panel looked identical for the first few MINUTES: Gemini Flash-Lite
  // took 37s to say anything at all under load (live run, 2026-08-18). After
  // WAIT_HINT_S the wait becomes visible: a counter that ticks is the strongest
  // evidence that the app is still alive, and the note underneath says what is
  // known of the connection (useAiWait.ts, AiWaitNote.tsx).
  const wait = useAiWait(busy, streamText)
  const { waited, onAsked, onSent, onSign } = wait
  const [pinned, setPinned] = useState(true)
  // "Copied" flash on the header's copy-as-markdown button
  const [copied, setCopied] = useState(false)
  const copyResetRef = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(copyResetRef.current), [])
  const [, setDocReady] = useState(false) // bump-only: re-renders chips once docRef resolves
  const docRef = useRef<EnsuredDocument | null>(null)
  const currentIdRef = useRef<number | null>(null)
  /** Counts up when a question is sent and when one is stopped: a send whose
   *  number has passed is over, wherever it was waiting, and touches nothing */
  const sendRef = useRef(0)
  const streamPartsRef = useRef(streamParts)
  /** The last question sent and the pages it was asked about, for asking it
   *  again. With its text, since another conversation may have been opened. */
  const sentPagesRef = useRef<{ text: string; pages: number[] }>({ text: '', pages: [] })
  const messagesRef = useRef(messages)
  messagesRef.current = messages
  const busyRef = useRef(busy)
  busyRef.current = busy
  /** Earlier conversations attached as context (issue #46) — the chips above
   *  the composer, sent with every question in this conversation until taken
   *  off, and stored with it (shared/conversation-context.ts) */
  const [attached, setAttached] = useState<AttachedConversation[]>([])
  const attachedRef = useRef(attached)
  attachedRef.current = attached
  const [pickerOpen, setPickerOpen] = useState(false)
  /** Local files attached as context (shared/file-context.ts): read once
   *  when picked, sent with every question until taken off, and — unlike the
   *  conversations — not stored with the conversation: the text can be large
   *  and the file is on disk already */
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([])
  const attachedFilesRef = useRef(attachedFiles)
  attachedFilesRef.current = attachedFiles
  /** The paperclip's list (Emil, 2026-10-24): everything attached, and the
   *  three ways to add. The chips used to sit in the text field. */
  const [attachMenuOpen, setAttachMenuOpen] = useState(false)
  const [attachError, setAttachError] = useState<string | null>(null)
  const docFileInputRef = useRef<HTMLInputElement>(null)
  const attachMenuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!attachMenuOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setAttachMenuOpen(false)
      }
    }
    const onDown = (e: PointerEvent): void => {
      const root = attachMenuRef.current
      const target = e.target as Node
      // The paperclip itself toggles; the file dialogs open from inside
      if (root && !root.contains(target) && !(target instanceof Element && target.closest('.ai-attach-clip'))) {
        setAttachMenuOpen(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }, [attachMenuOpen])
  const addAttachableFiles = useCallback(async (files: Iterable<File>) => {
    setAttachError(null)
    for (const file of files) {
      if (attachedFilesRef.current.length >= MAX_FILES) {
        setAttachError(t('ai.filesLimit', { max: String(MAX_FILES) }))
        return
      }
      const result = await readAttachableFile(file)
      if (!result.ok) {
        setAttachError(
          t(
            result.error === 'ai-file-type' ? 'ai.fileType' : result.error === 'ai-file-no-text' ? 'ai.fileNoText' : 'ai.fileUnreadable',
            { name: result.name }
          )
        )
        continue
      }
      // The same name again replaces the earlier read (the file may have changed)
      setAttachedFiles((l) => [...l.filter((f) => f.name !== result.name), { name: result.name, text: result.text }])
    }
  }, [])
  /** Per chip: roughly what it costs, or that it is gone (deleted since) */
  const [attachedInfo, setAttachedInfo] = useState<Record<string, { tokens: number; missing: boolean }>>({})
  useEffect(() => {
    let stale = false
    void Promise.all(
      attached.map(async (a) => {
        const conv = (await loadConversations(a.docPath)).find((c) => c.id === a.id)
        const chars = conv ? capTranscript(transcript(conv), MAX_CHARS_EACH).text.length : 0
        return [`${a.docPath}\u0000${a.id}`, { tokens: Math.round(estimateTokens(chars)), missing: !conv }] as const
      })
    ).then((entries) => {
      if (!stale) setAttachedInfo(Object.fromEntries(entries))
    })
    return () => {
      stale = true
    }
  }, [attached])
  /** The tags the request in flight numbered — what [SAMTALE n] refers to */
  const taggedRef = useRef<AttachedConversation[]>([])
  /** A citation handed over with a conversation, until it can be followed */
  const pendingCiteRef = useRef<AiCitation | null>(null)
  const [pendingCiteTick, setPendingCiteTick] = useState(0)
  const isLockedRef = useRef(isLocked)
  isLockedRef.current = isLocked
  const pinnedRef = useRef(true)
  const jumpingRef = useRef(false)
  const conversationsRef = useRef(conversations)
  conversationsRef.current = conversations
  const activeChatIdRef = useRef(activeChatId)
  activeChatIdRef.current = activeChatId
  // One random id per conversation SHOWN, for a service that routes and
  // caches by it (AiChatRequest.sessionId, issue #154). Renewed wherever the
  // panel changes conversation; never the stored conversation's own id.
  const sessionIdRef = useRef(crypto.randomUUID())
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLElement>(null)

  /** Conversation text size, applied as --ai-scale on the panel root. Owned
   *  here; the quick popover reads the same stored value on its own. */
  const [textScale, setTextScale] = useState(loadAiTextScale)
  const applyTextScale = useCallback((next: number): void => {
    setTextScale(next)
    saveAiTextScale(next)
  }, [])
  // Reopening re-reads the stored value: an app-wide reset (or another
  // window) may have changed it while the panel was closed.
  useEffect(() => {
    if (open) setTextScale(loadAiTextScale())
  }, [open])
  // Ctrl+scroll over the panel steps the size. The document's wheel-zoom
  // listener sits on the .pages container, so the gesture is unclaimed here —
  // and non-passive, because preventDefault must also stop the browser's own
  // page zoom on the web/extension targets. Literal ctrlKey on macOS too: this
  // is the documented ctrl+wheel exception (docs/PLATFORMS.md §3) — a mac
  // trackpad pinch reports ctrlKey, and Cmd+wheel is not a zoom idiom there.
  const wheelAccRef = useRef(0)
  useEffect(() => {
    const el = panelRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      // Mouse notches (|deltaY| >= 90) step immediately; a trackpad pinch is a
      // stream of small deltas that accumulate into steps — the same split the
      // viewer's zoom wheel makes.
      const notch = Math.abs(e.deltaY) >= 90
      wheelAccRef.current = notch ? e.deltaY : wheelAccRef.current + e.deltaY
      if (!notch && Math.abs(wheelAccRef.current) < 30) return
      const direction = wheelAccRef.current < 0 ? 1 : -1
      wheelAccRef.current = 0
      setTextScale((s) => {
        const next = stepAiTextScale(s, direction)
        saveAiTextScale(next)
        return next
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  /** Images staged for the next composer send (pasted or attached) */
  const [pendingImages, setPendingImages] = useState<AiImage[]>([])
  /** When those images ARE pages of this document, which ones — so the chip can
   *  name them and the model can be told what it is (and is not) looking at. */
  const [stagedPages, setStagedPages] = useState<number[]>([])
  /** The range the "read these pages" button will render. Starts at the page the
   *  reader is on; editable, because they know which pages they mean. */
  const [readFrom, setReadFrom] = useState(currentPage)
  const [readTo, setReadTo] = useState(currentPage)
  const readTouchedRef = useRef(false)
  const stagedPagesRef = useRef(stagedPages)
  stagedPagesRef.current = stagedPages
  // Follow the reader until they type their own range — then leave it alone.
  useEffect(() => {
    if (readTouchedRef.current) return
    setReadFrom(currentPage)
    setReadTo(currentPage)
  }, [currentPage])
  /** Annotations staged for the next composer send (sidebar ✦): the block is
   *  fetched and appended at send time, shown as a removable chip until then */
  const [annotsStaged, setAnnotsStaged] = useState(false)
  /** What the paperclip's badge counts: every chip the list shows */
  const attachCount =
    attached.length + attachedFiles.length + pendingImages.length + (stagedPages.length ? 1 : 0) + (annotsStaged ? 1 : 0)
  // Something new landed (a snip, staged pages, a file, a conversation): show
  // the list, so the attachment is SEEN to be there — the badge alone is a
  // number, and a snip drawn on the page would otherwise vanish into it
  const prevAttachCountRef = useRef(attachCount)
  useEffect(() => {
    if (attachCount > prevAttachCountRef.current) setAttachMenuOpen(true)
    prevAttachCountRef.current = attachCount
  }, [attachCount])
  /** Composer globe: web search off or on (Emil, 2026-10-24 — the three-way
   *  cycle «closed / on request / always» read as confusing). Off is the
   *  default and sends no tool. On attaches the tool and lets the model
   *  decide, the way ChatGPT does: it searches when the question asks for
   *  it, outright or by implication, and not otherwise — and never because
   *  the document says so (the hint in ai-chat.ts carries that guard). The
   *  strict «only when the message asks» mode ('ask') lives on for the
   *  one-click bubble, whose question the reader did not write. */
  const [webSearch, setWebSearch] = useState<AiWebSearchMode>('off')
  const webSearchRef = useRef(webSearch)
  webSearchRef.current = webSearch

  const addImageFiles = useCallback(async (files: Iterable<Blob>) => {
    for (const file of files) {
      const img = await fileToAiImage(file)
      if (img) setPendingImages((l) => (l.length >= MAX_IMAGES ? l : [...l, img]))
    }
  }, [])

  /** Composer height the user dragged to (null = the auto-growing default).
   *  Height only — the panel's own width is already drag-resizable from its
   *  inner edge, so a width grip here would fight it. */
  const [composerSize, setComposerSize] = useState<BoxSize | null>(null)
  const { gripProps: composerGrip } = useResizable(inputRef, composerSize, setComposerSize, {
    axis: 'height',
    // The grip sits on the composer's TOP edge: dragging UP must grow it.
    invert: true,
    minH: 38
  })

  // ChatGPT-style composer: one line at rest, grows with the text (the CSS
  // max-height caps it and hands over to scrolling). Written imperatively
  // rather than via a style prop because the height is measured from
  // scrollHeight — so an explicitly dragged height has to be applied the same
  // way, here, instead of through useResizable's style.
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    if (composerSize?.h != null) {
      el.style.maxHeight = 'none'
      el.style.height = `${composerSize.h}px`
      return
    }
    el.style.maxHeight = ''
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [input, composerSize])

  useEffect(() => {
    if (!open) return
    let stale = false
    void bridge.aiGetConfig().then((view) => {
      if (stale) return
      setConfig(view)
      if (!view.hasKey[view.provider]) setShowSettings(true)
    })
    return () => {
      stale = true
    }
  }, [open])

  useEffect(
    () =>
      bridge.onAiDelta((id, text, kind, citation) => {
        if (id !== currentIdRef.current) return
        onSign()
        // Reasoning deltas are liveness, not answer: a reasoning model (Kimi,
        // Claude with utvidet tenking) can spend minutes here before its first
        // content delta, and without this signal the panel sits on «Leser
        // dokumentet …» and reads as hung. The text itself is not rendered.
        if (kind === 'thinking') setThinking(true)
        else if (kind !== 'alive') {
          streamPartsRef.current = appendDelta(streamPartsRef.current, text, kind, citation)
          setStreamParts(streamPartsRef.current)
        }
      }),
    [onSign]
  )

  /** The question in flight is over: the composer is free again. Gives what
   *  had been written of the answer, as it was shown. */
  const settle = useCallback((): AiContentPart[] => {
    sendRef.current++
    currentIdRef.current = null
    busyRef.current = false
    const shown = streamPartsRef.current.some((p) => p.text.trim())
      ? splitConversationTags(streamedAnswer(streamPartsRef.current, streamCiteRef.current), taggedRef.current)
      : []
    streamPartsRef.current = []
    setStreamParts([])
    setThinking(false)
    setBusy(false)
    return shown
  }, [])

  // Find out whether the document has a text layer BEFORE the first question,
  // not on the way into it: a scanned PDF cannot be read by any model here, and
  // that belongs in the landing state rather than in an answer that reports the
  // document says nothing. Extraction is cached in the viewer, so this is the
  // same work the first question would have done anyway.
  const docEpochRef = useRef(docEpoch)
  useEffect(() => {
    // The document's text changed under us (OCR became allowed): what was
    // ensured said «no text», so read it again
    if (docEpochRef.current !== docEpoch) {
      docEpochRef.current = docEpoch
      docRef.current = null
      setDocReady(false)
    }
    if (!open || docRef.current) return
    let cancelled = false
    void ensureDocument().then((ensured) => {
      if (cancelled || !ensured) return
      docRef.current = ensured
      setDocReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [open, ensureDocument, docEpoch])

  // A region snipped for the chat lands as a staged composer attachment
  useEffect(() => {
    if (!open || !chatSnip) return
    setPendingImages((l) => (l.length >= MAX_IMAGES ? l : [...l, chatSnip.image]))
    setShowToolRefs(false)
    onChatSnipConsumed()
    inputRef.current?.focus()
  }, [open, chatSnip, onChatSnipConsumed])

  // Pages rendered for reading replace the staged images outright (they are the
  // subject of the question, not one more attachment) and prefill an editable
  // question. The reader still presses send — that rule has no exceptions.
  useEffect(() => {
    if (!open || !chatPages) return
    setPendingImages(chatPages.images.slice(0, MAX_IMAGES))
    setStagedPages(chatPages.pages.slice(0, MAX_IMAGES))
    setInput((i) => (i.trim() === '' ? t('ai.readPagesQuestion') : i))
    setShowToolRefs(false)
    onChatPagesConsumed()
    inputRef.current?.focus()
  }, [open, chatPages, onChatPagesConsumed])

  const handleScroll = useCallback((): void => {
    const el = scrollRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48
    if (jumpingRef.current) {
      if (atBottom) jumpingRef.current = false // smooth jump finished
      return // ignore intermediate positions during the animation
    }
    pinnedRef.current = atBottom
    setPinned(atBottom)
  }, [])

  // Instant autoscroll while pinned (streaming); useLayoutEffect so the user
  // never sees the pre-scroll frame.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && pinnedRef.current) el.scrollTop = el.scrollHeight
  }, [messages, streamParts, busy])

  const jumpToBottom = useCallback((): void => {
    const el = scrollRef.current
    if (!el) return
    jumpingRef.current = true
    pinnedRef.current = true
    setPinned(true)
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [])

  // Deliberately NO autofocus when the panel opens: stealing focus into the
  // composer kills every single-key shortcut (A to toggle this very panel, V,
  // W, F …) until the user clicks back out — rapid hotkey toggling must stay
  // fluid. Explicit in-panel actions (new chat) still focus the composer.

  const send = useCallback(
    async (question: string, display?: string, images?: AiImage[], pages = stagedPagesRef.current) => {
      const trimmed = question.trim()
      if (!trimmed || busyRef.current) return
      busyRef.current = true
      const sending = ++sendRef.current
      onAsked()
      sentPagesRef.current = { text: trimmed, pages }
      pinnedRef.current = true
      setPinned(true)
      setInput('')
      setBusy(true)
      streamPartsRef.current = []
      setStreamParts([])
      setThinking(false)
      setMessages((m) => [...m, { role: 'user', text: trimmed, display, images }])
      // Earlier turns' images ride along in the history — the model needs
      // them to answer follow-ups about the picture.
      const history = [
        ...messagesRef.current.map((m) =>
          m.role === 'user'
            ? { role: 'user' as const, text: m.text, images: m.images }
            : {
                // Never an empty turn: Anthropic refuses the whole request over
                // one, so a question stopped before its answer would block the
                // conversation
                role: 'assistant' as const,
                text: m.parts.some((p) => p.text.trim()) ? m.parts.map((p) => p.text).join('') : '[No answer was given.]'
              }
        ),
        { role: 'user' as const, text: trimmed, images }
      ]
      const ensured = docRef.current ?? (await ensureDocument())
      docRef.current = ensured
      if (ensured) setDocReady(true)
      // Stopped while the document was being read: nothing is sent
      if (sendRef.current !== sending) return
      // The attached earlier conversations, read now (one file each) and built
      // into a block of their own for the system prompt — never the document,
      // never a user message, so taking a chip off really takes it out
      const att = attachedRef.current
      const block = att.length
        ? attachedBlock(
            await Promise.all(
              att.map(async (meta) => ({
                meta,
                conversation: (await loadConversations(meta.docPath)).find((c) => c.id === meta.id) ?? null
              }))
            )
          )
        : null
      if (sendRef.current !== sending) return
      taggedRef.current = block?.tagged ?? []
      // The attached files the same way: their own block, rebuilt from what
      // is attached now, and its size taken off the document's budget too
      const files = attachedFilesRef.current
      const filesBlock = files.length ? attachedFilesBlock(files) : null
      // Above the model's context window the full text cannot ride along:
      // attach a BM25 excerpt picked for this conversation's questions instead
      // (ai-retrieval.ts). On the everyday path prep.excerpt is null and the
      // attached document is byte-identical to before (prompt cache intact).
      const prep = ensured
        ? config
          ? prepareDocumentForRequest(
              ensured,
              config.provider,
              config.models[config.provider],
              history
                .filter((m) => m.role === 'user')
                .map((m) => m.text)
                .join('\n'),
              config.catalog,
              (block?.text.length ?? 0) + (filesBlock?.text.length ?? 0)
            )
          : { doc: ensured.doc, excerpt: null }
        : null
      const requestId = nextRequestId()
      currentIdRef.current = requestId
      // A scanned document with pages attached: the images ARE the document, so
      // say so and leave the "document" out entirely — without a text layer it
      // would be page markers and nothing else, which is tokens spent on saying
      // nothing and an invitation to answer about pages nobody attached.
      const shownPages = pages
      const imagesOnly = shownPages.length > 0 && ensured?.hasText === false
      streamCiteRef.current = {
        contract: config ? PROVIDER_PROFILES[config.provider].citations === 'contract' : false,
        excerptDoc: prep?.excerpt ? prep.doc : null
      }
      onSent()
      const result = await sendAiChat({
        requestId,
        system:
          chatSystem() +
          (imagesOnly ? scannedPagesNote(shownPages) : '') +
          (prep?.excerpt && !imagesOnly ? excerptSystemNote() : '') +
          (block?.text ?? '') +
          (filesBlock?.text ?? ''),
        messages: history,
        document: imagesOnly || !prep ? null : { title: docTitle, text: prep.doc.text },
        webSearch: webSearchRef.current,
        languageRule: chatLanguageRule(),
        sessionId: sessionIdRef.current
      })
      // Stopped, or asked again: that has already been shown
      if (sendRef.current !== sending) return
      const partial = settle()
      // What the provider published about the account's token ceiling for this
      // model, from the answer OR the rejection — the next request's excerpt
      // budget is cut to fit it (ai-token-limits.ts)
      if (config)
        rememberRequestTokenLimit(
          config.provider,
          config.models[config.provider] ?? '',
          result.tokenLimit
        )
      if ('error' in result) {
        setMessages((m) => [
          ...m,
          {
            role: 'assistant',
            parts: keepsPartial(result.code) ? partial : [],
            error: result.error,
            errorCode: result.code,
            tokenLimit: result.tokenLimit
          }
        ])
      } else {
        // Char citations point into the excerpt this request attached —
        // resolve them to real pages now, while that exact text is known
        const cited = prep?.excerpt
          ? charCitationsToQuotes(result.parts, prep.doc)
          : result.parts
        // [SAMTALE n] tags become chips that open the conversation they name
        const parts = taggedRef.current.length ? splitConversationTags(cited, taggedRef.current) : cited
        setMessages((m) => [
          ...m,
          {
            role: 'assistant',
            parts,
            usage: result.usage,
            model: result.model,
            fallbackModel: result.fallbackModel,
            excerpt: prep?.excerpt ?? undefined
          }
        ])
      }
    },
    [config, docTitle, ensureDocument, onAsked, onSent, settle]
  )

  // At once, whatever the question is waiting for: the document being read, a
  // provider that has gone quiet, an answer half written (which stays)
  const stop = useCallback(() => {
    if (!busyRef.current) return
    if (currentIdRef.current !== null) bridge.aiAbort(currentIdRef.current)
    const parts = settle()
    setMessages((m) => [
      ...m,
      { role: 'assistant', parts, error: AI_ERRORS.aborted.error, errorCode: AI_ERRORS.aborted.code }
    ])
  }, [settle])

  /** The last question once more, in place of the try that came to nothing */
  const retry = useCallback(() => {
    const list = messagesRef.current
    const at = list.map((m) => m.role).lastIndexOf('user')
    const asked = list[at]
    if (asked?.role !== 'user') return
    if (currentIdRef.current !== null) bridge.aiAbort(currentIdRef.current)
    if (busyRef.current) settle()
    messagesRef.current = list.slice(0, at)
    setMessages(messagesRef.current)
    const last = sentPagesRef.current
    void send(asked.text, asked.display, asked.images, last.text === asked.text ? last.pages : [])
  }, [send, settle])

  const sendAnnots = useCallback(async () => {
    const block = await getAnnotationsText()
    if (block) void send(annotationsQuestion(annotationsDefaultQuestion(), block), t('ai.annotsBtn'))
  }, [getAnnotationsText, send])

  // Sidebar ✦ bumps annotsAskId to STAGE the annotations question: the default
  // question lands editable in the composer with the annotations as a chip —
  // nothing is sent until the user presses send themselves.
  const lastAnnotsAskRef = useRef(annotsAskId)
  useEffect(() => {
    if (!open || annotsAskId === lastAnnotsAskRef.current) return
    lastAnnotsAskRef.current = annotsAskId
    setAnnotsStaged(true)
    setShowToolRefs(false)
    setInput((current) => current.trim() ? current : annotationsDefaultQuestion())
    // The panel may be opening in this same commit — focus after layout
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [open, annotsAskId])

  // Gear menu / search bump openSettingsAskId to land in the key settings
  const lastSettingsAskRef = useRef(openSettingsAskId)
  useEffect(() => {
    if (!open || openSettingsAskId === lastSettingsAskRef.current) return
    lastSettingsAskRef.current = openSettingsAskId
    setShowToolRefs(false)
    setShowSettings(true)
    setShowHistory(false)
    setShowModelMenu(false)
  }, [open, openSettingsAskId])

  /** The document whose list has been loaded once — only that first load
   *  opens the newest conversation; a refresh never changes what is shown */
  const loadedForRef = useRef<string | null>(null)
  const historyAllRef = useRef(historyAll)
  historyAllRef.current = historyAll

  const refreshAll = useCallback((): void => {
    void listAllConversations().then(setAllConversations)
    void bridge.goneDocuments().then((list) => setGoneDocs(new Set(list.map((d) => d.path))))
  }, [])

  // The document's conversations, from the store (async: desktop's files, the
  // extension's IndexedDB). The first load shows the newest conversation, as
  // the panel always has; a HANDOFF (a conversation picked for this document
  // from the cross-document history) shows that one instead — taken only
  // while the panel is open, so the host gets to open it first.
  useEffect(() => {
    // Not a dependency: a reload the moment a stream settles would race the
    // write-through below (its read answered before that write lands)
    if (busyRef.current) return
    let cancelled = false
    const handoff = open ? takeConversationFor(docPath) : null
    const wanted = handoff?.id ?? null
    void loadConversations(docPath).then((list) => {
      if (cancelled) return
      setConversations(list)
      const first = loadedForRef.current !== docPath
      loadedForRef.current = docPath
      const target = (wanted && list.find((c) => c.id === wanted)) ||
        (first && !activeChatIdRef.current && messagesRef.current.length === 0 ? list[0] : undefined)
      if (target) {
        pinnedRef.current = true
        setPinned(true)
        setActiveChatId(target.id)
        sessionIdRef.current = crypto.randomUUID()
        setMessages(target.messages)
        setAttached(target.attached ?? [])
        // A conversation asked for by name is what the reader came to see:
        // it wins over the history list and over the first-run key settings
        if (wanted) {
          setShowToolRefs(false)
          setShowHistory(false)
          setShowSettings(false)
        }
      }
      // A source chip clicked outside this document: on to its passage, the
      // same way a click on the chip here goes — once the document is there
      // to look it up in (the effect below; a fresh tab is still loading it)
      if (handoff?.citation && target?.id === wanted) {
        pendingCiteRef.current = handoff.citation
        setPendingCiteTick((n) => n + 1)
      }
    })
    return () => {
      cancelled = true
    }
  }, [docPath, open, conversationAskId])

  // Another window or tab wrote the store (a detached assistant and a docked
  // panel edit the same per-document history; any window's cross-document
  // view lists every write). Skipped while busy — the write-through below
  // persists the settled state right after anyway.
  useEffect(() => {
    return onConversationsChanged((path) => {
      if (busy) return
      if (path === null || path === docPath) {
        void loadConversations(docPath).then((fresh) => {
          setConversations(fresh)
          const activeId = activeChatIdRef.current
          if (activeId) {
            const chat = fresh.find((c) => c.id === activeId)
            if (chat) {
              setMessages(chat.messages)
              setAttached(chat.attached ?? [])
            }
          }
        })
      }
      if (historyAllRef.current) refreshAll()
    })
  }, [busy, docPath, refreshAll])

  // Write-through: persist only settled states (never mid-stream). An aborted
  // send still settles (error message appended, busy=false) and is persisted.
  useEffect(() => {
    if (busy || messages.length === 0) return
    const id = activeChatIdRef.current ?? newConversationId()
    const existing = conversationsRef.current.find((c) => c.id === id)
    // No origin here: the store keeps the one the selection bubble wrote
    // (upsertConversation), so a pin taken off since this panel loaded stays off
    const chat: StoredConversation = {
      id,
      title: existing?.title ?? chatTitle(messages),
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
      messages,
      ...(attached.length ? { attached } : {})
    }
    // Shown at once from this panel's list; written into the store's CURRENT
    // list, which may hold a conversation the selection bubble added since
    setConversations([
      existing?.origin ? { ...chat, origin: existing.origin } : chat,
      ...conversationsRef.current.filter((c) => c.id !== id)
    ])
    void upsertConversation(docPath, docTitle, chat, isLockedRef.current?.() ?? false).then((fresh) => {
      if (docPathRef.current === docPath) setConversations(fresh)
    })
    if (activeChatIdRef.current !== id) setActiveChatId(id)
  }, [messages, busy, docPath, docTitle, attached])

  const startNewChat = useCallback((): void => {
    if (busy) return
    setActiveChatId(null)
    sessionIdRef.current = crypto.randomUUID()
    setMessages([])
    setAttached([])
    setShowHistory(false)
    setShowToolRefs(false)
    pinnedRef.current = true
    setPinned(true)
    inputRef.current?.focus()
  }, [busy])

  const openConversation = useCallback(
    (id: string): void => {
      if (busy) return
      const chat = conversationsRef.current.find((c) => c.id === id)
      if (!chat) return
      pinnedRef.current = true
      setPinned(true)
      setActiveChatId(id)
      sessionIdRef.current = crypto.randomUUID()
      setMessages(chat.messages)
      setAttached(chat.attached ?? [])
      setShowHistory(false)
    },
    [busy]
  )

  const removeConversation = useCallback(
    (id: string): void => {
      void deleteConversation(docPath, docTitle, id, isLockedRef.current?.() ?? false).then((next) => {
        setConversations(next)
        if (historyAllRef.current) refreshAll()
      })
      if (activeChatIdRef.current === id) {
        setActiveChatId(null)
        sessionIdRef.current = crypto.randomUUID()
        setMessages([]) // stay in the history view
      }
    },
    [docPath, docTitle, refreshAll]
  )

  const toggleHistory = useCallback((): void => {
    if (busy) return
    setShowHistory((s) => {
      const next = !s
      if (next) {
        void loadConversations(docPath).then(setConversations) // fresh across windows
        if (historyAllRef.current) refreshAll()
      }
      return next
    })
    setShowSettings(false)
  }, [busy, docPath, refreshAll])

  /** A reference an outside tool left: its passage here, or its document
   *  opened on it (the viewer that ends up showing it takes the handoff) */
  const showToolReference = useCallback(
    (entry: ToolReference): void => {
      if (pathKey(entry.docPath) !== pathKey(docPath)) {
        if (!onOpenElsewhere) return
        requestPassageOpen(entry.docPath, { page: entry.page, quote: entry.quote })
        onOpenElsewhere(entry.docPath)
        return
      }
      void ensureDocument().then((ensured) => {
        if (ensured) onCitationClick(passageTarget(ensured.pages, entry.page, entry.quote), true)
      })
    },
    [docPath, ensureDocument, onCitationClick, onOpenElsewhere]
  )

  // The history view (issue #46): this document's conversations, or every
  // document's, each filtered by the search — one list, one row shape
  const setHistoryScope = useCallback(
    (all: boolean): void => {
      setHistoryAll(all)
      if (all) refreshAll()
    },
    [refreshAll]
  )

  // Across documents the search runs where the store is (a moment after
  // typing stops, so a fast typist sends one query, not ten); this
  // document's own conversations are searched here, where they already are
  useEffect(() => {
    if (!historyAll || !historyQuery.trim()) {
      setAllHits(null)
      return
    }
    let stale = false
    const id = window.setTimeout(() => {
      void searchAllConversations(historyQuery).then((hits) => {
        if (!stale) setAllHits(hits)
      })
    }, 150)
    return () => {
      stale = true
      window.clearTimeout(id)
    }
  }, [historyAll, historyQuery, allConversations])

  const historyHits = useMemo<ConversationHit[]>(() => {
    if (!historyAll) {
      return searchConversations(summarizeConversations({ path: docPath, name: docTitle, conversations }), historyQuery)
    }
    if (historyQuery.trim()) return allHits ?? []
    return (allConversations ?? []).map((c) => ({ ...c, snippet: null }))
  }, [historyAll, allConversations, allHits, docPath, docTitle, conversations, historyQuery])

  /** A row clicked: this document's conversation opens here; another
   *  document's is handed to the host, which opens that document, and the
   *  panel showing it picks the conversation up */
  const openHit = useCallback(
    (hit: ConversationHit): void => {
      if (hit.docPath === docPath) {
        openConversation(hit.id)
        return
      }
      if (busy || !onOpenElsewhere) return
      requestConversationOpen(hit.docPath, hit.id)
      onOpenElsewhere(hit.docPath)
    },
    [docPath, busy, onOpenElsewhere, openConversation]
  )

  const removeHit = useCallback(
    (hit: ConversationHit): void => {
      if (hit.docPath === docPath) removeConversation(hit.id)
      else void deleteConversation(hit.docPath, hit.docName, hit.id).then(refreshAll)
    },
    [docPath, removeConversation, refreshAll]
  )

  const copyConversation = useCallback((): void => {
    const md = conversationMarkdown(docTitle, messagesRef.current, docRef.current?.doc ?? null)
    navigator.clipboard?.writeText(md).then(
      () => {
        setCopied(true)
        window.clearTimeout(copyResetRef.current)
        copyResetRef.current = window.setTimeout(() => setCopied(false), 1600)
      },
      () => {} // clipboard denied — nothing sensible to do, the button stays
    )
  }, [docTitle])

  const handleCitation = useCallback(
    async (citation: AiCitation): Promise<void> => {
      // Web sources live outside the document — straight to the browser
      if (citation.kind === 'web') {
        bridge.openExternal(citation.url)
        return
      }
      // An attached conversation the answer drew on: that conversation opens —
      // here when it is this document's, else in its own document
      if (citation.kind === 'conversation') {
        if (citation.docPath === docPath) openConversation(citation.id)
        else if (onOpenElsewhere) {
          requestConversationOpen(citation.docPath, citation.id)
          onOpenElsewhere(citation.docPath)
        }
        return
      }
      let ensured = docRef.current
      if (!ensured) {
        ensured = await ensureDocument()
        docRef.current = ensured
        if (ensured) setDocReady(true) // re-render: chip labels resolve to page numbers
      }
      if (!ensured) return
      const resolved = resolveCitation(citation, ensured.pages, ensured.doc)
      if (resolved) {
        onCitationClick(resolved)
        return
      }
      // Never a dead button: an unlocatable quote still jumps to its page
      const page = citationPage(citation, ensured.doc)
      if (page && page >= 1 && page <= ensured.pages.length) {
        onCitationClick({ pageNumber: page, start: 0, end: 0 })
      }
    },
    [onCitationClick, ensureDocument, docPath, onOpenElsewhere, openConversation]
  )
  // A handed-over citation waits here until ensureDocument can answer: it is
  // a new function once the viewer has the document, which re-runs this
  useEffect(() => {
    const cite = pendingCiteRef.current
    if (!cite || !open) return
    let cancelled = false
    void ensureDocument().then((ensured) => {
      if (cancelled || !ensured || pendingCiteRef.current !== cite) return
      pendingCiteRef.current = null
      docRef.current = ensured
      setDocReady(true)
      void handleCitation(cite)
    })
    return () => {
      cancelled = true
    }
  }, [ensureDocument, open, pendingCiteTick, handleCitation])

  /** The conversation's first excerpt answer — the language hint renders once,
   *  under that answer, not under every excerpt answer */
  const firstExcerptIndex = useMemo(
    () => messages.findIndex((m) => m.role === 'assistant' && m.excerpt),
    [messages]
  )

  /** Everything this conversation has sent and received, as the provider counted
   *  it. The app deliberately does not turn that into money — see ai.ts. */
  const totalUsage = useMemo(() => {
    const sum = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }
    let any = false
    for (const m of messages) {
      const usage = m.role === 'assistant' ? m.usage : null
      if (!usage) continue
      any = true
      sum.inputTokens += usage.inputTokens
      sum.outputTokens += usage.outputTokens
      sum.cacheReadTokens += usage.cacheReadTokens
      sum.cacheWriteTokens += usage.cacheWriteTokens
    }
    return any ? sum : null
  }, [messages])

  // Rendered even while closed: the host right-panel collapses to width 0
  // (mirroring the left sidebar) so opening never mounts a fresh tree. All
  // fetch/focus effects above stay gated on `open`.
  const providerLabel = providerLabels().find((p) => p.id === config?.provider)?.label ?? ''
  /** What the confirm strip names as the receiver: the model, or the provider */
  const receiverName = config
    ? (config.provider === 'azure'
        ? config.azure.deployment
        : prettyModelName(config.provider, config.models[config.provider] ?? '')) || providerLabel
    : ''

  // «Bekreft før deling» (AiConfig.access 'confirm'): a send is staged as a
  // thunk and a strip above the composer asks first — the FIRST time this
  // document goes to this provider in the window (ai-sharing.ts); a follow-up
  // sends nothing that has not already left and passes. A thunk rather than
  // message args, so cancelling loses nothing — the composer text and staged
  // attachments are untouched until the user says send. Every send that
  // actually happens is recorded, in every mode.
  const [pendingSend, setPendingSend] = useState<{ run: () => void; others: AttachedConversation[]; files: string[] } | null>(null)
  const provider = config?.provider ?? null
  /** Attached files the strip has already named in this conversation — a
   *  file is new content on its way to the provider, asked about once */
  const confirmedFilesRef = useRef(new Set<string>())
  // Attached conversations are content from OTHER documents: one whose
  // document has not gone to this provider yet is asked about the same way,
  // and the strip names it
  const markShared = useCallback(
    (others: AttachedConversation[]) => {
      if (!provider) return
      markSharedWith(docPath, provider)
      for (const a of others) markSharedWith(a.docPath, provider)
    },
    [provider, docPath]
  )
  const stageOrRun = useCallback(
    (run: () => void) => {
      const others = provider
        ? attachedRef.current.filter((a) => a.docPath !== docPath && !isSharedWith(a.docPath, provider))
        : []
      const files = attachedFilesRef.current.map((f) => f.name).filter((n) => !confirmedFilesRef.current.has(n))
      if (
        config?.access === 'confirm' &&
        provider &&
        (!isSharedWith(docPath, provider) || others.length > 0 || files.length > 0)
      ) {
        setPendingSend({ run, others, files })
        return
      }
      markShared(attachedRef.current)
      for (const n of files) confirmedFilesRef.current.add(n)
      run()
    },
    [config?.access, provider, docPath, markShared]
  )

  /** Composer send: takes the staged images/annotations along and clears them.
   *  Staged annotations append the block to the message at send time; the chat
   *  bubble shows only the user's (editable) question. */
  const sendFromComposer = useCallback(() => {
    if (!input.trim() || busy) return
    setAttachMenuOpen(false) // the list is for staging; the answer is what comes next
    stageOrRun(() => {
      const imgs = pendingImages
      setPendingImages([])
      setStagedPages([])
      if (annotsStaged) {
        setAnnotsStaged(false)
        void (async () => {
          const block = await getAnnotationsText()
          const text = block ? annotationsQuestion(input, block) : input
          void send(text, block ? input.trim() : undefined, imgs.length > 0 ? imgs : undefined)
        })()
        return
      }
      void send(input, undefined, imgs.length > 0 ? imgs : undefined)
    })
  }, [input, busy, pendingImages, annotsStaged, getAnnotationsText, send, stageOrRun])

  // Whether the selected model can read images. Per-model knowledge exists
  // only for the compat catalog (Ollama reports capabilities); everything else
  // stays permissive. Disabled-with-reason, not hidden: the buttons say why.
  const visionOk =
    !config || modelSupportsImages(config.provider, config.models[config.provider], config.catalog)
  const noVisionTip = config
    ? t('ai.noVisionTip', {
        model: prettyModelName(config.provider, config.models[config.provider] ?? '')
      })
    : ''

  // One composer, reused in both layouts: centred on the empty "landing"
  // (ChatGPT-style) and pinned to the bottom once the chat has content.
  const composer = (
    <footer className="ai-composer">
      {/* Pull this to give a long prompt more room; double-click it to go back
          to the one-line-that-grows default. */}
      <div className="ai-composer-grip" title={t('bubble.resizeHeightTip')} {...composerGrip}>
        <i />
      </div>
      {/* No text layer: the only way in is page images, so the picker lives with
          the composer rather than in the landing notice — reading a scanned
          report means attaching the next pages as you go, which was impossible
          once the first question had been asked and the landing was gone. */}
      {docRef.current && !docRef.current.hasText && (
        <div className="ai-notice-pages">
          <label>
            {t('ai.readPagesFrom')}
            <input
              type="number"
              min={1}
              max={pageCount}
              value={readFrom}
              onChange={(e) => {
                readTouchedRef.current = true
                const v = clampPage(Number(e.target.value), pageCount)
                setReadFrom(v)
                setReadTo((to) => Math.max(v, to))
              }}
            />
          </label>
          <label>
            {t('ai.readPagesTo')}
            <input
              type="number"
              min={readFrom}
              max={pageCount}
              value={readTo}
              onChange={(e) => {
                readTouchedRef.current = true
                setReadTo(clampPage(Number(e.target.value), pageCount))
              }}
            />
          </label>
          <button
            className="btn-primary"
            disabled={pagesBusy || !visionOk}
            title={visionOk ? t('ai.readPagesTip', { max: MAX_IMAGES }) : noVisionTip}
            onClick={() => {
              const from = clampPage(readFrom, pageCount)
              const to = Math.max(from, clampPage(readTo, pageCount))
              onRequestPageImages(from, Math.min(MAX_IMAGES, to - from + 1))
            }}
          >
            {pagesBusy ? t('ai.readPagesBusy') : t('ai.readPagesCta')}
          </button>
          {readTo - readFrom + 1 > MAX_IMAGES && (
            <p className="ai-notice-cap">{t('ai.readPagesCap', { max: MAX_IMAGES })}</p>
          )}
        </div>
      )}
      {/* The paperclip's list: what is attached, each with its ×, and the
          three ways to add. In the flow above the composer like the picker,
          never over the answer. */}
      {attachMenuOpen && !pickerOpen && (
        <div className="ai-conv-picker ai-attach-menu" ref={attachMenuRef} role="dialog" aria-label={t('ai.attachMenuTitle')}>
          <div className="ai-conv-picker-head">{t('ai.attachMenuTitle')}</div>
          <p className="ai-conv-picker-note">{t('ai.attachMenuNote')}</p>
          {annotsStaged || pendingImages.length > 0 || attached.length > 0 || attachedFiles.length > 0 ? (
            <div className="ai-attach-row">
              {/* Earlier conversations attached as context: they go with every
                  question here until taken off — the chip IS the control */}
              {attached.map((a) => {
                const info = attachedInfo[`${a.docPath}\u0000${a.id}`]
                return (
                  <div
                    key={`${a.docPath}\u0000${a.id}`}
                    className={`ai-attach ai-attach-conv${info?.missing ? ' is-missing' : ''}`}
                    title={[a.docName, `«${a.title}»`, info?.missing ? t('ai.attachedMissing') : info ? t('ai.attachedTokens', { tokens: String(info.tokens) }) : '']
                      .filter(Boolean)
                      .join('\n')}
                  >
                    <IconComment size={12} />
                    <span className="ai-attach-conv-text">{a.docPath === docPath ? a.title : `${a.docName}: ${a.title}`}</span>
                    <button
                      className="ai-attach-x"
                      title={t('ai.removeAttachedTip')}
                      onClick={() => setAttached((l) => l.filter((x) => !(x.docPath === a.docPath && x.id === a.id)))}
                    >
                      ✕
                    </button>
                  </div>
                )
              })}
              {attachedFiles.map((f) => (
                <div
                  key={f.name}
                  className="ai-attach ai-attach-conv"
                  title={`${f.name}\n${t('ai.attachedTokens', { tokens: String(fileTokens(f)) })}${f.text.length > 40_000 ? t('ai.fileCut') : ''}`}
                >
                  <IconPaperclip size={12} />
                  <span className="ai-attach-conv-text">{f.name}</span>
                  <button
                    className="ai-attach-x"
                    title={t('ai.removeFileTip')}
                    onClick={() => setAttachedFiles((l) => l.filter((x) => x.name !== f.name))}
                  >
                    ✕
                  </button>
                </div>
              ))}
              {/* Which pages are going along, in words — a row of thumbnails does
                  not tell you whether page 7 or page 8 is in the request. */}
              {stagedPages.length > 0 && (
                <div className="ai-attach ai-attach-pages">
                  {t('ai.pagesChip', { pages: pageListLabel(stagedPages) })}
                  <button
                    className="ai-attach-x"
                    title={t('ai.removePagesTip')}
                    onClick={() => {
                      setStagedPages([])
                      setPendingImages([])
                    }}
                  >
                    ✕
                  </button>
                </div>
              )}
              {annotsStaged && (
                <div className="ai-attach ai-attach-annots">
                  <IconSparkle size={12} />
                  {t('ai.annotsChip')}
                  <button
                    className="ai-attach-x"
                    title={t('ai.removeAnnotsTip')}
                    onClick={() => {
                      setAnnotsStaged(false)
                      // A pristine default question goes with it; edits are kept
                      setInput((i) => (i === annotationsDefaultQuestion() ? '' : i))
                    }}
                  >
                    ✕
                  </button>
                </div>
              )}
              {pendingImages.map((img, i) => (
                <div className="ai-attach" key={i}>
                  <img src={`data:${img.mediaType};base64,${img.dataBase64}`} alt={t('ai.imageAlt')} />
                  <button
                    className="ai-attach-x"
                    title={t('ai.removeImageTip')}
                    onClick={() => setPendingImages((l) => l.filter((_, j) => j !== i))}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="ai-attach-menu-empty">{t('ai.attachMenuEmpty')}</p>
          )}
          {attachError && <p className="ai-attach-menu-empty">{attachError}</p>}
          <div className="ai-attach-menu-acts">
            <button
              className="btn-secondary"
              title={pendingSend ? t('ai.pendingTip') : busy ? t('ai.busyTip') : t('ai.attachConvsTip')}
              disabled={busy || !!pendingSend}
              onClick={() => setPickerOpen(true)}
            >
              <IconComment size={14} />
              {t('ai.attachMenuConv')}
            </button>
            <button
              className="btn-secondary"
              disabled={!visionOk}
              title={visionOk ? t('ai.attachTip') : noVisionTip}
              onClick={() => fileInputRef.current?.click()}
            >
              <IconImage size={14} />
              {t('ai.attachMenuImage')}
            </button>
            <button className="btn-secondary" title={t('ai.attachFileTip')} onClick={() => docFileInputRef.current?.click()}>
              <IconPaperclip size={14} />
              {t('ai.attachMenuFile')}
            </button>
          </div>
        </div>
      )}
      {pickerOpen && (
        <ConversationPicker
          docPath={docPath}
          activeId={activeChatId}
          attached={attached}
          receiverName={receiverName}
          onApply={(list) => {
            setAttached(list)
            setPickerOpen(false)
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
      {/* ChatGPT-style field: the textarea and its controls live INSIDE one
          rounded surface — the buttons sit bottom-right, never beside it. */}
      <div className="ai-composer-field">
        {/* What is attached lives behind the paperclip now (the list above),
            counted on the button — the field holds the question alone */}
        {pendingSend && (
          <div className="ai-confirm">
            <span>
              {t('ai.confirmChat', { name: receiverName })}
              {pendingSend.others.length > 0 &&
                ` ${t('ai.confirmAttached', { names: [...new Set(pendingSend.others.map((a) => a.docName))].join(', ') })}`}
              {pendingSend.files.length > 0 && ` ${t('ai.confirmFiles', { names: pendingSend.files.join(', ') })}`}
            </span>
            <div className="ai-confirm-actions">
              <button className="btn-secondary" onClick={() => setPendingSend(null)}>
                {t('app.cancel')}
              </button>
              <button
                className="btn-primary"
                onClick={() => {
                  const staged = pendingSend
                  setPendingSend(null)
                  markShared(attachedRef.current)
                  for (const n of staged.files) confirmedFilesRef.current.add(n)
                  staged.run()
                }}
              >
                {t('ai.confirmGo')}
              </button>
            </div>
          </div>
        )}
        <textarea
          ref={inputRef}
          value={input}
          rows={1}
          disabled={!!pendingSend}
          placeholder={t('ai.composerPlaceholder')}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (bubblesWhileTyping(e)) return // an app shortcut (find, save, zoom …)
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              sendFromComposer()
            }
            e.stopPropagation()
          }}
          onPaste={(e) => {
            if (!visionOk) return // model can't read images — leave the paste as text
            const files = [...e.clipboardData.items]
              .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
              .map((it) => it.getAsFile())
              .filter((f): f is File => !!f)
            if (files.length > 0) {
              e.preventDefault()
              void addImageFiles(files)
            }
          }}
        />
        <div className="ai-composer-controls">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) void addImageFiles(e.target.files)
              e.target.value = ''
            }}
          />
          {config && PROVIDER_PROFILES[config.provider].webSearch && (
            <button
              className={`ai-attach-add${webSearch === 'off' ? '' : ' on'}`}
              title={t(webSearch === 'off' ? 'ai.webSearchOffTip' : 'ai.webSearchOnTip')}
              aria-pressed={webSearch !== 'off'}
              onClick={() => setWebSearch((m) => (m === 'off' ? 'on' : 'off'))}
            >
              {webSearch === 'off' ? <IconGlobeOff size={16} /> : <IconGlobe size={16} />}
            </button>
          )}
          <input
            ref={docFileInputRef}
            type="file"
            accept={ATTACHABLE_ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) void addAttachableFiles([...e.target.files])
              e.target.value = ''
            }}
          />
          <button
            className={`ai-attach-add ai-attach-clip${attachCount ? ' is-on' : ''}`}
            title={pendingSend ? t('ai.pendingTip') : t('ai.attachBtnTip')}
            aria-expanded={attachMenuOpen}
            disabled={!!pendingSend}
            onClick={() => {
              setPickerOpen(false)
              setAttachMenuOpen((o) => !o)
            }}
          >
            <IconPaperclip size={16} />
            {attachCount > 0 && <span className="ai-attach-count">{attachCount}</span>}
          </button>
          {onRequestSnip && (
            <button
              className="ai-attach-add"
              disabled={!visionOk}
              title={visionOk ? t('tb.snipTip') : noVisionTip}
              onClick={onRequestSnip}
            >
              <IconSnip size={16} />
            </button>
          )}
          {busy ? (
            <button className="ai-send" title={t('ai.stopTip')} onClick={stop}>
              <IconStop size={15} />
            </button>
          ) : (
            <button
              className="ai-send"
              title={pendingSend ? t('ai.pendingTip') : input.trim() ? t('ai.sendTip') : t('ai.sendEmptyTip')}
              disabled={!input.trim() || !!pendingSend}
              onClick={sendFromComposer}
            >
              <IconSend size={15} />
            </button>
          )}
        </div>
      </div>
    </footer>
  )

  // The dead-man switch is on: the composer gives way to a notice with the way
  // back (the panel stays reachable on purpose — it is the door to settings)
  const aiOff = config?.access === 'off'
  /** The last question can be asked again as it was: its images are still here
   *  (a locked document's are not kept), and the assistant is on */
  const canRetry =
    !aiOff && !pendingSend && !messages.some((m, i) => m.role === 'user' && !!m.imagesWithheld && i === messages.length - 2)
  const offNotice = (
    <div className="ai-notice ai-off-notice">
      <p>{t('ai.offNotice')}</p>
      <button
        className="btn-secondary"
        onClick={() => {
          setShowSettings(true)
          setShowHistory(false)
        }}
      >
        {t('ai.openSettings')}
      </button>
    </div>
  )

  const suggestionsBlock = (
    <div className="ai-suggestions">
      {/* One-click sends, so they go through stageOrRun: in confirm mode the
          strip above the composer asks before anything leaves */}
      <button
        className="ai-summary-btn"
        title={t('ai.summaryTip')}
        onClick={() => stageOrRun(() => void send(summaryPrompt(), t('ai.summaryBtn')))}
      >
        <IconSummary size={15} />
        {t('ai.summaryBtn')}
      </button>
      {hasAnnotations && (
        <button title={t('ai.annotsTip')} onClick={() => stageOrRun(() => void sendAnnots())}>
          {t('ai.annotsBtn')}
        </button>
      )}
      {suggestions().map((s) => (
        <button key={s} onClick={() => stageOrRun(() => void send(s))}>
          {s}
        </button>
      ))}
    </div>
  )

  return (
    <aside
      className="ai-panel"
      aria-label={t('ai.assistant')}
      ref={panelRef}
      style={{ '--ai-scale': textScale } as React.CSSProperties}
    >
      {/* Two pages, as the left panel has its tabs: the app's own assistant,
          and what AI tools OUTSIDE the app pointed at (Emil, 2026-11-26 —
          that list lived in the assistant's history and read as one of the
          reader's conversations). Only while there is something to it: a
          reader who never turned «Les sammen» on sees the panel as before. */}
      {hasToolTab && (
        <div className="sidebar-tabs ai-tabs" role="tablist">
          <button
            role="tab"
            aria-selected={!showToolRefs}
            className={showToolRefs ? '' : 'active'}
            onClick={() => setShowToolRefs(false)}
          >
            {t('ai.assistant')}
          </button>
          <button
            role="tab"
            aria-selected={showToolRefs}
            className={showToolRefs ? 'active' : ''}
            title={t('tool.sessionsTip')}
            aria-label={t('tool.sessionsHeading')}
            onClick={() => {
              setShowToolRefs(true)
              setShowModelMenu(false)
            }}
          >
            {t('tool.tab')}
            {toolRefs.unread > 0 && !showToolRefs && (
              <span className="ai-tab-badge" title={t('tool.unread', { count: String(toolRefs.unread) })}>
                {toolRefs.unread}
              </span>
            )}
          </button>
          <button className="tb-btn ai-tabs-close" title={t('ai.closeTip')} onClick={onClose}>
            ✕
          </button>
        </div>
      )}
      {/* The assistant's own controls; out of view on the other tab */}
      <header className="ai-header" style={showToolRefs ? { display: 'none' } : undefined}>
        {/* No "Assistent" caption and (since v0.41) no sparkle either: both
            cost width the model chip was paying for — "GPT-5.6 …" hides
            exactly the part that separates Sol from Terra from Luna. Nothing
            is lost: the panel is named by the toolbar button that opens it
            (and by the window title in the detached one), and the aside
            carries the name for screen readers. */}
        <div className="ai-model-anchor">
          <button
            className="ai-model"
            title={config ? `${providerLabel} — ${t('ai.modelMenuTip')}` : providerLabel}
            disabled={!config}
            onClick={() => {
              if (!config) return
              setShowModelMenu((s) => !s)
            }}
          >
            <span className="ai-model-name">
              {config
                ? config.provider === 'azure'
                  ? config.azure.deployment
                  : prettyModelName(config.provider, config.models[config.provider] ?? '')
                : ''}
            </span>
            {config && <IconChevronDown size={11} />}
          </button>
          {showModelMenu && config && (
            <ModelQuickMenu
              config={config}
              textScale={textScale}
              onTextScale={applyTextScale}
              onSaved={setConfig}
              onClose={() => setShowModelMenu(false)}
              onOpenSettings={() => {
                setShowModelMenu(false)
                setShowToolRefs(false)
                setShowSettings(true)
                setShowHistory(false)
              }}
            />
          )}
        </div>
        <button
          className="tb-btn"
          title={busy ? t('ai.busyTip') : t('ai.newChatTip')}
          disabled={busy}
          onClick={startNewChat}
        >
          <IconPlus size={15} />
        </button>
        <button
          className={`tb-btn${showHistory ? ' is-active' : ''}`}
          title={busy ? t('ai.busyTip') : t('ai.historyTip')}
          disabled={busy}
          onClick={toggleHistory}
        >
          <IconHistory size={15} />
        </button>
        <button
          className="tb-btn"
          title={
            copied
              ? t('ai.copyMdDone')
              : busy
                ? t('ai.busyTip')
                : messages.length === 0
                  ? t('ai.copyMdEmptyTip')
                  : t('ai.copyMdTip')
          }
          disabled={messages.length === 0 || busy}
          onClick={copyConversation}
        >
          {copied ? '✓' : <IconCopy size={15} />}
        </button>
        {/* No settings gear: AI settings live one click inside the model chip's
            menu ("KI-innstillinger"), open straight from the chip for Azure, and
            auto-open on first run when no key is set — so the header stays
            uncluttered and the model name gets the freed width. */}
        {onDetach && (
          <button className="tb-btn" title={t('ai.detachTip')} onClick={onDetach}>
            <IconDetach size={15} />
          </button>
        )}
        {/* With the tabs, the close cross sits on their row, where it is
            for both pages */}
        {!hasToolTab && (
          <button className="tb-btn" title={t('ai.closeTip')} onClick={onClose}>
            ✕
          </button>
        )}
      </header>

      {/* The tool's list before everything else, the first-run key settings
          included: it needs no key of the app's own */}
      {showToolRefs ? (
        <ToolReferencesView docPath={docPath} onShow={showToolReference} />
      ) : showSettings && config ? (
        <AiSettings
          config={config}
          onSaved={(next) => {
            setConfig(next)
            setShowSettings(false)
          }}
          onClose={() => setShowSettings(false)}
        />
      ) : showHistory ? (
        <div className="ai-history">
          <div className="ai-history-heading">{t('ai.historyTitle')}</div>
          <input
            className="ai-history-search"
            type="search"
            placeholder={t('ai.historySearch')}
            value={historyQuery}
            onChange={(e) => setHistoryQuery(e.target.value)}
            autoFocus
          />
          <label className="theme-menu-toggle ai-history-scope">
            <span>{t('ai.historyAllDocs')}</span>
            <input type="checkbox" checked={historyAll} onChange={(e) => setHistoryScope(e.target.checked)} />
          </label>
          {historyAll && allConversations === null ? null : historyHits.length === 0 ? (
            <p className="ai-history-empty">
              {t(historyQuery.trim() ? 'ai.historyNoHits' : historyAll ? 'ai.historyEmptyAll' : 'ai.historyEmpty')}
            </p>
          ) : (
            (() => {
              // The quick questions asked from a selection fold apart (issue
              // #184), so they do not bury the reader's own conversations; a
              // search shows its hits among them unfolded
              const { conversations: mine, asks } = splitSelectionAsks(historyHits)
              const asksShown = asksOpen || historyQuery.trim() !== ''
              const row = (c: ConversationHit): React.JSX.Element => {
                  const own = c.docPath === docPath
                  return (
                    <div
                      key={`${c.docPath}\u0000${c.id}`}
                      className={`ai-history-item${own && c.id === activeChatId ? ' is-active' : ''}`}
                      onClick={() => openHit(c)}
                      title={own ? undefined : t('ai.historyOpenElsewhereTip')}
                    >
                      <span className="ai-history-title">{c.title}</span>
                      {historyAll && (
                        <span className="ai-history-doc">
                          {c.docName}
                          {goneDocs.has(c.docPath) && <span className="conv-gone-tag">{t('lib.fileMissing')}</span>}
                        </span>
                      )}
                      <span className="ai-history-meta">
                        {c.askedPage !== undefined && `${t('app.pageAbbrev')} ${c.askedPage} · `}
                        {new Date(c.updatedAt).toLocaleDateString(locale())} ·{' '}
                        {t('ai.historyMessages', { count: String(c.messageCount) })}
                      </span>
                      {c.snippet && <span className="ai-history-snippet">{c.snippet}</span>}
                      <button
                        className="ai-history-delete"
                        title={t('ai.historyDeleteTip')}
                        onClick={(e) => {
                          e.stopPropagation()
                          removeHit(c)
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  )
              }
              return (
                <>
                  {asks.length > 0 && (
                    <button
                      className="ai-history-group"
                      aria-expanded={asksShown}
                      title={t('ai.fromSelectionTip')}
                      onClick={() => {
                        const next = !asksOpen
                        setAsksOpen(next)
                        saveAsksOpen(next)
                      }}
                    >
                      <IconChevronDown size={13} className={asksShown ? '' : 'is-folded'} />
                      <span>{t('ai.fromSelection')}</span>
                      <span className="ai-history-group-count">{asks.length}</span>
                    </button>
                  )}
                  {asksShown && asks.length > 0 && <div className="ai-history-asks">{asks.map(row)}</div>}
                  {mine.map(row)}
                </>
              )
            })()
          )}
        </div>
      ) : messages.length === 0 && !busy ? (
        <div className="ai-landing">
          <div className="ai-landing-inner">
            <div className="ai-landing-head">
              <IconSparkle size={22} />
              <p>{t('ai.emptyIntro')}</p>
            </div>
            {config?.keysSupported && !aiOff && (config.provider === 'mock' || !config.hasKey[config.provider]) && (
              <div className="ai-key-callout">
                <p>
                  {t(
                    config.provider === 'mock'
                      ? 'ai.calloutMock'
                      : config.provider === 'chatgpt'
                        ? 'aierr.ai-chatgpt-signed-out'
                        : 'ai.calloutNoKey'
                  )}
                </p>
                <button
                  className="btn-primary"
                  onClick={() => {
                    setShowSettings(true)
                    setShowHistory(false)
                  }}
                >
                  {t(config.provider === 'chatgpt' ? 'ai.openSettings' : 'ai.calloutCta')}
                </button>
              </div>
            )}
            {!docRef.current && ocrProgress && (
              <div className="ai-notice">
                <p>{t('ai.ocrReading', { done: ocrProgress.done, total: ocrProgress.total })}</p>
              </div>
            )}
            {docRef.current && !docRef.current.hasText && (
              <div className="ai-notice">
                <p>{t('ai.calloutNoText')}</p>
                {ocrOffer && onEnableOcr && (
                  <button className="btn-primary" onClick={onEnableOcr} title={t('ocr.enableTip')}>
                    {t('ocr.enable')}
                  </button>
                )}
              </div>
            )}
            {aiOff ? offNotice : composer}
            {/* "Summarize the document" is a dead end without a text layer */}
            {!aiOff && docRef.current?.hasText !== false && suggestionsBlock}
          </div>
        </div>
      ) : (
        <>
          <div className="ai-messages-wrap">
            <div className="ai-messages" ref={scrollRef} onScroll={handleScroll}>
              {/* A conversation the selection bubble began (issue #184): the
                  passage it was asked about, one press away, like a source */}
              {activeOrigin && (
                <button
                  className="ai-origin-chip"
                  title={t('ai.originTip')}
                  onClick={() => {
                    const origin = activeOrigin
                    void ensureDocument().then((ensured) => {
                      if (!ensured) return
                      onCitationClick(
                        origin.quote
                          ? passageTarget(ensured.pages, origin.page, origin.quote)
                          : { pageNumber: origin.page, start: 0, end: 0 }
                      )
                    })
                  }}
                >
                  <span className="ai-origin-page">
                    {t('app.pageAbbrev')} {activeOrigin.page}
                  </span>
                  {activeOrigin.quote && <span className="ai-origin-quote">«{shortQuote(activeOrigin.quote)}»</span>}
                </button>
              )}
              {messages.map((m, i) =>
                m.role === 'user' ? (
                  <div className="ai-msg ai-user" key={i}>
                    {m.images && m.images.length > 0 && (
                      <div className="ai-msg-images">
                        {m.images.map((img, j) => (
                          <img
                            key={j}
                            src={`data:${img.mediaType};base64,${img.dataBase64}`}
                            alt={t('ai.imageAlt')}
                          />
                        ))}
                      </div>
                    )}
                    {!!m.imagesWithheld && (
                      <div className="ai-msg-withheld">
                        {t('ai.imagesWithheld', { count: String(m.imagesWithheld) })}
                      </div>
                    )}
                    {m.display ?? m.text}
                  </div>
                ) : (
                  <div className="ai-msg ai-assistant" key={i}>
                    {m.parts.length > 0 && (
                      <AssistantBody parts={m.parts} doc={docRef.current?.doc ?? null} onCitation={handleCitation} />
                    )}
                    {m.error && (
                      <div className={errorClass(m.errorCode)}>
                        {errorText({ error: m.error, code: m.errorCode })}
                        {/* The ceiling we now know, and what we do about it.
                            Only when the provider published a number — the
                            sentence promises the next attempt fits. */}
                        {m.errorCode === 'ai-request-too-large' && m.tokenLimit && (
                          <div className="ai-error-note">
                            {t('ai.errorLimitLearned', {
                              limit: m.tokenLimit.toLocaleString(locale())
                            })}
                          </div>
                        )}
                        {/* The provider's own sentence: it names the counts,
                            which is the only part worth reading twice */}
                        {errorDetail({ error: m.error, code: m.errorCode }) && (
                          <div className="ai-error-detail">
                            {errorDetail({ error: m.error, code: m.errorCode })}
                          </div>
                        )}
                        <UsageLimitAction code={m.errorCode} />
                        {/* Only the last one, and only while its images are
                            here to go along (chat-history's withoutImages) */}
                        {!busy && i === messages.length - 1 && canRetry && (
                          <RetryAction code={m.errorCode} onRetry={() => stageOrRun(retry)} />
                        )}
                      </div>
                    )}
                    {(m.excerpt || m.fallbackModel || (m.usage && m.model)) && (
                      <div className="ai-meta">
                        {m.excerpt && (
                          <span className="ai-excerpt-chip" title={t('ai.excerptTip')}>
                            {t('ai.excerptChip', { included: m.excerpt.included, total: m.excerpt.total })}
                          </span>
                        )}
                        {m.fallbackModel && (
                          <FallbackChip model={m.fallbackModel} />
                        )}
                        {m.usage && m.model && formatTokens(m.usage)}
                      </div>
                    )}
                    {/* Once per conversation: excerpt selection is lexical, so
                        a question in the document's language retrieves better */}
                    {m.excerpt && i === firstExcerptIndex && (
                      <div className="ai-excerpt-hint">{t('ai.excerptLangHint')}</div>
                    )}
                  </div>
                )
              )}
              {busy && (
                <div className="ai-msg ai-assistant">
                  {streamText ? (
                    // Chips as they arrive; the settled message replaces this
                    // with the same parts, so nothing moves when it lands
                    <AssistantBody
                      parts={splitConversationTags(streamedAnswer(streamParts, streamCiteRef.current), taggedRef.current)}
                      doc={docRef.current?.doc ?? null}
                      onCitation={handleCitation}
                    />
                  ) : (
                    // «Tenker …» once reasoning deltas arrive — the difference
                    // between a model that is working and one that is not
                    <>
                      <div className="ai-thinking">
                        {t(thinking ? 'ai.thinking' : 'ai.readingDoc')}
                        {waited >= WAIT_HINT_S && ` · ${waited} s`}
                      </div>
                    </>
                  )}
                  {/* Also under an answer that has stopped in the middle */}
                  <AiWaitNote wait={wait} provider={config?.provider} onStop={stop} onRetry={retry} />
                </div>
              )}
            </div>
            {!pinned && (
              <button className="ai-jump-bottom" title={t('ai.jumpNewestTip')} onClick={jumpToBottom}>
                <IconChevronDown size={14} />
              </button>
            )}
          </div>

          {aiOff ? offNotice : composer}
          {totalUsage !== null && (
            <div className="ai-total">{t('ai.totalTokens', { tokens: formatTokens(totalUsage) })}</div>
          )}
        </>
      )}
    </aside>
  )
}
