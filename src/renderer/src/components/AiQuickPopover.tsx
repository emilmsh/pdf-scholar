// The explain-selection popover: the floating bubble the context menu opens on
// a selection or a snipped figure. It fires ONE request, streams it, and keeps
// the finished exchange as a conversation of the document's — with the place
// it was asked about — that «Fortsett i chat» opens in the panel (issue #184).
//
// The pin (issue #184): a pinned bubble is not dismissed by a click outside it
// (only by Esc or Lukk), so a figure or another passage can be looked at with
// the answer in view; and a pinned conversation stands as a mark beside its
// passage once the bubble is closed — the mark opens it again here (`restored`:
// shown from the store, nothing asked). Unpinning takes the mark away; the
// conversation stays in the history.
//
// Its own file rather than part of AiPanel.tsx because it shares no state with
// the panel — different lifetime (mounted per invocation, thrown away on
// close), different transport (one request, no history), and its own
// positioning/drag/resize logic. The whole interface between the two is the
// AiSeed handover, declared here because this is the side that produces it.
//
// Two constraints that were learned the hard way and are easy to undo:
//   - Esc and outside clicks MUST dismiss it. The Lukk button once sat
//     offscreen and trapped the bubble open, hence useDismissable.
//   - Positioning is re-measured on every content change, not once. The bubble
//     grows while the answer streams and again when a figure decodes, so a
//     single height guess drifts offscreen. Once the user has dragged it, their
//     position wins and growth only re-clamps to the viewport edges.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { draggableMinTop } from '../useDraggable'
import type {
  AiAccessMode,
  AiCitation,
  AiContentPart,
  AiImage,
  AiProviderId,
  FileError
} from '../../../shared/types'
import { PROVIDER_PROFILES } from '../../../shared/ai-provider-profile'
import type { ConversationOrigin, StoredConversation } from '../../../shared/chat-history'
import { newConversationId } from '../chat-store'
import { appendDelta } from '../../../shared/ai-stream'
import { AI_ERRORS } from '../../../shared/engine-errors'
import { answerCommentWithSources } from '../../../shared/answer-comment'
import { bridge } from '../bridge'
import { sendAiChat } from '../ai-under-the-hood'
import { isSharedWith, markSharedWith } from '../ai-sharing'
import { prettyModelName, providerLabels } from './ai-models'
import { FallbackChip } from './FallbackChip'
import { UsageLimitAction } from './ChatgptUsage'
import { AiWaitNote, RetryAction, errorClass, keepsPartial } from './AiWaitNote'
import { useAiWait } from '../hooks/useAiWait'
import {
  askSystem,
  askUserMessage,
  citationPage,
  critiqueSystem,
  excerptSystemNote,
  formatTokens,
  explainSystem,
  explainUserMessage,
  figureSystem,
  figureUserMessage,
  nextAiRequestId,
  prepareDocumentForRequest,
  quickLanguageRule,
  referenceSystem,
  referenceUserMessage,
  streamedAnswer,
  WAIT_HINT_S
} from '../ai'
import type { AiDocument, PreparedDocument, StreamCiting } from '../ai'
import { charCitationsToQuotes } from '../ai-retrieval'
import { rememberRequestTokenLimit } from '../ai-token-limits'
import type { PageText } from '../search'
import { errorText, t, useLang } from '../i18n'
import { loadAiTextScale } from '../ai-text-scale'
import { bubblesWhileTyping } from '../keymap'
import { useResizable } from '../useResizable'
import type { BoxSize } from '../useResizable'
import { useDismissable } from '../useDismissable'
import { AssistantBody, renderMarkdown } from './ai-markdown'
import { IconPin, IconSend, IconSparkle } from './icons'

const nextRequestId = nextAiRequestId

