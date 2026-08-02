import type { ListKind } from './schema'

/**
 * Works out which export file is which, from its path.
 *
 * We deliberately match on the *basename pattern* rather than the full path.
 * Instagram has moved these files around (they have lived under
 * `connections/followers_and_following/`, `followers_and_following/`, and at the
 * archive root depending on export vintage and whether you picked a partial
 * export). The names have been far more stable than the directories.
 */

/**
 * Order matters. Several of these names share the substring "follow", so the
 * more specific patterns must be tested first — `pending_follow_requests` and
 * `recently_unfollowed_profiles` would both be misread as follower lists by a
 * naive `follow` check.
 */
const PATTERNS: ReadonlyArray<{ kind: ListKind; test: RegExp }> = [
  { kind: 'pendingRequests', test: /^pending_follow_requests(_\d+)?$/ },
  { kind: 'recentlyUnfollowed', test: /^recently_unfollowed_(profiles|accounts)(_\d+)?$/ },
  // Followers files are chunked for large accounts: followers_1, followers_2, ...
  { kind: 'followers', test: /^followers(_\d+)?$/ },
  { kind: 'following', test: /^following(_\d+)?$/ },
]

/**
 * Names that look relevant but are not, listed explicitly so that a future
 * loosening of the patterns above cannot silently start eating them.
 */
const EXPLICITLY_IGNORED = [
  /^close_friends/,
  /^blocked_profiles/,
  /^restricted_profiles/,
  /^recent_follow_requests/,
  /^follow_requests_you.*received/,
  /^removed_suggestions/,
  /^permanent_follow_requests/,
]

export interface LocatedFile {
  path: string
  kind: ListKind
  format: 'json' | 'html'
}

function basename(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  return normalized.slice(normalized.lastIndexOf('/') + 1)
}

/** Split off the extension and normalize case, so `Followers_1.JSON` still matches. */
function splitName(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return { stem: name.toLowerCase(), ext: '' }
  return { stem: name.slice(0, dot).toLowerCase(), ext: name.slice(dot + 1).toLowerCase() }
}

/** Classify one path, or null if it is not a file we care about. */
export function locateFile(path: string): LocatedFile | null {
  // Zip archives built on macOS carry a parallel __MACOSX/ tree of resource
  // forks whose entries share basenames and would otherwise double every count.
  if (/(^|\/)__MACOSX\//.test(path) || basename(path).startsWith('._')) return null

  const { stem, ext } = splitName(basename(path))
  if (ext !== 'json' && ext !== 'html') return null
  if (EXPLICITLY_IGNORED.some((re) => re.test(stem))) return null

  const match = PATTERNS.find((p) => p.test.test(stem))
  if (!match) return null

  return { path, kind: match.kind, format: ext }
}

/** Classify a whole archive listing, preserving chunk order (followers_1, _2, …). */
export function locateAll(paths: readonly string[]): LocatedFile[] {
  return paths
    .map(locateFile)
    .filter((f): f is LocatedFile => f !== null)
    .sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }))
}
