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
  laggingDigest,
  liveRunDigest,
  type PriorPin,
} from './sanitizePlanGuard.js'
import { assertDigest, pinnedCommitFromTagJson } from './sanitizeReleaseGate.js'

function tagList(raw: string | undefined): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === 'string')
  } catch {
    return []
  }
}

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
  if (process.argv.includes('--lagging-digest')) {
    process.stdout.write(`${laggingDigest(plan, digest) ?? ''}\n`)
    return
  }
  const priorDigest = process.env.SANITIZE_PRIOR_DIGEST ?? ''
  const prior: PriorPin | null = priorDigest
    ? { digest: priorDigest, tags: tagList(process.env.SANITIZE_PRIOR_TAGS) }
    : null
  const result = evaluatePlan(plan, digest, prior)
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
