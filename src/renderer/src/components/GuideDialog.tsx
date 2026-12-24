// The user guide, from the gear menu. The text is src/guide/<lang>.md, the same
// the website and GitHub show (scripts/build-guide.mjs); here the names of the
// buttons are in the interface's own language and the shortcuts are the ones
// this reader has, rebound or not.
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import en from '../../../guide/en.md?raw'
import nb from '../../../guide/nb.md?raw'
import { guideFor, guideItemText, guideSpans, parseGuide } from '../../../shared/guide'
import type { GuideNames, GuideToken, GuideTopic } from '../../../shared/guide'
import { matchesAllWords } from '../../../shared/text-fold'
import { isExtension } from '../bridge'
import { t, useLang } from '../i18n'
import type { MsgKey } from '../i18n'
import { keymapRevision, setKeyboardCaptured, shortcutLabel, subscribeKeymap } from '../keymap'
import type { CommandId } from '../keymap'
import { isMac } from '../platform'

function Line({ tokens, names }: { tokens: readonly GuideToken[]; names: GuideNames }): React.JSX.Element {
  return (
    <>
      {guideSpans(tokens, names).map((s, i) =>
        s.style === 'ui' ? <strong key={i}>{s.text}</strong> : s.style === 'kbd' ? <kbd key={i}>{s.text}</kbd> : <Fragment key={i}>{s.text}</Fragment>
      )}
    </>
  )
}

export default function GuideDialog({ onClose }: { onClose(): void }): React.JSX.Element {
  const lang = useLang()
  useSyncExternalStore(subscribeKeymap, keymapRevision)
  const [query, setQuery] = useState('')
  const [topicId, setTopicId] = useState<string | null>(null)
  const detail = useRef<HTMLDivElement>(null)
  // An added language has no guide of its own: the English text, with the
  // buttons named as that interface names them
  const guide = useMemo(() => guideFor(parseGuide(lang === 'nb' ? nb : en), isExtension ? 'extension' : 'desktop'), [lang])
  const names: GuideNames = {
    ui: (key) => t(key as MsgKey),
    key: (command) => shortcutLabel(command as CommandId),
    mod: isMac ? '⌘' : 'Ctrl',
    unbound: t('keys.unbound')
  }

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
  // Braces: scrollTo returns a promise in newer Chromium, and an effect must
  // return nothing but a cleanup
  useEffect(() => {
    detail.current?.scrollTo(0, 0)
  }, [topicId, query])

  const searching = query.trim() !== ''
  const current = guide.topics.find((x) => x.id === topicId) ?? guide.topics[0]
  const shown: GuideTopic[] = searching
    ? guide.topics
        .map((x) => ({ ...x, items: x.items.filter((i) => matchesAllWords(`${x.title} ${guideItemText(i, names)}`, query)) }))
        .filter((x) => x.items.length > 0)
    : [current]

  return createPortal(
    <div className="confirm-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="shortcuts-dialog guide-dialog" role="dialog" aria-modal="true" aria-label={guide.title}>
        <div className="shortcuts-head">
          <div className="shortcuts-title-row">
            <h2 className="shortcuts-title">{guide.title}</h2>
            <button className="shortcuts-close" onClick={onClose} aria-label={t('app.close')}>
              ✕
            </button>
          </div>
          <div className="shortcuts-tools">
            <input
              className="shortcuts-filter"
              autoFocus
              value={query}
              placeholder={t('guide.search')}
              aria-label={t('guide.search')}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="hood-body">
          <nav className="hood-nav">
            {guide.topics.map((x) => (
              <button
                key={x.id}
                type="button"
                className={`hood-nav-item${!searching && x === current ? ' is-active' : ''}`}
                aria-current={!searching && x === current ? 'true' : undefined}
                onClick={() => {
                  setQuery('')
                  setTopicId(x.id)
                }}
              >
                {x.title}
              </button>
            ))}
          </nav>
          <div className="hood-detail" ref={detail}>
            {!searching && current === guide.topics[0] && (
              <p className="guide-intro">
                <Line tokens={guide.intro} names={names} />
              </p>
            )}
            {shown.length === 0 && <p className="shortcuts-empty">{t('guide.none', { query: query.trim() })}</p>}
            {shown.map((x) => (
              <section className="guide-topic" key={x.id}>
                <h3 className="guide-topic-title">{x.title}</h3>
                {x.items.map((item) => (
                  <div className="guide-item" key={item.id} data-item={item.id}>
                    <h4>{item.title}</h4>
                    {item.blocks.map((b, i) =>
                      b.kind === 'p' ? (
                        <p key={i}>
                          <Line tokens={b.text} names={names} />
                        </p>
                      ) : (
                        <ul key={i}>
                          {b.items.map((l, j) => (
                            <li key={j}>
                              <Line tokens={l} names={names} />
                            </li>
                          ))}
                        </ul>
                      )
                    )}
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
