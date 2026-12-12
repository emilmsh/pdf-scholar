// «Under panseret» — what every AI function sends, as it is sent (Emil,
// 2026-12-12). Opened from the AI settings, never in anyone's way: a reader
// who does not care never sees more than one line there. Read-only for now;
// the data behind it is ai-under-the-hood.ts.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { AiConfigView } from '../../../shared/types'
import { effectiveThinking } from '../../../shared/ai-provider-profile'
import { assembledSystem, documentTurns, DOC_ACK, DOC_PREAMBLE } from '../../../shared/ai-assembly'
import { bridge } from '../bridge'
import { t, useLang, type MsgKey } from '../i18n'
import {
  entryPieces,
  hoodEntries,
  lastAiRequest,
  onAiRequest,
  promptPath,
  type HoodEntry,
  type HoodId
} from '../ai-under-the-hood'
import { keyProviders, THINKING_LABELS } from './ai-models'

type Section = HoodId | 'settings' | 'last'

const PIECE_LABEL: Record<string, MsgKey> = {
  request: 'hood.pieceOwn',
  webSearch: 'hood.pieceWeb',
  quoteContract: 'hood.pieceQuote',
  languageRule: 'hood.pieceLanguage'
}
const PIECE_WHY: Record<string, MsgKey> = {
  webSearch: 'hood.whyWeb',
  quoteContract: 'hood.whyQuote',
  languageRule: 'hood.whyLanguage'
}

const providerName = (c: AiConfigView | null): string =>
  c ? (keyProviders().find((p) => p.id === c.provider)?.name ?? c.provider) : '…'

function Block({ label, why, text, locked }: { label: string; why?: string | undefined; text: string; locked?: boolean }): React.JSX.Element {
  return (
    <div className={`hood-block${locked ? ' is-locked' : ''}`}>
      <div className="hood-block-head" title={why}>
        <span className="hood-block-label">{label}</span>
        {locked && <span className="hood-block-tag">{t('hood.fixed')}</span>}
      </div>
      <pre className="hood-text">{text.replace(/^\n+/, '')}</pre>
    </div>
  )
}

