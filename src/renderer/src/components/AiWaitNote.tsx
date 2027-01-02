// The line under an answer being waited for, and the way to ask again under
// one that failed. Shared by the chat panel and the selection bubble.
import type { AiProviderId, FileError } from '../../../shared/types'
import { WAIT_HINT_S } from '../ai'
import { t } from '../i18n'
import type { AiWait } from '../hooks/useAiWait'
import { providerLabels } from './ai-models'

export function AiWaitNote({
  wait,
  provider,
  onStop,
  onRetry
}: {
  wait: AiWait
  provider: AiProviderId | undefined
  onStop: () => void
  onRetry: () => void
}): React.JSX.Element | null {
  if (wait.silent) {
    const seconds = String(wait.silent)
    // The reader's own address: most likely a model that is still reading, and
    // asking it again would only start it over
    const own = provider === 'compat'
    const name = providerLabels().find((p) => p.id === provider)?.label ?? ''
    return (
      <div className="ai-wait-note ai-wait-silent" role="status">
        {own ? t('ai.silentOwn', { seconds }) : t('ai.silentHosted', { name, seconds })}
        <div className="ai-wait-actions">
          <button className="btn-secondary" onClick={onStop}>
            {t('ai.stopTip')}
          </button>
          {!own && (
            <button className="btn-secondary" onClick={onRetry}>
              {t('ai.retry')}
            </button>
          )}
        </div>
      </div>
    )
  }
  if (wait.waited < WAIT_HINT_S) return null
  return <div className="ai-wait-note">{t(wait.alive ? 'ai.aliveNote' : 'ai.slowFirstWord')}</div>
}

/** Failures the same question may well get past, asked once more */
const WORTH_RETRYING = new Set<FileError['code']>([
  'ai-aborted',
  'ai-no-response',
  'ai-stream-aborted',
  'ai-endpoint-unreachable',
  'ai-model-overloaded'
])

export function RetryAction({
  code,
  onRetry
}: {
  code: FileError['code']
  onRetry: () => void
}): React.JSX.Element | null {
  if (!WORTH_RETRYING.has(code)) return null
  return (
    <button className="btn-secondary ai-error-action ai-retry" title={t('ai.retryTip')} onClick={onRetry}>
      {t('ai.retry')}
    </button>
  )
}

/** Stopped by the reader reads as a plain line, not as something gone wrong */
export const errorClass = (code: FileError['code']): string => (code === 'ai-aborted' ? 'ai-error ai-stopped' : 'ai-error')

/** What had been written when an answer ended early is kept above the reason -
 *  except when the provider withdrew it */
export const keepsPartial = (code: FileError['code']): boolean => code !== 'ai-refusal'
