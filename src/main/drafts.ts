// Draft (shadow-file) model: annotation writes never touch the original PDF.
// The first mutation copies the original into userData/drafts/<hash>.pdf and
// all engine operations target that copy. "Save" copies the draft back over
// the original (atomically); closing without saving discards the draft. A
// draft left behind by a crashed session is picked up silently on next open,
// so unsaved work survives.
import { app } from 'electron'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { toLongPath } from './long-path'

function draftDir(): string {
  return join(app.getPath('userData'), 'drafts')
}

export function draftPathFor(originalPath: string): string {
  const hash = createHash('sha1').update(originalPath.toLowerCase()).digest('hex').slice(0, 20)
  return join(draftDir(), `${hash}.pdf`)
}

/** Sidecar recording the original file's mtime at the moment editing began —
 *  the baseline `wasModifiedExternally` compares against. */
function baselinePathFor(originalPath: string): string {
  return `${draftPathFor(originalPath)}.baseline.json`
}

export function hasDraft(originalPath: string): boolean {
  return existsSync(draftPathFor(originalPath))
}

function makeWritableSync(filePath: string): void {
  try {
    chmodSync(filePath, 0o666)
  } catch {
    // Best-effort: non-existent or non-chmodable filesystem
  }
}

/** The path engine writes should target; creates the draft copy on first use */
export function ensureDraft(originalPath: string): string {
  const draft = draftPathFor(originalPath)
  if (!existsSync(draft)) {
    mkdirSync(draftDir(), { recursive: true })
    copyFileSync(originalPath, draft)
    // Windows copyFileSync preserves the ReadOnly bit (common on WeChat and
    // downloaded PDFs); a read-only draft makes flush() rename fail with EPERM.
    makeWritableSync(draft)
    try {
      writeFileSync(
        baselinePathFor(originalPath),
        JSON.stringify({ mtimeMs: statSync(originalPath).mtimeMs })
      )
    } catch {
      // Best-effort — a missing baseline just means the external-change
      // check below stays silent (no false positive, no crash).
    }
  } else {
    // Also heal pre-existing read-only drafts created before this fix
    makeWritableSync(draft)
  }
  return draft
}

/** The path to read current document bytes from (draft when one exists) */
export function readPathFor(originalPath: string): string {
  const draft = draftPathFor(originalPath)
  return existsSync(draft) ? draft : originalPath
}

/** True when the original file's mtime has moved past the baseline recorded
 *  when the draft was created — i.e. something outside the app touched it
 *  after this session started annotating. False (never a false alarm) when
 *  there is no draft, no baseline, or the original is gone. */
export function wasModifiedExternally(originalPath: string): boolean {
  if (!hasDraft(originalPath) || !existsSync(originalPath)) return false
  try {
    const { mtimeMs } = JSON.parse(readFileSync(baselinePathFor(originalPath), 'utf8')) as {
      mtimeMs: number
    }
    // A small buffer absorbs filesystem timestamp jitter/rounding, not real edits
    return statSync(originalPath).mtimeMs > mtimeMs + 1000
  } catch {
    return false
  }
}

/** Copy the draft over the original (atomic replace), then drop the draft */
export function saveDraft(originalPath: string): void {
  const draft = draftPathFor(originalPath)
  if (!existsSync(draft)) return
  // The draft is keyed by the path as given, but the file is replaced under its
  // real name: renaming onto a Windows 8.3 alias ("EFFECT~1.pdf") would leave
  // the document literally named that (issue #24). loadPdf already hands the
  // renderer the long path; this covers a path that reached us any other way.
  const target = toLongPath(originalPath)
  const tmp = `${target}.pdfx-tmp`
  copyFileSync(draft, tmp)
  makeWritableSync(tmp)
  try {
    try {
      renameSync(tmp, target)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'EPERM' || code === 'EACCES') {
        // On Windows, renaming over a ReadOnly original (e.g. WeChat files)
        // throws EPERM until the target's ReadOnly attribute is cleared.
        makeWritableSync(target)
        renameSync(tmp, target)
      } else {
        throw err
      }
    }
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
  makeWritableSync(draft)
  rmSync(draft, { force: true })
  rmSync(baselinePathFor(originalPath), { force: true })
}

export function discardDraft(originalPath: string): void {
  const draft = draftPathFor(originalPath)
  makeWritableSync(draft)
  rmSync(draft, { force: true })
  rmSync(baselinePathFor(originalPath), { force: true })
}
