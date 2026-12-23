// «Manage usage»: the way to ChatGPT's own usage page, where a plan's limits
// are seen and set. OpenAI asks for it near the model selector and as the first
// thing offered when a limit is reached
// (developers.openai.com/siwc/ui-ux-guidelines, read 2026-12-23).
import { bridge } from '../bridge'
import { t } from '../i18n'
import { CHATGPT_USAGE_URL } from './ai-models'

export function ManageChatgptUsage({ className }: { className: string }): React.JSX.Element {
  return (
    <button type="button" className={className} onClick={() => bridge.openExternal(CHATGPT_USAGE_URL)}>
      {t('ai.chatgptManage')}
    </button>
  )
}

/** Under a usage-limit failure, in the chat and in the selection bubble */
export function UsageLimitAction({ code }: { code: string | undefined }): React.JSX.Element | null {
  return code === 'ai-subscription-limit' ? <ManageChatgptUsage className="btn-secondary ai-error-action" /> : null
}
