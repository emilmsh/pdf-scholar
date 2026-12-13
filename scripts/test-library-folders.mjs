// Folders and search in the library (src/shared/library-folders.ts, with the
// recents rules in src/shared/recents.ts that both stores share).
//
// What would go wrong silently without these: a document filed in a folder
// falling off the twenty-entry cap and vanishing from its folder; opening a
// document, pinning or unpinning it quietly dropping its folders; «Nylige»
// suddenly listing every filed document ever (it must show exactly the list it
// did before folders); a deleted folder leaving ids behind that a new folder
// could never match; and a stored file or a renderer's message — both
// untrusted — reshaping the state file (a control character in a name, a
// thousand folders, an op of the wrong kind).
// Run: node scripts/test-library-folders.mjs
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const buildDir = mkdtempSync(join(tmpdir(), 'library-folders-build-'))
const bundle = async (rel, name) => {
  const outfile = join(buildDir, name)
  await build({
    entryPoints: [fileURLToPath(new URL(rel, import.meta.url))],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    logLevel: 'silent'
  })
  return import(pathToFileURL(outfile).href)
}
const F = await bundle('../src/shared/library-folders.ts', 'folders.mjs')
const R = await bundle('../src/shared/recents.ts', 'recents.mjs')
const { RECENTS_MAX } = await bundle('../src/shared/defaults.ts', 'defaults.mjs')

let failures = 0
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  (' + detail + ')' : ''}`)
  if (!cond) failures++
}
const json = (v) => JSON.stringify(v)
const entry = (i, extra = {}) => ({ path: `C:/papers/p${i}.pdf`, name: `p${i}.pdf`, lastOpened: 1000 - i, ...extra })
const list = (n) => Array.from({ length: n }, (_, i) => entry(i))

// ---------- 1. Names ----------
{
  check('a name is trimmed and its whitespace runs become one space', F.cleanFolderName('  Math \t  101  ') === 'Math 101')
  check('control and bidi characters do not survive', F.cleanFolderName('Ma\u0000th\u202e\u200f') === 'Ma th')
  check('an empty or blank name is no name', F.cleanFolderName('') === null && F.cleanFolderName('   ') === null && F.cleanFolderName(7) === null)
  const long = F.cleanFolderName('x'.repeat(500))
  check('a runaway name is cut at FOLDER_NAME_MAX', long.length === F.FOLDER_NAME_MAX)
  check('æøå and CJK pass untouched', F.cleanFolderName('Økonomi 经济') === 'Økonomi 经济')
  const fs = [{ id: 'a', name: 'Fysikk', createdAt: 1 }]
  check('a name is taken case-folded', F.folderNameTaken(fs, 'FYSIKK') && !F.folderNameTaken(fs, 'Fysikk', 'a'))
  const nfd = [{ id: 'b', name: 'A\u030Arsrapporter', createdAt: 1 }]
  check('«Årsrapporter» typed is taken by the same name stored as A + ring', F.folderNameTaken(nfd, 'Årsrapporter'))
  const sorted = F.sortFolders([
    { id: '1', name: 'Kurs 10', createdAt: 0 },
    { id: '2', name: 'kurs 2', createdAt: 0 },
    { id: '3', name: 'CS', createdAt: 0 }
  ])
  check('folders sort alphabetically with numbers in number order', json(sorted.map((f) => f.id)) === json(['3', '2', '1']))
}

// ---------- 2. The stored folder list is untrusted input ----------
{
  check('not a list is no folders', json(F.normalizeFolders({ a: 1 })) === '[]' && json(F.normalizeFolders(null)) === '[]')
  const n = F.normalizeFolders([
    { id: 'math', name: 'Math', createdAt: 5 },
    { id: 'math', name: 'Again', createdAt: 6 },
    { id: 'bad id!', name: 'X' },
    { id: 'phys', name: '' },
    { id: 'phys2', name: 'MATH' },
    'junk',
    { id: 'cs', name: 'CS', createdAt: 'yesterday' }
  ])
  check('a bad id, an empty name, an id or a name twice are dropped', json(n.map((f) => f.id)) === json(['math', 'cs']), json(n))
  check('a createdAt that is not a number reads as 0', n[1].createdAt === 0)
  const many = F.normalizeFolders(Array.from({ length: 500 }, (_, i) => ({ id: `f${i}`, name: `F${i}`, createdAt: i })))
  check('at most FOLDERS_MAX folders are kept', many.length === F.FOLDERS_MAX)
}

