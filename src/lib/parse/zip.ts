import { unzip, type Unzipped } from 'fflate'
import { locateAll, locateFile, type LocatedFile } from './locate'
import { dedupe, parseConnectionsJsonDetailed } from './normalize'
import { parseConnectionsHtml } from './html'
import { emptyBundle, type Connection, type ExportBundle, type ListKind } from './schema'

/**
 * Turns raw input — a zip, a dropped folder, or loose JSON files — into an
 * ExportBundle. Everything happens on bytes already in memory; nothing is
 * uploaded, and there is no server to upload it to.
 */

/**
 * Reading the archive requires holding the compressed bytes in memory. A full
 * export with photos runs to gigabytes and will fail the allocation, so we stop
 * before the browser does and tell the user how to get a smaller export.
 */
export const MAX_ZIP_BYTES = 400 * 1024 * 1024

/**
 * Cap on *decompressed* bytes, which is a different risk from the one above.
 * A zip that is small on disk can expand to many gigabytes, so a compressed-size
 * check alone does not prevent a decompression bomb from exhausting memory.
 *
 * Generous enough for a genuine mega-account (roughly a million followers of
 * JSON), far below anything that would take the tab down. The declared header
 * size can lie, so this is a first line rather than a proof, but it stops the
 * cheap version of the attack before a single byte is inflated.
 */
export const MAX_INFLATED_BYTES = 250 * 1024 * 1024

export class ExportBombError extends Error {
  constructor() {
    super(
      'That archive expands to far more data than a followers export ever ' +
        'contains, so it was not opened. If this really is your Instagram export, ' +
        'request a fresh one with only "Followers and following" selected.',
    )
    this.name = 'ExportBombError'
  }
}

export class ExportTooLargeError extends Error {
  constructor(readonly bytes: number) {
    super(
      `This archive is ${(bytes / 1024 / 1024).toFixed(0)} MB, which means it includes your ` +
        `photos and videos. Request a new export with only "Followers and following" selected — ` +
        `it will be well under a megabyte and usually arrives within minutes.`,
    )
    this.name = 'ExportTooLargeError'
  }
}

export class NothingRecognizedError extends Error {
  constructor() {
    super(
      'No followers or following files were found in what you gave us. Make sure you selected ' +
        '"Followers and following" when you requested your export.',
    )
    this.name = 'NothingRecognizedError'
  }
}

/**
 * Half an export is worse than none. With only one list the comparison silently
 * degrades into "nobody follows you back", which looks like a real answer and is
 * completely wrong — so refuse it explicitly.
 */
export class IncompleteExportError extends Error {
  constructor(readonly missing: 'followers' | 'following') {
    super(
      `This export has your ${missing === 'followers' ? 'following' : 'followers'} list but not ` +
        `your ${missing} list, and both are needed to compare them. Request a new export and make ` +
        `sure "Followers and following" is ticked.`,
    )
    this.name = 'IncompleteExportError'
  }
}

/** Throw unless both sides are present, naming the one that is missing. */
function requireBothSides(located: readonly LocatedFile[]): void {
  if (located.length === 0) throw new NothingRecognizedError()
  if (!located.some((f) => f.kind === 'followers')) throw new IncompleteExportError('followers')
  if (!located.some((f) => f.kind === 'following')) throw new IncompleteExportError('following')
}

/** Accumulates parsed files into a bundle, tolerating individual failures. */
class BundleBuilder {
  private readonly buckets: Record<ListKind, Connection[]> = {
    followers: [],
    following: [],
    pendingRequests: [],
    recentlyUnfollowed: [],
  }
  private readonly warnings: string[] = []
  private readonly filesRead: string[] = []

  add(file: LocatedFile, text: string): void {
    try {
      if (file.format === 'json') {
        // The detailed parse also reports how many top-level entries existed
        // before per-entry extraction, which is what makes "the file parsed,
        // but almost everything in it was silently dropped" visible instead of
        // looking identical to "this person just doesn't follow many people."
        const { connections, candidateCount } = parseConnectionsJsonDetailed(text)
        this.warnSparse(file.path, connections.length, candidateCount)
        this.buckets[file.kind].push(...connections)
      } else {
        const connections = parseConnectionsHtml(text)
        if (connections.length === 0) {
          this.warnings.push(`${file.path} contained no recognizable accounts.`)
        }
        this.buckets[file.kind].push(...connections)
      }
      this.filesRead.push(file.path)
    } catch {
      // One unreadable file should not sink an otherwise usable import.
      this.warnings.push(`${file.path} could not be read and was skipped.`)
    }
  }

