// The dictionaries' two tiers (src/renderer/src/i18n.ts): nb and en are FULL —
// the type system holds them — and every other language is ADDED, a partial
// dictionary whose missing keys read as English until they are filled in.
//
//   npm run test:i18n   — the gate (CI): every {placeholder} an added
//                         language writes is one the English string has, and
//                         English has every placeholder nb has; an added
//                         language's gaps are counted, never a failure.
//   npm run check:i18n  — the same, listing every missing key with its
//                         English text: the work list filled in one batch
//                         before a release (docs/RELEASE.md § 1).
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const list = process.argv.includes('--list')
const SRC = fileURLToPath(new URL('../src/renderer/src/i18n.ts', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'i18n-'))
const out = join(dir, 'i18n.mjs')
await build({
  entryPoints: [SRC],
  outfile: out,
  format: 'esm',
  bundle: true,
  platform: 'node',
  logLevel: 'silent'
})
const { DICTIONARY_SOURCES: D, t, setLanguage } = await import(pathToFileURL(out).href)

let failures = 0
const fail = (msg) => {
  failures++
  console.error(`  ✗ ${msg}`)
}
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])

const keys = Object.keys(D.nb)

// English is full and says what nb says, placeholders and all
for (const k of keys) {
  if (typeof D.en[k] !== 'string') fail(`en lacks ${k}`)
  else if (!same(placeholders(D.nb[k]), placeholders(D.en[k])))
    fail(`en ${k}: {${placeholders(D.en[k]).join('},{')}} where nb has {${placeholders(D.nb[k]).join('},{')}}`)
}

for (const [lang, dict] of Object.entries(D.added)) {
  const missing = []
  for (const k of keys) {
    const v = dict[k]
    if (v === undefined) {
      missing.push(k)
      continue
    }
    if (typeof v !== 'string' || v.trim() === '') fail(`${lang} ${k} is empty`)
    // A placeholder English does not have would show as «{name}» on screen;
    // one left out drops a value the sentence needs
    else if (!same(placeholders(v), placeholders(D.en[k])))
      fail(`${lang} ${k}: {${placeholders(v).join('},{')}} where en has {${placeholders(D.en[k]).join('},{')}}`)
  }
  for (const k of Object.keys(dict)) if (!(k in D.nb)) fail(`${lang} has ${k}, which nb does not`)
  console.log(`${lang}: ${keys.length - missing.length} of ${keys.length} strings, ${missing.length} reading as English`)
  if (list) for (const k of missing) console.log(`  ${k}: ${JSON.stringify(D.en[k])}`)

  // The fallback itself: a key the language lacks reads as English, one it has
  // reads as itself
  setLanguage(lang)
  const had = keys.find((k) => dict[k] !== undefined && dict[k] !== D.en[k])
  if (had && t(had) !== dict[had]) fail(`${lang}: t('${had}') did not read the ${lang} string`)
  const gap = missing[0]
  if (gap && t(gap) !== D.en[gap]) fail(`${lang}: t('${gap}') did not fall back to English`)
}

// A dictionary stood in with a gap: the fallback must hold even when nothing
// is missing in the real ones today
{
  const k = keys.find((x) => placeholders(D.en[x]).length === 0)
  const saved = D.added.zh[k]
  delete D.added.zh[k]
  setLanguage('zh')
  if (t(k) !== D.en[k]) fail(`a key zh lacks (${k}) does not read as English`)
  D.added.zh[k] = saved
}

if (failures) {
  console.error(`\n${failures} failure(s)`)
  process.exit(1)
}
console.log(list ? '\ni18n: checks passed' : 'i18n: checks passed (npm run check:i18n lists the gaps)')