// ---------- 3. Entries: folders survive the shape check, the cap, opening and pinning ----------
{
  const raw = [{ ...entry(0), folders: ['math', 'math', 'bad id!', 7, 'cs'] }, entry(1), { ...entry(2), folders: 'math' }]
  const n = R.normalizeRecents(raw)
  check('an entry keeps its valid folder ids, each once', json(n[0].folders) === json(['math', 'cs']))
  check('an entry in no folder carries no folders key', !('folders' in n[1]) && !('folders' in n[2]))

  // A document filed long ago, now far down the list
  const filed = [...list(RECENTS_MAX + 5)]
  filed[RECENTS_MAX + 3] = { ...filed[RECENTS_MAX + 3], folders: ['math'] }
  const trimmed = R.trimRecents(filed)
  check('a document in a folder outlives the cap', trimmed.some((r) => r.folders?.includes('math')))
  check('…and the cap still holds for the rest', trimmed.filter((r) => !r.folders).length === RECENTS_MAX)

  const opened = R.recordRecent([{ ...entry(3), folders: ['math'], pinnedAt: 9 }, entry(4)], entry(3).path, 'p3.pdf', 5000)
  check('opening a document keeps its folders and its pin', json(opened[0].folders) === json(['math']) && opened[0].pinnedAt === 9 && opened[0].lastOpened === 5000)
  const unpinned = R.pinRecent([{ ...entry(3), folders: ['math'], pinnedAt: 9 }], entry(3).path, false, 1)
  check('unpinning keeps its folders', json(unpinned[0].folders) === json(['math']) && unpinned[0].pinnedAt === undefined)
  const restored = R.restoreRecent([entry(1)], { ...entry(3), folders: ['cs'] }, 0)
  check('the undo of a removal brings its folders back', json(restored[0].folders) === json(['cs']))
}

// ---------- 4. Changes, as both stores apply them ----------
{
  let lib = { folders: [], recents: list(4) }
  lib = F.applyFolderOp(lib, { kind: 'create', id: 'math', name: 'Math', paths: [] }, 100)
  check('create adds a folder', lib.folders.length === 1 && lib.folders[0].createdAt === 100)
  const same = F.applyFolderOp(lib, { kind: 'create', id: 'math2', name: 'MATH' }, 101)
  check('a name taken leaves the library as it was (the same object)', same === lib)
  const again = F.applyFolderOp(lib, { kind: 'create', id: 'math', name: 'Other' }, 101)
  check('an id taken leaves it as it was', again === lib)

  lib = F.applyFolderOp(lib, { kind: 'create', id: 'phys', name: 'Physics', paths: [entry(1).path, 'C:/not/in/recents.pdf'] }, 102)
  check('create with paths files those documents at once, and ignores a path not in the library', json(F.folderEntries(lib.recents, 'phys').map((r) => r.path)) === json([entry(1).path]))

  lib = F.applyFolderOp(lib, { kind: 'file', id: 'math', path: entry(0).path, member: true }, 103)
  lib = F.applyFolderOp(lib, { kind: 'file', id: 'math', path: entry(1).path, member: true }, 103)
  check('one document can be in two folders', json(lib.recents[1].folders) === json(['phys', 'math']))
  const twice = F.applyFolderOp(lib, { kind: 'file', id: 'math', path: entry(0).path, member: true }, 104)
  check('filing it again changes nothing', twice === lib)
  const noFolder = F.applyFolderOp(lib, { kind: 'file', id: 'ghost', path: entry(0).path, member: true }, 104)
  check('filing into a folder that does not exist changes nothing', noFolder === lib)

  const counts = F.folderCounts(lib.recents)
  check('the counts per folder', counts.get('math') === 2 && counts.get('phys') === 1)

  lib = F.applyFolderOp(lib, { kind: 'rename', id: 'phys', name: 'Fysikk' }, 105)
  check('rename keeps the id and the documents', lib.folders.find((f) => f.id === 'phys').name === 'Fysikk' && F.folderEntries(lib.recents, 'phys').length === 1)
  const clash = F.applyFolderOp(lib, { kind: 'rename', id: 'phys', name: 'math' }, 105)
  check('renaming onto another folder’s name changes nothing', clash === lib)
  const own = F.applyFolderOp(lib, { kind: 'rename', id: 'phys', name: 'FYSIKK' }, 105)
  check('a folder may change the case of its own name', own.folders.find((f) => f.id === 'phys').name === 'FYSIKK')

  lib = F.applyFolderOp(lib, { kind: 'file', id: 'math', path: entry(0).path, member: false }, 106)
  check('taking a document out of its only folder leaves no folders key', !('folders' in lib.recents[0]))

  const before = lib
  const paths = F.folderEntries(lib.recents, 'math').map((r) => r.path)
  lib = F.applyFolderOp(lib, { kind: 'delete', id: 'math' }, 107)
  check('delete takes the folder and every reference to it', !lib.folders.some((f) => f.id === 'math') && !lib.recents.some((r) => r.folders?.includes('math')))
  check('…and leaves the documents in the library', lib.recents.length === before.recents.length)
  lib = F.applyFolderOp(lib, { kind: 'create', id: 'math', name: 'Math', paths }, 108)
  check('the undo (create with the old id and its documents) puts it back', json(F.folderEntries(lib.recents, 'math').map((r) => r.path)) === json(paths))

  const full = { folders: Array.from({ length: F.FOLDERS_MAX }, (_, i) => ({ id: `f${i}`, name: `F${i}`, createdAt: 0 })), recents: [] }
  check('no folder past FOLDERS_MAX', F.applyFolderOp(full, { kind: 'create', id: 'x', name: 'X' }, 1) === full)
}

