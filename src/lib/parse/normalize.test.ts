import { describe, it, expect } from 'vitest'
import { parseConnectionsJson, normalizeUsername, usernameFromHref, dedupe } from './normalize'

/** Build one export entry with synthetic values. */
function entry(username: string, timestamp: number | null = 1610000000) {
  return {
    title: '',
    media_list_data: [],
    string_list_data: [
      {
        href: `https://www.instagram.com/${username}`,
        value: username,
        ...(timestamp === null ? {} : { timestamp }),
      },
    ],
  }
}

describe('parseConnectionsJson — top-level shape tolerance', () => {
  it('parses a bare array, the shape followers_1.json actually ships', () => {
    const json = JSON.stringify([entry('alice'), entry('bob')])
    expect(parseConnectionsJson(json).map((c) => c.username)).toEqual(['alice', 'bob'])
  })

  it('parses the relationships_following wrapper, the shape following.json ships', () => {
    const json = JSON.stringify({ relationships_following: [entry('carol')] })
    expect(parseConnectionsJson(json).map((c) => c.username)).toEqual(['carol'])
  })

  it('parses a relationships_followers wrapper, which some exports use instead', () => {
    const json = JSON.stringify({ relationships_followers: [entry('dave')] })
    expect(parseConnectionsJson(json).map((c) => c.username)).toEqual(['dave'])
  })

  it('falls back to the sole array value under an unrecognized key', () => {
    const json = JSON.stringify({ some_future_key: [entry('erin')] })
    expect(parseConnectionsJson(json).map((c) => c.username)).toEqual(['erin'])
  })

  it('returns empty rather than throwing on a shape it cannot recognize', () => {
    expect(parseConnectionsJson(JSON.stringify({ a: 1, b: 2 }))).toEqual([])
    expect(parseConnectionsJson(JSON.stringify('nonsense'))).toEqual([])
  })

  it('throws only on genuinely unparseable JSON', () => {
    expect(() => parseConnectionsJson('{not json')).toThrow()
  })
})

describe('parseConnectionsJson — field handling', () => {
  it('keeps display casing but compares on a lowercased key', () => {
    const [conn] = parseConnectionsJson(JSON.stringify([entry('MixedCase')]))
    expect(conn?.username).toBe('MixedCase')
    expect(conn?.key).toBe('mixedcase')
  })

  it('recovers the username from href when value is missing', () => {
    const json = JSON.stringify([
      { string_list_data: [{ href: 'https://www.instagram.com/from_href/', timestamp: 1 }] },
    ])
    expect(parseConnectionsJson(json).map((c) => c.username)).toEqual(['from_href'])
  })

  it('synthesizes a profile url when href is missing', () => {
    const json = JSON.stringify([{ string_list_data: [{ value: 'no_href' }] }])
    expect(parseConnectionsJson(json)[0]?.href).toBe('https://www.instagram.com/no_href/')
  })

  it('treats a missing or zero timestamp as unknown rather than 1970', () => {
    expect(parseConnectionsJson(JSON.stringify([entry('a', null)]))[0]?.timestamp).toBeNull()
    const zero = JSON.stringify([{ string_list_data: [{ value: 'b', timestamp: 0 }] }])
    expect(parseConnectionsJson(zero)[0]?.timestamp).toBeNull()
  })

  it('converts a millisecond timestamp down to seconds', () => {
    const ms = JSON.stringify([{ string_list_data: [{ value: 'c', timestamp: 1610000000000 }] }])
    expect(parseConnectionsJson(ms)[0]?.timestamp).toBe(1610000000)
  })

  it('reads a username carried in title when string_list_data is empty', () => {
    const json = JSON.stringify([{ title: 'title_only', string_list_data: [] }])
    expect(parseConnectionsJson(json).map((c) => c.username)).toEqual(['title_only'])
  })

  it('skips malformed entries without discarding the good ones around them', () => {
    const json = JSON.stringify([entry('good1'), null, 42, {}, entry('good2')])
    expect(parseConnectionsJson(json).map((c) => c.username)).toEqual(['good1', 'good2'])
  })
})

