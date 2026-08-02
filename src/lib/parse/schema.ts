/**
 * Types for Instagram "Download Your Information" export data.
 *
 * The export is not a stable contract — Instagram has shipped several shapes of
 * these files over the years. Everything here describes what we *normalize to*,
 * not what we assume we'll receive. See normalize.ts for the tolerance layer.
 */

/** A single account appearing in a followers/following list. */
export interface Connection {
  /** Lowercased, trimmed. Used for all set comparisons. */
  key: string
  /** Original casing as it appeared in the export. Used for display. */
  username: string
  /** Profile URL. Synthesized from the username when the export omits href. */
  href: string
  /**
   * Unix epoch in **seconds** (Instagram's format), or null when absent.
   * On `following.json` this is when you followed them, which is the
   * interesting one. On followers files it's when they followed you.
   */
  timestamp: number | null
}

/** Which list a set of connections came from. */
export type ListKind =
  | 'followers'
  | 'following'
  | 'pendingRequests'
  | 'recentlyUnfollowed'

/** Everything we managed to pull out of one export. */
export interface ExportBundle {
  followers: Connection[]
  following: Connection[]
  pendingRequests: Connection[]
  recentlyUnfollowed: Connection[]
  /** Non-fatal problems worth surfacing (e.g. "following.json was malformed"). */
  warnings: string[]
  /** Which source files we actually consumed, for the "what we read" disclosure. */
  filesRead: string[]
}

/** Result of comparing the two lists. */
export interface Analysis {
  /** Following minus followers. The headline answer. */
  notFollowingBack: Connection[]
  /** Followers minus following. */
  youDontFollowBack: Connection[]
  /** Intersection. */
  mutuals: Connection[]
  /** Follow requests you sent that were never accepted. */
  pendingRequests: Connection[]
  counts: {
    followers: number
    following: number
    notFollowingBack: number
    youDontFollowBack: number
    mutuals: number
    pendingRequests: number
  }
}

export function emptyBundle(): ExportBundle {
  return {
    followers: [],
    following: [],
    pendingRequests: [],
    recentlyUnfollowed: [],
    warnings: [],
    filesRead: [],
  }
}
