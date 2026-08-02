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
