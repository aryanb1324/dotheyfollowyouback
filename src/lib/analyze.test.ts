import { describe, it, expect } from 'vitest'
import { analyze, sortConnections, filterConnections } from './analyze'
import { emptyBundle, type Connection, type ExportBundle } from './parse/schema'

function conn(username: string, timestamp: number | null = null): Connection {
  return {
    key: username.toLowerCase(),
    username,
    href: `https://www.instagram.com/${username}/`,
    timestamp,
  }
}

function bundle(partial: Partial<ExportBundle>): ExportBundle {
  return { ...emptyBundle(), ...partial }
}

describe('analyze', () => {
  it('reports who you follow that does not follow you back', () => {
    const result = analyze(
      bundle({
        following: [conn('ghost'), conn('friend')],
        followers: [conn('friend'), conn('fan')],
      }),
    )
    expect(result.notFollowingBack.map((c) => c.username)).toEqual(['ghost'])
  })

  it('reports the inverse and the intersection from the same data', () => {
    const result = analyze(
      bundle({
        following: [conn('ghost'), conn('friend')],
        followers: [conn('friend'), conn('fan')],
      }),
    )
    expect(result.youDontFollowBack.map((c) => c.username)).toEqual(['fan'])
    expect(result.mutuals.map((c) => c.username)).toEqual(['friend'])
  })

  it('matches accounts case insensitively', () => {
    const result = analyze(bundle({ following: [conn('SomeUser')], followers: [conn('someuser')] }))
    expect(result.notFollowingBack).toEqual([])
    expect(result.mutuals.map((c) => c.username)).toEqual(['SomeUser'])
  })

  it('orders results oldest-followed first, the most useful reading order', () => {
    const result = analyze(
      bundle({
        following: [conn('recent', 2000), conn('ancient', 1000), conn('middle', 1500)],
        followers: [],
      }),
    )
    expect(result.notFollowingBack.map((c) => c.username)).toEqual(['ancient', 'middle', 'recent'])
  })

  it('sorts unknown timestamps last instead of treating them as 1970', () => {
    const result = analyze(
      bundle({ following: [conn('unknown', null), conn('dated', 1000)], followers: [] }),
    )
    expect(result.notFollowingBack.map((c) => c.username)).toEqual(['dated', 'unknown'])
  })

  it('keeps the follow timestamp on mutuals by reading them off the following side', () => {
    const result = analyze(
      bundle({ following: [conn('friend', 1234)], followers: [conn('friend', null)] }),
    )
    expect(result.mutuals[0]?.timestamp).toBe(1234)
  })

  it('drops pending requests that were accepted, which shows up in following', () => {
    // A request you sent, once accepted, makes you follow *them*. Checking the
    // followers list instead would leave accepted requests listed forever.
    const result = analyze(
      bundle({
        pendingRequests: [conn('accepted'), conn('still_waiting')],
        following: [conn('accepted')],
      }),
    )
    expect(result.pendingRequests.map((c) => c.username)).toEqual(['still_waiting'])
  })

  it('keeps a pending request from someone who follows you but you do not follow', () => {
    // They followed you; that says nothing about whether your request to follow
    // them was ever accepted, so it must stay pending.
    const result = analyze(
      bundle({ pendingRequests: [conn('follows_me')], followers: [conn('follows_me')] }),
    )
    expect(result.pendingRequests.map((c) => c.username)).toEqual(['follows_me'])
  })

  it('counts consistently with the lists it returns', () => {
    const result = analyze(
      bundle({
        following: [conn('a'), conn('b'), conn('c')],
        followers: [conn('c'), conn('d')],
      }),
    )
    expect(result.counts).toMatchObject({
      following: 3,
      followers: 2,
      notFollowingBack: 2,
      youDontFollowBack: 1,
      mutuals: 1,
    })
  })

  it('handles an empty export without throwing', () => {
    expect(analyze(emptyBundle()).counts.notFollowingBack).toBe(0)
  })

  it('reports everyone as not-following-back when the followers list is empty', () => {
    const result = analyze(bundle({ following: [conn('a'), conn('b')], followers: [] }))
    expect(result.counts.notFollowingBack).toBe(2)
  })
})

describe('sortConnections', () => {
  const list = [conn('zed', 3000), conn('amy', 1000), conn('mia', 2000)]

  it('sorts oldest and newest first', () => {
    expect(sortConnections(list, 'oldest').map((c) => c.username)).toEqual(['amy', 'mia', 'zed'])
    expect(sortConnections(list, 'newest').map((c) => c.username)).toEqual(['zed', 'mia', 'amy'])
  })

  it('sorts alphabetically by username', () => {
    expect(sortConnections(list, 'username').map((c) => c.username)).toEqual(['amy', 'mia', 'zed'])
  })

  it('does not mutate the input', () => {
    const original = [...list]
    sortConnections(list, 'username')
    expect(list).toEqual(original)
  })
})

describe('filterConnections', () => {
  const list = [conn('alice'), conn('malice'), conn('bob')]

  it('matches anywhere in the username', () => {
    expect(filterConnections(list, 'alice').map((c) => c.username)).toEqual(['alice', 'malice'])
  })

  it('ignores case, surrounding space, and a typed @', () => {
    expect(filterConnections(list, ' @ALICE ').map((c) => c.username)).toEqual(['alice', 'malice'])
  })

  it('returns everything for an empty query', () => {
    expect(filterConnections(list, '   ')).toHaveLength(3)
  })
})
