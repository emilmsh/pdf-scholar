// Everything can be reached by finger AND by mouse.
//
//   npm run test:input-parity      (reads the source, no build, no window)
//
// Emil, 2027-01-02: nothing may be locked away or vanish because of the input
// device at hand. Three ways it has happened, each held here:
//   1. a button that only hovering reveals, invisible under a finger;
//   2. a gesture a finger or a mouse does not have (hover, double-click) as
//      the ONLY way to something;
//   3. a right-click menu on an iPad, where Safari sends no `contextmenu` for
//      a long press (touch-context-menu.ts sends it).
// New ones fail until they have another way, named in the lists below.
// Whether a real finger hits the thing is for the window tests and for hands.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer', 'src')
let failures = 0
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !detail ? '' : `  (${detail})`}`)
  if (!ok) failures++
}

// ---- 1. what hovering reveals is visible without it ----

/** class → how a finger gets to it instead */
const REVEALED_OTHERWISE = {
  'color-forget': 'a long press arms it: always shown, it would sit on the swatch it belongs to'
}

function hoverOnly(css) {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
    body: m[2]
  }))
  const HIDES = /(?:^|[;\s])(?:opacity:\s*0(?:\.0+)?|visibility:\s*hidden|display:\s*none)\s*(?:;|$)/
  const SHOWS = /(?:^|[;\s])(?:opacity:\s*(?:1|0?\.[1-9])|visibility:\s*visible|display:\s*(?!none)\w)/
  const last = (s) => s.split(' ').pop().split(':')[0]
  const classes = (test) => new Set(rules.flatMap((r) => r.selectors.filter((s) => test(s, r.body)).map(last)))
  const hidden = classes((s, b) => HIDES.test(b) && !s.includes(':') && /\.[\w-]+$/.test(s))
  const revealed = classes((s, b) => s.includes(':hover') && SHOWS.test(b))
  const touch = classes((s, b) => s.startsWith('html.touch-ui') && !s.includes(':hover') && SHOWS.test(b))
  return [...hidden]
    .filter((c) => revealed.has(c) && !touch.has(c))
    .map((c) => c.slice(1))
}

// The rule itself, on a stylesheet that has the fault and one that does not
const FAULT = '.x { opacity: 0; } .row:hover .x { opacity: 1; }'
check('the rule finds a hover-only button', hoverOnly(FAULT).join() === 'x')
check('…and is satisfied by a touch rule', hoverOnly(`${FAULT} html.touch-ui .x { opacity: 0.6; }`).length === 0)

const css = readFileSync(join(SRC, 'styles', 'app.css'), 'utf8')
const found = hoverOnly(css)
const unlisted = found.filter((c) => !(c in REVEALED_OTHERWISE))
check('no button is revealed by hover alone', unlisted.length === 0, unlisted.join(', '))
const gone = Object.keys(REVEALED_OTHERWISE).filter((c) => !found.includes(c))
check('every exception is still one', gone.length === 0, gone.join(', '))

// ---- 2. gestures only one kind of pointer has ----

/** file → [how many handlers, the other way to what they do] */
const DOUBLE_CLICK = {
  'components/LibraryFolders.tsx': [1, 'rename is in the folder’s options menu'],
  'components/MarginNotes.tsx': [1, 'only keeps the event from the page'],
  'components/PdfViewer.tsx': [5, 'panel widths are dragged; a text box opens with the text tool armed'],
  'components/Sidebar.tsx': [1, 'the pencil beside the bookmark'],
  'components/PagesPane.tsx': [1, 'hands PdfViewer’s on']
}
const HOVER = {
  'components/AnnotHoverCard.tsx': [1, 'a press on the mark shows its comment'],
  'components/LinkPreview.tsx': [1, 'a long press on the link opens the preview'],
  'components/MarginNotes.tsx': [1, 'only lights up the mark the card belongs to'],
  'components/Outline.tsx': [1, 'only holds the rows still under a pointer'],
  'components/PdfViewer.tsx': [5, 'a press on the edge handles, a swipe from the top for the toolbar'],
  'components/TabBar.tsx': [1, 'the full name and path are in the list of all tabs'],
  'components/Toolbar.tsx': [1, 'previews a font before it is chosen; choosing shows it']
}
const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile() && /\.tsx$/.test(d.name))
  .map((d) => join(d.parentPath, d.name))

function gesture(label, pattern, listed) {
  const wrong = []
  const seen = new Set()
  for (const file of files) {
    const name = relative(SRC, file).replaceAll('\\', '/')
    const n = (readFileSync(file, 'utf8').match(pattern) ?? []).length
    if (n) seen.add(name)
    if (n !== (listed[name]?.[0] ?? 0)) wrong.push(`${name}: ${n}, listed ${listed[name]?.[0] ?? 0}`)
  }
  for (const name of Object.keys(listed)) if (!seen.has(name)) wrong.push(`${name}: gone`)
  check(`${label}: every one has another way, listed in this test`, wrong.length === 0, wrong.join('; '))
}
gesture('double-click', /onDoubleClick=\{/g, DOUBLE_CLICK)
gesture('hover', /on(?:Mouse|Pointer)(?:Enter|Over)(?:=\{|: \()/g, HOVER)

// ---- 3. a long press on an iPad ----

const press = readFileSync(join(SRC, 'touch-context-menu.ts'), 'utf8')
check('the press Safari keeps to itself is sent as contextmenu', /new MouseEvent\('contextmenu'/.test(press))
check('…by every shell that starts the app',
  /installTouchContextMenu\(\)/.test(readFileSync(join(SRC, 'touch-ui.ts'), 'utf8')) &&
    ['main.tsx', 'extension-main.tsx'].every((f) => /^initTouchUi\(\)/m.test(readFileSync(join(SRC, f), 'utf8'))))

// ---- 4. a mouse on a tablet ----

const noRoom = [...css.matchAll(/html\.is-tablet([^\s{,]*)[^{]*\{[^}]*display:\s*none/g)].filter((m) => !m[1].includes('.touch-ui'))
check('what a tablet’s toolbar leaves out comes back for a mouse', noRoom.length === 0)

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`)
process.exit(failures === 0 ? 0 : 1)
