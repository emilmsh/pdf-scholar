// Proof for the themes: src/shared/themes.ts (which theme is on) and
// src/renderer/src/theme-tune.ts (its colours). What matters here:
//   1) Standard, light and dark, and Black at strength 1 produce NO override —
//      the shipped CSS renders bit-identically untouched — and the tiles and
//      the title bar agree with app.css.
//   2) Every named theme reads at WCAG AAA in both halves at every strength,
//      on the page and on the chrome derived from it.
//   3) The page matrix puts white exactly on the paper and black exactly on
//      the ink. (The `screen` blend it replaced was asserted by its NAME, and
//      for months the dark tones tinted the menus and not the page.)
//   4) A colour of the reader's own is held to the same bounds.
//   5) The rule between the halves: one nothing was picked in follows the
//      other, and Black is never a light theme.
//   6) Settings stored before 2026-12-16 come over with the look they had, in
//      both halves; and a stored value is untrusted input.
// Run: node scripts/test-theme-tune.mjs
import { build } from 'esbuild'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const src = (p) => fileURLToPath(new URL('../src/' + p, import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'theme-tune-'))
const load = async (p, name) => {
  const out = join(dir, name)
  await build({ entryPoints: [src(p)], outfile: out, format: 'esm', bundle: true, logLevel: 'silent' })
  return import(pathToFileURL(out).href)
}
const T = await load('renderer/src/theme-tune.ts', 'theme-tune.mjs')
const S = await load('shared/themes.ts', 'themes.mjs')

