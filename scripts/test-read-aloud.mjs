// The read-aloud language guess (src/renderer/src/read-language.ts): which
// voice should read a document. Turkish shares «de»/«da» with Norwegian and
// «her» with English, so the first version labelled Spanish, Dutch and
// diacritic-less Norwegian papers Turkish whenever a Turkish voice existed.
// This pins the stopword sets, the decision floor and the voice prefixes.
// Run: node scripts/test-read-aloud.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'read-language-'))
const out = join(dir, 'read-language.mjs')
await build({
  entryPoints: [fileURLToPath(new URL('../src/renderer/src/read-language.ts', import.meta.url))],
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

if (failures) {
  console.error(`\nread-aloud: ${failures} failure(s)`)
  process.exit(1)
}
console.log('read-aloud: all good')
