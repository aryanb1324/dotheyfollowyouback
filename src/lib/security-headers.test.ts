import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  CONTENT_SECURITY_POLICY,
  SECURITY_HEADERS,
  toNetlifyHeaders,
  toVercelConfig,
} from './security-headers'

const root = resolve(__dirname, '../..')

describe('content security policy', () => {
  it('blocks every outbound channel, which is the whole privacy claim', () => {
    // fetch, XHR, WebSocket and sendBeacon are all governed by connect-src.
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'none'")
  })

  it('forbids inline script', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self'")
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/script-src[^;]*unsafe-inline/)
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/script-src[^;]*unsafe-eval/)
  })

  it('forbids inline <style> elements while still allowing style attributes', () => {
    // The build links its stylesheet, so no inline <style> is ever legitimate.
    // React does set style attributes, so those must stay allowed.
    expect(CONTENT_SECURITY_POLICY).toContain("style-src-elem 'self'")
    expect(CONTENT_SECURITY_POLICY).toContain("style-src-attr 'unsafe-inline'")
  })

  it('keeps a blanket style-src so pre-CSP3 browsers do not break the list', () => {
    // Without this fallback, a browser lacking the -elem/-attr split would block
    // the virtualizer's per-row transform and render an empty results list.
    expect(CONTENT_SECURITY_POLICY).toContain("style-src 'self' 'unsafe-inline'")
  })

  it('denies framing, plugins and base-tag hijacking', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'")
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'")
    expect(CONTENT_SECURITY_POLICY).toContain("base-uri 'self'")
  })
})

describe('security headers', () => {
  it('sends the headers a meta tag cannot', () => {
    expect(SECURITY_HEADERS['X-Frame-Options']).toBe('DENY')
    expect(SECURITY_HEADERS['X-Content-Type-Options']).toBe('nosniff')
    expect(SECURITY_HEADERS['Strict-Transport-Security']).toMatch(/max-age=\d+/)
  })

  it('leaks no referrer to instagram.com on click-through', () => {
    expect(SECURITY_HEADERS['Referrer-Policy']).toBe('no-referrer')
  })
})

describe('host configs stay in step with the source of truth', () => {
  // Three copies of a security policy drift, and drift means believing a policy
  // is enforced on a host where it quietly is not. These fail the build instead.
  it('vercel.json matches the generated config', () => {
    const onDisk: unknown = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'))
    expect(onDisk).toEqual(toVercelConfig())
  })

  it('index.html defers to the generated policy rather than hardcoding one', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8')
    expect(html).toContain('content="__CSP__"')
    expect(html).not.toContain("connect-src 'none'; ")
  })

  it('emits every header in the netlify format too', () => {
    const netlify = toNetlifyHeaders()
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      expect(netlify).toContain(`${key}: ${value}`)
    }
  })
})
