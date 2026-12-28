// Every failure we can NAME, in one place: annotation writes (ENGINE_ERRORS)
// and AI requests (AI_ERRORS).
//
// main and shared cannot reach the renderer's i18n, so a recognised failure
// travels as a `code` and the renderer translates it (`errorText` in
// src/renderer/src/i18n.ts); the Norwegian `error` string stays as the fallback
// and as the log line. See the EngineErrorCode doc comment in ./types.
//
// This module is dependency-free ON PURPOSE. Three write paths import it — the
// desktop PDFium engine, the browser PDFium engine, and the incremental
// appender (pure Node, no WASM, deliberately) — and the appender must not pull
// @embedpdf into its bundle. Keeping the literals here is also what stops the
// three from describing the same failure three different ways: the appender
// used to carry its own private copies of "annotation not found" and "password
// protected", which is how they drifted out of the translated set.
import type { FileError } from './types'

export const ENGINE_ERRORS = {
  notFound: { code: 'annot-not-found', error: 'Fant ikke annotasjonen i filen' },
  noPosition: { code: 'annot-no-position', error: 'Annotasjonen har ingen posisjon' },
  noObjectNumber: {
    code: 'annot-no-object-number',
    error: 'Fikk ikke objektnummer for annotasjonen'
  },
  updateRejected: { code: 'annot-update-rejected', error: 'Oppdateringen ble avvist av motoren' },
  emptyStroke: { code: 'annot-empty-stroke', error: 'Streken er tom' },
  /** A pressure stroke's varying width could not be baked into the file's
   *  appearance stream. The annotation is not kept: a uniform stroke standing
   *  in for the calligraphy the user drew would be silent data loss. */
  pressureBakeFailed: {
    code: 'annot-pressure-bake',
    error: 'Fikk ikke lagret strekens trykkvariasjon i filen — streken ble ikke lagt til'
  },
  lineNoEndpoints: { code: 'annot-line-endpoints', error: 'Linjen mangler endepunkter' },
  /** A stamp with no image is nothing at all — an empty annotation the user
   *  could never see, select or remove. */
  stampNoImage: { code: 'annot-stamp-no-image', error: 'Stempelet mangler bilde' },
  /** No Widget annotation with that object number on that page. Distinct from
   *  `notFound`: the id may well name a real annotation — just not a form
   *  field — and "fant ikke annotasjonen" would send the user looking for a
   *  mark that is right there. */
  formFieldNotFound: { code: 'form-field-not-found', error: 'Fant ikke skjemafeltet i filen' },
  /** The field's /Ff carries bit 1 (ReadOnly). PDFium does NOT enforce it —
   *  measured: setting a value on such a field returns success and writes it —
   *  so the refusal has to live at this boundary rather than only in a UI that
   *  greys the field out. */
  formFieldReadOnly: {
    code: 'form-field-read-only',
    error: 'Feltet er skrivebeskyttet og kan ikke fylles ut'
  },
  /** The engine reported success and the field does not hold the value. That
   *  combination is real, not defensive: unchecking a radio button returns true
   *  while leaving /V alone (correct PDF semantics, dishonest return value). We
   *  read every field back and say so rather than pass the engine's ok along. */
  formFieldNotWritten: {
    code: 'form-field-not-written',
    error: 'Verdien ble ikke skrevet inn i skjemafeltet'
  },
  /** The type name is the diagnostic and cannot be reconstructed from a code,
   *  so it rides along in `error` the way the asymmetric counts do. */
  unknownType: (type: string): FileError => ({
    code: 'annot-unknown-type',
    error: `Ukjent annotasjonstype: ${type}`
  }),
  /** The file is encrypted and we have no password for it (yet). The renderer
   *  turns this into the unlock prompt rather than an error screen. */
  passwordProtected: { code: 'pdf-password-protected', error: 'PDF-en er passordbeskyttet' },
  /** A password was supplied and the document rejected it. Distinct from
   *  `passwordProtected` because the prompt must say "try again", not "this
   *  file is locked" — the user already knows it is locked. */
  passwordWrong: { code: 'pdf-password-wrong', error: 'Feil passord' },
  /** Printing routes through Chromium's own PDF plugin in a hidden window, and
   *  there is no way to hand it the password — it would sit there showing an
   *  unlock prompt nobody can see. Named so the user gets a sentence instead of
   *  a silent hang. */
  printEncrypted: {
    code: 'pdf-print-encrypted',
    error: 'Utskrift av passordbeskyttede dokumenter støttes ikke ennå — lagre en kopi uten passord først.'
  },
  /** An encrypted document too large for the WASM engine. The appender writes
   *  object bytes straight into the file and has no cipher, so unlike every
   *  other locked file this one cannot be annotated at all — saying "password
   *  protected" here would send the user off to unlock a file they already
   *  unlocked. Reading it works fine. */
  appendEncrypted: {
    code: 'append-encrypted',
    error:
      'Passordbeskyttede dokumenter av denne størrelsen kan leses, men ikke annoteres — endringen ble ikke lagret.'
  },
  /** A stamp (signature) in a file too large for the WASM engine. The appender
   *  writes annotation dictionaries by hand and has no image encoder, so the
   *  picture could never be embedded. Every other mark works at this size. */
  appendNoImage: {
    code: 'append-no-image',
    error:
      'Signaturer kan ikke settes inn i dokumenter over 150 MB ennå — alle andre merknader fungerer.'
  },
  /** Filling a form field in a file too large for the WASM engine. The appender
   *  can patch /V easily enough, but a field's value is only VISIBLE through an
   *  appearance stream laid out in the document's own font — which this writer
   *  has no way to build. A value nobody can see is worse than a refusal, the
   *  same reasoning as the stamp refusal above. */
  appendNoFormFill: {
    code: 'append-no-form-fill',
    error:
      'Skjemafelt kan ikke fylles ut i dokumenter over 150 MB ennå — alle andre merknader fungerer.'
  },
  /** The appender met a PDF construct it will not rewrite. The `detail` argument
   *  at the throw site says which one; it is logged, never shown. */
  appendUnsupported: {
    code: 'append-unsupported',
    error:
      'Dokumentet har en PDF-struktur som ikke støttes for direkte annotering ennå — endringen ble ikke lagret.'
  },
  /** A foreign annotation compressed into an object stream, in a file too large
   *  for the WASM engine — so neither write path can edit it. */
  appendObjStmEdit: {
    code: 'append-objstm-edit',
    error: 'Annotasjonen kan ikke endres i så store dokumenter ennå'
  },
  asymmetric: (models: number, objNums: number): FileError => ({
    code: 'annot-list-asymmetric',
    // The counts stay in the message: they are the diagnostic, and no
    // translated sentence can carry them without the renderer knowing them.
    error: `Annotasjonslisten er usymmetrisk (${models} vs ${objNums}) — kan ikke identifisere trygt`
  })
} as const satisfies Record<string, FileError | ((...a: never[]) => FileError)>

