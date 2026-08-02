# Do they follow you back?

Find out which Instagram accounts you follow that don't follow you back.

Runs entirely in your browser. No account, no login, no upload, nothing stored.

## Using it

1. In Instagram, open **Accounts Center** → **Your information and permissions**
   → **Download your information**. Some accounts see this as **Export your
   information**; Instagram is midway through renaming it.
2. Choose **Some of your information**, not all of it.
3. Under **Connections**, tick **Followers and following** and nothing else.
4. Choose **Download to device**, date range **All time**, format **JSON**.
5. Wait for the email. A followers-only export usually arrives in minutes; a
   full one can take up to two days, which is why steps 2 and 3 matter.
6. Drop the ZIP onto the site. No need to unzip it.

The app walks through this with the exact click path and both sets of Instagram's
current wording. Those steps live in `src/content/instagram-steps.ts` with a
`LAST_VERIFIED` date shown in the UI, so staleness is visible rather than silent
— treat the app as authoritative and this list as the summary.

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

## The single-file version

`standalone/dotheyfollowyouback.html` is the whole app in one file. Open it in
any browser, including straight off disk. No install, no server, no build step,
no network access. It can be emailed, put on a USB stick, or archived and it
will still work in five years.

```bash
npm run build:standalone
```

It is built from the same source as the hosted site rather than being a separate
rewrite, so the parser, the comparison and the tests all apply to it equally.
The only build difference is that the worker is base64-inlined instead of loaded
as a separate chunk. `scripts/name-standalone.mjs` fails the build if any
external reference survives, because "self-contained" is easy to believe and
easy to get wrong — one stray `<script src>` and the file only works on the
machine that made it.

**One honest trade-off.** A single file has its script inlined by definition, so
the standalone build cannot use `script-src 'self'` and needs
`worker-src blob:`. Its CSP is genuinely weaker than the hosted site's. What
survives is the directive that carries the privacy claim: `connect-src 'none'`
still blocks fetch, XHR, WebSocket and sendBeacon, verified on `file://` against
real `securitypolicyviolation` events. Both policies live in
`src/lib/security-headers.ts`.

## Deploying

The output is a folder of static files. Any host that serves static files will
work, but **the host must also be able to send custom response headers** — see
the warning about GitHub Pages below before you pick one.

Build settings are the same everywhere:

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Output / publish directory | `dist` |
| Install command | `npm install` |
| Node version | 20 or newer |

### Step 1 — Check it builds locally

Never debug a build on the host. Confirm it works first:

```bash
npm install
npm test
npm run build
```

You should see `dist/index.html`, `dist/assets/`, and `dist/_headers`. If
`dist/_headers` is missing, the build did not finish — `npm run build` runs
`tsc` first, and a type error stops it before Vite ever writes the output.

Preview the real production build, not the dev server:

```bash
npm run preview
```

### Step 2 — Deploy

**Vercel (dashboard)**

1. Go to [vercel.com/new](https://vercel.com/new) and import
   `aryanb1324/dotheyfollowyouback`.
2. Framework preset should auto-detect as **Vite**. Leave build command and
   output directory at the defaults above.
3. There are no environment variables to set. The app has no backend and no
   secrets.
4. Click **Deploy**.

Headers come from `vercel.json`, which is already committed and read
automatically. Do not edit it by hand — it is generated (see
[Security headers](#security-headers)).

**Vercel (CLI)**

```bash
npm i -g vercel
vercel --prod
```

**Netlify (dashboard)**

1. [app.netlify.com](https://app.netlify.com) → **Add new site** → **Import an
   existing project** → pick the repo.
2. Build command `npm run build`, publish directory `dist`.
3. Click **Deploy site**.

Headers come from `dist/_headers`, which the build generates. Netlify reads it
from the publish directory, consumes it, and does not serve it as a file.

**Netlify (CLI)**

```bash
npm i -g netlify-cli
netlify deploy --prod --dir=dist
```

**Cloudflare Pages**

Workers & Pages → **Create** → **Pages** → connect the repo. Build command
`npm run build`, output directory `dist`. Cloudflare reads the same `_headers`
file Netlify does.

> **GitHub Pages will weaken this site.** Pages cannot send custom response
> headers at all. The app itself still works, but `frame-ancestors`,
> `X-Frame-Options`, HSTS and `Referrer-Policy` would all be silently absent,
> which means no clickjacking protection. `npm run verify:headers` will fail
> against a Pages deploy, and it is right to. Use a host that supports headers.

### Step 3 — Verify the headers actually landed

**Do not skip this.** Header config is host-specific and cannot be checked
locally. A typo in `vercel.json`, or a host that quietly ignores `_headers`,
gives you a site that looks perfectly fine and has no clickjacking protection.
The only honest way to know is to ask the deployed origin:

```bash
npm run verify:headers -- https://your-domain
```

Expected output:

```
Checking https://your-domain/ (200)

ok    content-security-policy
ok    x-frame-options
ok    x-content-type-options
ok    referrer-policy
ok    strict-transport-security
ok    permissions-policy
ok    cross-origin-opener-policy

All security headers present.
```

It exits non-zero on any miss, so it can gate a deploy in CI. For a second
opinion, [securityheaders.com](https://securityheaders.com) grades the same
origin from outside.

### Step 4 — Smoke-test the deployed site

1. Open the site and confirm it renders (black background, gradient wordmark).
2. Open DevTools → **Network**, then drop in an export. **No request should
   appear.** That is the privacy claim, visible.
3. Check DevTools → **Console** for CSP violations. There should be none. If you
   see one for `style-src`, a dependency started injecting an inline `<style>`
   and the policy needs revisiting rather than loosening by reflex.
4. Turn off wifi and reload. It should still work.

### Custom domains and HSTS

`Strict-Transport-Security` is sent with `includeSubDomains; preload`. The header
is safe on its own, but **do not submit the domain to
[hstspreload.org](https://hstspreload.org) casually** — preloading is baked into
browsers and is slow and painful to reverse. It also forces HTTPS on *every*
subdomain, which will break any subdomain you later want to serve over plain
HTTP. Submit only if you own the whole domain and intend that permanently.

<h3 id="security-headers">Security headers are generated, not hand-written</h3>

All of them come from `src/lib/security-headers.ts`. The Vite build generates:

- the `<meta>` CSP in `index.html`
- `dist/_headers` for Netlify and Cloudflare Pages
- `vercel.json` for Vercel

Editing any of those three by hand will be overwritten on the next build, and
`security-headers.test.ts` fails if they drift. Change the policy in one place.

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