let failures = 0
function ok(cond, msg) {
  if (!cond) {
    failures++
    console.error('  ✗ ' + msg)
  }
}
const eq = (a, b, msg) =>
  ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`)

// Independent colour maths, so a bug in the module's own can't hide itself
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const luminance = (h) => {
  const [r, g, b] = rgb(h).map((v) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const saturation = (h) => {
  const c = rgb(h)
  const [max, min] = [Math.max(...c), Math.min(...c)]
  const sum = max + min
  return max === min ? 0 : (max - min) / (sum <= 255 ? sum : 510 - sum)
}
/** What a colour on the page becomes on screen: the matrix, or the multiply */
const onScreen = (css, colour) => {
  const c = rgb(colour).map((v) => v / 255)
  let out
  if (css.matrix) {
    const m = css.matrix.split(' ').map(Number)
    out = [0, 1, 2].map((r) => m[r * 5] * c[0] + m[r * 5 + 1] * c[1] + m[r * 5 + 2] * c[2] + m[r * 5 + 4])
  } else {
    const bg = rgb(css.bg)
    out = c.map((v, i) => (v * bg[i]) / 255)
  }
  return '#' + out.map((v) => Math.min(255, Math.max(0, Math.round(v * 255))).toString(16).padStart(2, '0')).join('')
}
const near = (a, b, msg) =>
  ok(rgb(a).every((v, i) => Math.abs(v - rgb(b)[i]) <= 1), `${msg} (got ${a}, want ${b})`)

const settings = (patch) => S.settingsFromStored({ themeMode: 'light', ...patch })
const NAMED = Object.keys(T.THEME_COLORS)

console.log('1) the untouched themes produce NO override')
eq(T.pageCss('standard', false, 2), null, 'standard light never overrides')
eq(T.pageCss('standard', true, 1), null, 'standard dark @1')
eq(T.pageCss('black', true, 0.5), null, 'black never overrides')
for (const dark of [false, true]) eq(T.chromeCss('standard', dark), null, 'standard chrome is the CSS block')
eq(T.chromeCss('black', true), null, 'black chrome is the CSS block')
eq(T.themeLook(settings({}), false).base, 'day', 'the default is day')
eq(T.themeLook(settings({ themeMode: 'dark' }), false).base, 'night', 'dark is night')
eq(T.themeLook(settings({ themeMode: 'dark', darkTheme: 'black' }), false).base, 'nightHc', 'black is nightHc')
{
  const css = readFileSync(src('renderer/src/styles/app.css'), 'utf8')
  const block = (name) => css.split(`:root[data-theme='${name}'] {`)[1].split('\n}')[0]
  const v = (b, name) => new RegExp(`\\s${name}: ([^;]+);`).exec(b)[1]
  for (const [base, choice, dark] of [
    ['day', 'standard', false],
    ['night', 'standard', true],
    ['nightHc', 'black', true]
  ]) {
    const b = block(base)
    eq(T.themePair(choice, dark), { paper: v(b, '--page-bg'), ink: v(b, '--text') }, `${base}: the tile mirrors app.css`)
    const look = T.themeLook(settings({ themeMode: dark ? 'dark' : 'light', [dark ? 'darkTheme' : 'lightTheme']: choice }), false)
    eq(look.titleBar, [v(b, '--bg-titlebar'), v(b, '--text')], `${base}: the title bar mirrors app.css`)
  }
  eq(T.nightTuneCss(1), { filter: v(block('night'), '--page-filter'), bg: v(block('night'), '--page-bg') }, 'the night formula at 1 is app.css')
}

console.log('2) every named theme reads at AAA in both halves, at every strength')
eq(S.LIGHT_THEMES.filter((x) => x !== 'standard').sort(), [...NAMED].sort(), 'every theme in the menu has colours')
eq(S.DARK_THEMES, [...S.LIGHT_THEMES, 'black'], 'the dark list is the light one and Black')
for (const name of NAMED) {
  for (const dark of [false, true]) {
    const half = `${name} ${dark ? 'dark' : 'light'}`
    const pair = T.themePair(name, dark)
    for (const t of dark ? [0.5, 0.75, 1, 1.25, 1.5] : [0, 0.5, 1, 1.5, 2]) {
      const css = T.pageCss(name, dark, t)
      const [paper, ink] = [onScreen(css, '#ffffff'), onScreen(css, '#000000')]
      near(paper, css.bg, `${half} @${t}: white lands on the paper under the page`)
      ok(contrast(paper, ink) >= 7, `${half} @${t}: ${ink} on ${paper} is ${contrast(paper, ink).toFixed(2)}:1`)
      if (t === 1) {
        near(paper, pair.paper, `${half}: white is the theme's paper`)
        near(ink, pair.keepBlack ? '#000000' : pair.ink, `${half}: black is the theme's ink`)
      }
    }
    const c = T.chromeCss(name, dark)
    for (const surface of ['--bg-chrome', '--bg-canvas', '--bg-titlebar'])
      ok(contrast(c[surface], c['--text']) >= 7, `${half}: text on ${surface} ${contrast(c[surface], c['--text']).toFixed(2)}:1`)
    ok(contrast(c['--bg-elevated'], c['--text']) >= 6, `${half}: text on a menu ${contrast(c['--bg-elevated'], c['--text']).toFixed(2)}:1`)
    // Light Sepia's and the old tones' secondary greys are as shipped
    if (!pair.keepBlack)
      for (const surface of ['--bg-chrome', '--bg-elevated'])
        ok(contrast(c[surface], c['--text-secondary']) >= 4.5, `${half}: quiet text on ${surface} ${contrast(c[surface], c['--text-secondary']).toFixed(2)}:1`)
  }
}
eq(T.pageCss('green', false, 0).bg, '#ffffff', 'strength 0 is white paper')
eq(T.pageCss('sepia', false, 1), { filter: 'sepia(0.04)', bg: '#f5efe3', blend: 'multiply' }, 'light Sepia is as it shipped')
eq(T.pageCss('gray', false, 1), { filter: 'none', bg: '#ececee', blend: 'multiply' }, 'light Gray is as it shipped')

console.log('3) the matrix: greys between paper and ink, hues kept in the dark')
{
  const css = T.pageCss('gruvbox', true, 1)
  const [r, g, b] = rgb(onScreen(css, '#c00000'))
  ok(r > g && r > b, `a red curve stays red in the dark (${r},${g},${b})`)
  const [r2, g2, b2] = rgb(onScreen(css, '#0000c0'))
  ok(b2 > r2 && b2 > g2, `a blue one blue (${r2},${g2},${b2})`)
  let last = luminance(onScreen(css, '#ffffff'))
  for (const grey of ['#c0c0c0', '#808080', '#404040', '#000000']) {
    const l = luminance(onScreen(css, grey))
    ok(l > last, `darker on paper is lighter in the dark (${grey})`)
    last = l
  }
}

