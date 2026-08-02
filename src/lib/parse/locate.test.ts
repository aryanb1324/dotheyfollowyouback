import { describe, it, expect } from 'vitest'
import { locateFile, locateAll } from './locate'

const kindOf = (path: string) => locateFile(path)?.kind ?? null

describe('locateFile — the files we want', () => {
  it('recognizes followers and following at the documented path', () => {
    expect(kindOf('connections/followers_and_following/followers_1.json')).toBe('followers')
    expect(kindOf('connections/followers_and_following/following.json')).toBe('following')
  })

  it('recognizes them at other paths Instagram has used', () => {
    expect(kindOf('followers_and_following/followers_1.json')).toBe('followers')
    expect(kindOf('followers.json')).toBe('followers')
    expect(kindOf('some/unexpected/nesting/following.json')).toBe('following')
  })

  it('recognizes chunked follower files for large accounts', () => {
    expect(kindOf('followers_1.json')).toBe('followers')
    expect(kindOf('followers_12.json')).toBe('followers')
  })

  it('recognizes pending requests and recently unfollowed', () => {
    expect(kindOf('connections/pending_follow_requests.json')).toBe('pendingRequests')
    expect(kindOf('connections/recently_unfollowed_profiles.json')).toBe('recentlyUnfollowed')
  })

  it('is case insensitive on the name and extension', () => {
    expect(kindOf('Followers_1.JSON')).toBe('followers')
  })

  it('records the format so the html fallback can be routed', () => {
    expect(locateFile('following.json')?.format).toBe('json')
    expect(locateFile('following.html')?.format).toBe('html')
  })
})

describe('locateFile — the near misses that share the word "follow"', () => {
  it('does not mistake pending_follow_requests for a follower list', () => {
    expect(kindOf('pending_follow_requests.json')).toBe('pendingRequests')
  })

  it('does not mistake recently_unfollowed_profiles for a following list', () => {
    expect(kindOf('recently_unfollowed_profiles.json')).toBe('recentlyUnfollowed')
  })

  it('ignores received requests, which are not requests you sent', () => {
    expect(kindOf("follow_requests_you've_received.json")).toBeNull()
    expect(kindOf('recent_follow_requests.json')).toBeNull()
  })

  it('ignores adjacent lists we do not compare', () => {
    expect(kindOf('close_friends.json')).toBeNull()
    expect(kindOf('blocked_profiles.json')).toBeNull()
    expect(kindOf('restricted_profiles.json')).toBeNull()
  })

  it('ignores unrelated files in a full export', () => {
    expect(kindOf('media/posts/photo.jpg')).toBeNull()
    expect(kindOf('personal_information/personal_information.json')).toBeNull()
  })
})

describe('locateFile — archive noise', () => {
  it('skips the macOS resource-fork tree that would double every count', () => {
    expect(kindOf('__MACOSX/connections/followers_and_following/followers_1.json')).toBeNull()
    expect(kindOf('connections/._followers_1.json')).toBeNull()
  })
})

describe('locateAll', () => {
  it('orders chunked follower files numerically, not lexically', () => {
    const found = locateAll(['followers_10.json', 'followers_2.json', 'followers_1.json'])
    expect(found.map((f) => f.path)).toEqual([
      'followers_1.json',
      'followers_2.json',
      'followers_10.json',
    ])
  })

  it('drops everything irrelevant from a realistic full-export listing', () => {
    const found = locateAll([
      'media/posts/1.jpg',
      'connections/followers_and_following/followers_1.json',
      'connections/followers_and_following/following.json',
      'connections/followers_and_following/close_friends.json',
      'ads_information/advertisers.json',
    ])
    expect(found.map((f) => f.kind).sort()).toEqual(['followers', 'following'])
  })
})
