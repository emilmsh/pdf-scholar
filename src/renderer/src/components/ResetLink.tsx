import { IconReset } from './icons'
import { t } from '../i18n'

/** The one shared shape of an option popover's reset affordance: a quiet text
 *  link that only exists while there is something to undo, so an untouched tool
 *  shows no extra chrome at all. */
export function ResetLink({ hidden, onClick }: { hidden: boolean; onClick(): void }): React.JSX.Element | null {
  if (hidden) return null
  return (
    <button className="tool-reset" onClick={onClick} title={t('tb.resetToolTip')}>
      <IconReset size={12} />
      {t('tb.resetTool')}
    </button>
  )
}