describe('parseConnectionsJson — the href in the file is never trusted', () => {
  // The export is untrusted input, and its href would otherwise be rendered
  // straight into an anchor. React blocks javascript: but not data:, so the
  // origin has to be pinned here rather than relied on downstream.
  const hostile = (href: string) =>
    JSON.stringify([{ string_list_data: [{ value: 'victim', href }] }])

  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:text/html,<script>alert(1)</script>'],
    ['vbscript:', 'vbscript:msgbox(1)'],
    ['file:', 'file:///etc/passwd'],
    ['a lookalike host', 'https://instagram.com.evil.test/victim'],
    ['an open redirect', 'https://www.instagram.com/?next=https://evil.test'],
  ])('rebuilds the url instead of using a %s href', (_label, href) => {
    expect(parseConnectionsJson(hostile(href))[0]?.href).toBe(
      'https://www.instagram.com/victim/',
    )
  })

  it('percent-encodes a username that would otherwise break out of the path', () => {
    const json = JSON.stringify([{ string_list_data: [{ value: 'a/../../evil?x=1#y' }] }])
    const href = parseConnectionsJson(json)[0]?.href ?? ''
    expect(href.startsWith('https://www.instagram.com/')).toBe(true)
    expect(href).not.toMatch(/[?#]/)
  })
})

describe('dedupe', () => {
  it('collapses duplicates and prefers the entry carrying a timestamp', () => {
    const withTs = { key: 'x', username: 'x', href: 'h', timestamp: 123 }
    const withoutTs = { key: 'x', username: 'x', href: 'h', timestamp: null }
    expect(dedupe([withoutTs, withTs])).toEqual([withTs])
    expect(dedupe([withTs, withoutTs])).toEqual([withTs])
  })
})

describe('username helpers', () => {
  it('strips a leading @ and normalizes case and whitespace', () => {
    expect(normalizeUsername('  @UserName ')).toBe('username')
  })

  it('pulls the username out of profile urls with query strings and subpaths', () => {
    expect(usernameFromHref('https://www.instagram.com/someone/?hl=en')).toBe('someone')
    expect(usernameFromHref('https://instagram.com/someone')).toBe('someone')
  })

  it('returns empty for an href with no username segment', () => {
    expect(usernameFromHref('https://www.instagram.com/')).toBe('')
  })

  it('skips the "_u" redirect segment Instagram inserts into current export hrefs', () => {
    // Real-world bug: every href in a following.json export is now shaped like
    // .../_u/<username>. Taking the first path segment blindly returns the
    // literal string "_u" for every single entry.
    expect(usernameFromHref('https://www.instagram.com/_u/someone')).toBe('someone')
  })

  it('does not mistake a real username literally called "_u" for the marker', () => {
    // "_u" only means "redirect marker" when it is the first of two segments.
    // As the only segment, it is somebody's actual handle.
    expect(usernameFromHref('https://www.instagram.com/_u')).toBe('_u')
  })
})

describe('parseConnectionsJson — the real following.json shape (regression)', () => {
  /**
   * Instagram's current export for following.json drops `value` entirely and
   * routes every href through a generic /_u/ redirect segment, leaving `title`
   * as the only field carrying the actual username. Before the fix, every
   * entry's username fell back to extracting "_u" from the href (since that
   * extraction "succeeded" and never reached the title fallback), so
   * normalizeUsername produced the identical key for every entry and dedupe
   * collapsed an entire following list down to one connection.
   */
  const currentShapeEntry = (username: string, timestamp: number) => ({
    title: username,
    string_list_data: [{ href: `https://www.instagram.com/_u/${username}`, timestamp }],
  })

  it('extracts the real username from title rather than the href redirect segment', () => {
    const json = JSON.stringify({
      relationships_following: [currentShapeEntry('person_one', 1780000000)],
    })
    const [conn] = parseConnectionsJson(json)
    expect(conn?.username).toBe('person_one')
    expect(conn?.key).not.toBe('_u')
  })

  it('keeps many distinct entries distinct instead of collapsing them to one', () => {
    const names = ['person_one', 'person_two', 'person_three', 'person_four', 'person_five']
    const json = JSON.stringify({
      relationships_following: names.map((n, i) => currentShapeEntry(n, 1780000000 + i)),
    })
    const parsed = parseConnectionsJson(json)
    expect(parsed).toHaveLength(names.length)
    expect(parsed.map((c) => c.username).sort()).toEqual([...names].sort())
  })

  it('still resolves correctly via href alone when title is empty (defense in depth)', () => {
    const json = JSON.stringify([
      { title: '', string_list_data: [{ href: 'https://www.instagram.com/_u/fallback_user' }] },
    ])
    expect(parseConnectionsJson(json)[0]?.username).toBe('fallback_user')
  })

  it('still prefers value over title when both are present', () => {
    const json = JSON.stringify([
      {
        title: 'title_says_this',
        string_list_data: [
          { href: 'https://www.instagram.com/_u/whatever', value: 'value_says_this' },
        ],
      },
    ])
    expect(parseConnectionsJson(json)[0]?.username).toBe('value_says_this')
  })
})