/** The AI request path's named failures. Same contract, `aierr.*` keys.
 *
 *  Three callers share these: the desktop IPC handler (src/main/ai.ts), the
 *  extension's own implementation (src/renderer/src/extension-ai.ts) and the
 *  provider core both call (src/shared/ai-chat.ts) — which cannot import i18n
 *  because it runs in Electron main AND in the extension page. */
export const AI_ERRORS = {
  /** The dead-man switch (AiConfig.access === 'off'): the transport refuses
   *  before any provider is contacted. Every aiChat implementation must check
   *  this FIRST — the renderer hiding its buttons is a courtesy, this is the
   *  guarantee that nothing leaves the machine while AI is switched off. */
  disabled: {
    code: 'ai-disabled',
    error: 'KI-funksjonene er slått av i KI-innstillingene, så ingen forespørsel ble sendt.'
  },
  keyMissing: {
    code: 'ai-key-missing',
    error: 'Ingen API-nøkkel er lagret for valgt leverandør. Åpne KI-innstillingene.'
  },
  keyUndecryptable: {
    code: 'ai-key-undecryptable',
    error:
      'Den lagrede API-nøkkelen kunne ikke dekrypteres. Legg den inn på nytt i KI-innstillingene.'
  },
  keySessionOnly: {
    code: 'ai-key-session-only',
    error:
      'Nøkkelen lagres bare for denne økta på denne maskinen (ingen nøkkelring tilgjengelig). Legg den inn på nytt i KI-innstillingene.'
  },
  /** Provider 'chatgpt' with no sign-in stored (or one this OS user cannot
   *  decrypt) — the remedy is the sign-in button, not a key field. */
  chatgptSignedOut: {
    code: 'ai-chatgpt-signed-out',
    error: 'Ikke logget inn med ChatGPT. Logg inn i KI-innstillingene.'
  },
  /** OpenAI said no, and not for a reason with a name of its own below: a
   *  policy, a region, this client. Its sentence rides along. */
  chatgptRefused: (detail: string): FileError => ({ code: 'ai-chatgpt-refused', error: detail }),
  /** This account, workspace or policy may not use its plan in other apps */
  chatgptNotEligible: (detail: string): FileError => ({ code: 'ai-chatgpt-not-eligible', error: detail }),
  /** The plan could not be checked just now; the sign-in is fine */
  chatgptUnavailable: (detail: string): FileError => ({ code: 'ai-chatgpt-unavailable', error: detail }),
  /** The plan does not serve the chosen model */
  chatgptNoModel: (detail: string): FileError => ({ code: 'ai-chatgpt-no-model', error: detail }),
  /** The refresh token was refused — revoked, expired, or signed out
   *  elsewhere. The stored bundle is dropped; signing in again fixes it. */
  chatgptSessionExpired: {
    code: 'ai-chatgpt-session-expired',
    error: 'ChatGPT-innloggingen er utløpt. Logg inn på nytt i KI-innstillingene.'
  },
  /** The extension's ChatGPT plan (borrowed through the desktop app, see
   *  shared/native-host.ts): the desktop app holds no sign-in, or its sign-in
   *  was refused — the remedy is signing in THERE, the extension cannot */
  chatgptDesktopSignedOut: {
    code: 'ai-chatgpt-desktop-signed-out',
    error: 'PDF Scholar på denne maskinen er ikke logget inn med ChatGPT. Logg inn i appens KI-innstillinger.'
  },
  /** No native host registered for this browser — the desktop app is not
   *  installed, has not been started since it was, or is the Store build */
  chatgptHostMissing: {
    code: 'ai-chatgpt-host-missing',
    error: 'Fant ikke PDF Scholar for skrivebordet på denne maskinen.'
  },
  /** The installed app speaks another version of the host protocol */
  chatgptHostOutdated: {
    code: 'ai-chatgpt-host-outdated',
    error: 'PDF Scholar for skrivebordet og utvidelsen har ulike versjoner. Oppdater begge.'
  },
  /** The host started and then failed — the detail rides along for the log */
  chatgptHostFailed: (detail: string): FileError => ({ code: 'ai-chatgpt-host-failed', error: detail }),
  /** The reader turned the plan on but did not allow the browser to start the
   *  desktop app (the optional nativeMessaging permission) */
  chatgptHostDenied: {
    code: 'ai-chatgpt-host-denied',
    error: 'Nettleseren fikk ikke lov til å kontakte PDF Scholar for skrivebordet.'
  },
  /** The plan's usage window is spent (subscription_sharing_usage_limit_exceeded).
   *  Unlike an API rate limit this is the SUBSCRIPTION's allowance, or a limit
   *  the reader set for this app — both are seen and changed in ChatGPT's own
   *  usage settings (CHATGPT_USAGE_URL); the provider wording rides along. */
  subscriptionLimit: (providerMessage: string): FileError => ({
    code: 'ai-subscription-limit',
    error: providerMessage
  }),
  azureUnconfigured: {
    code: 'ai-azure-unconfigured',
    error: 'Azure-endepunkt og deployment må fylles ut i KI-innstillingene.'
  },
  compatUnconfigured: {
    code: 'ai-compat-unconfigured',
    error: 'Base-URL og modell-id for det OpenAI-kompatible endepunktet må fylles ut i KI-innstillingene.'
  },
  /** A first-class service has its key but no model picked yet — the model
   *  list is live-fetched, so the fix is one click away in the model menu. */
  modelUnchosen: {
    code: 'ai-model-unchosen',
    error: 'Ingen modell er valgt for denne leverandøren ennå. Velg modell i modellmenyen.'
  },
  /** The fetch itself failed — nothing is listening, DNS failed, or (in the
   *  extension) the browser blocked the cross-origin call. The host and the
   *  runtime's own sentence ride in `error` for the log; the renderer shows
   *  its translation of the code. */
  endpointUnreachable: (host: string, detail: string): FileError => ({
    code: 'ai-endpoint-unreachable',
    error: `Fikk ikke kontakt med ${host} (${detail})`
  }),
  /** The endpoint answered but never produced anything we recognise as a
   *  Chat Completions stream or response — probably not an OpenAI-compatible
   *  API root (wrong path, a web page, a bare Ollama root without /v1). */
  endpointIncompatible: {
    code: 'ai-endpoint-incompatible',
    error: 'Endepunktet svarte, men ikke som et OpenAI-kompatibelt API (sjekk at base-URL-en peker på API-roten, vanligvis …/v1).'
  },
  /** The provider refused the request as too big for the model's context window.
   *  The provider's own wording is kept as `error` — it names the token counts,
   *  which is the only part worth reading in a log. */
  contextOverflow: (providerMessage: string): FileError => ({
    code: 'ai-context-overflow',
    error: providerMessage
  }),
  /** ONE request was bigger than the account's whole per-minute token budget
   *  («Request too large for <model> … on tokens per min (TPM): Limit 30000,
   *  Requested 214000»). Split from the rate limit below because the advice is
   *  opposite: waiting cannot help — the same request fails identically in a
   *  minute and tomorrow. The remedies are a smaller attachment (which the
   *  renderer now does by itself once it has learned the ceiling, see
   *  ai-token-limits.ts), a narrower question, or a higher usage tier. */
  requestTooLarge: (providerMessage: string): FileError => ({
    code: 'ai-request-too-large',
    error: providerMessage
  }),
  /** The provider refused over the ACCOUNT's rate limit, and the request
   *  itself would have fit — someone else's request (or the previous one) is
   *  holding the minute's budget. Waiting IS the remedy here, which is the
   *  whole reason this is a separate code from requestTooLarge above.
   *  Provider wording kept as `error`: it names the limit and the counts. */
  rateLimited: (providerMessage: string): FileError => ({
    code: 'ai-rate-limited',
    error: providerMessage
  }),
  /** The question carried an image and the model cannot read one. Named
   *  because the raw provider sentence is unusually unhelpful here —
   *  OpenRouter answers «No endpoints found that support image input» with an
   *  HTTP 404, which reads as "the model is gone" rather than "this model has
   *  no eyes". Raised two ways: up front when the catalogue already says the
   *  model is text-only, and from the rejection when it does not. The model id
   *  rides in `error` because the renderer's sentence cannot name it. */
  modelNoImages: (model: string): FileError => ({
    code: 'ai-model-no-images',
    error: `Modellen ${model} tar ikke imot bilder`
  }),
  /** The provider is up but this model is saturated (Gemini 503 "currently
   *  experiencing high demand", Anthropic 529 overloaded_error). Nothing about
   *  the request is wrong, which is exactly why the raw status is the wrong
   *  thing to show: the remedy is to wait or pick another model, and the user
   *  cannot read that out of a JSON dump. Provider wording kept in `error`. */
  modelOverloaded: (providerMessage: string): FileError => ({
    code: 'ai-model-overloaded',
    error: providerMessage
  }),
  /** The account has no money or no active plan behind it — OpenAI's
   *  insufficient_quota, Anthropic "credit balance is too low", xAI "your team
   *  doesn't have any credits", OpenRouter's 402. Distinct from a rate limit on
   *  purpose: waiting does not fix this one, and telling someone to wait when
   *  their card needs attention wastes their afternoon. */
  noCredit: (providerMessage: string): FileError => ({
    code: 'ai-no-credit',
    error: providerMessage
  }),
  refusal: {
    code: 'ai-refusal',
    error: 'Modellen avslo å svare på denne forespørselen (sikkerhetsfilter hos leverandøren).'
  },
  streamAborted: { code: 'ai-stream-aborted', error: 'Strømmen ble avbrutt uten fullført svar.' },
  /** No sign of life from the provider for the whole idle window (see
   *  AI_IDLE_TIMEOUT_MS in ai-chat.ts): a stalled or half-open connection —
   *  a region-blocked endpoint behind a VPN is the observed shape — used to
   *  hang the panel forever, because nothing timed out and Stop only sent a
   *  signal the stalled fetch never acted on. The remedy differs from a
   *  provider refusal: check the connection/VPN, then ask again. */
  timedOut: {
    code: 'ai-timed-out',
    error: 'Leverandøren svarte ikke i tide, så forespørselen ble avbrutt. Sjekk nettforbindelsen (og VPN-en, hvis du bruker en), og prøv igjen.'
  },
  providerUnknown: { code: 'ai-provider-unknown', error: 'Ukjent feil fra leverandøren.' },
  aborted: { code: 'ai-aborted', error: 'Avbrutt' }
} as const satisfies Record<string, FileError | ((...a: never[]) => FileError)>

