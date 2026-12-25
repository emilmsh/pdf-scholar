// What each version brought: one text per language (src/news/<lang>.md), shown
// in the app (News.tsx) and rendered to docs/WHATS-NEW.md, which the release
// notes on GitHub are cut from (scripts/build-news.mjs, release-notes.mjs).
//
//   # Title
//   ## 0.96.0 2026-12-24      newest first; the date may wait for the release
//   ! one sentence            a LARGER update: the notice shown once after it
//   - a change                {ui:key} and the other tokens as in the guide
//   … {desktop}               only there (or {extension}), on ! and - alike
import { guideTokens } from './guide'
import type { GuidePlatform, GuideToken } from './guide'
import { isNewerVersion, versionFromTag } from './update-channel'

export interface NewsLine {
  text: GuideToken[]
  only: GuidePlatform | null
}
export interface NewsEntry {
  version: string
  /** yyyy-mm-dd, null until it is released */
  date: string | null
  notice: NewsLine | null
  changes: NewsLine[]
}
export interface News {
  title: string
  entries: NewsEntry[]
}

const HEAD = /^## (\d+\.\d+\.\d+)(?: (\d{4}-\d{2}-\d{2}))?$/

function newsLine(source: string): NewsLine {
  const m = /^(.*?)\s*\{(desktop|extension)\}$/.exec(source)
  return { text: guideTokens(m ? m[1] : source), only: m ? (m[2] as GuidePlatform) : null }
}

/** Throws on what it cannot read: the text is ours, and test:news runs this. */
export function parseNews(source: string): News {
  const news: News = { title: '', entries: [] }
  let entry: NewsEntry | undefined
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const head = HEAD.exec(line)
    if (line.startsWith('# ')) news.title = line.slice(2)
    else if (head) news.entries.push((entry = { version: head[1], date: head[2] ?? null, notice: null, changes: [] }))
    else if (entry && line.startsWith('- ')) entry.changes.push(newsLine(line.slice(2)))
    else if (entry && !entry.notice && line.startsWith('! ')) entry.notice = newsLine(line.slice(2))
    else throw new Error(`news: cannot read: ${line}`)
  }
  return news
}

/** The versions this install has, with what is on this platform */
export function newsFor(news: News, platform: GuidePlatform, current: string): NewsEntry[] {
  const here = (l: NewsLine): boolean => !l.only || l.only === platform
  return news.entries
    .filter((e) => !isNewerVersion(e.version, current))
    .map((e) => ({ ...e, notice: e.notice && here(e.notice) ? e.notice : null, changes: e.changes.filter(here) }))
    .filter((e) => e.changes.length > 0)
}

/** The larger updates among them that came after `since`, newest first */
export function noticesSince(entries: readonly NewsEntry[], since: string): NewsLine[] {
  return entries.flatMap((e) => (e.notice && isNewerVersion(e.version, since) ? [e.notice] : []))
}

/** Where the extension keeps it (chrome.storage.local): its viewer pages and
 *  its service worker both write it. Desktop: `newsSeen` in the state file. */
export const K_NEWS_SEEN = 'pdfx-news-seen'

/** At start: which version the reader came from, and what to remember. A new
 *  install stores its own version before this is asked; a profile with nothing
 *  stored is from before the app kept count. `since` null: nothing to tell. */
export function claimNews(stored: unknown, current: string): { since: string | null; seen: string } {
  const seen = versionFromTag(stored) ?? '0.0.0'
  return isNewerVersion(current, seen) ? { since: seen, seen: current } : { since: null, seen }
}
