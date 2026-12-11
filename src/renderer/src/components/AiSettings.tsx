// The key manager: every provider's API-key field stacked in one view, plus
// Azure's endpoint/deployment. Its own file because it is not part of the chat
// at all — Welcome.tsx shows it on the start screen, before any document is
// open, and the panel shows it as a full-surface takeover. Three props in, one
// config object out; it shares nothing with the conversation state.
//
// Keys never reach this component: it posts plaintext to the main process once
// on save and reads back only `hasKey` flags. Keep it that way — no key value
// may be held in renderer state beyond the field the user is typing into.
import { useEffect, useRef, useState } from 'react'
import type { AiAccessMode, AiConfigView, AiProviderId, FileError } from '../../../shared/types'
import { bridge } from '../bridge'
import { errorText, t, useLang } from '../i18n'
import { DEFAULT_AZURE_API_VERSION } from '../../../shared/defaults'
import {
  AI_PERSONALIZATION_IDENTITY_MAX,
  AI_PERSONALIZATION_INSTRUCTIONS_MAX,
  normalizeAiPersonalization
} from '../../../shared/ai-personalization'

/** The compat service menu's row for a URL that is no preset: a marker for
 *  the select, never stored */
const CUSTOM_ENDPOINT = 'custom'
import {
  compatPresets,
  DEFAULT_MODELS,
  KEY_CREATE_URLS,
  keyProviders,
  SPEND_CAP_LABELS,
  SPEND_CAP_URLS
} from './ai-models'

interface SettingsProps {
  config: AiConfigView
  onSaved(next: AiConfigView): void
  onClose(): void
}

/** What a provider asks of the reader before it can be used: one pasted key,
 *  a sign-in and no key at all, or an address and a model name on top of the
 *  key. The list is divided by it (Emil, 2026-11-27: with every field stacked
 *  in one column it was not clear why some providers had one field and others
 *  four, or which field belonged to which). */
const KINDS = ['key', 'plan', 'custom'] as const
type Kind = (typeof KINDS)[number]
const kindOf = (id: AiProviderId): Kind => (id === 'chatgpt' ? 'plan' : id === 'azure' || id === 'compat' ? 'custom' : 'key')

/** Key manager: every provider as a row that folds out, under a heading for
 *  what it needs. Folded, the list is a scan of what exists and what is set
 *  up; opened, a row holds what that provider takes. Model and reasoning
 *  effort are NOT here: they are picked from the header chip's menu in the
 *  chat. */
