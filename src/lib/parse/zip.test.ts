import { describe, it, expect } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import {
  bundleFromZip,
  bundleFromFiles,
  ExportBombError,
  ExportTooLargeError,
  IncompleteExportError,
  NothingRecognizedError,
  MAX_INFLATED_BYTES,
  MAX_ZIP_BYTES,
} from './zip'

const ROOT = 'connections/followers_and_following'

function entry(username: string, timestamp = 1610000000) {
  return {
    title: '',
    media_list_data: [],
    string_list_data: [
      { href: `https://www.instagram.com/${username}`, value: username, timestamp },
    ],
  }
}

/** Build a synthetic export archive using the real, asymmetric file shapes. */
function makeZip(files: Record<string, string>): Uint8Array {
  const entries: Record<string, Uint8Array> = {}
  for (const [path, contents] of Object.entries(files)) entries[path] = strToU8(contents)
  return zipSync(entries)
}

const followersJson = (names: string[]) => JSON.stringify(names.map((n) => entry(n)))
const followingJson = (names: string[]) =>
  JSON.stringify({ relationships_following: names.map((n) => entry(n)) })

describe('bundleFromZip', () => {
  it('reads both sides out of a realistic archive', async () => {
    const zip = makeZip({
      [`${ROOT}/followers_1.json`]: followersJson(['friend', 'fan']),
      [`${ROOT}/following.json`]: followingJson(['friend', 'ghost']),
    })

    const bundle = await bundleFromZip(zip)
    expect(bundle.followers.map((c) => c.username).sort()).toEqual(['fan', 'friend'])
    expect(bundle.following.map((c) => c.username).sort()).toEqual(['friend', 'ghost'])
  })

  it('stitches chunked follower files together', async () => {
    const zip = makeZip({
      [`${ROOT}/followers_1.json`]: followersJson(['a', 'b']),
      [`${ROOT}/followers_2.json`]: followersJson(['c']),
      [`${ROOT}/following.json`]: followingJson(['a']),
    })

    const bundle = await bundleFromZip(zip)
    expect(bundle.followers).toHaveLength(3)
    expect(bundle.filesRead).toHaveLength(3)
  })

  it('ignores media and unrelated json in a full export', async () => {
    const zip = makeZip({
      'media/posts/photo.jpg': 'not really a jpeg',
      'ads_information/advertisers.json': JSON.stringify({ whatever: true }),
      [`${ROOT}/followers_1.json`]: followersJson(['a']),
      [`${ROOT}/following.json`]: followingJson(['b']),
    })

    const bundle = await bundleFromZip(zip)
    expect(bundle.filesRead.every((p) => p.includes('follow'))).toBe(true)
    expect(bundle.followers).toHaveLength(1)
  })

  it('does not double-count through the macOS resource fork tree', async () => {
    const zip = makeZip({
      [`${ROOT}/followers_1.json`]: followersJson(['a', 'b']),
      [`__MACOSX/${ROOT}/followers_1.json`]: followersJson(['a', 'b']),
      [`${ROOT}/following.json`]: followingJson(['a']),
    })

    expect((await bundleFromZip(zip)).followers).toHaveLength(2)
  })

  it('picks up pending requests when present', async () => {
    const zip = makeZip({
      [`${ROOT}/followers_1.json`]: followersJson(['a']),
      [`${ROOT}/following.json`]: followingJson(['a']),
      'connections/pending_follow_requests.json': followersJson(['waiting']),
    })

    expect((await bundleFromZip(zip)).pendingRequests.map((c) => c.username)).toEqual(['waiting'])
  })

  it('survives one malformed file and still returns the rest', async () => {
    const zip = makeZip({
      [`${ROOT}/followers_1.json`]: '{ this is not json',
      [`${ROOT}/following.json`]: followingJson(['ghost']),
    })

    const bundle = await bundleFromZip(zip)
    expect(bundle.following).toHaveLength(1)
    expect(bundle.followers).toHaveLength(0)
    expect(bundle.warnings.join(' ')).toMatch(/could not be read/)
  })

  it('warns when a well-formed file yields nothing', async () => {
    const zip = makeZip({
      [`${ROOT}/followers_1.json`]: '[]',
      [`${ROOT}/following.json`]: followingJson(['ghost']),
    })

    expect((await bundleFromZip(zip)).warnings.join(' ')).toMatch(/no recognizable accounts/)
  })

  it('warns with counts when most entries in a file fail to extract', async () => {
    // The exact shape of bug this catches: a file with real entries, most of
    // which use fields this parser does not recognize (a real export drift),
    // leaving only the entries that happen to match. Silently returning "1
    // following" here is indistinguishable from an account that genuinely only
    // follows one person, which is worse than surfacing nothing.
    const following = {
      relationships_following: [
        entry('the_one_that_works'),
        { title: '', string_list_data: [{ no_value_or_href_field: true }] },
        { title: '', string_list_data: [{ no_value_or_href_field: true }] },
        { title: '', string_list_data: [{ no_value_or_href_field: true }] },
      ],
    }
    const zip = makeZip({
      [`${ROOT}/followers_1.json`]: followersJson(['a']),
      [`${ROOT}/following.json`]: JSON.stringify(following),
    })

    const bundle = await bundleFromZip(zip)
    expect(bundle.following.map((c) => c.username)).toEqual(['the_one_that_works'])
    expect(bundle.warnings.join(' ')).toMatch(/listed 4 entries but only 1 could be read/)
  })

  it('does not warn when every entry in a file extracts cleanly', async () => {
    const zip = makeZip({
      [`${ROOT}/followers_1.json`]: followersJson(['a']),
      [`${ROOT}/following.json`]: followingJson(['a', 'b', 'c']),
    })

    expect((await bundleFromZip(zip)).warnings).toEqual([])
  })

  it('reads the html export format too', async () => {
    const html = `
      <div><a href="https://www.instagram.com/html_user" target="_blank">html_user</a></div>
      <div>Jan 01, 2021 10:00 am</div>`
    const zip = makeZip({
      [`${ROOT}/followers_1.html`]: html,
      [`${ROOT}/following.html`]: html,
    })

    const bundle = await bundleFromZip(zip)
    expect(bundle.followers.map((c) => c.username)).toEqual(['html_user'])
    expect(bundle.followers[0]?.timestamp).toBeGreaterThan(0)
  })

  it('rejects an archive with nothing recognizable, rather than showing zeroes', async () => {
    const zip = makeZip({ 'media/posts/photo.jpg': 'x' })
    await expect(bundleFromZip(zip)).rejects.toBeInstanceOf(NothingRecognizedError)
  })

  it('refuses an oversized archive with advice instead of an allocation failure', async () => {
    const oversized = { byteLength: MAX_ZIP_BYTES + 1 } as Uint8Array
    await expect(bundleFromZip(oversized)).rejects.toBeInstanceOf(ExportTooLargeError)
    await expect(bundleFromZip(oversized)).rejects.toThrow(/Followers and following/)
  })
})