/** The ChatGPT-plan sign-in (src/main/chatgpt-oauth.ts). Each one has its own
 *  remedy, which is why they are codes and not one "login failed". */
export const CHATGPT_LOGIN_ERRORS = {
  /** Web preview: the OAuth callback comes to a local port, and only the
   *  desktop can listen on one. */
  unsupported: {
    code: 'ai-chatgpt-login-unsupported',
    error: 'Innlogging med ChatGPT finnes bare i skrivebordsappen.'
  },
  /** Continuing with a known account, and another one was picked in the browser */
  otherAccount: {
    code: 'ai-chatgpt-login-other-account',
    error: 'Du valgte en annen ChatGPT-konto enn den du fortsatte med.'
  },
  /** Signed in, but without letting the app use the plan, which is all the
   *  sign-in is for here */
  planDeclined: {
    code: 'ai-chatgpt-login-plan-declined',
    error: 'PDF Scholar fikk ikke lov til å bruke ChatGPT-abonnementet.'
  },
  /** Five minutes without an answer from the browser, or the user said no */
  cancelled: { code: 'ai-chatgpt-login-cancelled', error: 'Innloggingen ble avbrutt eller tok for lang tid.' },
  /** Anything else — the provider's detail rides in `error` for the log */
  failed: (detail: string): FileError => ({ code: 'ai-chatgpt-login-failed', error: detail })
} as const satisfies Record<string, FileError | ((...a: never[]) => FileError)>

/** Files embedded in a document (src/shared/attachments.ts). Fragments under
 *  `atterr.*`, spliced into «Kunne ikke åpne vedlegget: …». */
export const ATTACHMENT_ERRORS = {
  /** Main's own check on the allow list. The UI offers only «Lagre» for these,
   *  so this firing means a caller tried anyway — and the check held. */
  blocked: {
    code: 'attach-blocked',
    error: 'filtypen kan inneholde programmer og åpnes ikke herfra'
  },
  /** The system has no program for the type (shell.openPath said so) */
  noApp: { code: 'attach-no-app', error: 'ingen app på maskinen åpner denne filtypen' },
  /** pdf.js found no embedded stream behind the entry */
  unreadable: { code: 'attach-unreadable', error: 'vedlegget kunne ikke leses ut av dokumentet' }
} as const satisfies Record<string, FileError>