export function AiSettings({ config, onSaved, onClose }: SettingsProps): React.JSX.Element {
  useLang()
  const [keys, setKeys] = useState<Record<AiProviderId, string>>({
    anthropic: '',
    openai: '',
    chatgpt: '',
    azure: '',
    openrouter: '',
    gemini: '',
    xai: '',
    mistral: '',
    groq: '',
    compat: '',
    mock: ''
  })
  const [endpoint, setEndpoint] = useState(config.azure.endpoint)
  const [deployment, setDeployment] = useState(config.azure.deployment)
  const [apiVersion, setApiVersion] = useState(config.azure.apiVersion)
  const [compatUrl, setCompatUrl] = useState(config.compat.baseUrl)
  const compatUrlRef = useRef<HTMLInputElement>(null)
  /** «Annet endepunkt» picked while the URL field is still empty: the menu
   *  must show the pick at once, not only once something is typed (Emil,
   *  2026-10-13 — derived from the URL alone, the pick looked ignored) */
  const [customPicked, setCustomPicked] = useState(false)
  const [compatModel, setCompatModel] = useState(config.models.compat)
  const [access, setAccess] = useState<AiAccessMode>(config.access)
  // The standing personalization, as draft state like every other field here:
  // edited locally, sent trimmed on Save, discarded by Cancel — and the caps
  // are the same constants the load path enforces (shared/ai-personalization)
  const [persEnabled, setPersEnabled] = useState(normalizeAiPersonalization(config.personalization).enabled)
  const [persIdentity, setPersIdentity] = useState(normalizeAiPersonalization(config.personalization).identity)
  const [persInstructions, setPersInstructions] = useState(
    normalizeAiPersonalization(config.personalization).instructions
  )
  const resetPersonalization = (): void => {
    setPersEnabled(false)
    setPersIdentity('')
    setPersInstructions('')
  }
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [ollamaFound, setOllamaFound] = useState(false)
  // The ChatGPT row: the account as last known here (sign-out updates it in
  // place), the browser round-trip in flight, and a failure to show under it
  const [chatgptAccount, setChatgptAccount] = useState(config.chatgpt.account)
  const [chatgptWaiting, setChatgptWaiting] = useState(false)
  const [chatgptError, setChatgptError] = useState<FileError | null>(null)
  /** The rows folded out. All start folded: the fields live in this
   *  component's state, so folding a row loses nothing typed in it */
  const [open, setOpen] = useState<ReadonlySet<AiProviderId>>(new Set())
  const toggle = (id: AiProviderId): void =>
    setOpen((was) => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })

  // Auto-detection: when nothing is configured yet, one quiet probe of
  // Ollama's default port. no-cors on purpose — we only need "is something
  // listening", and an opaque response resolves in every context this
  // component runs in (file://, extension page, dev server) while a refused
  // connection rejects. Never runs against a configured setup.
  useEffect(() => {
    if (config.compat.baseUrl) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1500)
    fetch('http://localhost:11434/api/version', { mode: 'no-cors', signal: controller.signal })
      .then(() => {
        setOllamaFound(true)
        // The offer to use it is inside the row, so the row opens with it
        setOpen((was) => new Set(was).add('compat'))
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
    // mount-only probe; config.compat.baseUrl is fixed for this panel's lifetime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const save = async (): Promise<void> => {
    setSaving(true)
    setSaveError(null)
    const compatChanged =
      compatUrl.trim() !== config.compat.baseUrl || compatModel.trim() !== config.models.compat
    const patch: Parameters<typeof bridge.aiSetConfig>[0] = {
      // apiVersion '' = use the app's built-in default (placeholder shows it)
      azure: { endpoint: endpoint.trim(), deployment: deployment.trim(), apiVersion: apiVersion.trim() },
      compat: { baseUrl: compatUrl.trim() },
      models: { ...config.models, compat: compatModel.trim() },
      access
    }
    // Only send the personalization when THIS form changed it. The panel's
    // config is a snapshot from when it opened; another window may have edited
    // the texts since, and an unconditional full-object save would silently
    // put the older draft back (or erase what the other window typed).
    const storedPers = normalizeAiPersonalization(config.personalization)
    const draftPers = {
      enabled: persEnabled,
      identity: persIdentity.trim(),
      instructions: persInstructions.trim()
    }
    if (
      draftPers.enabled !== storedPers.enabled ||
      draftPers.identity !== storedPers.identity ||
      draftPers.instructions !== storedPers.instructions
    ) {
      patch.personalization = draftPers
    }
    for (const { id } of keyProviders()) {
      if (keys[id].trim()) (patch.keys ??= {})[id] = keys[id].trim()
    }
    try {
      let next = await bridge.aiSetConfig(patch)
      // If the active provider can't do real AI — it's the mock, or a real
      // provider still without a key — switch to the first real provider that now
      // has a key, so the chat is usable right after saving the very first key.
      // (mock's hasKey is always true, so it must be handled explicitly here or
      // saving a key while on the default mock provider would never switch away.
      // compat's hasKey means "endpoint + model configured", so an unconfigured
      // compat can never win this pick.)
      if (next.provider === 'mock' || !next.hasKey[next.provider]) {
        const first = keyProviders().find((p) => next.hasKey[p.id])?.id
        if (first) {
          next = await bridge.aiSetConfig({
            provider: first,
            models: { ...next.models, [first]: next.models[first] || DEFAULT_MODELS[first] || '' }
          })
        }
      }
      // A new key — or a changed compat endpoint — is the moment the live model
      // list becomes fetchable — refresh now so the model menu is current the
      // first time it opens. A failed listing is not a failed save: the config
      // already landed, and the menu keeps its previous snapshot.
      if (patch.keys || compatChanged) {
        try {
          next = await bridge.aiRefreshModels(true)
        } catch {
          /* the next menu open retries the listing */
        }
      }
      // The viewer caches the access mode for its menus (the AI section of the
      // selection menu, the snip shortcut) — tell it the config moved.
      window.dispatchEvent(new CustomEvent('pdfx:ai-config'))
      onSaved(next)
    } catch (err) {
      // A rejected IPC (or a failed model refresh) must not leave Save disabled
      // forever with no explanation — and must not look saved when it was not.
      setSaveError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  // Signing in IS the save for this provider: main has already switched to it,
  // so finish exactly like the save button (other edits in the form included)
  // and land in the chat, ready to ask.
  const chatgptLogin = async (): Promise<void> => {
    setChatgptError(null)
    setChatgptWaiting(true)
    const result = await bridge.aiChatgptLogin()
    setChatgptWaiting(false)
    if (!('ok' in result)) {
      setChatgptError(result)
      return
    }
    setChatgptAccount(result.config.chatgpt.account)
    await save()
  }

  const chatgptLogout = async (): Promise<void> => {
    const next = await bridge.aiChatgptLogout()
    setChatgptAccount(next.chatgpt.account)
    window.dispatchEvent(new CustomEvent('pdfx:ai-config'))
  }

  /** What a folded row says about itself: set up, or typed in and not saved */
  const statusOf = (id: AiProviderId): { text: string; pending?: boolean } | null => {
    const typed =
      keys[id].trim() !== '' ||
      (id === 'azure' &&
        (endpoint.trim() !== config.azure.endpoint ||
          deployment.trim() !== config.azure.deployment ||
          apiVersion.trim() !== config.azure.apiVersion)) ||
      (id === 'compat' && (compatUrl.trim() !== config.compat.baseUrl || compatModel.trim() !== config.models.compat))
    if (typed) return { text: t('ai.rowUnsaved'), pending: true }
    if (id === 'chatgpt') return chatgptAccount ? { text: t('ai.rowSignedIn') } : null
    if (!config.hasKey[id]) return null
    return { text: t(id === 'compat' || id === 'azure' ? 'ai.rowReady' : 'ai.rowKeySaved') }
  }

  // The plain-web preview cannot store keys at all — just say so
  if (!config.keysSupported) {
    return (
      <div className="ai-settings">
        <p className="ai-settings-note">{t('ai.calloutMock')}</p>
        <div className="ai-settings-actions">
          <button className="btn-secondary" onClick={onClose}>
            {t('app.cancel')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="ai-settings">
      {/* The dead-man switch first: what may be sent at all is decided before
          any key is entered. The hint doubles as the disclosure of WHAT an AI
          action sends — normally the whole document text. */}
      <div className="ai-field-group">
        <label className="ai-field">
          <span>{t('ai.accessTitle')}</span>
          <select value={access} onChange={(e) => setAccess(e.target.value as AiAccessMode)}>
            <option value="on">{t('ai.accessOn')}</option>
            <option value="confirm">{t('ai.accessConfirm')}</option>
            <option value="off">{t('ai.accessOff')}</option>
          </select>
        </label>
        <p className="ai-field-hint">{t('ai.accessHint')}</p>
      </div>
      {/* Standing personalization: the reader's own identity and response
          instructions, sent as user-level guidance under the app's
          system-level task, citation and language rules
          (shared/ai-personalization). Off keeps the texts but sends none of
          them; every field is ordinary draft state, so Save/Cancel behave
          exactly as for the keys above. */}
      <div className="ai-field-group">
        <div className="ai-settings-heading" role="heading" aria-level={3}>
          {t('ai.personalizationTitle')}
        </div>
        <label className="theme-menu-toggle">
          <span>{t('ai.personalizationEnable')}</span>
          <input
            type="checkbox"
            checked={persEnabled}
            disabled={saving}
            aria-describedby="ai-personalization-hint"
            onChange={(e) => setPersEnabled(e.target.checked)}
          />
        </label>
        <p className="ai-field-hint" id="ai-personalization-hint">
          {t('ai.personalizationHint')}
        </p>
        <label className="ai-field">
          <span>{t('ai.personalizationIdentity')}</span>
          <textarea
            value={persIdentity}
            rows={3}
            maxLength={AI_PERSONALIZATION_IDENTITY_MAX}
            placeholder={t('ai.personalizationIdentityPlaceholder')}
            readOnly={!persEnabled}
            disabled={saving}
            aria-describedby="ai-personalization-hint"
            onChange={(e) => setPersIdentity(e.target.value)}
          />
        </label>
        <label className="ai-field">
          <span>{t('ai.personalizationInstructions')}</span>
          <textarea
            value={persInstructions}
            rows={5}
            maxLength={AI_PERSONALIZATION_INSTRUCTIONS_MAX}
            placeholder={t('ai.personalizationInstructionsPlaceholder')}
            readOnly={!persEnabled}
            disabled={saving}
            aria-describedby="ai-personalization-hint"
            onChange={(e) => setPersInstructions(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn-secondary ai-personalization-reset"
          disabled={saving}
          onClick={resetPersonalization}
        >
          {t('ai.personalizationReset')}
        </button>
      </div>
      <div className="ai-settings-heading">{t('ai.keysTitle')}</div>
      <p className="ai-field-hint">
        {t('ai.keyCapHint')}{' '}
        {keyProviders()
          .filter(({ id }) => SPEND_CAP_URLS[id])
          .map(({ id }, i) => (
            <span key={id}>
              {i > 0 && ' · '}
              <a
                href="#"
                onClick={(e) => {
                  e.preventDefault()
                  bridge.openExternal(SPEND_CAP_URLS[id]!)
                }}
              >
                {SPEND_CAP_LABELS[id] ?? id}
              </a>
            </span>
          ))}
      </p>
      {KINDS.map((kind) => (
        <div className="ai-provider-kind" key={kind}>
          <div className="ai-provider-kind-head">
            <span>{t(`ai.kind_${kind}` as const)}</span>
            <span className="ai-provider-kind-needs">{t(`ai.kindNeeds_${kind}` as const)}</span>
          </div>
      {keyProviders().filter(({ id }) => kindOf(id) === kind).map(({ id, name }) => {
        const isOpen = open.has(id)
        const status = statusOf(id)
        const head = (
          <button
            type="button"
            className="ai-provider-head"
            aria-expanded={isOpen}
            onClick={() => toggle(id)}
          >
            <span className={`outline-chevron${isOpen ? ' expanded' : ''}`} aria-hidden="true">
              ›
            </span>
            <span className="ai-provider-name">{name}</span>
            {status && (
              <span className={`ai-provider-status${status.pending ? ' is-pending' : ''}`}>{status.text}</span>
            )}
          </button>
        )
        return id === 'chatgpt' ? (
          // Not a key: a sign-in. The explanation that matters (unofficial
          // route, ChatGPT's terms) is one short line; the rest is on hover.
          <div className="ai-field-group ai-provider" key={id} data-provider={id}>
            {head}
            {isOpen && (
            <div className="ai-provider-body">
            <div className="ai-field">
              {!config.chatgpt.supported ? (
                <span className="ai-field-hint">{t('ai.chatgptDesktopOnly')}</span>
              ) : chatgptAccount ? (
                <span className="ai-chatgpt-account">
                  {t(config.chatgpt.borrowed ? 'ai.chatgptBorrowed' : 'ai.chatgptSignedIn', { account: chatgptAccount })}
                  {' · '}
                  <a
                    href="#"
                    onClick={(e) => {
                      e.preventDefault()
                      void chatgptLogout()
                    }}
                  >
                    {t(config.chatgpt.borrowed ? 'ai.chatgptDisconnect' : 'ai.chatgptLogout')}
                  </a>
                </span>
              ) : (
                <button
                  className="btn-secondary"
                  disabled={chatgptWaiting || saving}
                  // The extension borrows the desktop app's sign-in
                  // (shared/native-host.ts); what that asks for is on hover
                  title={t(config.chatgpt.borrowed ? 'ai.chatgptBorrowTip' : 'ai.chatgptHintTip')}
                  onClick={() => void chatgptLogin()}
                >
                  {chatgptWaiting
                    ? t('ai.chatgptWaiting')
                    : t(config.chatgpt.borrowed ? 'ai.chatgptBorrow' : 'ai.chatgptLogin')}
                </button>
              )}
            </div>
            {config.chatgpt.supported && (
              <p className="ai-field-hint" title={t('ai.chatgptHintTip')}>
                {t('ai.chatgptHint')}
              </p>
            )}
            {chatgptError && <p className="ai-field-hint ai-field-error">{errorText(chatgptError)}</p>}
            </div>
            )}
          </div>
        ) : (
        <div className="ai-field-group ai-provider" key={id} data-provider={id}>
          {head}
          {isOpen && (
          <div className="ai-provider-body">
          <label className="ai-field">
            <span>{t('ai.keyLabel')}</span>
            <input
              type="password"
              value={keys[id]}
              placeholder={
                // compat's hasKey means "ready", not "key stored" — its key is
                // genuinely optional, so the field always says exactly that
                id === 'compat'
                  ? t('ai.keyOptional')
                  : config.hasKey[id]
                    ? t('ai.keySaved')
                    : t('ai.keyNew')
              }
              onChange={(e) => setKeys((k) => ({ ...k, [id]: e.target.value }))}
              spellCheck={false}
            />
          </label>
          {/* Each provider's doors, right where they are needed: create the key,
              then cap it. Azure has no create page — prose says where keys live. */}
          <p className="ai-field-hint">
            {id === 'azure' && <>{t('ai.azureKeyHint')} </>}
            {KEY_CREATE_URLS[id] && (
              <>
                <a
                  href="#"
                  onClick={(e) => {
                    e.preventDefault()
                    bridge.openExternal(KEY_CREATE_URLS[id]!)
                  }}
                >
                  {t('ai.keyCreate')}
                </a>
                {' · '}
              </>
            )}
            {SPEND_CAP_URLS[id] && (
              <a
                href="#"
                onClick={(e) => {
                  e.preventDefault()
                  bridge.openExternal(SPEND_CAP_URLS[id]!)
                }}
              >
                {t('ai.keyCap')}
              </a>
            )}
          </p>
          {id === 'azure' && (
            <>
              <label className="ai-field">
                <span>{t('ai.endpoint')}</span>
                <input
                  value={endpoint}
                  placeholder="https://…openai.azure.com"
                  onChange={(e) => setEndpoint(e.target.value)}
                  spellCheck={false}
                />
              </label>
              <label className="ai-field">
                <span>{t('ai.deployment')}</span>
                <input
                  value={deployment}
                  onChange={(e) => setDeployment(e.target.value)}
                  spellCheck={false}
                />
              </label>
              <label className="ai-field">
                <span>{t('ai.apiVersion')}</span>
                <input
                  value={apiVersion}
                  placeholder={DEFAULT_AZURE_API_VERSION}
                  onChange={(e) => setApiVersion(e.target.value)}
                  spellCheck={false}
                />
              </label>
            </>
          )}
          {id === 'compat' && (
            <>
              {/* The explanation ABOVE the fields: a reader holding an
                  OpenRouter/Gemini/Grok key should recognise this group before
                  meeting three unfamiliar inputs */}
              <p className="ai-field-hint">{t('ai.compatHint')}</p>
              {ollamaFound && !compatUrl.trim() && (
                <p className="ai-field-hint">
                  <a
                    href="#"
                    onClick={(e) => {
                      e.preventDefault()
                      setCompatUrl('http://localhost:11434/v1')
                    }}
                  >
                    {t('ai.ollamaDetected')}
                  </a>
                </p>
              )}
              <label className="ai-field">
                <span>{t('ai.compatPreset')}</span>
                {/* Prefills the URL field, nothing more — the field below stays
                    the single source of truth and is freely editable */}
                <select
                  value={
                    compatPresets().find((p) => p.url === compatUrl.trim())?.url ??
                    (customPicked || compatUrl.trim() ? CUSTOM_ENDPOINT : '')
                  }
                  onChange={(e) => {
                    // «Annet endepunkt» is a named row for the URL field
                    // itself (issue #35: the hint promised «or type your
                    // own», and a select cannot be typed into — readers
                    // found the field only by leaving the row unpicked).
                    // Picking it frees the field from a preset's URL and
                    // puts the cursor there.
                    if (e.target.value === CUSTOM_ENDPOINT) {
                      setCustomPicked(true)
                      if (compatPresets().some((p) => p.url === compatUrl.trim())) setCompatUrl('')
                      compatUrlRef.current?.focus()
                    } else {
                      setCustomPicked(false)
                      if (e.target.value) setCompatUrl(e.target.value)
                    }
                  }}
                >
                  <option value="">{t('ai.compatPresetPick')}</option>
                  {compatPresets().map((p) => (
                    <option key={p.url} value={p.url}>
                      {p.label}
                    </option>
                  ))}
                  <option value={CUSTOM_ENDPOINT}>{t('ai.compatCustom')}</option>
                </select>
              </label>
              <label className="ai-field">
                <span>{t('ai.baseUrl')}</span>
                <input
                  ref={compatUrlRef}
                  value={compatUrl}
                  placeholder="https://example.com/v1"
                  onChange={(e) => setCompatUrl(e.target.value)}
                  spellCheck={false}
                />
              </label>
              <label className="ai-field">
                <span>{t('ai.compatModelId')}</span>
                <input
                  value={compatModel}
                  placeholder={
                    // A service-appropriate example when a preset is picked —
                    // the id format differs per service (OpenRouter prefixes
                    // vendor/, Gemini doesn't, …), and a wrong-shaped guess is
                    // the likeliest way to stumble here
                    compatPresets().find((p) => p.url === compatUrl.trim())?.modelHint ??
                    t('ai.compatModelHint')
                  }
                  onChange={(e) => setCompatModel(e.target.value)}
                  spellCheck={false}
                />
              </label>
            </>
          )}
          </div>
          )}
        </div>
        )
      })}
        </div>
      ))}
      <p className="ai-settings-note">
        {t('ai.settingsNote')}
        {/* One sentence per storage mode, saying what actually protects the key
            here. Only the two modes that leave it unprotected on disk, or forget
            it on quit, are emphasised — the OS-keystore case is the quiet
            default and does not need to shout. */}
        {config.keyStorage === 'os-keystore' && t('ai.keyStoreOs')}
        {config.keyStorage === 'browser-nonextractable' && t('ai.keyStoreBrowser')}
        {config.keyStorage === 'session-only' && <strong>{t('ai.keyStoreSession')}</strong>}
        {config.keyStorage === 'plaintext' && <strong>{t('ai.keyStorePlain')}</strong>}
      </p>
      {saveError && (
        <p className="ai-field-hint ai-field-error" role="alert">
          {t('app.saveFailed', { error: saveError })}
        </p>
      )}
      <div className="ai-settings-actions">
        <button className="btn-secondary" onClick={onClose}>
          {t('app.cancel')}
        </button>
        <button className="btn-primary" disabled={saving} onClick={() => void save()}>
          {t('app.save')}
        </button>
      </div>
    </div>
  )
}
