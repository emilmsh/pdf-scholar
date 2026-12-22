// «Under panseret» — what every AI function sends, as it is sent (Emil,
// 2026-12-12). Opened from the AI settings, never in anyone's way: a reader
// who does not care never sees more than one line there. The data behind it
// is ai-under-the-hood.ts; the reader's own versions of the texts are
// shared/ai-prompts.ts, kept by ai-prompts-store.ts. Only a function's own
// text can be changed — the rules the app reads its answers by stay fixed.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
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
import { defaultPrompt, promptBase } from '../ai'
import { onAiPromptsChange, readAiPrompts, writeAiPrompts } from '../ai-prompts-store'
import {
  defaultChangedSince,
  isDefault,
  OWN_MAX,
  PROMPT_MAX,
  withOverride,
  withOwn,
  EMPTY_PROMPTS,
  type AiPrompts,
  type PromptId
} from '../../../shared/ai-prompts'
import { OWN_HEADER } from '../../../shared/ai-assembly'
import { getLanguage } from '../i18n'

type Section = HoodId | 'own' | 'settings' | 'last'

const PIECE_LABEL: Record<string, MsgKey> = {
  request: 'hood.pieceOwn',
  own: 'hood.pieceOwnInstr',
  webSearch: 'hood.pieceWeb',
  quoteContract: 'hood.pieceQuote',
  languageRule: 'hood.pieceLanguage'
}
const PIECE_WHY: Record<string, MsgKey> = {
  own: 'hood.whyOwnInstr',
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

/** A text the reader may change: shown as sent, edited in place, saved only
 *  on «Lagre» — a half-typed prompt is never what leaves */
function EditableBlock({
  id,
  label,
  text,
  prompts,
  onDraft
}: {
  id: PromptId
  label: string
  text: string
  prompts: AiPrompts
  onDraft(open: boolean): void
}): React.JSX.Element {
  const [draft, setDraftState] = useState<string | null>(null)
  const setDraft = (v: string | null): void => {
    setDraftState(v)
    onDraft(v !== null)
  }
  const [showDefault, setShowDefault] = useState(false)
  const override = prompts.overrides[id]
  const lang = getLanguage()
  const changed = override ? defaultChangedSince(override, promptBase(id), lang) : false
  const save = (): void => {
    if (draft === null) return
    writeAiPrompts(withOverride(readAiPrompts(), id, draft, defaultPrompt(id), lang, promptBase(id)))
    setDraft(null)
  }
  const reset = (): void => {
    writeAiPrompts(withOverride(readAiPrompts(), id, '', defaultPrompt(id), lang))
    setDraft(null)
    setShowDefault(false)
  }
  return (
    <div className={`hood-block is-editable${override ? ' is-custom' : ''}`} data-prompt={id}>
      <div className="hood-block-head">
        <span className="hood-block-label">{label}</span>
        {override && <span className="hood-block-tag is-custom">{t('hood.custom')}</span>}
        <span className="hood-block-actions">
          {draft === null ? (
            <>
              {override && (
                <button type="button" className="hood-link" onClick={() => setShowDefault((v) => !v)}>
                  {t(showDefault ? 'hood.hideDefault' : 'hood.showDefault')}
                </button>
              )}
              {override && (
                <button type="button" className="hood-link" data-action="reset" onClick={reset}>
                  {t('hood.reset')}
                </button>
              )}
              <button type="button" className="hood-link" data-action="edit" onClick={() => setDraft(text)}>
                {t('hood.edit')}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="hood-link" onClick={() => setDraft(null)}>
                {t('app.cancel')}
              </button>
              <button type="button" className="hood-save" data-action="save" onClick={save}>
                {t('hood.save')}
              </button>
            </>
          )}
        </span>
      </div>
      {changed && draft === null && <p className="hood-note hood-changed">{t('hood.defaultChanged')}</p>}
      {draft === null ? (
        <pre className="hood-text">{text.replace(/^\n+/, '')}</pre>
      ) : (
        <>
          <textarea
            className="hood-edit"
            value={draft}
            maxLength={PROMPT_MAX}
            spellCheck={false}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                setDraft(null)
              } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                save()
              }
            }}
          />
          <p className="hood-note">{t('hood.editNote')}</p>
        </>
      )}
      {showDefault && draft === null && (
        <div className="hood-default">
          <div className="hood-block-label">{t('hood.defaultText')}</div>
          <pre className="hood-text">{defaultPrompt(id)}</pre>
        </div>
      )}
    </div>
  )
}

