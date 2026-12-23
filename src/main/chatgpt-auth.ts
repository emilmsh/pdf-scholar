// The desktop app's half of «Sign in with ChatGPT»: the system browser, the
// pages it lands on afterwards, and which account to ask for. The OAuth flow
// itself is chatgpt-oauth.ts (no Electron, so it can be tested whole).
//
// The sign-in is desktop only: OpenAI sends the browser back to a port on
// 127.0.0.1, and an extension page cannot listen on one. It borrows this
// sign-in through the native host instead (src/main/native-host.ts,
// docs/PLATFORMS.md §25).
//
// Tokens never reach the renderer: chatgpt-store.ts seals them with
// safeStorage exactly like an API key.
import { shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { signIn, rememberAccount, type CallbackPage, type ChatgptClient, type SignInResult } from './chatgpt-oauth'
import { dialogLanguage } from './dialog-language'
import { getState, saveState } from './storage'

/** The pages the browser lands on after the sign-in, in the app's language
 *  (the same setting main's native dialogs follow) */
function callbackStrings(lang: 'nb' | 'en' | 'zh'): Record<CallbackPage, { title: string; body: string }> {
  if (lang === 'nb') {
    return {
      cancelled: { title: 'Innloggingen ble avbrutt', body: 'Du kan lukke denne fanen og prøve igjen fra PDF Scholar.' },
      invalid: { title: 'Ugyldig innlogging', body: 'Svaret fra OpenAI hørte ikke til denne innloggingen.' },
      signedIn: { title: 'Logget inn', body: 'Du kan lukke denne fanen og gå tilbake til PDF Scholar.' },
      failed: { title: 'Innloggingen ble ikke fullført', body: 'Gå tilbake til PDF Scholar for å se hva som gikk galt.' }
    }
  }
  if (lang === 'zh') {
    return {
      cancelled: { title: '登录已取消', body: '您可以关闭此标签页，然后在 PDF Scholar 中重试。' },
      invalid: { title: '登录无效', body: '来自 OpenAI 的响应不属于此次登录。' },
      signedIn: { title: '已登录', body: '您可以关闭此标签页并返回 PDF Scholar。' },
      failed: { title: '登录未完成', body: '请返回 PDF Scholar 查看原因。' }
    }
  }
  return {
    cancelled: { title: 'Sign-in cancelled', body: 'You can close this tab and try again from PDF Scholar.' },
    invalid: { title: 'Invalid sign-in', body: 'The response from OpenAI did not belong to this sign-in.' },
    signedIn: { title: 'Signed in', body: 'You can close this tab and return to PDF Scholar.' },
    failed: { title: 'Sign-in not completed', body: 'Return to PDF Scholar to see what went wrong.' }
  }
}

const HTML_LANG = { nb: 'nb', en: 'en', zh: 'zh-Hans' } as const

const page = (kind: CallbackPage): string => {
  const lang = dialogLanguage()
  const { title, body } = callbackStrings(lang)[kind]
  return (
    `<!doctype html><html lang="${HTML_LANG[lang]}"><meta charset="utf-8"><title>${title}</title>` +
    `<body style="font:16px system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;color:#222">` +
    `<h1 style="font-size:1.25rem">${title}</h1><p>${body}</p></body></html>`
  )
}

const setClient = (patch: Partial<ChatgptClient>): void => {
  const state = getState()
  state.chatgptClient = { ...state.chatgptClient, ...patch }
  saveState()
}

/** The pending sign-in, so a second click restarts instead of colliding */
let pending: AbortController | null = null

/** Run the whole browser sign-in. `account`: the client id of a known account,
 *  'new' for another one, nothing for the one last used (or a first one). */
export async function loginChatgpt(account?: string): Promise<SignInResult> {
  pending?.abort()
  const mine = (pending = new AbortController())
  // This host's id is made once and saved BEFORE the first sign-in: it is what
  // tells OpenAI that a later sign-in comes from the same place
  if (!getState().chatgptClient.hostId) setClient({ hostId: `urn:uuid:${randomUUID()}` })
  const { hostId, accounts } = getState().chatgptClient
  const known =
    account === 'new' ? null : ((account ? accounts.find((a) => a.clientId === account) : accounts[0]) ?? null)
  const result = await signIn({
    hostId,
    account: known,
    openBrowser: (url) => void shell.openExternal(url),
    page,
    signal: mine.signal
  })
  if (pending === mine) pending = null
  // A failure can have issued a client id too, and the next try must use it
  if (result.registration) setClient({ accounts: rememberAccount(getState().chatgptClient.accounts, result.registration) })
  return result
}

/** The old sign-in was found and dropped, or a new one has replaced it */
export const setChatgptMoved = (moved: boolean): void => {
  if ((getState().chatgptClient.moved === true) !== moved) setClient({ moved })
}
