// What the guide and «Nytt i PDF Scholar» share: a line of their text with the
// buttons and keys named as this reader has them, and the modal's keyboard.
import { Fragment, useEffect } from 'react'
import { guideSpans } from '../../../shared/guide'
import type { GuideNames, GuideToken } from '../../../shared/guide'
import { t } from '../i18n'
import type { MsgKey } from '../i18n'
import { setKeyboardCaptured, shortcutLabel } from '../keymap'
import type { CommandId } from '../keymap'
import { isMac } from '../platform'

export const guideNames = (): GuideNames => ({
  ui: (key) => t(key as MsgKey),
  key: (command) => shortcutLabel(command as CommandId),
  mod: isMac ? '⌘' : 'Ctrl',
  unbound: t('keys.unbound')
})

export function Line({ tokens, names }: { tokens: readonly GuideToken[]; names: GuideNames }): React.JSX.Element {
  return (
    <>
      {guideSpans(tokens, names).map((s, i) =>
        s.style === 'ui' ? <strong key={i}>{s.text}</strong> : s.style === 'kbd' ? <kbd key={i}>{s.text}</kbd> : <Fragment key={i}>{s.text}</Fragment>
      )}
    </>
  )
}

/** No shortcut runs behind the dialog, and Esc closes it */
export function useModalKeys(onClose: () => void): void {
  useEffect(() => {
    setKeyboardCaptured(true)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      setKeyboardCaptured(false)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [onClose])
}
