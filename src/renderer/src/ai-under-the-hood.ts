// «Under panseret» (Emil, 2026-12-12): every request the AI functions send,
// shown as it is sent — the function's own instructions, the fixed rules the
// provider path adds around them, what rides along, and the last request this
// window sent. Read-only: nothing here changes what leaves.
//
// The texts come from the SAME builders the functions call (ai.ts) and the
// SAME assembly the provider paths use (systemPieces in shared/ai-assembly.ts), so
// the page cannot drift from the requests. The last request is held in memory
// in this window only: it carries the document's text, so it is never written
// anywhere, and keys and headers never reach it.
import type { AiChatRequest, AiChatResult, AiProviderId, AiWebSearchMode } from '../../shared/types'
import { promptPath, systemPieces, type PromptPiece, type PromptPath } from '../../shared/ai-assembly'
import { CONVERSATION_RULES } from '../../shared/conversation-context'
import { FILE_RULES } from '../../shared/file-context'
import {
  annotationsDefaultQuestion,
  annotationsQuestion,
  askSystem,
  askUserMessage,
  chatLanguageRule,
  chatSystem,
  critiqueSystem,
  excerptSystemNote,
  explainSystem,
  explainUserMessage,
  figureSystem,
  figureUserMessage,
  quickLanguageRule,
  referenceSystem,
  referenceUserMessage,
  scannedPagesNote,
  semanticSearchPrompt,
  summaryPrompt
} from './ai'
import { bridge } from './bridge'
import { t, type MsgKey } from './i18n'

export type HoodId =
  | 'chat'
  | 'summary'
  | 'annotations'
  | 'search'
  | 'explain'
  | 'simplify'
  | 'ask'
  | 'critique'
  | 'figure'
  | 'reference'

/** What rides along with a function's request */
export type HoodDocument = 'whole' | 'context' | 'none'

/** An addition the app makes to a function's system prompt only in some
 *  cases, shown with the case */
export interface HoodAddition {
  when: MsgKey
  text: string
}

export interface HoodEntry {
  id: HoodId
  group: 'panel' | 'bubble'
  /** The function's own system prompt, as the current language builds it */
  system: string
  additions: HoodAddition[]
  /** The request's text when the app writes it (a chip, the summary button);
   *  null when it is the reader's own question */
  user: string | null
  languageRule: string
  document: HoodDocument
  /** The web-search mode the function sends: the composer's globe for the
   *  chat, fixed for the rest */
  webSearch: AiWebSearchMode | 'composer'
  /** The function's answer is read by the app, so its wording carries weight */
  parsed: boolean
}

/** Placeholders for what the reader supplies, shown in ‹ › */
const slot = (key: MsgKey): string => `‹${t(key)}›`

