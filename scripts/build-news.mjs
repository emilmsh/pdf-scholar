// «Nytt i PDF Scholar» outside the app: src/news/en.md → docs/WHATS-NEW.md,
// which release-notes.mjs cuts the release notes on GitHub from.
//
//   npm run news         writes it (after changing the text or the version)
//   npm run test:news    the gate (CI, and so the release build): the version
//                        in package.json has its text and date, both languages
//                        say the same things, the committed file is what the
//                        text gives — and the rule for who gets the notice
import { build } from 'esbuild'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'docs', 'WHATS-NEW.md')
const check = process.argv.includes('--check')
let failures = 0
const expect = (label, ok, detail = '') => {
  if (check || !ok) console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  if (!ok) failures++
}

const dir = mkdtempSync(join(tmpdir(), 'news-'))
const out = join(dir, 'news.mjs')
await build({
  stdin: {
    contents: `export * from './src/shared/news'
      export { guideSpans } from './src/shared/guide'
      export { isNewerVersion } from './src/shared/update-channel'
      export { DICTIONARY_SOURCES } from './src/renderer/src/i18n'
      export { commandById, formatChord } from './src/renderer/src/keymap'`,
    resolveDir: ROOT,
    loader: 'ts'
  },
  outfile: out,
  format: 'esm',
  bundle: true,
  platform: 'node',
  logLevel: 'error',
  define: { 'navigator.platform': '"Win32"' }
})
const { parseNews, newsFor, noticesSince, claimNews, K_NEWS_SEEN, guideSpans, isNewerVersion, DICTIONARY_SOURCES, commandById, formatChord } = await import(
  pathToFileURL(out).href
)
rmSync(dir, { recursive: true, force: true })

const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const read = (lang) => parseNews(readFileSync(join(ROOT, 'src', 'news', `${lang}.md`), 'utf8'))
const news = { en: read('en'), nb: read('nb') }

// ---- the text ---------------------------------------------------------------
const unknown = []
const plain = (tokens, lang, style = (s) => s.text) =>
  guideSpans(tokens, {
    ui: (key) => {
      const text = DICTIONARY_SOURCES[lang][key]
      if (text === undefined || /\{\w+\}/.test(text)) unknown.push(`${lang} {ui:${key}}`)
      return text ?? key
    },
    key: (id) => {
      const chord = commandById(id)?.defaults[0]
      if (!chord) unknown.push(`${lang} {key:${id}}`)
      return chord ? formatChord(chord) : id
    },
    mod: 'Ctrl',
    unbound: '—'
  })
    .map(style)
    .join('')
const lines = (e) => [...(e.notice ? [e.notice] : []), ...e.changes]
const shape = (n) =>
  n.entries.map((e) => {
    const tokens = (l) => l.text.filter((k) => k.kind !== 'text').map((k) => `${k.kind}:${k.value}`).sort()
    return [e.version, e.date, !!e.notice, ...lines(e).map((l) => `${l.only ?? 'both'}[${tokens(l)}]`)].join(' ')
  })
const [en, nb] = [shape(news.en), shape(news.nb)]
const apart = en.findIndex((l, i) => l !== nb[i])
expect('en and nb say the same things', apart < 0 && en.length === nb.length, apart < 0 ? '' : `en ${en[apart]} | nb ${nb[apart]}`)
const raw = Object.entries(news).flatMap(([lang, n]) => n.entries.flatMap((e) => lines(e).map((l) => plain(l.text, lang))))
expect('every button and shortcut named exists', unknown.length === 0, unknown.join(', '))
expect('no {token} is left unread', raw.every((l) => l && !/[{}]/.test(l)))
expect('newest first, each version once', news.en.entries.every((e, i, all) => i === 0 || isNewerVersion(all[i - 1].version, e.version)))
expect('every version says something', news.en.entries.every((e) => e.changes.length > 0))
const own = news.en.entries.find((e) => e.version === version)
expect(`version ${version} has its text`, !!own, own ? '' : 'write it in src/news/en.md and nb.md, then npm run news')
expect(
  'a released version has its date',
  news.en.entries.every((e) => isNewerVersion(e.version, version) || (e.date && !Number.isNaN(Date.parse(e.date))))
)

