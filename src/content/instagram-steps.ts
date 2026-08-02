/**
 * The walkthrough copy, kept as data so it can be corrected in one place when
 * Instagram moves things — which it does often.
 *
 * Instagram is midway through renaming this flow from "Download your
 * information" to "Export your information", and the rollout is gradual, so both
 * label sets are live depending on the account and app version. Steps that
 * differ carry an `altLabel`; the UI shows both rather than guessing.
 */

export const LAST_VERIFIED = '2026-08-01'

export interface Step {
  /** Primary label as it most commonly appears. */
  label: string
  /** The other label Instagram is currently shipping for the same step. */
  altLabel?: string
  detail?: string
  /** Highlighted as a decision that materially changes the outcome. */
  critical?: boolean
}

export interface Track {
  id: 'mobile' | 'desktop'
  name: string
  intro: string
  steps: Step[]
}

const SHARED_TAIL: Step[] = [
  {
    label: 'Choose "Some of your information"',
    detail:
      'Not "All of your information". This is the difference between a download that is ready in minutes and one that takes up to two days.',
    critical: true,
  },
  {
    label: 'Scroll to Connections and tick only "Followers and following"',
    detail: 'Leave everything else unchecked, then continue.',
    critical: true,
  },
  {
    label: 'Choose "Download to device"',
    altLabel: 'Export to device',
    detail: 'Rather than transferring to another service.',
  },
  {
    label: 'Set Date range to "All time"',
    detail: 'Anything shorter silently omits older follows and skews the result.',
    critical: true,
  },
  {
    label: 'Set Format to JSON',
    detail:
      'This is the one people get wrong. HTML also works here, but JSON is cleaner and more reliable. Media quality does not matter — you are not downloading any media.',
    critical: true,
  },
  {
    label: 'Tap "Create files" and enter your password',
    altLabel: 'Start export',
    detail: 'The password goes to Instagram, never to this page.',
  },
  {
    label: 'Wait for the email, then download the ZIP',
    detail:
      'A followers-and-following-only export usually arrives within a few minutes. Come back here and drop the ZIP in — no need to unzip it.',
  },
]

export const TRACKS: Track[] = [
  {
    id: 'mobile',
    name: 'In the app',
    intro: 'iPhone or Android, in the Instagram app.',
    steps: [
      { label: 'Open your profile, then the ☰ menu in the top right' },
      { label: 'Tap "Accounts Center"', detail: 'Near the top, under Settings and privacy.' },
      { label: 'Tap "Your information and permissions"' },
      // No `detail` here: the altLabel line already explains the renaming, and
      // repeating it directly underneath reads as a mistake.
      { label: 'Tap "Download your information"', altLabel: 'Export your information' },
      { label: 'Tap "Download or transfer information"', altLabel: 'Create export' },
      { label: 'Select your Instagram account' },
      ...SHARED_TAIL,
    ],
  },
  {
    id: 'desktop',
    name: 'On a computer',
    intro: 'Faster if you are already at a keyboard — you can skip straight to Accounts Center.',
    steps: [
      {
        label: 'Go to accountscenter.instagram.com',
        detail: 'This skips several menus. Log in if prompted.',
      },
      { label: 'Click "Your information and permissions"' },
      { label: 'Click "Download your information"', altLabel: 'Export your information' },
      { label: 'Click "Download or transfer information"', altLabel: 'Create export' },
      { label: 'Select your Instagram account' },
      ...SHARED_TAIL,
    ],
  },
]

/** Shown alongside the walkthrough for the failures people actually hit. */
export const TROUBLESHOOTING: ReadonlyArray<{ problem: string; fix: string }> = [
  {
    problem: 'The export only had followers, or only following.',
    fix: 'You likely picked a narrower category than "Followers and following". Request a new export and tick that box specifically.',
  },
  {
    problem: 'The ZIP is enormous and will not load.',
    fix: 'You selected "All of your information", so the archive includes every photo and video. Request a new one with only "Followers and following" — it will be under a megabyte.',
  },
  {
    problem: 'The email has not arrived.',
    fix: 'Check spam. Small exports usually take minutes, but Instagram occasionally takes a few hours. The download also appears in Accounts Center under the same menu, so you do not have to wait for the email.',
  },
  {
    problem: 'The numbers do not match what my profile shows.',
    fix: 'Deactivated and deleted accounts drop out of the export but can still be counted on your profile for a while. A small gap is normal.',
  },
]
