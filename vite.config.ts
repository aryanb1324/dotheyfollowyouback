/// <reference types="vitest/config" />
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import {
  CONTENT_SECURITY_POLICY,
  toNetlifyHeaders,
  toVercelConfig,
} from './src/lib/security-headers'

/**
 * Applies the security policy from its single source of truth.
 *
 * index.html carries a `__CSP__` placeholder rather than a literal policy, so
 * the meta tag cannot drift from the real headers. In dev the tag is stripped
 * entirely: `connect-src 'none'` would block the websocket Vite uses for hot
 * reload, and dev is not the artifact that ships.
 */
function securityPolicy(): Plugin {
  return {
    name: 'security-policy',

    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const isDev = ctx.server !== undefined
        return isDev
          ? html.replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/, '')
          : html.replace('__CSP__', CONTENT_SECURITY_POLICY)
      },
    },

    closeBundle() {
      // Netlify and Cloudflare Pages read _headers from the publish directory.
      writeFileSync(resolve(__dirname, 'dist/_headers'), toNetlifyHeaders(), 'utf8')

      // Vercel reads vercel.json from the repo root, so this one is a tracked
      // file rather than a build artifact. Generating it keeps it in step with
      // the other two; security-headers.test.ts fails if it is edited by hand
      // and left stale.
      writeFileSync(
        resolve(__dirname, 'vercel.json'),
        `${JSON.stringify(toVercelConfig(), null, 2)}\n`,
        'utf8',
      )
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), securityPolicy()],
  // Relative base so the built site works from any static host or subpath, and
  // so it can be opened straight from the filesystem to verify it works offline.
  base: './',
  build: {
    target: 'es2022',
    // Everything must be self-contained: no CDN, no external font, no analytics.
    assetsInlineLimit: 4096,
  },
  worker: {
    format: 'es',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
