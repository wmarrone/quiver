import { deployedReleaseText } from './deployedRelease.js'

/** A commit and tag the writer would store. Tests use this instead of a live parameter. */
export const FIXTURE_COMMIT = 'a'.repeat(40)
export const FIXTURE_TAG = 'v2026.11.03.1'
export const FIXTURE_DIGEST = `sha256:${'b'.repeat(64)}`
export const FIXTURE_REVISION = '12'

export function fixtureSteadyText(
  state: 'deploying' | 'steady' = 'steady',
  commit = FIXTURE_COMMIT,
  tag = FIXTURE_TAG,
): string {
  return deployedReleaseText(state, commit, tag)
}