console.log('4) strength: garbage reads as 1, out of range as the end')
for (const bad of [NaN, Infinity, -Infinity, 'x', null, undefined]) {
  eq(T.pageCss('standard', true, bad), null, `dark ${bad}`)
  eq(T.pageCss('nord', false, bad), T.pageCss('nord', false, 1), `light ${bad}`)
}
eq(T.pageCss('gray', false, 99), T.pageCss('gray', false, 2), 'light clamps to 2')
eq(T.pageCss('standard', true, -3), T.pageCss('standard', true, 0.5), 'dark clamps to 0.5')

console.log('5) the white page: the document as printed in the dark chrome')
for (const choice of S.DARK_THEMES) {
  const look = T.themeLook(settings({ themeMode: 'dark', darkTheme: choice, whitePage: true }), false)
  eq(look.page, { filter: 'none', bg: '#ffffff', blend: 'normal' }, `${choice}: white paper, no filter`)
  eq(look.chrome, T.chromeCss(choice, true), `${choice}: its own chrome`)
  eq(look.inverted, false, `${choice}: nothing is inverted`)
}
eq(T.themeLook(settings({ whitePage: true, lightTheme: 'nord' }), false).page, T.pageCss('nord', false, 1), 'it means nothing in the light')
eq(T.themeLook(settings({ themeMode: 'dark' }), false).inverted, true, 'dark inverts')
eq(T.themeLook(settings({}), true).inverted, false, 'light does not')

console.log('6) a colour of the reader’s own, the whole cube')
for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) {
  const pick = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
  const light = T.lightTint(pick)
  ok(luminance(light) >= 0.75, `light ${pick}: ${light} over the floor`)
  ok(T.lightTint(light) === light, `light ${pick}: a fixed point`)
  for (const t of [0, 1, 2]) ok(luminance(T.pageCss(pick, false, t).bg) >= 0.75, `light ${pick} @${t}`)
  const lc = T.chromeCss(pick, false)
  for (const s of ['--bg-chrome', '--bg-elevated']) ok(contrast(lc[s], lc['--text']) >= 7, `light ${pick}: text on ${s}`)

  const dark = T.nightTint(pick)
  ok(T.nightTint(dark) === dark, `dark ${pick}: a fixed point`)
  ok(saturation(dark) <= 0.53, `dark ${pick}: ${dark} is muted`)
  for (const t of [0.5, 1, 1.5]) {
    const css = T.pageCss(pick, true, t)
    ok(contrast(onScreen(css, '#ffffff'), onScreen(css, '#000000')) >= 7, `dark ${pick} @${t}: the page reads`)
  }
  const dc = T.chromeCss(pick, true)
  for (const s of ['--bg-chrome', '--bg-elevated']) ok(contrast(dc[s], dc['--text']) >= 7, `dark ${pick}: text on ${s}`)
}
ok(saturation(T.nightTint('#ff0000')) > 0.3, 'pure red is muted, not grey')

console.log('7) the halves: each its own pick, else the other’s')
const pick = (light, dark) => [S.themeFor({ lightTheme: light, darkTheme: dark }, false), S.themeFor({ lightTheme: light, darkTheme: dark }, true)]
eq(pick(null, null), ['standard', 'standard'], 'nothing picked')
eq(pick('gruvbox', null), ['gruvbox', 'gruvbox'], 'the first pick counts for both')
eq(pick('gruvbox', 'nord'), ['gruvbox', 'nord'], 'a pick in the dark is the dark’s alone')
eq(pick('standard', 'nord'), ['standard', 'nord'], 'Standard picked is a pick')
eq(pick(null, 'black'), ['standard', 'black'], 'Black has no light version')
eq(pick('#AABBCC', null), ['#aabbcc', '#aabbcc'], 'a colour goes both ways')
eq(pick('plaid', 7), ['standard', 'standard'], 'junk is no pick')
eq([S.isDarkMode('auto', true), S.isDarkMode('auto', false), S.isDarkMode('light', true), S.isDarkMode('dark', false)], [true, false, false, true], 'auto follows the system')

