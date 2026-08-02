import { useCallback, useRef, useState } from 'react'

/**
 * Modelled on Instagram's "Create new post" upload panel: a line-art glyph, one
 * plain sentence, and a single blue button. No dashed border, which no real
 * product uses and which reads as a placeholder.
 *
 * Accepts the three things people actually arrive with: the ZIP straight from
 * Instagram, an unzipped folder, or the two loose JSON files.
 */

interface DropzoneProps {
  onFiles: (files: File[]) => void
  busy: boolean
}

/** Walk a dropped directory tree. Dropping a folder yields entries, not files. */
async function filesFromEntry(entry: FileSystemEntry, path = ''): Promise<File[]> {
  if (entry.isFile) {
    const file = await new Promise<File | null>((resolve) =>
      (entry as FileSystemFileEntry).file(resolve, () => resolve(null)),
    )
    if (!file) return []
    // Preserve the path so the classifier can read directory context.
    Object.defineProperty(file, 'webkitRelativePath', { value: path + file.name })
    return [file]
  }

  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    const entries: FileSystemEntry[] = []

    // readEntries returns at most 100 at a time and must be drained.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve) =>
        reader.readEntries(resolve, () => resolve([])),
      )
      if (batch.length === 0) break
      entries.push(...batch)
    }

    const nested = await Promise.all(
      entries.map((child) => filesFromEntry(child, `${path}${entry.name}/`)),
    )
    return nested.flat()
  }

  return []
}

async function filesFromDataTransfer(transfer: DataTransfer): Promise<File[]> {
  const entries = [...transfer.items]
    .map((item) => item.webkitGetAsEntry?.() ?? null)
    .filter((entry): entry is FileSystemEntry => entry !== null)

  if (entries.length > 0) {
    return (await Promise.all(entries.map((entry) => filesFromEntry(entry)))).flat()
  }

  // Older browsers only expose a flat file list.
  return [...transfer.files]
}

/**
 * Line-art glyph in Instagram's icon style: 1.5px stroke, rounded joins.
 *
 * The gradient has to be a real SVG paint server rather than the CSS
 * background-clip trick used for text: that works by making the text colour
 * transparent, which on a stroked path just erases the icon.
 */
function ArchiveGlyph({ lifted }: { lifted: boolean }) {
  return (
    <svg
      viewBox="0 0 48 48"
      aria-hidden="true"
      fill="none"
      stroke={lifted ? 'url(#ig-glyph-gradient)' : 'currentColor'}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`h-16 w-16 transition-transform ${lifted ? '-translate-y-1' : ''}`}
    >
      <defs>
        <linearGradient id="ig-glyph-gradient" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#f09433" />
          <stop offset="25%" stopColor="#e6683c" />
          <stop offset="50%" stopColor="#dc2743" />
          <stop offset="75%" stopColor="#cc2366" />
          <stop offset="100%" stopColor="#bc1888" />
        </linearGradient>
      </defs>
      <path d="M6 16.5 24 8l18 8.5v15L24 40 6 31.5z" />
      <path d="M6 16.5 24 25l18-8.5M24 25v15" />
    </svg>
  )
}

export function Dropzone({ onFiles, busy }: DropzoneProps) {
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)

  const handleDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault()
      setDragging(false)
      if (busy) return
      const files = await filesFromDataTransfer(event.dataTransfer)
      if (files.length > 0) onFiles(files)
    },
    [busy, onFiles],
  )

  return (
    <div>
      {/* The gradient ring is a padded wrapper behind an opaque panel, not a
          background-clip trick. Clipping two background layers to different
          boxes is fragile, and when it fails it floods the panel and takes the
          label's legibility with it. The drop target must stay readable. */}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          if (!busy) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={[
          'rounded-(--radius-panel) p-0.5 transition-colors',
          dragging ? 'ig-gradient-bg' : '',
        ].join(' ')}
      >
        <div
          className={[
            'flex flex-col items-center rounded-[10px] px-6 py-14 text-center transition-colors',
            dragging ? 'bg-surface' : 'border border-line',
          ].join(' ')}
        >
          <span className="text-fg">
            <ArchiveGlyph lifted={dragging} />
          </span>

          <p className="mt-4 text-xl font-light">
            {busy ? 'Reading your files' : 'Drag your export here'}
          </p>
          <p className="mt-1 text-muted">The ZIP works as it comes. No need to unzip it.</p>

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
            className="mt-6 rounded-(--radius-ig) bg-brand px-4 py-1.5 font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-50"
          >
            Select from computer
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => folderInput.current?.click()}
            className="mt-3 font-semibold text-muted hover:text-fg disabled:opacity-50"
          >
            Choose a folder instead
          </button>
        </div>
      </div>

      <input
        ref={fileInput}
        type="file"
        multiple
        accept=".zip,.json,.html,application/zip,application/json,text/html"
        className="sr-only"
        aria-label="Choose your Instagram export ZIP or JSON files"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length > 0) onFiles(files)
        }}
      />
      <input
        ref={folderInput}
        type="file"
        multiple
        // Non-standard, but supported everywhere that matters. Spread because
        // React has no typed prop for these attributes.
        {...{ webkitdirectory: '', directory: '' }}
        className="sr-only"
        aria-label="Choose your unzipped Instagram export folder"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length > 0) onFiles(files)
        }}
      />
    </div>
  )
}
