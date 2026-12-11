// Case folding for search, independent of the machine's locale.
//
// `toLocaleLowerCase()` follows the OS locale: on a Turkish machine «IO»
// becomes «ıo», so typing «io» stops matching an English path, model id or
// folder name. Plain `toLowerCase()` fixes the ASCII case but maps «İ» to
// «i» + U+0307, so «içindekiler» stops matching «İçindekiler». This folds both
// sides the same way: lowercase, then drop the combining dot the Turkish
// capital leaves behind. Used by the tab strip, the library's folders/search,
// annotation search and the shortcut/model filters.
export function foldForSearch(value: string): string {
  return value.toLowerCase().replace(/\u0307/g, '')
}
