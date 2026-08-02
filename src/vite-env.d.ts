/// <reference types="vite/client" />

/**
 * The parse worker, resolved through an alias in vite.config.ts.
 *
 * The hosted build maps this to `?worker` (a separate chunk); the standalone
 * build maps it to `?worker&inline`, which base64-embeds the worker so a single
 * HTML file has no external references. Importing through one name keeps that
 * difference in the build config rather than in application code.
 */
declare module 'virtual:parse-worker' {
  const ParseWorker: new () => Worker
  export default ParseWorker
}