  /**
   * `candidateCount` is entries found before extraction; `extracted` is how
   * many of those actually became usable connections. A gap between them —
   * entries existed but most failed to parse — is the specific signature of an
   * export whose per-entry field names have drifted from what this tool
   * expects, and deserves a different message than "this file was empty,"
   * since silently returning 1 connection out of hundreds otherwise looks
   * exactly like an account that just doesn't follow many people.
   */
  private warnSparse(path: string, extracted: number, candidateCount: number): void {
    if (candidateCount === 0) {
      this.warnings.push(`${path} contained no recognizable accounts.`)
    } else if (extracted < candidateCount) {
      const noun = candidateCount === 1 ? 'entry' : 'entries'
      this.warnings.push(
        `${path} listed ${candidateCount} ${noun} but only ${extracted} could be read. This ` +
          `usually means Instagram changed its export format since this tool was last updated — ` +
          `the rest were skipped rather than guessed at.`,
      )
    }
  }

  build(): ExportBundle {
    return {
      ...emptyBundle(),
      followers: dedupe(this.buckets.followers),
      following: dedupe(this.buckets.following),
      pendingRequests: dedupe(this.buckets.pendingRequests),
      recentlyUnfollowed: dedupe(this.buckets.recentlyUnfollowed),
      warnings: this.warnings,
      filesRead: this.filesRead,
    }
  }
}

const decoder = new TextDecoder()

/**
 * Read an export from a `.zip` archive.
 *
 * `maxInflated` is injectable so tests can prove the bomb guard without
 * allocating a quarter of a gigabyte to do it.
 */
export async function bundleFromZip(
  bytes: Uint8Array,
  maxInflated = MAX_INFLATED_BYTES,
): Promise<ExportBundle> {
  if (bytes.byteLength > MAX_ZIP_BYTES) throw new ExportTooLargeError(bytes.byteLength)

  // The filter runs before decompression, so a full export's thousands of media
  // files cost nothing beyond reading their headers — and a bomb is rejected
  // from its declared size without ever being inflated.
  let inflatedBudget = maxInflated
  let bomb = false

  const entries = await new Promise<Unzipped>((resolve, reject) => {
    unzip(
      bytes,
      {
        filter: (file) => {
          if (locateFile(file.name) === null) return false
          // `originalSize` is the uncompressed size; `size` is the compressed one.
          inflatedBudget -= file.originalSize
          if (inflatedBudget < 0) bomb = true
          return !bomb
        },
      },
      (err, data) => (err ? reject(err) : resolve(data)),
    )
  })

  if (bomb) throw new ExportBombError()

  const located = locateAll(Object.keys(entries))
  requireBothSides(located)

  const builder = new BundleBuilder()
  for (const file of located) {
    const raw = entries[file.path]
    if (raw) builder.add(file, decoder.decode(raw))
  }
  return builder.build()
}

/** Read an export from loose files — a dropped folder or individual JSON files. */
export async function bundleFromFiles(files: readonly File[]): Promise<ExportBundle> {
  const archive = files.find((f) => /\.zip$/i.test(f.name))
  if (archive) {
    // Check the declared size *before* reading the bytes. Calling arrayBuffer()
    // first would allocate the whole multi-gigabyte export and fail there, which
    // is exactly the failure this guard exists to replace with useful advice.
    if (archive.size > MAX_ZIP_BYTES) throw new ExportTooLargeError(archive.size)
    return bundleFromZip(new Uint8Array(await archive.arrayBuffer()))
  }

  // webkitRelativePath preserves the structure of a dropped directory, which
  // matters because the classifier reads paths, not just bare names.
  const paths = files.map((f) => f.webkitRelativePath || f.name)
  const located = locateAll(paths)
  requireBothSides(located)

  const byPath = new Map(paths.map((path, i) => [path, files[i] as File]))
  const builder = new BundleBuilder()

  for (const file of located) {
    const handle = byPath.get(file.path)
    if (handle) builder.add(file, await handle.text())
  }
  return builder.build()
}
