/**
 * Single source of truth for the site's security headers.
 *
 * These values previously lived in three hand-maintained copies (the meta tag in
 * index.html, public/_headers, vercel.json). A security policy kept in three
 * places drifts, and drift here means silently weakening the policy on one host
 * while believing it is enforced everywhere. The Vite plugin generates the meta
 * tag and _headers from this file, and a test asserts vercel.json matches.
 */

/**
 * Content-Security-Policy.
 *
 * `connect-src 'none'` is the load-bearing one: it blocks fetch, XHR, WebSocket
 * and sendBeacon, so the page cannot transmit a follower list even if a
 * dependency were compromised.
 *
 * The style directives are deliberately split. The production build links its
 * stylesheet rather than inlining it, so no inline <style> element is ever
 * legitimate and `style-src-elem 'self'` can forbid them outright. React does
 * set style *attributes* (the virtualizer's per-row transform, the avatar
 * gradient), so `style-src-attr` must stay permissive. The blanket `style-src`
 * is kept only as a fallback for browsers that do not implement the CSP 3
 * -elem/-attr split; without it those browsers would block the style attributes
 * and break the results list.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "style-src-elem 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "worker-src 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ')

/**
 * Headers that only work when sent for real.
 *
 * `frame-ancestors` is ignored by spec when delivered in a meta tag, so
 * clickjacking protection does not exist at all unless the host sends these.
 * X-Frame-Options is redundant with frame-ancestors on modern browsers and kept
 * for older ones.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  // The tool exists so nobody has to hand their data around. Sending a referrer
  // to instagram.com on click-through would leak that they used it.
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy':
    'geolocation=(), microphone=(), camera=(), payment=(), usb=(), interest-cohort=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

/** Netlify / Cloudflare Pages `_headers` format. */
export function toNetlifyHeaders(): string {
  const lines = Object.entries(SECURITY_HEADERS).map(([key, value]) => `  ${key}: ${value}`)
  return [
    '# Generated from src/lib/security-headers.ts. Do not edit by hand.',
    '#',
    '# The <meta> CSP in index.html cannot carry frame-ancestors (ignored by spec',
    '# in meta), so these real headers are what actually prevent clickjacking.',
    '',
    '/*',
    ...lines,
    '',
  ].join('\n')
}

/** Vercel `vercel.json` format. */
export function toVercelConfig(): unknown {
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    headers: [
      {
        source: '/(.*)',
        headers: Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value })),
      },
    ],
  }
}
