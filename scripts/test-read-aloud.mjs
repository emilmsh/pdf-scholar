// The read-aloud language guess (src/renderer/src/read-language.ts) and the
// session gate (src/renderer/src/read-session.ts): which voice should read a
// document, and which start/stop/tab-switch/unmount wins the race against the
// awaited text extraction. Turkish shares «de»/«da» with Norwegian and «her»
// with English, so the first detector labelled Spanish, Dutch and
// diacritic-less Norwegian papers Turkish whenever a Turkish voice existed;
// plain toLowerCase() also turns İ into i + U+0307, so «BİR»/«GİBİ» never
// matched. Both are pinned here, along with the session-token invariants.
// Run: node scripts/test-read-aloud.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const dir = mkdtempSync(join(tmpdir(), 'read-aloud-'))
const out = join(dir, 'read-aloud.mjs')
await build({
  stdin: {
    contents: [
      `export * from './src/renderer/src/read-language'`,
      `export * from './src/renderer/src/read-session'`
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts'
  },
  outfile: out,
  format: 'esm',
  platform: 'node',
  bundle: true,
  logLevel: 'silent'
})
const R = await import(pathToFileURL(out).href)

let failures = 0
const eq = (got, want, msg) => {
  if (got !== want) {
    failures++
    console.error(`  ✗ ${msg}\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`)
  }
}
const ok = (cond, msg) => {
  if (!cond) {
    failures++
    console.error(`  ✗ ${msg}`)
  }
}
const texts = (s) => [{ text: s }]

// --- Turkish is recognised from its own signals ------------------------------
eq(
  R.detectDocLanguage(
    texts(
      'Bu çalışma, Türkiye’deki öğrencilerin nasıl öğrendiğini araştırmak için yapıldı. ' +
        'Veriler bir anket ile toplandı ve sonuçlar şey gösterdi. Çalışmanın amacı, ' +
        'öğretmenlerin kullandığı yöntemleri anlamak ve bu konuda öneriler sunmaktır.'
    )
  ),
  'tr',
  'Turkish prose with its diacritics is Turkish'
)
eq(
  R.detectDocLanguage(
    texts(
      'Bu calisma, Turkiye’deki ogrencilerin nasil ogrendigini arastirmak icin yapildi. ' +
        'Veriler bir anket ile toplandi ve sonuclar sey gosterdi. Calismanin amaci, ' +
        'ogretmenlerin kullandigi yontemleri anlamak ve bu konuda oneriler sunmaktir.'
    )
  ),
  'tr',
  'an OCR pass that stripped ç/ş/ğ/ı still reads as Turkish'
)
eq(
  R.detectDocLanguage(
    texts('TÜRKİYE’DE YÜKSEKÖĞRETİM: Bu çalışmada öğrencilerin başarısı incelenmiştir.')
  ),
  'tr',
  'upper-case Turkish is Turkish (the sample is lower-cased first)'
)
// The I/İ trap: toLowerCase() maps İ to i + U+0307, so these words never
// match «bir»/«gibi» unless the combining dot is removed. With only those
// signals (no ç/ş/ğ/ı), the old fold scored 4 and fell back to English.
eq(
  R.detectDocLanguage(
    texts('BİR SONRA GİBİ KADAR OLARAK NEDEN.')
  ),
  'tr',
  'BİR/GİBİ with İ still reads as Turkish after the I/İ fold'
)

// --- the shared stopwords no longer mislabel other languages ----------------
eq(
  R.detectDocLanguage(
    texts(
      'Este estudio examina de qué manera de los estudiantes de la universidad de Madrid ' +
        'aprenden. Los datos de la encuesta de la facultad de educación se analizan.'
    )
  ),
  'en',
  'Spanish, whose «de» used to count as Turkish, is not Turkish'
)
eq(
  R.detectDocLanguage(
    texts(
      'De studenten van de universiteit van Amsterdam leren de stof door de opdrachten ' +
        'de hele week te maken. De resultaten van de enquete zijn de basis.'
    )
  ),
  'en',
  'Dutch, whose «de» used to count as Turkish, is not Turkish'
)
eq(
  R.detectDocLanguage(
    texts(
      'the study of the students and the results of the survey are in this chapter ' +
        'with her notes and the data from the faculty'
    )
  ),
  'en',
  'English with «her» is not Turkish'
)
eq(
  R.detectDocLanguage(
    texts(
      'Studien undersøker hvordan studentene lærer. Dataene er samlet inn med et skjema ' +
        'og analysert med en enkel modell. Resultatene viser at de fleste lærer godt.'
    )
  ),
  'nb',
  'Norwegian with æøå is Norwegian'
)
// OCR with the English model can lose æ/ø/å; the Norwegian function words
// alone must still beat Turkish's removed «de»/«da».
eq(
  R.detectDocLanguage(
    texts(
      'Studien undersoker hvordan studentene laerer. Dataene er samlet inn med et skjema ' +
        'og analysert med en enkel modell. Resultatene viser at de fleste laerer godt.'
    )
  ),
  'nb',
  'Norwegian whose diacritics an OCR pass lost is still Norwegian'
)

// --- edge cases -------------------------------------------------------------
eq(R.detectDocLanguage([]), 'en', 'no text falls back to English')
eq(R.detectDocLanguage(texts('')), 'en', 'empty text falls back to English')
eq(R.detectDocLanguage(texts('1234 — 5678')), 'en', 'figures alone fall back to English')
eq(R.detectDocLanguage(texts('de de de de de de de de')), 'en', 'repeated shared «de» is not enough for Turkish')

// --- voice prefixes ---------------------------------------------------------
eq(R.voicePrefixes('nb').join(','), 'nb,no', 'Bokmål accepts nb and no voices')
eq(R.voicePrefixes('tr').join(','), 'tr', 'Turkish asks for a tr voice')
eq(R.voicePrefixes('en').join(','), 'en', 'English asks for an en voice')
eq(R.voicePrefixes('zh').join(','), 'en', 'Chinese keeps the safe English fallback (no zh rule here)')

// --- start/stop/unmount race gate -------------------------------------------
// startReadAloud awaits buildPageTexts (OCR can take minutes). Every event in
// that gap must make the late continuation a no-op:
//   stop            -> begin, then invalidate
//   tab switch      -> begin, active=false, invalidate
//   second start    -> begin twice; only the last token is current
//   unmount         -> begin, then invalidate
//   stale callback  -> a session object is not the one the ref holds
const gate = () => ({ token: 0, active: true })
{
  const g = gate()
  const started = R.beginReadRun(g)
  ok(R.readRunIsCurrent(g, started), 'a start is current until something invalidates it')
  R.invalidateReadRun(g) // stopReadAloud
  ok(!R.readRunIsCurrent(g, started), 'stop during extraction invalidates the start')
}
{
  const g = gate()
  const started = R.beginReadRun(g)
  g.active = false // tab switched away
  R.invalidateReadRun(g)
  ok(!R.readRunIsCurrent(g, started), 'a tab switch during extraction invalidates the start')
}
{
  const g = gate()
  const first = R.beginReadRun(g)
  const second = R.beginReadRun(g)
  ok(!R.readRunIsCurrent(g, first), 'a second start invalidates the first extraction')
  ok(R.readRunIsCurrent(g, second), 'the latest start stays current')
}
{
  const g = gate()
  const started = R.beginReadRun(g)
  R.invalidateReadRun(g) // unmount cleanup
  ok(!R.readRunIsCurrent(g, started), 'unmount during extraction invalidates the start')
}
{
  const g = gate()
  const started = R.beginReadRun(g)
  g.active = false
  ok(!R.readRunIsCurrent(g, started), 'a background tab never starts speaking, even before invalidate')
}
{
  const session = { stopped: false }
  ok(R.sameReadSession(session, session), 'a live session matches itself')
  ok(!R.sameReadSession(session, { stopped: false }), 'a replacement session is a different object')
  ok(!R.sameReadSession(null, session), 'a cleared session matches nothing')
}

if (failures) {
  console.error(`\nread-aloud: ${failures} failure(s)`)
  process.exit(1)
}
console.log('read-aloud: all good')