function OwnView({ prompts, onDraft }: { prompts: AiPrompts; onDraft(open: boolean): void }): React.JSX.Element {
  const [draft, setDraftState] = useState<string | null>(null)
  const setDraft = (v: string | null): void => {
    setDraftState(v)
    onDraft(v !== null)
  }
  const text = draft ?? prompts.own.text
  const on = prompts.own.on
  const save = (): void => {
    if (draft === null) return
    const clean = draft.trim()
    // Writing something switches them on; emptying the field switches off
    writeAiPrompts(withOwn(readAiPrompts(), { on: clean !== '' && (on || prompts.own.text.trim() === ''), text: draft }))
    setDraft(null)
  }
  return (
    <>
      <p className="hood-desc">{t('hood.desc_own')}</p>
      <label
        className="theme-menu-toggle ai-tools-row hood-own-switch"
        title={prompts.own.text.trim() === '' && draft === null ? t('hood.ownEmptyTip') : undefined}
      >
        <span className="ai-tools-text">
          <span className="ai-tools-name">{t('hood.ownSwitch')}</span>
          <span className="ai-tools-sub">{t(on ? 'hood.ownOnSub' : 'hood.ownOffSub')}</span>
        </span>
        <input
          type="checkbox"
          checked={on}
          disabled={prompts.own.text.trim() === '' && draft === null}
          onChange={(e) => writeAiPrompts(withOwn(readAiPrompts(), { on: e.target.checked, text: readAiPrompts().own.text }))}
        />
      </label>
      <textarea
        className="hood-edit hood-own"
        value={text}
        maxLength={OWN_MAX}
        placeholder={t('hood.ownPlaceholder')}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && draft !== null) {
            e.preventDefault()
            setDraft(null)
          } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            save()
          }
        }}
      />
      <div className="hood-own-foot">
        <span className="hood-note">
          {text.length.toLocaleString()} / {OWN_MAX.toLocaleString()}
        </span>
        <span className="hood-block-actions">
          {draft !== null && (
            <button type="button" className="hood-link" onClick={() => setDraft(null)}>
              {t('app.cancel')}
            </button>
          )}
          <button type="button" className="hood-save" data-action="save-own" disabled={draft === null} onClick={save}>
            {t('hood.save')}
          </button>
        </span>
      </div>
      <p className="hood-note">{t('hood.ownWhere')}</p>
      <Block label={t('hood.ownHeader')} why={t('hood.whyOwnInstr')} text={`${OWN_HEADER}‹${t('hood.slotOwn')}›\n---`} locked />
    </>
  )
}

