/// <reference types="vitest/config" />
import { readFileSync, writeFileSync } from 'node:fs'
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
      if (standalone) {
        // vite-plugin-singlefile inlines the built JS after Vite's own HTML
        // pipeline has finished — it works directly on the bundle, not through
        // transformIndexHtml — and it only swaps the tag's `src="..."` for the
        // inlined content, leaving `type="module" crossorigin` exactly as Vite's
        // HTML-entry build always emits it. So this edits the file Vite already
        // wrote to disk, which is the only point guaranteed to run after both.
        //
        // Why bother: module scripts carry a real execution restriction on
        // `file://` origin that is inconsistent across browsers — Chrome
        // tolerates a module with no imports, Safari has historically been
        // stricter — and a downloaded, double-clicked file is opened from
        // `file://` by definition. Stripping the wrapper removes the dependency
        // on that behavior entirely rather than betting on it. Safe specifically
        // because the bundle is a single inlined chunk with no import/export/
        // import.meta/top-level-await left in it — enforced by
        // scripts/name-standalone.mjs, which fails the build if that ever stops
        // being true. 'use strict' replaces what a module gets implicitly.
        //
        // Timing matters just as much as dropping `type="module"` does. A
        // module script is implicitly deferred by the browser — it runs only
        // after the document is parsed, regardless of where the tag sits. A
        // classic script has no such rule: it runs immediately at its position,
        // and Vite places this tag in <head>, before <body>'s #root div exists.
        // `document.getElementById('root')` returns null and the app fails to
        // mount with no visible error.
        //
        // The `defer` attribute does NOT fix this — it is a documented no-op on
        // inline scripts, only affecting scripts with a `src`. That was found by
        // adding it, rebuilding, and watching the app still fail to mount with
        // the tag confirmed present on the loaded page; a plausible-sounding fix
        // that does not hold up against the actual browser is worth exactly as
        // much as one that was never tried. A DOMContentLoaded guard is the
        // idiom that is actually specified to work for inline scripts,
        // regardless of where in the document they sit.
        const htmlPath = resolve(__dirname, 'standalone/index.html')
        const built = readFileSync(htmlPath, 'utf8')
        const patched = built.replace(
          /<script type="module" crossorigin>([\s\S]*?)<\/script>/,
          (_match, body) =>
            [
              '<script>',
              '"use strict";',
              'function __boot() {',
              body,
              '}',
              'if (document.readyState === "loading") {',
              '  document.addEventListener("DOMContentLoaded", __boot);',
              '} else {',
              '  __boot();',
              '}',
              '</script>',
            ].join('\n'),
        )
        if (patched === built) {
          throw new Error(
            'security-policy: module script tag not found in standalone/index.html — ' +
              'did Vite change how it emits the entry script?',
          )
        }
        writeFileSync(htmlPath, patched, 'utf8')
        return
      }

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
      // modulepreload only means anything for a module script, which the
      // standalone build no longer emits (see securityPolicy's transformIndexHtml
      // above) — this just stops Vite injecting the now-pointless polyfill for it.
      // Note: build.rollupOptions.output.format is not set here on purpose. Vite's
      // HTML-entry build hardcodes `type="module"` on the generated script tag
      // regardless of that option — confirmed empirically, it is not a documented
      // limitation — so the tag is edited directly after the build instead.
      ...(standalone ? { modulePreload: false } : {}),
    },

    worker: {
      // Same reasoning as the main bundle above: a module worker instantiated
      // from a blob: URL still carries the module-loading restrictions of its
      // creating context. `iife` sidesteps that for the file it will actually
      // be opened from.
      format: standalone ? 'iife' : 'es',
    },

    test: {
      environment: 'node',
      include: ['src/**/*.test.ts'],
    },
  }
})
