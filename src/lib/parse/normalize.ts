import type { Connection } from './schema'

/**
 * Tolerance layer for Instagram's export JSON.
 *
 * The two files we care about most do not have the same top-level shape:
 *
 *   followers_1.json  ->  [ { string_list_data: [...] }, ... ]        (bare array)
 *   following.json    ->  { relationships_following: [ ... ] }        (wrapped)
 *
 * Instagram has also shipped `relationships_followers`-wrapped follower files,
 * and bare-array following files. Rather than encode which file "should" have
 * which shape, we accept any of them for any file. The cost of being permissive
 * here is a few lines; the cost of guessing wrong is a blank screen for the user.
 */

/** Any object that wraps the connection array under some `relationships_*` key. */
function unwrap(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw

  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>

    // Prefer an explicit relationships_* key, whatever it happens to be called.
    for (const key of Object.keys(obj)) {
      if (key.startsWith('relationships_') && Array.isArray(obj[key])) {
        return obj[key] as unknown[]
      }
    }

    // Some exports nest a single array under an arbitrary key. If there is
    // exactly one array-valued key, it is unambiguous enough to use.
    const arrayValues = Object.values(obj).filter(Array.isArray)
    if (arrayValues.length === 1) return arrayValues[0] as unknown[]
  }

  return []
}

/** Instagram usernames are case-insensitive; compare on a normalized key. */
export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase().replace(/^@/, '')
}

/**
 * Always build the profile link ourselves rather than reusing the `href` in the
 * export.
 *
 * The export is untrusted input: a user can be talked into opening a file that
 * did not come from Instagram, and its href is an arbitrary attacker-controlled
 * string that we would otherwise render straight into an anchor. React blocks
 * `javascript:` URLs, but it passes `data:text/html` and other schemes through
 * untouched, so leaning on that is not a defence.
 *
 * Pinning the origin and percent-encoding the username removes the whole class:
 * there is no attacker-supplied component left in the URL. The export's href
 * carries no information we cannot reconstruct, so nothing is lost.
 */
export function profileUrl(username: string): string {
  return `https://www.instagram.com/${encodeURIComponent(username)}/`
}

/**
 * Timestamps arrive as Unix **seconds**. Guard against the occasional
 * millisecond value and against 0, which the export uses to mean "unknown".
 */
function normalizeTimestamp(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  // A "seconds" value that large would be year 33658; treat it as milliseconds.
  return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value)
}

/**
 * Extract `someone` from `https://www.instagram.com/someone/?hl=en`.
 *
 * Instagram's current export routes these links through a generic `_u`
 * redirect segment first — `https://www.instagram.com/_u/someone` — which is
 * identical across every entry in a file. Taking the first path segment
 * blindly extracts the literal string "_u" for every account, and because
 * that value is now the same for every entry, deduping by it collapses an
 * entire following list down to one. Skipping that segment when present is
 * what makes this function actually return the username again.
 */
export function usernameFromHref(href: string): string {
  try {
    const path = href.startsWith('http')
      ? new URL(href).pathname
      : href.replace(/^.*instagram\.com/i, '')
    const segments = path.split('/').filter(Boolean)
    // Only treat "_u" as the marker when something real follows it. A bare
    // "/_u" with nothing after has no better answer to fall back to, so it is
    // more likely someone's actual (unusual) handle than a truncated marker.
    const first = segments[0] === '_u' && segments[1] ? segments[1] : segments[0]
    return decodeURIComponent(first ?? '')
  } catch {
    return ''
  }
}

/**
 * Pull connections out of one entry. An entry normally carries a single
 * `string_list_data` element, but the field is an array and occasionally
 * carries more, so we take every usable one.
 */
function entryToConnections(entry: unknown): Connection[] {
  if (!entry || typeof entry !== 'object') return []
  const record = entry as Record<string, unknown>

  const list = Array.isArray(record.string_list_data) ? record.string_list_data : []
  const entryTitle = typeof record.title === 'string' ? record.title.trim() : ''
  const out: Connection[] = []

  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const data = item as Record<string, unknown>

    // `value` is the older, most explicit source for the username. Current
    // exports for following.json omit it entirely and instead carry the real
    // username in the entry's `title`, so that is checked next — before
    // falling back to guessing from the href, which is the least reliable of
    // the three since it also has to survive Instagram's redirect segment.
    let username = typeof data.value === 'string' ? data.value.trim() : ''
    const href = typeof data.href === 'string' ? data.href.trim() : ''

    if (!username && entryTitle) username = entryTitle
    if (!username && href) username = usernameFromHref(href)
    if (!username) continue

    out.push({
      key: normalizeUsername(username),
      username,
      // Deliberately not `href` from the export. See profileUrl above.
      href: profileUrl(username),
      timestamp: normalizeTimestamp(data.timestamp),
    })
  }

  // Entries with no string_list_data at all still carry the username in title.
  if (out.length === 0 && entryTitle) {
    const username = entryTitle
    out.push({
      key: normalizeUsername(username),
      username,
      href: profileUrl(username),
      timestamp: null,
    })
  }

  return out
}

/** Drop duplicates, keeping the entry that carries a timestamp where one exists. */
export function dedupe(connections: Connection[]): Connection[] {
  const byKey = new Map<string, Connection>()
  for (const conn of connections) {
    const existing = byKey.get(conn.key)
    if (!existing || (existing.timestamp === null && conn.timestamp !== null)) {
      byKey.set(conn.key, conn)
    }
  }
  return [...byKey.values()]
}

export interface JsonParseResult {
  connections: Connection[]
  /**
   * How many top-level entries `unwrap` found, before per-entry extraction.
   * Diagnostic only — lets a caller notice "the file parsed, but almost every
   * entry in it failed to yield a connection," which is the signature of a real
   * export whose per-entry fields have drifted from what this parser expects,
   * as opposed to a file that is genuinely just short.
   */
  candidateCount: number
}

/**
 * Parse the text of one export JSON file into connections, keeping enough
 * detail to power that diagnostic. Throws only on unparseable JSON; an
 * unrecognized *shape* yields zero of both rather than throwing, so one odd
 * file cannot take down the whole import.
 */
export function parseConnectionsJsonDetailed(text: string): JsonParseResult {
  const raw: unknown = JSON.parse(text)
  const entries = unwrap(raw)
  return { connections: dedupe(entries.flatMap(entryToConnections)), candidateCount: entries.length }
}

/** Convenience wrapper for callers that only want the connections. */
export function parseConnectionsJson(text: string): Connection[] {
  return parseConnectionsJsonDetailed(text).connections
}
