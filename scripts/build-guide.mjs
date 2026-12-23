// The user guide, rendered outside the app: src/guide/<lang>.md →
//   docs/GUIDE.md             GitHub, English
//   docs/guide/index.html     the website, English
//   docs/guide/nb.html        the website, Norwegian
//
//   npm run guide             writes them (run after changing the text, or a
//                             button's name it uses)
//   npm run test:guide        the gate (CI): the committed files are what the
//                             text gives, both languages describe the same
//                             tasks, and every {ui:…} and {key:…} names a
//                             button and a command the app still has
//
// The page borrows the landing page's own <style>, so the two cannot drift.
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const check = process.argv.includes('--check')
let failures = 0
const fail = (msg) => {
  console.log(`FAIL  ${msg}`)
  failures++
}

const dir = mkdtempSync(join(tmpdir(), 'guide-'))
const out = join(dir, 'guide.mjs')
await build({
  stdin: {
    contents: `export * from './src/shared/guide'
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
  // The same files on every machine that builds them: Ctrl, not ⌘
  define: { 'navigator.platform': '"Win32"' }
})
const { parseGuide, guideSpans, guideFor, guideItemText, DICTIONARY_SOURCES, commandById, formatChord } = await import(pathToFileURL(out).href)
rmSync(dir, { recursive: true, force: true })

const WORDS = {
  en: {
    mac: 'On a Mac, use Cmd where the guide says Ctrl.',
    desktop: 'Desktop app',
    extension: 'Browser extension',
    inApp: 'The guide is also in the app: choose “User guide” in the settings menu.',
    contents: 'Contents',
    other: 'Norsk',
    description: 'How to do things in PDF Scholar: read, highlight, comment, search and ask about a PDF.'
  },
  nb: {
    mac: 'På en Mac bruker du Cmd der veiledningen sier Ctrl.',
    desktop: 'Skrivebordsappen',
    extension: 'Nettleserutvidelsen',
    inApp: 'Veiledningen ligger også i appen: velg «Brukerveiledning» i innstillingsmenyen.',
    contents: 'Innhold',
    other: 'English',
    description: 'Slik gjør du ting i PDF Scholar: les, marker, kommenter, søk og still spørsmål om en PDF.'
  }
}
const read = (lang) => parseGuide(readFileSync(join(ROOT, 'src', 'guide', `${lang}.md`), 'utf8'))
const guides = { en: read('en'), nb: read('nb') }
const namesFor = (lang) => ({
  ui: (key) => {
    const text = DICTIONARY_SOURCES[lang][key]
    if (text === undefined) fail(`${lang}: {ui:${key}} is not a string the app has`)
    else if (/\{\w+\}/.test(text)) fail(`${lang}: {ui:${key}} has a placeholder in it: ${text}`)
    return text ?? key
  },
  key: (id) => {
    const chord = commandById(id)?.defaults[0]
    if (!chord) fail(`${lang}: {key:${id}} is not a command with a default key`)
    return chord ? formatChord(chord) : id
  },
  mod: 'Ctrl',
  unbound: '—'
})

// ---- the two languages are one guide -------------------------------------
const tokensOf = (item) =>
  item.blocks
    .flatMap((b) => (b.kind === 'p' ? [b.text] : b.items))
    .flat()
    .filter((k) => k.kind !== 'text')
    .map((k) => `${k.kind}:${k.value}`)
    .sort()
    .join(' ')
const shape = (g) => g.topics.flatMap((t) => [`## ${t.id}`, ...t.items.map((i) => `${t.id}/${i.id} ${i.only ?? ''} ${i.blocks.length} | ${tokensOf(i)}`)])
const [a, b] = [shape(guides.en), shape(guides.nb)]
for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) fail(`en and nb differ:\n        en ${a[i]}\n        nb ${b[i]}`)
for (const [lang, g] of Object.entries(guides)) {
  const ids = g.topics.flatMap((t) => [t.id, ...t.items.map((i) => i.id)])
  for (const id of ids) if (ids.indexOf(id) !== ids.lastIndexOf(id)) fail(`${lang}: the id «${id}» is used twice`)
  for (const t of g.topics) for (const i of t.items) if (i.blocks.length === 0) fail(`${lang}: «${i.title}» says nothing`)
  if (/[{}]/.test(g.topics.flatMap((t) => t.items.map((i) => guideItemText(i, namesFor(lang)))).join(''))) fail(`${lang}: a {token} was not understood`)
}
if (check) {
  const ids = (p) => guideFor(guides.en, p).topics.flatMap((t) => t.items.map((i) => i.id))
  if (ids('extension').includes('tabs') || !ids('extension').includes('file-access')) fail('the extension is shown its own tasks')
  if (!ids('desktop').includes('tabs') || ids('desktop').includes('file-access')) fail('the desktop is shown its own tasks')
}

// ---- rendering ------------------------------------------------------------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const line = (tokens, lang) =>
  guideSpans(tokens, namesFor(lang))
    .map((s) => (s.style === 'ui' ? `<strong>${esc(s.text)}</strong>` : s.style === 'kbd' ? `<kbd>${esc(s.text)}</kbd>` : esc(s.text)))
    .join('')

function markdown(lang) {
  const g = guides[lang]
  const w = WORDS[lang]
  const md = (tokens) =>
    guideSpans(tokens, namesFor(lang))
      .map((s) => (s.style === 'ui' ? `**${s.text}**` : s.style === 'kbd' ? `<kbd>${esc(s.text)}</kbd>` : s.text))
      .join('')
  const L = [
    '<!-- Written by scripts/build-guide.mjs from src/guide/en.md: change it there, then run `npm run guide`. -->',
    '',
    `# ${g.title}`,
    '',
    `${md(g.intro)} ${w.mac}`,
    '',
    `${w.inApp} It is on the web too, in [English](https://emilmsh.github.io/pdf-scholar/guide/) and [Norwegian](https://emilmsh.github.io/pdf-scholar/guide/nb.html).`,
    '',
    ...g.topics.map((t) => `- [${t.title}](#${t.id})`)
  ]
  for (const t of g.topics) {
    L.push('', `<a id="${t.id}"></a>`, '', `## ${t.title}`)
    for (const i of t.items) {
      L.push('', `### ${i.title}`)
      if (i.only) L.push('', `*${w[i.only]}*`)
      for (const x of i.blocks) L.push('', x.kind === 'p' ? md(x.text) : x.items.map((l) => `- ${md(l)}`).join('\n'))
    }
  }
  return L.join('\n') + '\n'
}

const landing = readFileSync(join(ROOT, 'docs', 'index.html'), 'utf8').replace(/\r\n/g, '\n')
const landingStyle = /<style>\n([\s\S]*?)<\/style>/.exec(landing)?.[1].replace(/url\('web\//g, "url('../web/")
if (!landingStyle) throw new Error('docs/index.html has no <style> to borrow')

function page(lang) {
  const g = guides[lang]
  const w = WORDS[lang]
  const base = 'https://emilmsh.github.io/pdf-scholar/'
  const url = { en: `${base}guide/`, nb: `${base}guide/nb.html` }
  const other = lang === 'en' ? ['nb', 'nb.html'] : ['en', './']
  const item = (i) => `
      <div class="task" id="${i.id}">
        <h3>${esc(i.title)}${i.only ? ` <span class="only">${w[i.only]}</span>` : ''}</h3>
${i.blocks
  .map((x) => (x.kind === 'p' ? `        <p>${line(x.text, lang)}</p>` : `        <ul class="points">\n${x.items.map((l) => `          <li>${line(l, lang)}</li>`).join('\n')}\n        </ul>`))
  .join('\n')}
      </div>`
  return `<!doctype html>
<!-- Written by scripts/build-guide.mjs from src/guide/${lang}.md: change it there, then run \`npm run guide\`. -->
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(g.title)} — PDF Scholar</title>
<meta name="description" content="${esc(w.description)}">
<link rel="icon" href="../logo.png">
<link rel="canonical" href="${url[lang]}">
<link rel="alternate" hreflang="${other[0]}" href="${url[other[0]]}">
<style>
${landingStyle}
  /* ---------- the guide ---------- */

  .guide { display: grid; grid-template-columns: 230px minmax(0, 1fr); gap: 64px; padding-top: 40px; }
  .guide h1 { margin-bottom: 14px; }
  .guide .lede { font-size: 17px; max-width: 66ch; margin-bottom: 10px; }
  .toc { position: sticky; top: calc(var(--header-h) + 24px); align-self: start; font-size: 15px; }
  .toc a { display: block; padding: 4px 0; color: var(--text-secondary); text-decoration: none; }
  .toc a:hover { color: var(--accent); }
  section.topic { margin-top: 48px; padding-top: 32px; border-top: 1px solid var(--border); scroll-margin-top: var(--header-h); }
  section.topic h2 { margin-bottom: 20px; }
  .task { max-width: 66ch; margin-bottom: 28px; scroll-margin-top: calc(var(--header-h) + 16px); }
  .task h3 { font-size: 20px; line-height: 1.3; margin-bottom: 4px; }
  .task p + p, .task p + ul, .task ul + p { margin-top: 8px; }
  .only { font: 600 12.5px 'Segoe UI', system-ui, sans-serif; color: var(--text-secondary); border: 1px solid var(--border); border-radius: 5px; padding: 1px 7px; vertical-align: 0.15em; white-space: nowrap; }
  kbd { font: inherit; font-size: 0.87em; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: 5px; padding: 1px 6px; white-space: nowrap; }
  @media (max-width: 900px) {
    .guide { grid-template-columns: minmax(0, 1fr); gap: 8px; padding-top: 28px; }
    .toc { position: static; order: 1; columns: 2; margin-bottom: 24px; }
    .guide > div { order: 2; }
  }
</style>
</head>
<body>
<header class="stuck">
  <div class="bar">
    <a class="brand" href="../">
      <img src="../logo.png" alt="" width="32" height="32">
      <span class="wordmark">PDF Scholar</span>
    </a>
    <nav>
      <a class="link" href="${other[1]}" lang="${other[0]}">${w.other}</a>
      <a class="link" href="https://github.com/emilmsh/pdf-scholar">GitHub</a>
    </nav>
  </div>
</header>

<main class="guide">
  <nav class="toc" aria-label="${w.contents}">
${g.topics.map((t) => `    <a href="#${t.id}">${esc(t.title)}</a>`).join('\n')}
  </nav>
  <div>
    <h1>${esc(g.title)}</h1>
    <p class="lede">${line(g.intro, lang)} ${esc(w.mac)}</p>
    <p class="lede">${esc(w.inApp)}</p>
${g.topics.map((t) => `
    <section class="topic" id="${t.id}">
      <h2>${esc(t.title)}</h2>${t.items.map(item).join('')}
    </section>`).join('\n')}
  </div>
</main>

<footer>
  <div class="inner">
    <p><a href="../">PDF Scholar</a> · <a href="https://github.com/emilmsh/pdf-scholar/issues">GitHub Issues</a></p>
  </div>
</footer>
</body>
</html>
`
}

const files = { 'docs/GUIDE.md': markdown('en'), 'docs/guide/index.html': page('en'), 'docs/guide/nb.html': page('nb') }
for (const [name, text] of Object.entries(files)) {
  const path = join(ROOT, name)
  if (check) {
    const now = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : ''
    if (now !== text) fail(`${name} is not what the guide's text gives — run \`npm run guide\``)
  } else if (!failures) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
    console.log(`wrote ${name}`)
  }
}
const tasks = guides.en.topics.reduce((n, t) => n + t.items.length, 0)
console.log(failures ? `\n${failures} problem(s)` : `the guide is in order: ${guides.en.topics.length} topics, ${tasks} tasks, en + nb`)
process.exit(failures ? 1 : 0)
