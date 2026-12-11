// The read-aloud language guess (useReadAloud.ts): which voice should read a
// document whose text says nothing about its own language. Pure and separate
// from the hook so the stopword lists and the decision threshold have a test
// (scripts/test-read-aloud.mjs) — a wrong guess only picks the wrong voice, but
// it made Norwegian-without-æøå and Spanish/Dutch «de» texts read as Turkish.
import type { PageText } from './search'

export type ReadLanguage = 'nb' | 'en' | 'tr'

/** Voice-locale prefixes for a language: Bokmål and Nynorsk machines expose
 *  either code, and an English voice is the safe fallback for anything else
 *  (including Chinese, which has no detector and no bundled voice rule here). */
export function voicePrefixes(lang: string): string[] {
  return lang === 'nb' ? ['nb', 'no'] : lang === 'tr' ? ['tr'] : ['en']
}

/** Stopwords that are effectively unique to Turkish. Deliberately absent:
 *  «de», «da» and «her» — they are Norwegian, Spanish, French, Dutch or
 *  English words too, and three of them were enough to mislabel a short
 *  non-Turkish sample as Turkish. */
const TURKISH_WORDS =
  /(?<![\p{L}])(?:ve|bir|için|çok|olarak|kadar|sonra|önce|şey|gibi|daha|ise|ama|veya|hem|şu|nasıl|neden|kendi|değil|ancak|çünkü|arasında|tarafından)(?![\p{L}])/gu

/** The same signals after OCR with an English model has stripped ç/ş/ğ/ı.
 *  Only words that stay distinctive without diacritics are here — «once»,
 *  «hem» and «ama» are English/Spanish words and would undo the point. */
const TURKISH_ASCII_WORDS =
  /(?<![\p{L}])(?:ve|bir|icin|cok|sey|gibi|kadar|olarak|sonra|nasil|neden|veya|degil|ancak|cunku|arasinda|tarafindan)(?![\p{L}])/gu

/** Norwegian stopwords, with Unicode word edges: \b treats only ASCII letters
 *  as word characters, so «å» and «på» could never match at all. */
const NORWEGIAN_WORDS =
  /(?<![\p{L}])(?:og|ikke|det|som|på|til|med|har|å|skal|kan|fra|ved|også|eller|være)(?![\p{L}])/gu

const ENGLISH_WORDS = /\b(?:the|of|and|that|with|this|from|which|are|have|been|their)\b/g

/** Is the document Norwegian, Turkish or English? A crude stopword/character
 *  count is enough for choosing a voice, but Turkish needs a floor: its
 *  two-point diacritics (ç ş ğ ı) and the words above decide, and a sample
 *  must clear them clearly before it outranks Norwegian or English. */
const sampleText = (texts: readonly Pick<PageText, 'text'>[]): string =>
  texts
    .slice(0, 3)
    .map((p) => p.text)
    .join(' ')

export function detectDocLanguage(texts: readonly Pick<PageText, 'text'>[]): ReadLanguage {
  // Turkish casing: plain toLowerCase() turns İ into i + U+0307, so
  // «BİR»/«GİBİ» never match the words below; drop the combining dot after
  // the fold. The detector does not know the language yet, so it cannot use
  // toLocaleLowerCase('tr') — this is the one Turkish-specific rule that does
  // not mis-fold the other languages we compare against.
  const sample = sampleText(texts).toLowerCase().replace(/\u0307/g, '').slice(0, 4000)
  const nbHits =
    (sample.match(NORWEGIAN_WORDS) ?? []).length +
    (sample.match(/[æøå]/g) ?? []).length * 2
  const trHits =
    (sample.match(TURKISH_WORDS) ?? []).length +
    (sample.match(TURKISH_ASCII_WORDS) ?? []).length +
    (sample.match(/[çşğış]/g) ?? []).length * 2
  const enHits = (sample.match(ENGLISH_WORDS) ?? []).length
  // Six points is roughly three distinctive words or two diacritic-rich words
  // in a 4000-character sample. Below that, a stray word must not decide.
  if (trHits >= 6 && trHits > nbHits && trHits > enHits) return 'tr'
  return nbHits > enHits ? 'nb' : 'en'
}
