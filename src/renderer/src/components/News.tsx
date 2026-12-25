// «Nytt i PDF Scholar»: what each version brought, from the gear menu and the
// library's footer, and the notice that a LARGER update leaves once — never
// after a small one, never on a new install (Emil, 2026-12-25). The text is
// src/news/<lang>.md. Hosted once per window (App.tsx, ExtensionApp.tsx).
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import en from '../../../news/en.md?raw'
import nb from '../../../news/nb.md?raw'
import { newsFor, noticesSince, parseNews } from '../../../shared/news'
import { RELEASES_LIST_URL } from '../../../shared/update-channel'
import { bridge, isExtension } from '../bridge'
import { t, useLang } from '../i18n'
import type { Lang } from '../i18n'
import { keymapRevision, subscribeKeymap } from '../keymap'
import { guideNames, Line, useModalKeys } from './guide-text'

const OPEN_EVENT = 'pdfx:news'

export function openNews(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

const DATE_LOCALE: Record<Lang, string> = { nb: 'nb-NO', en: 'en-GB', zh: 'zh-CN' }
const dateText = (date: string, lang: Lang): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString(DATE_LOCALE[lang], { day: 'numeric', month: 'long', year: 'numeric' })

function NewsDialog({ version, onClose }: { version: string; onClose(): void }): React.JSX.Element {
  const lang = useLang()
  useSyncExternalStore(subscribeKeymap, keymapRevision)
  useModalKeys(onClose)
  // An added language has no text of its own, like the guide
  const news = useMemo(() => parseNews(lang === 'nb' ? nb : en), [lang])
  const names = guideNames()
  return createPortal(
    <div className="confirm-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="shortcuts-dialog news-dialog" role="dialog" aria-modal="true" aria-label={news.title}>
        <div className="shortcuts-head">
          <div className="shortcuts-title-row">
            <h2 className="shortcuts-title">{news.title}</h2>
            <button className="shortcuts-close" autoFocus onClick={onClose} aria-label={t('app.close')}>
              ✕
            </button>
          </div>
        </div>
        <div className="news-body">
          {newsFor(news, isExtension ? 'extension' : 'desktop', version).map((e) => (
            <section className="news-entry" key={e.version} data-version={e.version}>
              <h3>
                {e.version}
                {e.date && <span>{dateText(e.date, lang)}</span>}
              </h3>
              <ul>
                {e.changes.map((c, i) => (
                  <li key={i}>
                    <Line tokens={c.text} names={names} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <button className="menu-link news-older" onClick={() => bridge.openExternal(RELEASES_LIST_URL)}>
            {t('news.older')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

/** `quiet`: another notice has the corner; this one waits for it */
export default function News({ quiet }: { quiet: boolean }): React.JSX.Element | null {
  const lang = useLang()
  const [version, setVersion] = useState('')
  const [open, setOpen] = useState(false)
  /** The version the reader updated from, until the notice is put away */
  const [since, setSince] = useState<string | null>(null)

  useEffect(() => {
    void bridge.getVersion().then(setVersion)
    // Answered once per update, whichever window asks first
    void bridge.newsClaim().then((from) => {
      if (from) setSince(from)
    })
  }, [])
  useEffect(() => {
    const show = (): void => {
      setSince(null)
      setOpen(true)
    }
    window.addEventListener(OPEN_EVENT, show)
    return () => window.removeEventListener(OPEN_EVENT, show)
  }, [])
  const close = useCallback(() => setOpen(false), [])
  const notices = useMemo(
    () =>
      since && version
        ? noticesSince(newsFor(parseNews(lang === 'nb' ? nb : en), isExtension ? 'extension' : 'desktop', version), since)
        : [],
    [since, version, lang]
  )

  if (open && version) return <NewsDialog version={version} onClose={close} />
  if (quiet || notices.length === 0) return null
  return (
    <div className="update-toast news-toast" role="status">
      <div className="update-toast-text">
        <strong>{t('news.updated', { version })}</strong>
        {notices.map((n, i) => (
          <span key={i}>
            <Line tokens={n.text} names={guideNames()} />
          </span>
        ))}
        <button className="btn-primary" onClick={openNews}>
          {t('news.see')}
        </button>
      </div>
      <button
        className="update-toast-close"
        aria-label={t('update.dismissTip')}
        title={t('update.dismissTip')}
        onClick={() => setSince(null)}
      >
        ✕
      </button>
    </div>
  )
}
