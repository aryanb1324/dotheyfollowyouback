# Do they follow you back?

Find out which Instagram accounts you follow that don't follow you back.

Runs entirely in your browser. No account, no login, no upload, nothing stored.

## Why there's no "type your username" box

There isn't one because it cannot be built honestly:

- **Instagram has no API that returns a follower list.** The Graph API exposes
  `followers_count` (a number) and aggregate demographics for Business/Creator
  accounts. The endpoint that returned actual follower lists was removed in the
  2018 API deprecation and never replaced.
- **Viewing a follower list requires being logged in**, even for public accounts.
  A server-side version would mean asking for your Instagram password — both a
  security disaster and a fast route to having your account locked.

Every site that claims to do this from a username alone is either asking for
your credentials or making things up. Your own data export is the only accurate
route, and Instagram gives it to you on request.

## Privacy, structurally

This is a static site. There is no backend, so there is nowhere for your data to
go. Beyond that:

- The page ships a CSP with `connect-src 'none'`. `fetch`, `XHR`, `WebSocket`
  and `sendBeacon` are all blocked by the browser — verified against
  `securitypolicyviolation` events, not assumed.
- No analytics, no third-party scripts, no webfonts. Every asset is same-origin.
- Turn off your wifi and reload. It still works.

## Threat model

The export you drop in is **untrusted input**. Someone can be talked into
opening a file that did not come from Instagram, so the parser treats every
field as hostile:

| Vector | Defence |
|---|---|
| `href` in the export pointing at `data:text/html`, `javascript:`, or a lookalike host | The href is never used. Profile URLs are rebuilt against a pinned `https://www.instagram.com` origin with the username percent-encoded, so no attacker-controlled component survives. React blocks `javascript:` but *not* `data:`, so relying on it is not a defence. |
| A username like `=HYPERLINK("http://evil","click")` becoming a live formula when the CSV is opened | Cells starting with `= + - @` are apostrophe-prefixed in `export.ts`. |
| A zip that is small on disk but expands to gigabytes | Rejected on declared uncompressed size before a byte is inflated (`MAX_INFLATED_BYTES`). A zip header can lie, so this stops the cheap version, not every variant. |
| Half an export silently reading as "nobody follows you back" | `requireBothSides` refuses the import and names the missing list. |

Security headers live in one place, `src/lib/security-headers.ts`. The Vite
plugin generates the `<meta>` CSP, `dist/_headers` (Netlify, Cloudflare Pages)
and `vercel.json` from it, and `security-headers.test.ts` fails if they drift.
Three hand-maintained copies of a policy is how a host ends up quietly
unprotected.

Two honest limits:

- **`frame-ancestors` does nothing in a `<meta>` tag** — it is ignored there by
  spec. Clickjacking is prevented only by the real headers the host sends, which
  is why the verify step below is not optional.
- **`style-src` still allows `'unsafe-inline'` as a fallback.** Modern browsers
  get the tighter `style-src-elem 'self'` (no inline `<style>` at all) plus
  `style-src-attr 'unsafe-inline'` for the style attributes React sets on the
  virtualized rows. Browsers without the CSP 3 split fall back to the looser
  rule, because the alternative is an empty results list.

## Development

```bash
npm install
npm run dev
```

```bash
npm test && npm run build
```

`npm run build` typechecks before building, so a type error fails the build.

### After deploying

Header config is host-specific and cannot be verified locally. A typo in
`vercel.json`, or a host that ignores `_headers`, gives you a site that looks
fine and has no clickjacking protection at all. Check the real origin:

```bash
npm run verify:headers -- https://your-domain
```

It exits non-zero if anything is missing, so it can gate a deploy.

## How the parsing works

The interesting complexity is not the comparison — that's set arithmetic. It's
that Instagram's export format fights back.

### The shapes are asymmetric

```jsonc
// followers_1.json — a bare top-level array
[ { "title": "", "media_list_data": [], "string_list_data": [ /* ... */ ] } ]

// following.json — the same array, wrapped in an object
{ "relationships_following": [ /* ... */ ] }
```

Instagram has also shipped `relationships_followers`-wrapped follower files and
bare-array following files. `src/lib/parse/normalize.ts` accepts any of these
shapes for any file rather than encoding which file "should" have which — this
asymmetry is the single most common reason naive parsers return zero results.

### Other things the export does

- Follower lists are **chunked** for large accounts: `followers_1.json`,
  `followers_2.json`, … These are stitched and deduped.
- `timestamp` is Unix epoch **seconds**, not milliseconds. On `following.json`
  it records when *you* followed them, which drives the default "followed
  longest ago" sort.
- Filenames are stable; **directories are not**. `src/lib/parse/locate.ts`
  matches basename patterns, and carefully distinguishes the near-misses that
  share the word "follow" (`pending_follow_requests`,
  `recently_unfollowed_profiles`).
- Archives zipped on macOS carry a `__MACOSX/` tree of resource forks with
  identical basenames, which would double every count if not skipped.
- Usernames are compared case-insensitively but displayed as exported.

### Layout

| Path | Role |
|---|---|
| `src/lib/parse/schema.ts` | Types — what we normalize *to* |
| `src/lib/parse/normalize.ts` | Shape tolerance for the JSON |
| `src/lib/parse/locate.ts` | Which file is which, from its path |
| `src/lib/parse/html.ts` | Fallback for HTML-format exports |
| `src/lib/parse/zip.ts` | Archive/folder/loose-file intake |
| `src/lib/analyze.ts` | The set comparison |
| `src/workers/parse.worker.ts` | Keeps large accounts off the main thread |
| `src/content/instagram-steps.ts` | Walkthrough copy, with a `LAST_VERIFIED` date |

## Maintenance

Two things will break, and both are cheap to fix in one place:

1. **The export format.** Covered by tests over the real shapes, including the
   hostile ones. If Instagram ships a new shape, add it to `normalize.ts` and a
   case to `normalize.test.ts`.
2. **The click path.** Instagram moves these menus regularly and is currently
   mid-rename from "Download your information" to "Export your information" —
   both are live, so the walkthrough shows both. Update
   `src/content/instagram-steps.ts` and bump `LAST_VERIFIED`; the date is shown
   in the UI so staleness is visible rather than silent.