describe('bundleFromZip — decompression bombs', () => {
  it('rejects an archive that expands far beyond the inflated cap', async () => {
    // Highly compressible filler: tiny on disk, large once inflated. That ratio
    // is the shape of a zip bomb, and the compressed-size guard cannot see it.
    // The cap is lowered rather than the payload raised, so the test proves the
    // guard without allocating hundreds of megabytes.
    const filler = ' '.repeat(512 * 1024)
    const zip = makeZip({
      [`${ROOT}/followers_1.json`]: filler,
      [`${ROOT}/following.json`]: followingJson(['a']),
    })

    expect(zip.byteLength).toBeLessThan(64 * 1024)
    await expect(bundleFromZip(zip, 256 * 1024)).rejects.toBeInstanceOf(ExportBombError)
  })

  it('uses a production cap far above any real followers export', () => {
    expect(MAX_INFLATED_BYTES).toBeGreaterThan(100 * 1024 * 1024)
  })

  it('still accepts a large but plausible export', async () => {
    const zip = makeZip({
      [`${ROOT}/followers_1.json`]: followersJson(['a', 'b', 'c']),
      [`${ROOT}/following.json`]: followingJson(['a']),
    })
    await expect(bundleFromZip(zip)).resolves.toBeDefined()
  })
})

describe('bundleFromZip — refusing half an export', () => {
  // Half an export silently degrades into "nobody follows you back", which looks
  // like a real answer and is completely wrong. It has to be refused loudly.
  it('refuses an export with following but no followers', async () => {
    const zip = makeZip({ [`${ROOT}/following.json`]: followingJson(['a']) })
    await expect(bundleFromZip(zip)).rejects.toBeInstanceOf(IncompleteExportError)
    await expect(bundleFromZip(zip)).rejects.toThrow(/followers list/)
  })

  it('refuses an export with followers but no following', async () => {
    const zip = makeZip({ [`${ROOT}/followers_1.json`]: followersJson(['a']) })
    await expect(bundleFromZip(zip)).rejects.toBeInstanceOf(IncompleteExportError)
    await expect(bundleFromZip(zip)).rejects.toThrow(/following list/)
  })

  it('refuses an export carrying only adjacent lists like pending requests', async () => {
    const zip = makeZip({ 'connections/pending_follow_requests.json': followersJson(['a']) })
    await expect(bundleFromZip(zip)).rejects.toBeInstanceOf(IncompleteExportError)
  })
})

describe('bundleFromFiles', () => {
  function jsonFile(path: string, contents: string): File {
    const name = path.slice(path.lastIndexOf('/') + 1)
    const file = new File([contents], name, { type: 'application/json' })
    Object.defineProperty(file, 'webkitRelativePath', { value: path })
    return file
  }

  it('reads loose json files from a dropped folder', async () => {
    const bundle = await bundleFromFiles([
      jsonFile(`${ROOT}/followers_1.json`, followersJson(['friend'])),
      jsonFile(`${ROOT}/following.json`, followingJson(['friend', 'ghost'])),
    ])
    expect(bundle.followers).toHaveLength(1)
    expect(bundle.following).toHaveLength(2)
  })

  it('refuses half an export from loose files too', async () => {
    const only = [jsonFile(`${ROOT}/following.json`, followingJson(['a']))]
    await expect(bundleFromFiles(only)).rejects.toBeInstanceOf(IncompleteExportError)
  })

  it('checks the declared size before reading a huge archive into memory', async () => {
    // Reading arrayBuffer() first would try to allocate the whole export and die
    // there, which is the failure the guard exists to replace with advice. Assert
    // the guard fires without the bytes ever being touched.
    let readAttempted = false
    const huge = {
      name: 'instagram-export.zip',
      size: MAX_ZIP_BYTES + 1,
      arrayBuffer: () => {
        readAttempted = true
        return Promise.resolve(new ArrayBuffer(0))
      },
    } as unknown as File

    await expect(bundleFromFiles([huge])).rejects.toBeInstanceOf(ExportTooLargeError)
    expect(readAttempted).toBe(false)
  })
})
