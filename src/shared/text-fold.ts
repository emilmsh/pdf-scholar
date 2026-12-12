// Case folding for the searches over NAMES — tabs, the library, its folders,
// annotations, models, tools, shortcuts — the same on every machine.
//
// `toLocaleLowerCase()` follows the OS locale: on a Turkish machine «IO»
// becomes «ıo», so typing «io» stops matching an English path, model id or
// folder name. Plain `toLowerCase()` fixes that but maps «İ» to «i» + U+0307,
// so «içindekiler» stops matching «İçindekiler»: the combining dot is dropped.
// And a name can carry the same letter in two Unicode forms — «Å» as one
// character or as «A» + ring (file names from macOS and zip archives), «é»
// likewise, a «ﬁ» ligature, full-width «ＰＤＦ» — so both sides are brought
// to NFKC first.
//
// Not folded, on purpose: «ß» ↔ «ss» and accents («resume» does not find
// «résumé») — both widen what a word finds, and Norwegian keeps «å» apart from
// «a». The document search (search.ts) and the conversation search
// (chat-history.ts) have rules of their own: their hits address offsets in the
// text, which a fold that changes lengths would break.
export function foldForSearch(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/̇/g, '')
}

/** Every word of `query` occurs in `haystack`, both folded; an empty query
 *  matches everything */
export function matchesAllWords(haystack: string, query: string): boolean {
  const words = foldForSearch(query).split(/\s+/).filter((w) => w !== '')
  if (words.length === 0) return true
  const hay = foldForSearch(haystack)
  return words.every((w) => hay.includes(w))
}
