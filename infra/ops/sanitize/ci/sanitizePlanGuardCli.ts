/**
 * Reads a saved plan and prints `apply` or `skip`. The plan file is never
 * printed. A refusal names the reason and the four pin surfaces.
 */

import { readFileSync } from 'node:fs'
import { SENTINEL_DIGEST } from '../src/pin/targets.js'
import {
  evaluatePlan,
  formatGuardFailure,
  guardSurfaces,
  liveRunDigest,
} from './sanitizePlanGuard.js'
import { assertDigest, pinnedCommitFromTagJson } from './sanitizeReleaseGate.js'

function main(): void {
  const file = process.env.SANITIZE_PLAN_FILE
  if (!file) throw new Error('missing_plan')
  const plan: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (process.argv.includes('--live-digest')) {
    process.stdout.write(`${liveRunDigest(plan) ?? ''}\n`)
    return
  }
  const digest = assertDigest(process.env.SANITIZE_DIGEST ?? '')
  if (digest === SENTINEL_DIGEST) throw new Error('sentinel_digest')
  const result = evaluatePlan(plan, digest)
  if (!result.ok) {
    process.stderr.write(`${result.reason} ${result.address} ${result.path}\n`.trim() + '\n')
    process.stderr.write(
      `${formatGuardFailure(
        guardSurfaces(
          plan,
          process.env.SANITIZE_COMMIT ?? '',
          pinnedCommitFromTagJson(process.env.SANITIZE_LIVE_TAGS),
        ),
      )}\n`,
    )
    process.exit(1)
  }
  process.stdout.write(result.apply ? 'apply\n' : 'skip\n')
}

main()
