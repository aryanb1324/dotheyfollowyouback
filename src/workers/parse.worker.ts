/// <reference lib="webworker" />
import { bundleFromFiles } from '../lib/parse/zip'
import { analyze } from '../lib/analyze'
import type { Analysis, ExportBundle } from '../lib/parse/schema'

/**
 * Parsing runs here so the page stays responsive. An account with 100k
 * followers means megabytes of JSON, and JSON.parse on that will visibly lock
 * the main thread for long enough to look like a crash.
 */

export type ParseRequest = { files: File[] }

export type ParseResponse =
  | { ok: true; bundle: ExportBundle; analysis: Analysis }
  | { ok: false; name: string; message: string }

self.onmessage = async (event: MessageEvent<ParseRequest>) => {
  try {
    const bundle = await bundleFromFiles(event.data.files)
    const response: ParseResponse = { ok: true, bundle, analysis: analyze(bundle) }
    self.postMessage(response)
  } catch (error) {
    // Error objects lose their prototype through structured clone, so send the
    // fields the UI actually branches on.
    const response: ParseResponse = {
      ok: false,
      name: error instanceof Error ? error.name : 'Error',
      message:
        error instanceof Error
          ? error.message
          : 'Something went wrong reading those files. Please try again.',
    }
    self.postMessage(response)
  }
}