/** Every function, in the order the page lists them */
export function hoodEntries(): HoodEntry[] {
  const page = slot('hood.slotPage') as unknown as number
  const selection = slot('hood.slotSelection')
  const context = slot('hood.slotContext')
  const panelAdditions: HoodAddition[] = [
    { when: 'hood.whenExcerpt', text: excerptSystemNote() },
    { when: 'hood.whenScanned', text: scannedPagesNote([page]) },
    { when: 'hood.whenConversations', text: `\n\n${CONVERSATION_RULES}\n\n‹…›` },
    { when: 'hood.whenFiles', text: `\n\n${FILE_RULES}\n\n‹…›` }
  ]
  const excerpt: HoodAddition[] = [{ when: 'hood.whenExcerpt', text: excerptSystemNote() }]
  return [
    {
      id: 'chat',
      group: 'panel',
      system: chatSystem(),
      additions: panelAdditions,
      user: null,
      languageRule: chatLanguageRule(),
      document: 'whole',
      webSearch: 'composer',
      parsed: false
    },
    {
      id: 'summary',
      group: 'panel',
      system: chatSystem(),
      additions: panelAdditions,
      user: summaryPrompt(),
      languageRule: chatLanguageRule(),
      document: 'whole',
      webSearch: 'composer',
      parsed: false
    },
    {
      id: 'annotations',
      group: 'panel',
      system: chatSystem(),
      additions: panelAdditions,
      user: annotationsQuestion(annotationsDefaultQuestion(), slot('hood.slotAnnotations')),
      languageRule: chatLanguageRule(),
      document: 'whole',
      webSearch: 'composer',
      parsed: false
    },
    {
      id: 'search',
      group: 'panel',
      // The chat's own system prompt byte for byte: the two share the
      // provider's prompt cache (PdfViewer.tsx, runSemanticSearch)
      system: chatSystem(),
      additions: excerpt,
      user: semanticSearchPrompt(slot('hood.slotQuery')),
      languageRule: chatLanguageRule(),
      document: 'whole',
      webSearch: 'off',
      parsed: true
    },
    {
      id: 'explain',
      group: 'bubble',
      system: explainSystem('explain'),
      additions: excerpt,
      user: explainUserMessage(selection, page, context),
      languageRule: quickLanguageRule('explain'),
      document: 'context',
      webSearch: 'ask',
      parsed: false
    },
    {
      id: 'simplify',
      group: 'bubble',
      system: explainSystem('simplify'),
      additions: excerpt,
      user: explainUserMessage(selection, page, context),
      languageRule: quickLanguageRule('simplify'),
      document: 'context',
      webSearch: 'ask',
      parsed: false
    },
    {
      id: 'ask',
      group: 'bubble',
      system: askSystem(),
      additions: excerpt,
      user: askUserMessage(slot('hood.slotQuestion'), selection, page, context),
      languageRule: quickLanguageRule('ask'),
      document: 'whole',
      webSearch: 'ask',
      parsed: false
    },
    {
      id: 'critique',
      group: 'bubble',
      system: critiqueSystem(),
      additions: excerpt,
      user: explainUserMessage(selection, page, context),
      languageRule: quickLanguageRule('critique'),
      document: 'whole',
      webSearch: 'ask',
      parsed: false
    },
    {
      id: 'figure',
      group: 'bubble',
      system: figureSystem(),
      additions: [],
      user: figureUserMessage(page, context),
      languageRule: quickLanguageRule('figure'),
      document: 'none',
      webSearch: 'ask',
      parsed: false
    },
    {
      id: 'reference',
      group: 'bubble',
      system: referenceSystem(),
      additions: excerpt,
      user: referenceUserMessage(selection, page, context),
      languageRule: quickLanguageRule('reference'),
      document: 'whole',
      webSearch: 'ask',
      parsed: false
    }
  ]
}

/** The pieces a provider path sends for an entry, as the transport assembles
 *  them: the function's prompt first, then the fixed rules. The chat's
 *  web-search hint is shown as the composer's globe is set to «ask». */
export function entryPieces(entry: HoodEntry, path: PromptPath): PromptPiece[] {
  const req: AiChatRequest = {
    requestId: 0,
    system: entry.system,
    messages: [],
    document: entry.document === 'whole' ? { title: '', text: '' } : null,
    webSearch: entry.webSearch === 'composer' ? 'ask' : entry.webSearch,
    languageRule: entry.languageRule
  }
  return systemPieces(req, path)
}

export { promptPath }

// ---------- The last request this window sent ----------

export interface LoggedRequest {
  at: number
  /** The request as sent, with each image replaced by its count */
  req: AiChatRequest
  images: number
  provider: AiProviderId | null
  model: string
}

let last: LoggedRequest | null = null
const listeners = new Set<() => void>()

export function lastAiRequest(): LoggedRequest | null {
  return last
}

export function onAiRequest(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** Send a chat request and keep it as this window's last one. Every AI
 *  function goes through here, never bridge.aiChat directly. */
export function sendAiChat(req: AiChatRequest): Promise<AiChatResult> {
  let images = 0
  const shown: AiChatRequest = {
    ...req,
    messages: req.messages.map((m) => {
      images += m.images?.length ?? 0
      const { images: _dropped, ...rest } = m
      return rest
    })
  }
  const entry: LoggedRequest = { at: Date.now(), req: shown, images, provider: null, model: '' }
  last = entry
  for (const cb of listeners) cb()
  // Which provider and model took it: the config as it stands as it is sent
  void bridge
    .aiGetConfig()
    .then((c) => {
      if (last !== entry) return
      last = { ...entry, provider: c.provider, model: c.models[c.provider] ?? '' }
      for (const cb of listeners) cb()
    })
    .catch(() => undefined)
  return bridge.aiChat(req)
}
