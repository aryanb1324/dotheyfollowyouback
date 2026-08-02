import { useState } from 'react'
import { LAST_VERIFIED, TRACKS, TROUBLESHOOTING, type Step } from '../content/instagram-steps'

/**
 * The part people actually get stuck on. Instagram buries this flow several
 * menus deep and is midway through renaming it, so steps that differ show both
 * labels rather than picking one and leaving half the users lost.
 */

function StepItem({ step, index }: { step: Step; index: number }) {
  return (
    <li className="flex gap-4 border-t border-line py-4">
      <span
        aria-hidden="true"
        className={[
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
          step.critical ? 'ig-gradient-bg text-white' : 'bg-raised text-muted',
        ].join(' ')}
      >
        {index + 1}
      </span>
      <div>
        <p className="font-semibold">
          {step.label}
          {/* The colour on the number is decoration. This tag is what actually
              carries the meaning, for anyone who cannot distinguish the two
              circle styles or is reading the page aloud. */}
          {step.critical && (
            <span className="ig-tab-label ml-2 align-middle text-accent">Important</span>
          )}
        </p>
        {step.altLabel && (
          <p className="mt-0.5 text-muted">
            Or &ldquo;{step.altLabel}&rdquo;. Instagram is rolling out new wording, so you may see
            either.
          </p>
        )}
        {step.detail && <p className="mt-0.5 text-muted">{step.detail}</p>}
      </div>
    </li>
  )
}

export function Walkthrough() {
  const [trackId, setTrackId] = useState<'mobile' | 'desktop'>('mobile')
  const track = TRACKS.find((t) => t.id === trackId) ?? TRACKS[0]!

  return (
    <section aria-labelledby="walkthrough-heading" className="mt-16">
      <h2 id="walkthrough-heading" className="text-xl font-semibold tracking-tight">
        Getting your export
      </h2>
      <p className="mt-1 text-muted">
        Instagram gives you your own data on request. Picking the right options is the difference
        between waiting minutes and waiting two days.
      </p>

      <div role="tablist" aria-label="Device" className="mt-6 flex gap-10 border-t border-line">
        {TRACKS.map((t) => {
          const selected = trackId === t.id
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={selected}
              onClick={() => setTrackId(t.id)}
              className={[
                'ig-tab-label relative py-4 transition-colors',
                selected ? 'ig-tab-on text-fg' : 'text-muted hover:text-fg',
              ].join(' ')}
            >
              {t.name}
            </button>
          )
        })}
      </div>

      <ol>
        {track.steps.map((step, i) => (
          <StepItem key={`${track.id}-${i}`} step={step} index={i} />
        ))}
      </ol>

      <h3 className="ig-tab-label mt-10">If something goes wrong</h3>
      <dl className="mt-2">
        {TROUBLESHOOTING.map((item) => (
          <div key={item.problem} className="border-t border-line py-4">
            <dt className="font-semibold">{item.problem}</dt>
            <dd className="mt-0.5 text-muted">{item.fix}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-6 text-xs text-muted">
        Steps last checked on {LAST_VERIFIED}. Instagram moves these menus often. If what you see
        does not match, look for &ldquo;Download&rdquo; or &ldquo;Export your information&rdquo;
        inside Accounts Center.
      </p>
    </section>
  )
}
