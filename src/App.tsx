import { useCallback, useEffect, useRef, useState } from 'react'
import { Dropzone } from './components/Dropzone'
import { Results } from './components/Results'
import { Walkthrough } from './components/Walkthrough'
import type { Analysis, ExportBundle } from './lib/parse/schema'
import type { ParseRequest, ParseResponse } from './workers/parse.worker'
// Aliased in vite.config.ts so the standalone build can base64-inline the
// worker while the hosted build keeps it as a separate chunk.
import ParseWorker from 'virtual:parse-worker'

type State =
  | { phase: 'idle' }
  | { phase: 'working' }
  | { phase: 'done'; analysis: Analysis; bundle: ExportBundle }
  | { phase: 'error'; message: string }

export default function App() {
  const [state, setState] = useState<State>({ phase: 'idle' })
  const workerRef = useRef<Worker | null>(null)

  // One worker for the page lifetime. Spinning one up per import would add
  // startup cost to the only interaction that matters.
  useEffect(() => {
    const worker = new ParseWorker()

    worker.onmessage = (event: MessageEvent<ParseResponse>) => {
      const data = event.data
      setState(
        data.ok
          ? { phase: 'done', analysis: data.analysis, bundle: data.bundle }
          : { phase: 'error', message: data.message },
      )
    }

    worker.onerror = () =>
      setState({ phase: 'error', message: 'Something went wrong reading those files.' })

    workerRef.current = worker
    return () => worker.terminate()
  }, [])

  const handleFiles = useCallback((files: File[]) => {
    setState({ phase: 'working' })
    const request: ParseRequest = { files }
    workerRef.current?.postMessage(request)
  }, [])

  const bundle = state.phase === 'done' ? state.bundle : null

  return (
    <>
      {/* Instagram's top bar: fixed height, hairline underneath, wordmark left.
          The gradient is confined to a 2px rule and the wordmark, which is about
          as much of it as Instagram's own chrome carries. */}
      <header className="sticky top-0 z-10 bg-canvas">
        <div className="ig-gradient-bg h-0.5" />
        <div className="mx-auto flex h-[60px] max-w-[720px] items-center border-b border-line px-4">
          <span className="ig-gradient-text text-lg font-semibold tracking-tight">
            dotheyfollowyouback
          </span>
        </div>
      </header>

      <div className="mx-auto max-w-[720px] px-4 pt-10 pb-20">
        <main>
          {state.phase !== 'done' && (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">Do they follow you back?</h1>
              <p className="mt-1 mb-8 text-muted">
                Instagram won&rsquo;t tell you. Your data export will.
              </p>

              <Dropzone onFiles={handleFiles} busy={state.phase === 'working'} />

              {state.phase === 'error' && (
                <p
                  role="alert"
                  className="mt-4 rounded-(--radius-ig) bg-surface p-4 text-danger"
                >
                  {state.message}
                </p>
              )}

              <p className="mt-8 text-muted">
                There is no box to type your username into, because Instagram has no API that
                returns who follows an account, and seeing a follower list requires being logged
                in. Any site that offers this from a username alone either wants your password or
                is guessing. Your own export is the accurate way.
              </p>
            </>
          )}

          {state.phase === 'done' && (
            <>
              {bundle && bundle.warnings.length > 0 && (
                <div role="status" className="mb-6 rounded-(--radius-ig) bg-surface p-4">
                  <p className="font-semibold">Some files were skipped</p>
                  <ul className="mt-1 text-muted">
                    {bundle.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}

              <Results analysis={state.analysis} onReset={() => setState({ phase: 'idle' })} />

              {bundle && (
                <details className="mt-6 text-muted">
                  <summary className="cursor-pointer">
                    Files read ({bundle.filesRead.length})
                  </summary>
                  <ul className="mt-2 font-mono text-xs">
                    {bundle.filesRead.map((path) => (
                      <li key={path}>{path}</li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}

          <Walkthrough />
        </main>

        <footer className="mt-16 border-t border-line pt-8 text-muted">
          <h2 className="ig-tab-label text-fg">How you can tell this is private</h2>
          <p className="mt-3">
            There is no server. This is a static page, so there is nowhere for your files to go.
            The page also sets a Content-Security-Policy of <code>connect-src &apos;none&apos;</code>,
            which makes the browser block every network request it could try to send. Turn off your
            wifi and reload if you want to check. Nothing is stored, so closing the tab clears it.
          </p>

          <p className="mt-8 border-t border-line pt-6">
            Built by{' '}
            <a
              href="https://www.linkedin.com/in/aryan-bhattacharya/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-fg hover:text-accent"
            >
              Aryan Bhattacharya
            </a>
          </p>
        </footer>
      </div>
    </>
  )
}
