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

/** Let the owner write to a file, and nothing more: on Windows this clears the
 *  read-only attribute, elsewhere every other permission bit stays as it was
 *  (a blanket 0666 would open a private document to everyone on the machine). */
function makeWritable(filePath: string): void {
  try {
    chmodSync(filePath, (statSync(filePath).mode & 0o777) | 0o200)
  } catch {
    // Best-effort: non-existent or non-chmodable filesystem
  }
}

/** The file is marked read-only (the attribute on Windows, no owner write bit
 *  elsewhere). Saving over one is the reader's decision, never ours. */
export function isReadOnly(filePath: string): boolean {
  try {
    return (statSync(filePath).mode & 0o200) === 0
  } catch {
    return false
  }
}

/** copyFileSync carries the read-only attribute along on Windows; a copy the
 *  reader asked for is theirs to go on writing in. */
export function copyWritable(from: string, to: string): void {
  copyFileSync(from, to)
  makeWritable(to)
}

/** The path engine writes should target; creates the draft copy on first use */
export function ensureDraft(originalPath: string): string {
  const draft = draftPathFor(originalPath)
  if (!existsSync(draft)) {
    mkdirSync(draftDir(), { recursive: true })
    // Writable even when the original is read-only (common on files received
    // through WeChat): the engine replaces the draft, and on Windows a rename
    // onto a read-only file fails with EPERM.
    copyWritable(originalPath, draft)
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
    // A draft left behind by v0.95.3 or earlier may still be read-only
    if (isReadOnly(draft)) makeWritable(draft)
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

/** Copy the draft over the original (atomic replace), then drop the draft.
 *  A read-only original is refused unless the reader has said yes to it
 *  (`overReadOnly`, askReadOnlyVerdict in index.ts); its protection is then
 *  gone for good, so the question comes once per file. */
export function saveDraft(originalPath: string, overReadOnly = false): void {
  const draft = draftPathFor(originalPath)
  if (!existsSync(draft)) return
  // The draft is keyed by the path as given, but the file is replaced under its
  // real name: renaming onto a Windows 8.3 alias ("EFFECT~1.pdf") would leave
  // the document literally named that (issue #24). loadPdf already hands the
  // renderer the long path; this covers a path that reached us any other way.
  const target = toLongPath(originalPath)
  const tmp = `${target}.pdfx-tmp`
  const protectedMode = isReadOnly(target) ? statSync(target).mode & 0o777 : null
  if (protectedMode !== null && !overReadOnly) throw new Error(`read-only: ${target}`)
  try {
    copyFileSync(draft, tmp)
    if (protectedMode !== null) makeWritable(target)
    renameSync(tmp, target)
  } catch (err) {
    // Nothing was replaced: leave the folder and the protection as they were
    if (protectedMode !== null) {
      try {
        chmodSync(target, protectedMode)
      } catch {
        /* the save's own error is the one to report */
      }
    }
    rmSync(tmp, { force: true })
    throw err
  }
  rmSync(draft, { force: true })
  rmSync(baselinePathFor(originalPath), { force: true })
}

export function discardDraft(originalPath: string): void {
  rmSync(draftPathFor(originalPath), { force: true })
  rmSync(baselinePathFor(originalPath), { force: true })
}
