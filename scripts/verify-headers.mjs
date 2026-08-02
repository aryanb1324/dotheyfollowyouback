#!/usr/bin/env node
/**
 * Checks that a deployed URL actually sends the security headers.
 *
 * This exists because the header config is host-specific and cannot be verified
 * locally: a typo in vercel.json, or a host that silently ignores _headers,
 * produces a site that looks correct and has no clickjacking protection at all.
 * The only honest way to know is to ask the deployed origin.
 *
 *   node scripts/verify-headers.mjs https://your-domain
 *
 * Exits non-zero if anything is missing, so it can gate a deploy.
 */

const REQUIRED = {
  'content-security-policy': [
    "connect-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "script-src 'self'",
  ],
  'x-frame-options': ['DENY'],
  'x-content-type-options': ['nosniff'],
  'referrer-policy': ['no-referrer'],
  'strict-transport-security': ['max-age='],
  'permissions-policy': ['geolocation=()'],
  'cross-origin-opener-policy': ['same-origin'],
}

const url = process.argv[2]
if (!url) {
  console.error('Usage: node scripts/verify-headers.mjs <url>')
  process.exit(2)
}

const response = await fetch(url, { redirect: 'follow' }).catch((error) => {
  console.error(`Could not reach ${url}: ${error.message}`)
  process.exit(2)
})

console.log(`Checking ${response.url} (${response.status})\n`)

let failures = 0
for (const [header, fragments] of Object.entries(REQUIRED)) {
  const actual = response.headers.get(header)

  if (actual === null) {
    console.log(`FAIL  ${header}\n        not sent`)
    failures++
    continue
  }

  const missing = fragments.filter((fragment) => !actual.includes(fragment))
  if (missing.length > 0) {
    console.log(`FAIL  ${header}\n        missing: ${missing.join(', ')}\n        got: ${actual}`)
    failures++
    continue
  }

  console.log(`ok    ${header}`)
}

// HSTS only means anything over TLS, and a plain-http deploy would make the
// whole privacy story weaker in ways no header can fix.
if (!response.url.startsWith('https://')) {
  console.log('\nFAIL  served over http, not https')
  failures++
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`)
  process.exit(1)
}

console.log('\nAll security headers present.')