export interface AiQuickState {
  /** A new bubble is a new popover: its answer and pin start over even when
   *  one is open (a pinned bubble is open while the next is asked) */
  seq: number
  x: number
  y: number
  mode: 'explain' | 'simplify' | 'reference' | 'critique' | 'ask' | 'figure'
  selection: string
  pageNumber: number
  pageContext: string
  /** Reference lookup, critique and free-form questions need the whole
   *  document attached so the model can draw on the full paper;
   *  explain/simplify/figure stay page-local. Pages + built doc rather than
   *  bare text: documents beyond the model's context window attach a BM25
   *  excerpt built from the pages at request time (ai-retrieval.ts). */
  document?: { title: string; pages: PageText[]; doc: AiDocument } | null
  /** Figure mode: the snipped page region, sent as an image */
  image?: AiImage
  /** The document's path — what «Bekreft før deling» remembers a disclosure by */
  docPath: string
  /** Where it is asked: kept with the conversation, so it leads back here and
   *  a pinned one can stand as a mark. Null when the viewer cannot place it. */
  origin: ConversationOrigin | null
  /** A pinned conversation opened again from its mark: shown, never asked */
  restored?: StoredConversation | undefined
}

const quickTitle = (mode: AiQuickState['mode']): string =>
  mode === 'explain'
    ? t('ai.quickExplain')
    : mode === 'simplify'
      ? t('ai.quickSimplify')
      : mode === 'reference'
        ? t('ai.quickReference')
        : mode === 'critique'
          ? t('ai.quickCritique')
          : mode === 'figure'
            ? t('ai.quickFigure')
            : t('ai.quickAsk')

/** A bubble's conversation as the history lists it: the question, or the
 *  action and the start of the passage */
const conversationTitle = (title: string, selection: string): string => {
  const sel = selection.replace(/\s+/g, ' ').trim()
  const s = sel ? `${title}: «${sel.length > 40 ? `${sel.slice(0, 40).trimEnd()}…` : sel}»` : title
  return s.length > 60 ? `${s.slice(0, 57)}…` : s
}

/** The first exchange of a stored conversation — what a bubble opened again
 *  from its mark shows (the rest is the chat's, «Fortsett i chat») */
function restoredExchange(c: StoredConversation): { asked: string; text: string; parts: AiContentPart[] } {
  const user = c.messages.find((m) => m.role === 'user')
  const answer = c.messages.find((m) => m.role === 'assistant')
  const parts = answer && answer.role === 'assistant' ? answer.parts : []
  return {
    asked: user && user.role === 'user' ? (user.display ?? user.text) : c.title,
    text: parts.map((p) => p.text).join(''),
    parts
  }
}

interface QuickProps {
  state: AiQuickState
  /** Keep the finished exchange as a conversation of the document's */
  onSaveConversation(chat: StoredConversation): void
  /** The pin, on a conversation already kept */
  onPinConversation(id: string, pinned: boolean): void
  /** Open the kept conversation in the assistant panel */
  onContinueInChat(id: string): void
  /** Keep the answer as a comment on what was asked about (issue #137). Absent
   *  when the viewer has nowhere to put it; the text is already plain. */
  onSaveComment?: ((text: string) => void) | undefined
  onCitation?(citation: AiCitation): void
  onClose(): void
}