function EntryView({ entry, config }: { entry: HoodEntry; config: AiConfigView }): React.JSX.Element {
  const path = promptPath(config.provider)
  const pieces = entryPieces(entry, path)
  const sends: string[] = [
    t(`hood.doc_${entry.document}` as const),
    entry.webSearch === 'composer'
      ? t('hood.webComposer')
      : entry.webSearch === 'off'
        ? t('hood.webOff')
        : t('hood.webAsk')
  ]
  if (entry.parsed) sends.push(t('hood.parsed'))
  return (
    <>
      <p className="hood-desc">{t(`hood.desc_${entry.id}` as const)}</p>
      <ul className="hood-sends">
        {sends.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <h3 className="keys-group-title">{t('hood.system')}</h3>
      {pieces.map((p) => (
        <Block
          key={p.kind}
          label={t(PIECE_LABEL[p.kind])}
          why={PIECE_WHY[p.kind] ? t(PIECE_WHY[p.kind]) : undefined}
          text={p.text}
          locked={p.kind !== 'request'}
        />
      ))}
      {entry.additions.length > 0 && (
        <>
          <h3 className="keys-group-title">{t('hood.additions')}</h3>
          {entry.additions.map((a) => (
            <Block key={a.when} label={t(a.when)} text={a.text} locked />
          ))}
        </>
      )}
      <h3 className="keys-group-title">{t('hood.message')}</h3>
      {entry.document === 'whole' && path !== 'anthropic' && path !== 'mock' && (
        <Block
          label={t('hood.docTurn')}
          why={t('hood.whyDocTurn')}
          text={`${DOC_PREAMBLE} ("‹${t('hood.slotTitle')}›"):\n\n‹${t('hood.slotDocument')}›\n\n— ${DOC_ACK}`}
          locked
        />
      )}
      {entry.document === 'whole' && path === 'anthropic' && <p className="hood-note">{t('hood.docAnthropic')}</p>}
      {entry.user !== null ? (
        <Block label={t('hood.messageApp')} text={entry.user} />
      ) : (
        <p className="hood-note">{t('hood.messageReader')}</p>
      )}
    </>
  )
}

function SettingsView({ config }: { config: AiConfigView | null }): React.JSX.Element {
  if (!config) return <p className="hood-note">…</p>
  const model = config.models[config.provider] ?? ''
  const level = effectiveThinking(config.provider, model, config.thinking)
  return (
    <>
      <p className="hood-desc">{t('hood.desc_settings')}</p>
      <dl className="hood-facts">
        <dt>{t('hood.provider')}</dt>
        <dd>{providerName(config)}</dd>
        <dt>{t('ai.model')}</dt>
        <dd>{model || '—'}</dd>
        <dt>{t('ai.reasoning')}</dt>
        <dd>{t(THINKING_LABELS[level])}</dd>
        <dt>{t('hood.temperature')}</dt>
        <dd>{t('hood.providerDefault')}</dd>
        <dt>{t('hood.webSearch')}</dt>
        <dd>{t('hood.webSummary')}</dd>
        <dt>{t('hood.sentWith')}</dt>
        <dd>{t('hood.sentWithText')}</dd>
      </dl>
    </>
  )
}

function LastView(): React.JSX.Element {
  const last = useSyncExternalStore(onAiRequest, lastAiRequest)
  if (!last) return <p className="hood-note">{t('hood.lastNone')}</p>
  const path = promptPath(last.provider ?? 'anthropic')
  const turns = documentTurns(last.req, path)
  const doc = last.req.document
  return (
    <>
      <p className="hood-desc">{t('hood.desc_last')}</p>
      <dl className="hood-facts">
        <dt>{t('hood.lastAt')}</dt>
        <dd>{new Date(last.at).toLocaleTimeString()}</dd>
        <dt>{t('hood.provider')}</dt>
        <dd>
          {last.provider ? (keyProviders().find((p) => p.id === last.provider)?.name ?? last.provider) : '…'}
          {last.model ? ` · ${last.model}` : ''}
        </dd>
        {last.images > 0 && (
          <>
            <dt>{t('hood.images')}</dt>
            <dd>{last.images}</dd>
          </>
        )}
      </dl>
      <h3 className="keys-group-title">{t('hood.system')}</h3>
      <Block label={t('hood.lastSystem')} text={assembledSystem(last.req, path)} />
      {doc && (
        <details className="hood-doc">
          <summary>
            {t('hood.lastDocument', { title: doc.title || '—', chars: doc.text.length.toLocaleString() })}
          </summary>
          <pre className="hood-text">{turns ? `${turns.user}\n\n— ${turns.assistant}` : doc.text}</pre>
        </details>
      )}
      <h3 className="keys-group-title">{t('hood.lastMessages')}</h3>
      {last.req.messages.map((m, i) => (
        <Block key={i} label={t(m.role === 'user' ? 'hood.roleUser' : 'hood.roleAssistant')} text={m.text} />
      ))}
    </>
  )
}

export default function AiUnderTheHood({ onClose }: { onClose(): void }): React.JSX.Element {
  const lang = useLang()
  const [section, setSection] = useState<Section>('chat')
  const [config, setConfig] = useState<AiConfigView | null>(null)
  useEffect(() => {
    let live = true
    void bridge.aiGetConfig().then((c) => live && setConfig(c))
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  // The texts follow the interface language (and the answer language it names)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const entries = useMemo(() => hoodEntries(), [config, lang])
  const entry = entries.find((e) => e.id === section)
  const nav = (id: Section, label: string): React.JSX.Element => (
    <button
      key={id}
      type="button"
      className={`hood-nav-item${section === id ? ' is-active' : ''}`}
      aria-current={section === id ? 'true' : undefined}
      onClick={() => setSection(id)}
    >
      {label}
    </button>
  )
  return createPortal(
    <div
      className="confirm-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="shortcuts-dialog hood-dialog" role="dialog" aria-modal="true" aria-label={t('hood.title')}>
        <div className="shortcuts-head">
          <div className="shortcuts-title-row">
            <h2 className="shortcuts-title">{t('hood.title')}</h2>
            <button className="shortcuts-close" onClick={onClose} aria-label={t('app.close')}>
              ✕
            </button>
          </div>
          <p className="ai-tools-intro">{t('hood.intro', { provider: providerName(config) })}</p>
        </div>
        <div className="hood-body">
          <nav className="hood-nav">
            <div className="hood-nav-group">{t('hood.groupPanel')}</div>
            {entries.filter((e) => e.group === 'panel').map((e) => nav(e.id, t(`hood.name_${e.id}` as const)))}
            <div className="hood-nav-group">{t('hood.groupBubble')}</div>
            {entries.filter((e) => e.group === 'bubble').map((e) => nav(e.id, t(`hood.name_${e.id}` as const)))}
            <div className="hood-nav-group">{t('hood.groupOther')}</div>
            {nav('settings', t('hood.name_settings'))}
            {nav('last', t('hood.name_last'))}
          </nav>
          <div className="hood-detail" data-section={section}>
            <h3 className="hood-detail-title">
              {t(`hood.name_${section}` as const)}
            </h3>
            {!config ? (
              // The rules depend on the provider: nothing until it is known,
              // rather than a moment of another provider's rules
              <p className="hood-note">…</p>
            ) : entry ? (
              <EntryView entry={entry} config={config} />
            ) : section === 'settings' ? (
              <SettingsView config={config} />
            ) : (
              <LastView />
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