// ---- the rules --------------------------------------------------------------
if (check) {
  const sample = parseNews(
    '# T\n## 1.4.0\n! future\n- x\n## 1.3.0 2026-01-03\n- small\n## 1.2.0 2026-01-02\n! big {desktop}\n- a {desktop}\n- b\n## 1.1.0 2026-01-01\n! first\n- only here {extension}'
  )
  const said = (platform, since, at = '1.3.0') => noticesSince(newsFor(sample, platform, at), since).map((l) => plain(l.text, 'en')).join(',')
  expect('a version this install does not have is not listed', newsFor(sample, 'desktop', '1.3.0')[0].version === '1.3.0')
  expect('a version with nothing for this platform is left out', newsFor(sample, 'desktop', '1.3.0').length === 2 && newsFor(sample, 'extension', '1.3.0').length === 3)
  expect('a small update gives no notice', said('desktop', '1.2.0') === '')
  expect('a larger one does, once per version passed', said('extension', '1.0.0') === 'first' && said('desktop', '1.1.0') === 'big')
  expect('…never on the platform it does not concern', said('extension', '1.1.0') === '')
  const claim = (stored, now) => JSON.stringify(claimNews(stored, now))
  expect('an update is told once', claim('1.2.0', '1.3.0') === '{"since":"1.2.0","seen":"1.3.0"}' && claim('1.3.0', '1.3.0') === '{"since":null,"seen":"1.3.0"}')
  expect('a profile from before the count gets it', claim(undefined, '1.3.0') === '{"since":"0.0.0","seen":"1.3.0"}')
  expect('junk stored reads as nothing stored', [{}, 'x', '1.2', 7, null].every((v) => claim(v, '1.3.0') === claim(undefined, '1.3.0')))
  expect('going back a version tells nothing, then or later', claim('1.3.0', '1.2.0') === '{"since":null,"seen":"1.3.0"}')
  expect('1.10 is newer than 1.9', claim('1.9.0', '1.10.0').includes('"since":"1.9.0"'))
  expect('the extension’s worker writes the key its pages read', readFileSync(join(ROOT, 'src', 'extension', 'background.ts'), 'utf8').includes(`'${K_NEWS_SEEN}':`))
  let threw = false
  try {
    parseNews('# T\n## 1.0.0\nloose text')
  } catch {
    threw = true
  }
  expect('text it cannot place is an error, not dropped', threw)
}

// ---- docs/WHATS-NEW.md --------------------------------------------------------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const md = (s) => (s.style === 'ui' ? `**${s.text}**` : s.style === 'kbd' ? `<kbd>${esc(s.text)}</kbd>` : s.text)
const page =
  [
    '<!-- Written by scripts/build-news.mjs from src/news/en.md: change it there, then run `npm run news`. -->',
    '',
    `# ${news.en.title}`,
    ...news.en.entries
      .filter((e) => !isNewerVersion(e.version, version))
      .flatMap((e) => ['', `## ${e.version} – ${e.date}`, '', ...e.changes.map((c) => `- ${plain(c.text, 'en', md)}${c.only === 'extension' ? ' *(Browser extension)*' : ''}`)]),
    '',
    'Older versions are under [Releases](https://github.com/emilmsh/pdf-scholar/releases).'
  ].join('\n') + '\n'
if (check) {
  const on = existsSync(OUT) ? readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : ''
  expect('docs/WHATS-NEW.md is what the text gives', on === page, on === page ? '' : 'run npm run news')
} else if (!failures) {
  writeFileSync(OUT, page)
  console.log('wrote docs/WHATS-NEW.md')
}
if (failures) console.log(`\n${failures} check(s) failed`)
process.exit(failures ? 1 : 0)
