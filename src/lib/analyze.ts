import type { Analysis, Connection, ExportBundle } from './parse/schema'

/**
 * The actual comparison. Pure set arithmetic on normalized keys — no I/O, no
 * network, no storage. This is the whole product in about thirty lines; the
 * hard part was never the maths, it was getting clean lists out of the export.
 */

function keySet(connections: readonly Connection[]): Set<string> {
  return new Set(connections.map((c) => c.key))
}

/**
 * Sort oldest-followed first, so the default reading order is "you followed this
 * person longest ago and they still have not followed you back". Entries with no
 * timestamp sort to the end rather than pretending to be from 1970.
 */
function byFollowedAtAscending(a: Connection, b: Connection): number {
  if (a.timestamp === null && b.timestamp === null) return a.key.localeCompare(b.key)
  if (a.timestamp === null) return 1
  if (b.timestamp === null) return -1
  return a.timestamp - b.timestamp
}

export function analyze(bundle: ExportBundle): Analysis {
  const followerKeys = keySet(bundle.followers)
  const followingKeys = keySet(bundle.following)

  const notFollowingBack = bundle.following
    .filter((c) => !followerKeys.has(c.key))
    .sort(byFollowedAtAscending)

  const youDontFollowBack = bundle.followers
    .filter((c) => !followingKeys.has(c.key))
    .sort(byFollowedAtAscending)

  // Take mutuals from the following list because only that side carries the
  // timestamp we want to display.
  const mutuals = bundle.following
    .filter((c) => followerKeys.has(c.key))
    .sort(byFollowedAtAscending)

  // A pending request is one *you* sent. If it was accepted you now follow them,
  // so they show up in `following` — not in `followers`, which is the other
  // direction entirely and would leave accepted requests listed forever.
  const pendingRequests = bundle.pendingRequests
    .filter((c) => !followingKeys.has(c.key))
    .sort(byFollowedAtAscending)

  return {
    notFollowingBack,
    youDontFollowBack,
    mutuals,
    pendingRequests,
    counts: {
      followers: bundle.followers.length,
      following: bundle.following.length,
      notFollowingBack: notFollowingBack.length,
      youDontFollowBack: youDontFollowBack.length,
      mutuals: mutuals.length,
      pendingRequests: pendingRequests.length,
    },
  }
}

export type SortMode = 'oldest' | 'newest' | 'username'

export function sortConnections(list: readonly Connection[], mode: SortMode): Connection[] {
  const copy = [...list]
  switch (mode) {
    case 'oldest':
      return copy.sort(byFollowedAtAscending)
    case 'newest':
      return copy.sort((a, b) => byFollowedAtAscending(b, a))
    case 'username':
      return copy.sort((a, b) => a.key.localeCompare(b.key))
  }
}

export function filterConnections(list: readonly Connection[], query: string): Connection[] {
  const needle = query.trim().toLowerCase().replace(/^@/, '')
  if (!needle) return [...list]
  return list.filter((c) => c.key.includes(needle))
}