// ---------- 5. A change from a renderer is untrusted input ----------
{
  check('an unknown kind is refused', F.sanitizeFolderOp({ kind: 'drop', id: 'a' }) === null)
  check('a bad id is refused', F.sanitizeFolderOp({ kind: 'delete', id: '../../x' }) === null)
  check('a create with no name is refused', F.sanitizeFolderOp({ kind: 'create', id: 'a', name: '  ' }) === null)
  const c = F.sanitizeFolderOp({ kind: 'create', id: 'a', name: ' Ma\u202eth ', paths: ['x.pdf', 3, '', null], extra: 1 })
  check('a create is cleaned: name, paths, nothing else', json(c) === json({ kind: 'create', id: 'a', name: 'Ma th', paths: ['x.pdf'] }), json(c))
  check('member is true only when it is true', F.sanitizeFolderOp({ kind: 'file', id: 'a', path: 'x', member: 'yes' }).member === false)
  check('a file op without a path is refused', F.sanitizeFolderOp({ kind: 'file', id: 'a', member: true }) === null)
  check('not an object is refused', F.sanitizeFolderOp('delete') === null && F.sanitizeFolderOp(null) === null)
}

// ---------- 6. Stale references, and a move ----------
{
  const recents = [{ ...entry(0), folders: ['gone', 'math'] }, { ...entry(1), folders: ['gone'] }, entry(2)]
  const pruned = F.pruneFolderRefs(recents, [{ id: 'math', name: 'Math', createdAt: 0 }])
  check('an id naming no folder is pruned', json(pruned[0].folders) === json(['math']) && !('folders' in pruned[1]))
  check('an entry with nothing stale is the same object', pruned[2] === recents[2])
  const moved = F.addToFolders([entry(5), { ...entry(6), folders: ['cs'] }], entry(6).path, ['math', 'cs'])
  check('a moved file’s new entry takes its old folders, each once', json(moved[1].folders) === json(['cs', 'math']))
}

// ---------- 7. What «Nylige» shows, and the search ----------
{
  const all = list(RECENTS_MAX + 4).map((r, i) => (i >= RECENTS_MAX ? { ...r, folders: ['math'] } : r))
  all[1] = { ...all[1], pinnedAt: 3 }
  const view = F.recentView(all)
  const unfiled = all.map(({ folders, ...r }) => r)
  check(
    '«Nylige» shows the pinned and the RECENTS_MAX newest of the rest — the list the same documents gave before folders',
    json(view.map((r) => r.path)) === json(R.trimRecents(unfiled).map((r) => r.path)) && view.length === RECENTS_MAX + 1
  )
  check('…so a document kept only by its folder is not in it', !view.some((r) => r.path === all[all.length - 1].path))
  const plain = list(8)
  check('a library without folders shows exactly what it did', json(F.recentView(plain)) === json(R.trimRecents(plain)))

  const lib = [
    { path: 'C:/Kurs/Matte/Lineær algebra.pdf', name: 'Lineær algebra.pdf', lastOpened: 3 },
    { path: 'C:/Kurs/Fysikk/Kvantemekanikk.pdf', name: 'Kvantemekanikk.pdf', lastOpened: 2 },
    { path: 'https://arxiv.org/pdf/1706.03762', name: 'Attention (1+1).pdf', lastOpened: 1 }
  ]
  const names = (q) => json(F.searchRecents(lib, q).map((r) => r.name))
  check('a word in the name finds it, case-folded with æøå', names('LINEÆR') === json(['Lineær algebra.pdf']))
  check('a word in the path finds it', names('fysikk') === json(['Kvantemekanikk.pdf']))
  check('every word must occur', names('kurs algebra') === json(['Lineær algebra.pdf']) && names('kurs arxiv') === '[]')
  check('regex characters are literal', names('(1+1)') === json(['Attention (1+1).pdf']) && names('.*') === '[]')
  check('nothing typed matches everything', F.searchRecents(lib, '   ').length === 3)

  // A folder's name finds what is filed in it (Emil, 2026-12-13)
  const shelves = [
    { id: 'f-phys', name: 'Physics', createdAt: 1 },
    { id: 'f-ml', name: 'Machine learning', createdAt: 2 }
  ]
  const filed = [
    { ...lib[0] },
    { ...lib[1], folders: ['f-phys'] },
    { ...lib[2], folders: ['f-ml', 'f-gone'] }
  ]
  const inShelves = (q) => json(F.searchRecents(filed, q, shelves).map((r) => r.name))
  check('a folder name finds the documents in it', inShelves('physics') === json(['Kvantemekanikk.pdf']))
  check('a folder name of several words, case-folded', inShelves('MACHINE learning') === json(['Attention (1+1).pdf']))
  check('a folder word and a name word together', inShelves('physics kvante') === json(['Kvantemekanikk.pdf']) && inShelves('physics algebra') === '[]')
  check('an id naming no folder adds nothing', inShelves('f-gone') === '[]')
  check('without the folder list only name and path count', json(F.searchRecents(filed, 'physics').map((r) => r.name)) === '[]')
}

console.log(failures === 0 ? '\nAll library-folder checks passed.' : `\n${failures} check(s) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
