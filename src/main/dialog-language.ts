import { app } from 'electron'
import { getState } from './storage'

/** The language main's own text speaks — native dialogs, and the page the
 *  ChatGPT sign-in hands the browser. The renderer's i18n cannot be reached
 *  from main, so the handful of strings main writes resolve the same language
 *  setting themselves — this is the one place that decision is made (mirrors
 *  resolveLanguage in the renderer's i18n.ts). */
export function dialogLanguage(): 'nb' | 'en' | 'zh' | 'tr' {
  const pref = getState().settings.language
  // A hand-edited/newer state file must fall through to the system, not reach
  // the callback page's HTML_LANG table as an unknown value.
  if (pref === 'nb' || pref === 'en' || pref === 'zh' || pref === 'tr') return pref
  const sys = app.getLocale().toLowerCase()
  if (sys.startsWith('nb') || sys.startsWith('nn') || sys.startsWith('no')) return 'nb'
  if (sys.startsWith('zh')) return 'zh'
  if (sys.startsWith('tr')) return 'tr'
  return 'en'
}
