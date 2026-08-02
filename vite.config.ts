/// <reference types="vitest/config" />
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import {
  CONTENT_SECURITY_POLICY,
  STANDALONE_CONTENT_SECURITY_POLICY,
  toNetlifyHeaders,
  toVercelConfig,
} from './src/lib/security-headers'

const WORKER = resolve(__dirname, 'src/workers/parse.worker.ts')

/**
 * Applies the security policy from its single source of truth.
 *
 * index.html carries a `__CSP__` placeholder rather than a literal policy, so
 * the meta tag cannot drift from the real headers. In dev the tag is stripped
 * entirely: `connect-src 'none'` would block the websocket Vite uses for hot
 * reload, and dev is not the artifact that ships.
 */
function securityPolicy(standalone: boolean): Plugin {
  return {
    name: 'security-policy',

    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (ctx.server !== undefined) {
          return html.replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/, '')
        }
        return html.replace(
          '__CSP__',
          standalone ? STANDALONE_CONTENT_SECURITY_POLICY : CONTENT_SECURITY_POLICY,
        )
      },
    },

    closeBundle() {
      // The standalone file is one artifact with no host in front of it, so the
      // host header configs would be meaningless there and are not regenerated.
      if (standalone) return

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

export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone'

  return {
    plugins: [
      react(),
      tailwindcss(),
      securityPolicy(standalone),
      // Inlines every script, style and asset into index.html.
      ...(standalone ? [viteSingleFile()] : []),
    ],

    resolve: {
      alias: {
        // The only difference between the two builds: `inline` base64-embeds the
        // worker so the standalone file has no external references at all.
        'virtual:parse-worker': `${WORKER}?worker${standalone ? '&inline' : ''}`,
      },
    },

    // Relative base so the built site works from any static host or subpath, and
    // so it can be opened straight from the filesystem.
    base: './',

    build: {
      target: 'es2022',
      outDir: standalone ? 'standalone' : 'dist',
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
  }
})