export function AiQuickPopover({
  state,
  onSaveConversation,
  onPinConversation,
  onContinueInChat,
  onSaveComment,
  onCitation,
  onClose
}: QuickProps): React.JSX.Element {
  useLang()
  const restored = state.restored
  /** The first exchange of a conversation opened from its mark */
  const restoredAsk = restored ? restoredExchange(restored) : null
  /** One answer is one comment: the button says «Lagret» and stays down */
  const [commentSaved, setCommentSaved] = useState(false)
  /** The conversation this bubble's answer is kept as — known up front, so a
   *  pin set before the answer lands is written with it */
  const conversationId = useRef(restored?.id ?? newConversationId()).current
  /** Kept in the store: set once the answer has landed (or from the start
   *  for a restored one) — what the pin and «Fortsett i chat» act on */
  const [kept, setKept] = useState(!!restored)
  const [pinned, setPinned] = useState(!!restored?.origin?.pinned)
  const pinnedRef = useRef(pinned)
  pinnedRef.current = pinned
  const [text, setText] = useState(restoredAsk?.text ?? '')
  const [error, setError] = useState<FileError | null>(null)
  const [done, setDone] = useState(!!restored)
  const [meta, setMeta] = useState<string | null>(null)
  const [fallbackModel, setFallbackModel] = useState<string | null>(null)
  const [excerptInfo, setExcerptInfo] = useState<{ included: number; total: number } | null>(null)
  const [parts, setParts] = useState<AiContentPart[] | null>(restoredAsk?.parts ?? null)
  /** The answer as it streams, with its chips (the panel's rule, ai-stream.ts) */
  const [streamParts, setStreamParts] = useState<AiContentPart[]>([])
  const streamCiteRef = useRef<StreamCiting>({ contract: false, excerptDoc: null })
  const requestIdRef = useRef<number | null>(null)
  const finalRef = useRef(restoredAsk?.text ?? '')
  const isReference = state.mode === 'reference'
  const isCritique = state.mode === 'critique'
  const isAsk = state.mode === 'ask'
  const isFigure = state.mode === 'figure'
  /** Reference lookup, critique and ask attach the whole document */
  const usesDocument = isReference || isCritique || isAsk
  const [question, setQuestion] = useState('')
  /** Ask mode waits for the user's question before firing the request */
  const [asked, setAsked] = useState<string | null>(restoredAsk?.asked ?? null)
  // The dead-man switch (KI-tilgang): nothing fires until the mode is KNOWN.
  // 'off' shows a notice instead of a request; 'confirm' stages the request in
  // the body — naming the model and what is about to be attached — until the
  // user says send. null = config not read yet (a single fast IPC roundtrip).
  const [access, setAccess] = useState<AiAccessMode | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [provider, setProvider] = useState('')
  /** Who to credit a reported token ceiling to (ai-token-limits.ts). Set in
   *  the config effect below, which every request already waits for — so it is
   *  known even for the page-local actions that attach no document, and those
   *  are the ones most likely to teach us the ceiling cheaply. */
  const askedOfRef = useRef<{ provider: AiProviderId; model: string } | null>(null)
  /** What the confirm step names as the receiver: the model, or the provider */
  const [receiverName, setReceiverName] = useState('')
  useEffect(() => {
    let stale = false
    void bridge.aiGetConfig().then((c) => {
      if (stale) return
      const model =
        c.provider === 'azure' ? c.azure.deployment : prettyModelName(c.provider, c.models[c.provider] ?? '')
      setReceiverName(model || (providerLabels().find((p) => p.id === c.provider)?.label ?? c.provider))
      setProvider(c.provider)
      askedOfRef.current = { provider: c.provider, model: c.models[c.provider] ?? '' }
      // Already shared with this provider in this window: no second asking
      if (c.access === 'confirm' && isSharedWith(state.docPath, c.provider)) setConfirmed(true)
      setAccess(c.access)
    })
    return () => {
      stale = true
    }
  }, [])
  const armed = access === 'on' || (access === 'confirm' && confirmed)
  // A conversation opened from its mark is shown as kept — nothing is asked,
  // whatever KI-tilgang says now
  const active = !restored && armed && (!isAsk || asked !== null)
  /** The staged request is described before it exists: what rides along */
  const confirmText = isFigure
    ? t('ai.confirmFigure', { name: receiverName })
    : usesDocument
      ? t('ai.confirmDoc', { name: receiverName })
      : t('ai.confirmSel', { name: receiverName })
  /** The whole document went with the request (excerptInfo names the excerpt
   *  case instead) — the chip that makes the non-obvious attachment visible */
  const [wholeDoc, setWholeDoc] = useState(false)

  // Same rule as the panel: past WAIT_HINT_S the wait becomes visible, and only
  // while there is nothing else to show. `thinking` is deliberately not part of
  // the condition — a reasoning model that has streamed nothing readable yet is
  // still a blank bubble to the person looking at it.
  const wait = useAiWait(active && !done, text !== '')
  const { waited, onAsked, onSent, onSign } = wait
  /** Counts up to ask the same once more */
  const [attempt, setAttempt] = useState(0)
  const stopRef = useRef<() => void>(() => {})
  const retry = (): void => {
    setError(null)
    setDone(false)
    setText('')
    setStreamParts([])
    setAttempt((n) => n + 1)
  }

  useEffect(() => {
    if (!active) return
    let stale = false
    const requestId = nextRequestId()
    requestIdRef.current = requestId
    onAsked()
    stopRef.current = () => {
      if (stale) return
      stale = true
      bridge.aiAbort(requestId)
      setError(AI_ERRORS.aborted)
      setDone(true)
    }
    const unsubscribe = bridge.onAiDelta((id, delta, kind, citation) => {
      if (id !== requestId || stale) return
      onSign()
      // Reasoning is NOT answer: appending it here would print the model's
      // private thinking into the bubble as if it were the explanation the user
      // asked for. The bubble's placeholder already says «Tenker …», so there
      // is nothing for the signal itself to change here — dropping it is the
      // whole handling.
      if (kind === 'thinking' || kind === 'alive') return
      if (!kind) setText((s) => s + delta)
      setStreamParts((p) => appendDelta(p, delta, kind, citation))
    })
    void (async () => {
      // Reference lookup, critique and free-form questions attach the whole
      // document so the model can draw on the full paper; the others stay
      // page-local (figure carries its snip as an image instead). Above the
      // model's context window a BM25 excerpt keyed on the selection (and the
      // typed question) rides along instead — see ai-retrieval.ts.
      let prep: PreparedDocument | null = null
      if (usesDocument && state.document) {
        const config = await bridge.aiGetConfig()
        prep = prepareDocumentForRequest(
          state.document,
          config.provider,
          config.models[config.provider],
          [asked ?? '', state.selection].filter(Boolean).join('\n'),
          config.catalog
        )
      }
      if (stale) return
      // Say what rides along while the answer streams, not after: the excerpt
      // chip (or the whole-document one) describes the REQUEST, not the answer.
      if (prep) {
        if (prep.excerpt) setExcerptInfo(prep.excerpt)
        else setWholeDoc(true)
      }
      if (provider) markSharedWith(state.docPath, provider)
      const askedOf = askedOfRef.current
      streamCiteRef.current = {
        contract: askedOf ? PROVIDER_PROFILES[askedOf.provider].citations === 'contract' : false,
        excerptDoc: prep?.excerpt ? prep.doc : null
      }
      onSent()
      const result = await sendAiChat({
        requestId,
        system:
          (isReference
            ? referenceSystem()
            : isCritique
              ? critiqueSystem()
              : isAsk
                ? askSystem()
                : isFigure
                  ? figureSystem()
                  : explainSystem(state.mode as 'explain' | 'simplify')) +
          (prep?.excerpt ? excerptSystemNote() : ''),
        messages: [
          {
            role: 'user',
            text: isReference
              ? referenceUserMessage(state.selection, state.pageNumber, state.pageContext)
              : isAsk
                ? askUserMessage(asked ?? '', state.selection, state.pageNumber, state.pageContext)
                : isFigure
                  ? figureUserMessage(state.pageNumber, state.pageContext)
                  : explainUserMessage(state.selection, state.pageNumber, state.pageContext),
            ...(isFigure && state.image ? { images: [state.image] } : {})
          }
        ],
        document:
          prep && state.document ? { title: state.document.title, text: prep.doc.text } : null,
        // Context-menu actions have no globe toggle — always instruction-gated:
        // «sjekk denne referansen på nettet» in a free-form question just works,
        // but nothing is searched unless the user asked for it.
        webSearch: 'ask',
        // A typed «Spør …» question answers in its own language; a chip, which
        // sends no words of the reader's, in the default one (ai.ts)
        languageRule: quickLanguageRule(state.mode)
      })
      if (stale) return
      if (askedOf) rememberRequestTokenLimit(askedOf.provider, askedOf.model, result.tokenLimit)
      setDone(true)
      if ('error' in result) {
        if (!keepsPartial(result.code)) {
          setText('')
          setStreamParts([])
        }
        setError(result)
      } else {
        // Char citations point into the excerpt this request attached —
        // resolve them to real pages now, while that exact text is known
        const parts = prep?.excerpt
          ? charCitationsToQuotes(result.parts, prep.doc)
          : result.parts
        const full = parts.map((p) => p.text).join('')
        finalRef.current = full
        setText(full)
        setParts(parts)
        setMeta(formatTokens(result.usage))
        if (result.fallbackModel) setFallbackModel(result.fallbackModel)
        // Kept as a conversation of the document's, with where it was asked
        // (issue #184): an answer closed by accident is in the history, and
        // «Fortsett i chat» goes on from it there
        const title = isAsk && asked ? asked : quickTitle(state.mode)
        const now = Date.now()
        onSaveConversation({
          id: conversationId,
          // A typed question is its own title; a chip's names the passage
          title: conversationTitle(title, isAsk && asked ? '' : state.selection),
          createdAt: now,
          updatedAt: now,
          messages: [
            {
              role: 'user',
              text: state.selection
                ? t('ai.quickQuestion', { title, selection: state.selection, page: state.pageNumber })
                : `${title} (${t('app.pageAbbrev')} ${state.pageNumber})`,
              ...(isFigure && state.image ? { images: [state.image] } : {})
            },
            {
              role: 'assistant',
              parts,
              usage: result.usage,
              ...(askedOf?.model ? { model: askedOf.model } : {}),
              ...(result.fallbackModel ? { fallbackModel: result.fallbackModel } : {}),
              ...(prep?.excerpt ? { excerpt: prep.excerpt } : {})
            }
          ],
          ...(state.origin
            ? { origin: { ...state.origin, ...(pinnedRef.current ? { pinned: true as const } : {}) } }
            : {})
        })
        setKept(true)
      }
    })()
    return () => {
      stale = true
      unsubscribe()
      if (!finalRef.current && requestIdRef.current !== null) bridge.aiAbort(requestIdRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, attempt])

  // Measured positioning: the popover grows while the answer streams (and
  // when the figure image decodes), so a fixed height guess drifts offscreen.
  // Re-clamp on every content change (deltas, image decode via sizeBump) —
  // deliberately NOT ResizeObserver-only, whose callbacks ride the frame loop.
  // Once the user has dragged the popover, their position wins: growth only
  // re-clamps against the viewport edges, never back to the anchor.
  const popRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [sizeBump, setSizeBump] = useState(0)
  // Corner grip: a long answer about a figure is easier to read wide and tall.
  // Local state — a fresh popover always opens at the default shape; a
  // double-click on the grip goes back to it.
  const [quickSize, setQuickSize] = useState<BoxSize | null>(null)
  const { gripProps: quickGrip, style: quickSizeStyle } = useResizable(
    popRef,
    quickSize,
    setQuickSize,
    { axis: 'both', minW: 300, minH: 200 }
  )
  const dragRef = useRef<{ dx: number; dy: number } | null>(null)
  const draggedRef = useRef(false)
  useLayoutEffect(() => {
    const el = popRef.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const topBound = draggableMinTop()
    const clampTo = (left: number, top: number): { left: number; top: number } => ({
      left: Math.max(8, Math.min(left, window.innerWidth - width - 8)),
      top: Math.max(topBound, Math.min(top, window.innerHeight - height - 8))
    })
    setPos((p) => {
      const next = draggedRef.current && p ? clampTo(p.left, p.top) : clampTo(state.x, state.y + 10)
      return p && p.left === next.left && p.top === next.top ? p : next
    })
  }, [state.x, state.y, text, parts, asked, error, sizeBump, access, confirmed])

  // «Spør …» opens on its question field, ready to be typed in. `autoFocus`
  // cannot do it: the bubble mounts hidden until it is measured (above), and
  // focusing inside a hidden box is a no-op — so the focus stayed on the pages,
  // and what the reader typed ran the viewer's one-key shortcuts instead. A
  // question that opens «Hva …» hid every annotation (H), and the answer then
  // kept as a comment was a mark nobody could see (2026-11-27).
  const askRef = useRef<HTMLInputElement>(null)
  const placed = pos !== null
  const awaitingQuestion = isAsk && asked === null && access !== null && access !== 'off'
  useEffect(() => {
    if (placed && awaitingQuestion) askRef.current?.focus()
  }, [placed, awaitingQuestion])

  // Esc and clicks outside dismiss the popover — the Lukk button must never
  // be the only way out (it once sat offscreen and trapped the bubble open).
  // Pinned, a click outside is reading elsewhere, not leaving: Esc still
  // closes it, and so does Lukk (issue #184).
  useDismissable(popRef, true, onClose, { outside: !pinned })
  const togglePin = (): void => {
    const next = !pinned
    setPinned(next)
    // Not kept yet: the answer is written with the pin when it lands
    if (kept) onPinConversation(conversationId, next)
  }

  // The panel's text-size preference applies here too (the body styles are
  // shared with .ai-assistant). Read once per popover — it opens and closes
  // constantly, so it always picks up the latest stored value.
  const [textScale] = useState(loadAiTextScale)

  return (
    <div
      className={`ai-quick${quickSize ? ' is-sized' : ''}`}
      ref={popRef}
      style={{
        ...(pos ?? { left: state.x, top: state.y, visibility: 'hidden' }),
        ...quickSizeStyle,
        ...({ '--ai-scale': textScale } as React.CSSProperties)
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="ai-quick-head"
        onPointerDown={(e) => {
          if (!pos) return
          dragRef.current = { dx: e.clientX - pos.left, dy: e.clientY - pos.top }
          try {
            ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
          } catch {
            /* synthetic events have no active pointer */
          }
          e.preventDefault()
        }}
        onPointerMove={(e) => {
          const d = dragRef.current
          if (!d) return
          draggedRef.current = true
          const el = popRef.current
          const w = el?.offsetWidth ?? 360
          const h = el?.offsetHeight ?? 200
          const topBound = draggableMinTop()
          setPos({
            left: Math.max(8, Math.min(e.clientX - d.dx, window.innerWidth - w - 8)),
            top: Math.max(topBound, Math.min(e.clientY - d.dy, window.innerHeight - h - 8))
          })
        }}
        onPointerUp={() => {
          dragRef.current = null
        }}
      >
        <IconSparkle size={14} />
        <span className="ai-quick-title">
          {restored
            ? restored.title
            : state.selection
            ? `${quickTitle(state.mode)}: «${state.selection.length > 42 ? `${state.selection.slice(0, 42)}…` : state.selection}»`
            : `${quickTitle(state.mode)} (${t('app.pageAbbrev')} ${state.pageNumber})`}
        </span>
        <button
          className={`ai-quick-pin${pinned ? ' is-on' : ''}`}
          title={t(pinned ? 'ai.unpinTip' : 'ai.pinTip')}
          aria-label={t(pinned ? 'ai.unpinTip' : 'ai.pinTip')}
          aria-pressed={pinned}
          // Not a drag of the header
          onPointerDown={(e) => e.stopPropagation()}
          onClick={togglePin}
        >
          <IconPin size={14} />
        </button>
      </div>
      {/* The snip stays visible outside the scrolling body, so the answer
          can be read against the figure it describes */}
      {isFigure && state.image && (
        <img
          className="ai-quick-figure"
          src={`data:${state.image.mediaType};base64,${state.image.dataBase64}`}
          alt={t('ai.imageAlt')}
          onLoad={() => setSizeBump((n) => n + 1)}
        />
      )}
      <div className="ai-quick-body">
        {access === 'off' && !restored ? (
          // The dead-man switch is on: say so instead of asking anything
          <div className="ai-quick-stage">
            <p>{t('ai.offNotice')}</p>
          </div>
        ) : isAsk && asked === null ? (
          <div className="ai-quick-ask">
            <input
              ref={askRef}
              type="text"
              value={question}
              placeholder={t('ai.askPlaceholder')}
              spellCheck={false}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (bubblesWhileTyping(e)) return // an app shortcut (find, save, zoom …)
                e.stopPropagation()
                if (e.key === 'Enter' && question.trim()) setAsked(question.trim())
                if (e.key === 'Escape') onClose()
              }}
            />
            <button
              className="ai-send"
              title={t('ai.sendTip')}
              disabled={!question.trim()}
              onClick={() => question.trim() && setAsked(question.trim())}
            >
              <IconSend size={15} />
            </button>
          </div>
        ) : access === 'confirm' && !confirmed && !restored ? (
          // «Bekreft før deling»: the request is staged, not sent — the
          // stage names the model and exactly what would ride along
          <div className="ai-quick-stage">
            {isAsk && <div className="ai-quick-question">{asked}</div>}
            <p>{confirmText}</p>
            <div className="ai-quick-stage-actions">
              <button className="btn-secondary" onClick={onClose}>
                {t('app.cancel')}
              </button>
              <button className="btn-primary" onClick={() => setConfirmed(true)}>
                {t('ai.confirmGo')}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Opened from its mark, the head already names it */}
            {isAsk && !restored && <div className="ai-quick-question">{asked}</div>}
            {usesDocument && (parts || text) ? (
              // While it streams: the chips that have arrived; settled: the
              // answer's own parts, which are the same parts
              <AssistantBody
                parts={parts ?? streamedAnswer(streamParts, streamCiteRef.current)}
                doc={state.document?.doc ?? null}
                onCitation={(c) => onCitation?.(c)}
              />
            ) : text ? (
              renderMarkdown(text)
            ) : error ? null : (
              <>
                <div className="ai-thinking">
                  {t('ai.thinking')}
                  {waited >= WAIT_HINT_S && ` · ${waited} s`}
                </div>
              </>
            )}
            {!done && (
              <AiWaitNote
                wait={wait}
                provider={askedOfRef.current?.provider}
                onStop={() => stopRef.current()}
                onRetry={retry}
              />
            )}
            {error && (
              <div className={errorClass(error.code)}>
                {errorText(error)}
                <UsageLimitAction code={error.code} />
                <RetryAction code={error.code} onRetry={retry} />
              </div>
            )}
          </>
        )}
      </div>
      <div className="ai-quick-actions">
        {excerptInfo && (
          <span className="ai-meta ai-excerpt-chip" title={t('ai.excerptTip')}>
            {t('ai.excerptChip', { included: excerptInfo.included, total: excerptInfo.total })}
          </span>
        )}
        {/* Reference lookup, critique and free-form questions attach the whole
            document — a label points at the selection, so say out loud that the
            full text went along (the excerpt chip covers the huge-document case) */}
        {wholeDoc && (
          <span className="ai-meta ai-excerpt-chip" title={t('ai.wholeDocTip')}>
            {t('ai.wholeDocChip')}
          </span>
        )}
        {fallbackModel && <FallbackChip model={fallbackModel} className="ai-meta" />}
        {meta && <span className="ai-meta">{meta}</span>}
        {onSaveComment && (
          <button
            className="btn-secondary"
            title={t(
              error
                ? 'ai.noAnswerTip'
                : !done
                  ? 'ai.busyTip'
                  : isFigure
                    ? 'ai.saveAsNoteTip'
                    : 'ai.saveAsCommentTip'
            )}
            disabled={!done || !!error || commentSaved}
            onClick={() => {
              // The answer's source chips go along as text — «[s. 4]» and the
              // passage under the answer — which the viewer draws as chips
              // again wherever it shows the comment (issue #168)
              onSaveComment(
                answerCommentWithSources(
                  parts ?? [{ text: finalRef.current, citations: [] }],
                  isAsk ? asked : null,
                  { pageAbbrev: t('app.pageAbbrev'), heading: t('ai.exportPassages') },
                  (c) => citationPage(c, state.document?.doc ?? null)
                )
              )
              setCommentSaved(true)
            }}
          >
            {t(commentSaved ? 'ai.commentSaved' : 'ai.saveAsComment')}
          </button>
        )}
        {/* The answer is already a conversation: this opens it in the panel,
            to go on asking — the bubble stays, as it did for «Send til chat» */}
        <button
          className="btn-secondary"
          title={t(kept ? 'ai.continueTip' : error ? 'ai.noAnswerTip' : 'ai.busyTip')}
          disabled={!kept}
          onClick={() => onContinueInChat(conversationId)}
        >
          {t('ai.sendToChat')}
        </button>
        <button className="btn-primary" onClick={onClose}>
          {t('app.close')}
        </button>
      </div>

      <span className="box-grip" title={t('bubble.resizeTip')} {...quickGrip} />
    </div>
  )
}
