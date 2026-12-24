// The user guide: one text per language (src/guide/<lang>.md), shown in the app
// (GuideDialog.tsx) and rendered to docs/GUIDE.md and docs/guide/*.html by
// scripts/build-guide.mjs. Nothing the app already knows is typed into it: a
// button's name is {ui:<i18n key>} and a shortcut {key:<command id>}, so the
// guide follows a renamed button and, in the app, the reader's own keys.
//
//   # Title, then the intro paragraph
//   ## Topic {#id}
//   ### Task {#id}            — {#id desktop} / {#id extension}: only there
//   paragraphs, and lists whose lines start with «- »
//   {ui:key}  {key:command}  {kbd:Esc}  {mod} (Ctrl, or Cmd on a Mac)

export type GuidePlatform = 'desktop' | 'extension'
export type GuideToken = { kind: 'text' | 'ui' | 'key' | 'kbd' | 'mod'; value: string }
export type GuideBlock = { kind: 'p'; text: GuideToken[] } | { kind: 'ul'; items: GuideToken[][] }
export interface GuideItem {
  id: string
  title: string
  only: GuidePlatform | null
  blocks: GuideBlock[]
}
export interface GuideTopic {
  id: string
  title: string
  items: GuideItem[]
}
export interface Guide {
  title: string
  intro: GuideToken[]
  topics: GuideTopic[]
}

/** What the tokens come to where the guide is shown */
export interface GuideNames {
  ui(key: string): string
  /** null: the command has no key */
  key(command: string): string | null
  mod: string
  unbound: string
}
export type GuideSpan = { style: 'text' | 'ui' | 'kbd'; text: string }

const HEAD = /^(.*?)\s*\{#([a-z0-9-]+)(?:\s+(desktop|extension))?\}$/

export function guideTokens(line: string): GuideToken[] {
  const out: GuideToken[] = []
  let at = 0
  for (const m of line.matchAll(/\{(?:(ui|key|kbd):([^{}]+)|mod)\}/g)) {
    if (m.index > at) out.push({ kind: 'text', value: line.slice(at, m.index) })
    out.push(m[1] ? { kind: m[1] as 'ui' | 'key' | 'kbd', value: m[2] } : { kind: 'mod', value: '' })
    at = m.index + m[0].length
  }
  if (at < line.length) out.push({ kind: 'text', value: line.slice(at) })
  return out
}

/** Throws on what it cannot read: the text is ours, and test:guide runs this. */
export function parseGuide(source: string): Guide {
  const guide: Guide = { title: '', intro: [], topics: [] }
  let topic: GuideTopic | undefined
  let item: GuideItem | undefined
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const head = /^(#{1,3}) (.*)$/.exec(line)
    if (head?.[1] === '#') {
      guide.title = head[2]
    } else if (head) {
      const m = HEAD.exec(head[2])
      if (!m) throw new Error(`guide: a heading without {#id}: ${line}`)
      if (head[1] === '##') {
        guide.topics.push((topic = { id: m[2], title: m[1], items: [] }))
        item = undefined
      } else if (topic) {
        topic.items.push((item = { id: m[2], title: m[1], only: (m[3] as GuidePlatform) ?? null, blocks: [] }))
      } else throw new Error(`guide: a task before the first topic: ${line}`)
    } else if (!topic) {
      guide.intro = guideTokens(line)
    } else if (!item) {
      throw new Error(`guide: text outside a task: ${line}`)
    } else if (line.startsWith('- ')) {
      const last = item.blocks[item.blocks.length - 1]
      if (last?.kind === 'ul') last.items.push(guideTokens(line.slice(2)))
      else item.blocks.push({ kind: 'ul', items: [guideTokens(line.slice(2))] })
    } else item.blocks.push({ kind: 'p', text: guideTokens(line) }) // a paragraph is one line
  }
  return guide
}

export function guideSpans(tokens: readonly GuideToken[], names: GuideNames): GuideSpan[] {
  return tokens.map((k) => {
    switch (k.kind) {
      case 'text':
        return { style: 'text', text: k.value }
      case 'ui':
        return { style: 'ui', text: names.ui(k.value) }
      case 'key':
        return { style: 'kbd', text: names.key(k.value) ?? names.unbound }
      case 'kbd':
        return { style: 'kbd', text: k.value }
      case 'mod':
        return { style: 'kbd', text: names.mod }
    }
  })
}

/** Everything a task says, as the reader sees it — what the search looks in */
export function guideItemText(item: GuideItem, names: GuideNames): string {
  const lines = item.blocks.flatMap((b) => (b.kind === 'p' ? [b.text] : b.items))
  return [item.title, ...lines.map((l) => guideSpans(l, names).map((s) => s.text).join(''))].join(' ')
}

/** The guide without what this platform does not have; an emptied topic goes. */
export function guideFor(guide: Guide, platform: GuidePlatform): Guide {
  const topics = guide.topics
    .map((t) => ({ ...t, items: t.items.filter((i) => !i.only || i.only === platform) }))
    .filter((t) => t.items.length > 0)
  return { ...guide, topics }
}