console.log('8) settings from before 2026-12-16 keep their look')
const OLD = {
  theme: 'day', autoLight: 'day', autoDark: 'night', customTone: 'sepia', nightTone: 'warm',
  customTints: [], nightTints: [], themeTune: { sepia: 1, night: 1, custom: 1 }, language: 'nb'
}
const old = (patch) => S.settingsFromStored({ ...OLD, ...patch })
const shown = (s) => [s.themeMode, s.lightTheme, s.darkTheme, s.whitePage]
eq(shown(old({})), ['light', null, null, false], 'never touched = nothing picked')
eq(shown(old({ theme: 'night' })), ['dark', null, null, false], 'plain night, the same')
eq(shown(old({ theme: 'custom' })), ['light', 'sepia', 'standard', false], 'Sepia by day leaves the dark as it was')
eq(shown(old({ theme: 'sepia' })), ['light', 'sepia', 'standard', false], 'the oldest Sepia id')
eq(shown(old({ theme: 'nightHc' })), ['dark', 'standard', 'black', false], 'Night+ is Black')
eq(shown(old({ theme: 'night', nightTone: 'blue' })), ['dark', 'standard', 'blue', false], 'a night tone')
eq(shown(old({ theme: 'night', nightTone: 'paper' })), ['dark', 'standard', 'standard', true], 'White is the white page')
eq(shown(old({ theme: 'nightHc', nightTone: 'paper' })), ['dark', 'standard', 'black', false], '…which Night+ never had')
eq(shown(old({ theme: 'auto', autoLight: 'custom', customTone: 'green', autoDark: 'nightHc' })), ['auto', 'green', 'black', false], 'Auto keeps its two halves')
eq(shown(old({ theme: 'auto', autoLight: 'sepia', nightTone: '#182846' })), ['auto', 'sepia', '#182846', false], 'a picked night tint')
{
  const s = old({ theme: 'custom', customTone: 'sand' })
  eq(s.lightTheme, '#f2ecdc', 'Sand stays, as a colour of one’s own')
  eq(s.themeTints, ['#f2ecdc'], '…and is in the list')
  eq(T.pageCss(s.lightTheme, false, 1).bg, '#f2ecdc', '…and is the same paper')
}
eq(old({ theme: 'custom', customTone: '#AABBCC', customTints: ['#112233', '#aabbcc'], nightTints: ['#182846'] }).themeTints, ['#aabbcc', '#112233', '#182846'], 'one list of colours, the one in use first')
eq(old({ themeTune: { sepia: 1.5, night: 0.8, custom: 0.5 }, theme: 'sepia' }).themeTune, { light: 1.5, dark: 0.8 }, 'the strength of the old Sepia')
eq(old({ themeTune: { sepia: 1.5, night: 0.8, custom: 0.5 }, theme: 'custom' }).themeTune, { light: 0.5, dark: 0.8 }, 'the strength of a tone')
for (const k of ['theme', 'autoLight', 'autoDark', 'customTone', 'nightTone', 'customTints', 'nightTints'])
  ok(!(k in old({})), `${k} is gone after the move`)
eq(old({}).language, 'nb', 'other settings come along')
{
  const once = old({ theme: 'auto', autoLight: 'custom', customTone: 'blue', nightTone: 'green' })
  eq(S.settingsFromStored(JSON.parse(JSON.stringify(once))), once, 'the move happens once')
  eq(shown(S.settingsFromStored({ ...OLD, theme: 'night', themeMode: 'light', darkTheme: 'nord' })), ['light', null, 'nord', false], 'new keys win over old ones left behind')
}
for (const junk of [null, undefined, 7, 'x', [], {}]) eq(shown(S.settingsFromStored(junk)), ['light', null, null, false], `stored ${JSON.stringify(junk)}`)
{
  const s = S.settingsFromStored({ themeMode: 'noon', lightTheme: 'url(x)', darkTheme: '#12', whitePage: 'yes', themeTints: 'x', themeTune: { light: NaN, dark: 'bright' } })
  eq([...shown(s), s.themeTints, s.themeTune], ['light', null, null, false, [], { light: 1, dark: 1 }], 'every key is untrusted')
  eq(shown(S.settingsFromStored({ ...OLD, theme: 4, customTone: {}, nightTone: ['x'], themeTune: 'x' })), ['light', null, null, false], 'old junk too')
}

if (failures > 0) {
  console.error(`\n${failures} failure(s)`)
  process.exit(1)
}
console.log('\nAll theme checks passed.')
