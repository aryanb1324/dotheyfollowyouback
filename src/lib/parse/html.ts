import type { Connection } from './schema'
import { dedupe, normalizeUsername, profileUrl, usernameFromHref } from './normalize'

/**
 * Fallback for exports downloaded in HTML format.
 *
 * HTML is the wrong choice for this tool and the walkthrough steers people to
 * JSON, but re-requesting an export costs days, so anyone who already has the
 * HTML version deserves an answer rather than an error.
 *
 * We match anchors with a regex rather than DOMParser: the file is machine
 * generated and highly regular, the markup is a wall of obfuscated class names
 * with no stable structure worth traversing, and a regex keeps this module
 * runnable (and testable) outside a browser.
 */

/** Anchors pointing at a profile. */
const PROFILE_ANCHOR =
  /<a[^>]+href="(https?:\/\/(?:www\.)?instagram\.com\/[^"?#]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi

/** Instagram writes dates like `Jan 01, 2021 10:00 am` next to each anchor. */
const NEARBY_DATE = /([A-Z][a-z]{2} \d{1,2}, \d{4}(?:,? \d{1,2}:\d{2} ?[ap]m)?)/

/** Reserved first path segments that are never usernames. */
const NOT_USERNAMES = new Set([
  'p',
  'reel',
  'reels',
  'stories',
  'explore',
  'accounts',
  'directory',
  'about',
  'legal',
  'privacy',
  'terms',
  'developer',
  'tv',
])

function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim()
}

/**
 * Best-effort date parse. HTML exports carry a localized, human-formatted date
 * rather than an epoch, so this will miss on non-English exports — in which case
 * the entry simply has no timestamp and sorts to the end of the list.
 */
function parseNearbyDate(segment: string): number | null {
  const match = NEARBY_DATE.exec(segment)
  if (!match?.[1]) return null

  const parsed = Date.parse(match[1].replace(/(\d)(am|pm)/i, '$1 $2'))
  if (Number.isNaN(parsed)) return null
  return Math.floor(parsed / 1000)
}

/** Extract connections from one HTML export file. */
export function parseConnectionsHtml(html: string): Connection[] {
  const out: Connection[] = []

  for (const match of html.matchAll(PROFILE_ANCHOR)) {
    const href = match[1] ?? ''
    const label = stripTags(match[2] ?? '')

    // Prefer the href: link text is sometimes a display name, not a handle.
    const username = usernameFromHref(href) || label
    if (!username) continue

    const key = normalizeUsername(username)
    if (!key || NOT_USERNAMES.has(key)) continue

    // The date sits just after the anchor in the markup. Bound the lookahead so
    // one entry cannot steal the date belonging to the next.
    const end = (match.index ?? 0) + match[0].length
    out.push({
      key,
      username,
      // Rebuilt rather than reused, for the same reason as the JSON path: the
      // file is untrusted and its href would land directly in an anchor.
      href: profileUrl(username),
      timestamp: parseNearbyDate(html.slice(end, end + 400)),
    })
  }

  return dedupe(out)
}
