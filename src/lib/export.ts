import type { Connection } from './parse/schema'

/**
 * Getting results back out. Everything here builds a blob in the page and hands
 * it to the browser's own download mechanism — no upload, no share endpoint.
 */

/** ISO date (no time) for display and for CSV. Null timestamps read as unknown. */
export function formatDate(timestamp: number | null): string {
  if (timestamp === null) return ''
  return new Date(timestamp * 1000).toISOString().slice(0, 10)
}

/** Human-friendly relative age, e.g. "3 years ago". */
export function formatAge(timestamp: number | null, now = Date.now()): string {
  if (timestamp === null) return 'date unknown'

  const days = Math.floor((now - timestamp * 1000) / 86_400_000)
  if (days < 0) return 'just now'
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`

  // Years first. Deriving months from /30 and years from /365 in the other order
  // leaves a gap at 360-364 days, where months hits 12 but years is still 0.
  const years = Math.floor(days / 365)
  if (years >= 1) return years === 1 ? '1 year ago' : `${years} years ago`

  const months = Math.floor(days / 30)
  return months === 1 ? '1 month ago' : `${months} months ago`
}

/**
 * Characters that make Excel, Numbers and Google Sheets treat a cell as a
 * formula rather than text.
 */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/

/**
 * RFC 4180 escaping, plus formula-injection defence.
 *
 * A real Instagram username cannot start with `=`, but the export we parse is
 * untrusted: someone can be talked into opening a file that did not come from
 * Instagram. A crafted username such as `=HYPERLINK("http://evil","click")`
 * would otherwise become a live formula the moment this CSV is opened in a
 * spreadsheet. Prefixing with an apostrophe forces text and is stripped by the
 * spreadsheet on display.
 */
function csvCell(value: string): string {
  const safe = FORMULA_TRIGGER.test(value) ? `'${value}` : value
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function toCsv(connections: readonly Connection[]): string {
  const rows = [
    ['username', 'profile_url', 'followed_at'],
    ...connections.map((c) => [c.username, c.href, formatDate(c.timestamp)]),
  ]
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
}

/** Plain usernames, one per line — the format people paste into a notes app. */
export function toPlainList(connections: readonly Connection[]): string {
  return connections.map((c) => `@${c.username}`).join('\n')
}

/** Trigger a client-side download. The object URL is revoked on the next tick. */
export function downloadText(filename: string, contents: string, mime = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([contents], { type: `${mime};charset=utf-8` }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/**
 * Copy to clipboard, falling back to the legacy path for non-secure contexts —
 * this app is meant to still work when opened straight off the filesystem.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the textarea approach.
  }

  try {
    const scratch = document.createElement('textarea')
    scratch.value = text
    scratch.setAttribute('readonly', '')
    scratch.style.position = 'fixed'
    scratch.style.opacity = '0'
    document.body.appendChild(scratch)
    scratch.select()
    const ok = document.execCommand('copy')
    scratch.remove()
    return ok
  } catch {
    return false
  }
}
