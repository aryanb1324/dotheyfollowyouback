import { describe, it, expect } from 'vitest'
import { formatAge, formatDate, toCsv, toPlainList } from './export'
import type { Connection } from './parse/schema'

const NOW = Date.UTC(2026, 0, 1)
const daysAgo = (days: number) => Math.floor((NOW - days * 86_400_000) / 1000)

function conn(username: string, timestamp: number | null = null): Connection {
  return {
    key: username.toLowerCase(),
    username,
    href: `https://www.instagram.com/${username}/`,
    timestamp,
  }
}

describe('formatAge', () => {
  it('handles the short end', () => {
    expect(formatAge(daysAgo(0), NOW)).toBe('today')
    expect(formatAge(daysAgo(1), NOW)).toBe('yesterday')
    expect(formatAge(daysAgo(15), NOW)).toBe('15 days ago')
  })

  it('switches to months at 30 days and singularizes correctly', () => {
    expect(formatAge(daysAgo(30), NOW)).toBe('1 month ago')
    expect(formatAge(daysAgo(90), NOW)).toBe('3 months ago')
  })

  it('never reports "0 years ago" in the gap just under a year', () => {
    // Deriving months from /30 and years from /365 leaves 360-364 days with
    // months === 12 but years === 0, which used to render as "0 years ago".
    for (const days of [359, 360, 362, 364]) {
      expect(formatAge(daysAgo(days), NOW)).not.toMatch(/^0 /)
    }
    expect(formatAge(daysAgo(360), NOW)).toBe('12 months ago')
  })

  it('switches to years at 365 days', () => {
    expect(formatAge(daysAgo(365), NOW)).toBe('1 year ago')
    expect(formatAge(daysAgo(1000), NOW)).toBe('2 years ago')
  })

  it('says so when the export carried no date', () => {
    expect(formatAge(null, NOW)).toBe('date unknown')
  })
})

describe('formatDate', () => {
  it('renders epoch seconds as an ISO date', () => {
    expect(formatDate(1610000000)).toBe('2021-01-07')
  })

  it('renders an unknown timestamp as empty rather than 1970', () => {
    expect(formatDate(null)).toBe('')
  })
})

describe('toCsv', () => {
  it('writes a header and one row per account', () => {
    const csv = toCsv([conn('alice', 1610000000)])
    expect(csv.split('\r\n')).toEqual([
      'username,profile_url,followed_at',
      'alice,https://www.instagram.com/alice/,2021-01-07',
    ])
  })

  it('escapes cells containing commas or quotes', () => {
    const odd: Connection = { key: 'x', username: 'a,b', href: 'he said "hi"', timestamp: null }
    expect(toCsv([odd])).toContain('"a,b","he said ""hi""",')
  })

  it('emits just the header for an empty list', () => {
    expect(toCsv([])).toBe('username,profile_url,followed_at')
  })

  // A crafted export can carry any string as a username. Without this the CSV
  // becomes a live formula the moment it is opened in a spreadsheet.
  it.each(['=HYPERLINK("http://evil.test","click")', '+1+1', '-1+1', '@SUM(A1)'])(
    'neutralizes the formula trigger in %s',
    (username) => {
      const row = toCsv([conn(username)]).split('\r\n')[1] ?? ''
      // The value survives, but no cell begins with a character a spreadsheet
      // would evaluate.
      for (const cell of row.split(',')) {
        expect(cell.replace(/^"/, '')).not.toMatch(/^[=+\-@\t\r]/)
      }
      expect(row).toContain(username.replace(/"/g, '""'))
    },
  )

  it('leaves an ordinary username untouched', () => {
    expect(toCsv([conn('normal.user_1')])).toContain('\r\nnormal.user_1,')
  })
})

describe('toPlainList', () => {
  it('writes one @handle per line', () => {
    expect(toPlainList([conn('a'), conn('b')])).toBe('@a\n@b')
  })
})
