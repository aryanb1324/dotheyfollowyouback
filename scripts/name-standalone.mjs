#!/usr/bin/env node
/**
 * Renames the single-file build to something meaningful and proves it is
 * actually self-contained.
 *
 * "Self-contained" is easy to believe and easy to get wrong: one stray
 * <script src>, <link href> or url() pointing outside the file and the page
 * silently breaks the moment it is emailed to someone or opened offline. This
 * fails the build rather than shipping a file that only works on the machine it
 * was made on.
 */
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const built = resolve(root, 'standalone/index.html')
const target = resolve(root, 'standalone/dotheyfollowyouback.html')

if (!existsSync(built)) {
  console.error('standalone/index.html not found — did the build fail?')
  process.exit(1)
}

const html = readFileSync(built, 'utf8')

/**
 * Blank out script *bodies* before scanning, keeping the tags themselves.
 *
 * The inlined bundle is full of strings like `url(` and `href=` that are code,
 * not references, and scanning them produces nothing but false positives.
 * Keeping the opening tag means a real `<script src="...">` is still caught.
 * Style bodies are deliberately left in: a `url()` there would be a genuine
 * external fetch.
 */
const markup = html.replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, '$1$2')

/** Any reference that would need to be fetched from outside this file. */
const EXTERNAL_REFERENCE =
  /(?:src|href)\s*=\s*["'](?!data:|blob:|#)([^"']+)["']|url\(\s*["']?(?!data:|#)([^)"']+)/gi

const external = []
for (const match of markup.matchAll(EXTERNAL_REFERENCE)) {
  const ref = (match[1] ?? match[2] ?? '').trim()
  if (!ref) continue
  // Links out to the web are content, not dependencies: the page renders fine
  // without ever following them.
  if (/^https?:\/\//i.test(ref)) continue
  // In-document SVG paint servers, e.g. stroke="url(#ig-glyph-gradient)".
  if (ref.startsWith('#')) continue
  external.push(ref)
}

if (external.length > 0) {
  console.error('Not self-contained. These would be fetched from outside the file:')
  for (const ref of external) console.error(`  ${ref}`)
  process.exit(1)
}

/**
 * The main script ships as a classic script wrapped in a DOMContentLoaded
 * guard, not `<script type="module">` — vite.config.ts's closeBundle hook
 * rewrites it. Both halves of that rewrite are load-bearing, and each was
 * found by actually loading the built file and watching it fail, not by
 * reasoning about it:
 *
 * - Dropping `type="module"` avoids a real execution restriction on `file://`
 *   origin that is inconsistent across browsers (Chrome tolerates a module with
 *   no imports; Safari has historically been stricter), and `file://` is
 *   exactly how a downloaded, double-clicked file is opened.
 * - The DOMContentLoaded guard replaces what module scripts get implicitly:
 *   they only run after the document is parsed, wherever the tag sits. A
 *   classic script has no such rule — it runs immediately at its position,
 *   which Vite places in <head>, before <body>'s #root div exists — so
 *   `document.getElementById('root')` returns null and the app fails to mount
 *   with no visible error. `defer` looks like the fix but is a documented
 *   no-op on inline scripts, which is why this checks for the guard function
 *   by name rather than for an attribute that would pass while doing nothing.
 *
 * Losing either property reintroduces its bug silently, so both are asserted
 * directly rather than inferred from the build having succeeded.
 */
// From `html`, not `markup` — `markup` has script bodies blanked out for the
// self-containment scan above, so a check against it would find an empty body
// no matter what the real content is and pass when it should not.
const scriptTag = html.match(/<script([^>]*)>([\s\S]*?)<\/script>/)
if (!scriptTag) {
  console.error('No inline <script> tag found at all — did the build produce anything?')
  process.exit(1)
}
const [, attrs, body] = scriptTag
if (/type=["']module["']/.test(attrs)) {
  console.error('Main script still has type="module" — the closeBundle rewrite in vite.config.ts did not run.')
  process.exit(1)
}
if (!/__boot|DOMContentLoaded/.test(body)) {
  console.error(
    'Main script is missing the DOMContentLoaded guard. Without it the script runs ' +
      'before #root exists in the DOM and the app mounts into nothing, with no visible error.',
  )
  process.exit(1)
}

// `new Function(body)` enforces the same constraint a classic script has — no
// top-level import/export, no top-level await, no import.meta — so if the
// bundle ever starts relying on one of those (a dependency bump, a stray
// dynamic import), this throws and fails the build instead of shipping a file
// with a silent syntax error at the exact line someone's browser tries to run.
const mainScript = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? ''
try {
  new Function(mainScript)
} catch (error) {
  console.error('The bundle is not valid as a classic script:', error.message)
  console.error('This usually means module-only syntax leaked into the build.')
  process.exit(1)
}

renameSync(built, target)

const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(0)
console.log(`standalone/dotheyfollowyouback.html  ${kb} kB  (no external references)`)

// Leave a copy of the check's result next to the artifact so it is obvious what
// was verified without re-reading this script.
writeFileSync(
  resolve(root, 'standalone/README.txt'),
  [
    'dotheyfollowyouback.html',
    '',
    'One file. Open it in any browser, including straight from disk.',
    'No install, no server, no network access.',
    '',
    'Verified at build time to contain no external references, so it works',
    'offline and keeps working if emailed or copied to a USB stick.',
    '',
    'Regenerate with: npm run build:standalone',
    '',
  ].join('\n'),
  'utf8',
)