function EntryView({
  entry,
  config,
  prompts,
  onDraft
}: {
  entry: HoodEntry
  config: AiConfigView
  prompts: AiPrompts
  onDraft(open: boolean): void
}): React.JSX.Element {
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
  if (entry.own && prompts.own.on) sends.push(t('hood.sendsOwn'))
  if (!entry.own && !isDefault(prompts)) sends.push(t('hood.searchFixed'))
  return (
    <>
      <p className="hood-desc">{t(`hood.desc_${entry.id}` as const)}</p>
      <ul className="hood-sends">
        {sends.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <h3 className="keys-group-title">{t('hood.system')}</h3>
      {pieces.map((p) =>
        p.kind === 'request' && entry.edit?.where === 'system' ? (
          <EditableBlock key={p.kind} id={entry.edit.id} label={t(PIECE_LABEL[p.kind])} text={p.text} prompts={prompts} onDraft={onDraft} />
        ) : (
          <Block
            key={p.kind}
            label={t(p.kind === 'request' && entry.edit === null && entry.id !== 'search' ? 'hood.pieceChat' : PIECE_LABEL[p.kind])}
            why={PIECE_WHY[p.kind] ? t(PIECE_WHY[p.kind]) : p.kind === 'request' && !entry.edit ? t(entry.id === 'search' ? 'hood.whySearchSystem' : 'hood.whyChatSystem') : undefined}
            text={p.kind === 'own' ? p.text.slice(OWN_HEADER.length).replace(/\n---$/, '') : p.text}
            locked={p.kind !== 'request' && p.kind !== 'own'}
          />
        )
      )}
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
      {entry.user !== null && entry.edit?.where === 'user' ? (
        <EditableBlock id={entry.edit.id} label={t('hood.messageApp')} text={entry.user} prompts={prompts} onDraft={onDraft} />
      ) : entry.user !== null ? (
        <Block label={t('hood.messageApp')} text={entry.user} />
      ) : (
        <p className="hood-note">{t('hood.messageReader')}</p>
      )}
      {entry.userFixed !== '' && <Block label={t('hood.pieceLanguage')} why={t('hood.whyLanguage')} text={entry.userFixed} locked />}
      {entry.id === 'annotations' && <p className="hood-note">{t('hood.annotationsEdit')}</p>}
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
  const prompts = useSyncExternalStore(onAiPromptsChange, readAiPrompts)
  const [confirmReset, setConfirmReset] = useState(false)
  // A text being edited is never thrown away by a stray click: leaving it
  // (another function, the ✕, Esc outside the editor) asks first, and a
  // click beside the dialog does nothing while it is open
  const drafting = useRef(false)
  const onDraft = useCallback((open: boolean) => {
    drafting.current = open
  }, [])
  const mayLeave = (): boolean => !drafting.current || window.confirm(t('hood.discardDraft'))
  const close = (): void => {
    if (!mayLeave()) return
    drafting.current = false
    onClose()
  }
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
      // Inside an editor Esc belongs to the editor: it cancels that draft
      if (e.target instanceof Element && e.target.closest('.hood-edit')) return
      e.preventDefault()
      e.stopPropagation()
      closeRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  const closeRef = useRef(close)
  closeRef.current = close
  // The texts follow the interface language (and the answer language it names)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const entries = useMemo(() => hoodEntries(), [config, lang, prompts])
  const entry = entries.find((e) => e.id === section)
  const mark = (id: Section): string => {
    if (id === 'own') return prompts.own.on ? t('hood.on') : ''
    const e = entries.find((x) => x.id === id)
    return e?.edit && prompts.overrides[e.edit.id] ? t('hood.custom') : ''
  }
  const nav = (id: Section, label: string): React.JSX.Element => (
    <button
      key={id}
      type="button"
      className={`hood-nav-item${section === id ? ' is-active' : ''}`}
      aria-current={section === id ? 'true' : undefined}
      onClick={() => {
        if (id === section || !mayLeave()) return
        drafting.current = false
        setSection(id)
      }}
    >
      {label}
      {mark(id) && <span className="hood-nav-mark">{mark(id)}</span>}
    </button>
  )
  return createPortal(
    <div
      className="confirm-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !drafting.current) onClose()
      }}
    >
      <div className="shortcuts-dialog hood-dialog" role="dialog" aria-modal="true" aria-label={t('hood.title')}>
        <div className="shortcuts-head">
          <div className="shortcuts-title-row">
            <h2 className="shortcuts-title">{t('hood.title')}</h2>
            <button className="shortcuts-close" onClick={close} aria-label={t('app.close')}>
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
            {nav('own', t('hood.name_own'))}
            {nav('settings', t('hood.name_settings'))}
            {nav('last', t('hood.name_last'))}
            <div className="hood-nav-foot">
              {confirmReset ? (
                <div className="hood-reset-confirm">
                  <p>{t('hood.resetAllConfirm')}</p>
                  <button
                    type="button"
                    className="hood-save is-danger"
                    data-action="reset-all"
                    onClick={() => {
                      writeAiPrompts(EMPTY_PROMPTS)
                      setConfirmReset(false)
                    }}
                  >
                    {t('hood.resetAll')}
                  </button>
                  <button type="button" className="hood-link" onClick={() => setConfirmReset(false)}>
                    {t('app.cancel')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="hood-link"
                  data-action="reset-all-ask"
                  disabled={isDefault(prompts) && prompts.own.text.trim() === ''}
                  onClick={() => setConfirmReset(true)}
                >
                  {t('hood.resetAll')}
                </button>
              )}
            </div>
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
              <EntryView key={entry.id} entry={entry} config={config} prompts={prompts} onDraft={onDraft} />
            ) : section === 'own' ? (
              <OwnView prompts={prompts} onDraft={onDraft} />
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
