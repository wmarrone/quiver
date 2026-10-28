import { afterEach, describe, expect, it } from 'vitest'
import { DEFINITION_VERSION } from '@quiver/definitions'
import { decidePrecomputeInvocation, NIGHTLY_TRAILING_MONTHS } from '../precomputeInvocation'

const ENV_KEYS = [
  'VCP_PLANNER_PRECOMPUTE_TRAILING_MONTHS',
  'DEFINITION_VERSION',
  'PATIENT_COHORT_COMPUTATION_VERSION',
] as const

describe('decidePrecomputeInvocation', () => {
  const previous = new Map<string, string | undefined>()

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = previous.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    previous.clear()
  })

  it('keeps an empty argv on the nightly writer and ignores env overrides', () => {
    for (const key of ENV_KEYS) previous.set(key, process.env[key])
    process.env.VCP_PLANNER_PRECOMPUTE_TRAILING_MONTHS = '3'
    process.env.DEFINITION_VERSION = '999'
    process.env.PATIENT_COHORT_COMPUTATION_VERSION = '999'
    const decision = decidePrecomputeInvocation([])
    expect(decision).toEqual({
      ok: true,
      mode: 'nightly',
      trailingMonths: NIGHTLY_TRAILING_MONTHS,
      dryRun: false,
    })
    expect(NIGHTLY_TRAILING_MONTHS).toBe(13)
  })

  it.each([
    [['--nope'], 'unknown argument'],
    [['--'], 'unknown argument'],
    [['foo'], 'unknown argument'],
    [['-x'], 'unknown argument'],
    [['--dry-run=1'], 'unknown argument'],
    [['--recompute-visit-dates=yes'], 'unknown argument'],
    [['--org', 'a', '--org', 'b'], 'repeated --org'],
    [['--org='], 'bad --org'],
    [['--org'], 'bad --org'],
    [['--org', '--dry-run'], 'bad --org'],
    [['--trailing-months', '0'], 'bad --trailing-months'],
    [['--trailing-months', '13', '--trailing-months', '13'], 'repeated --trailing-months'],
    [['--dry-run', '--dry-run'], 'repeated --dry-run'],
  ])('fails closed for %j', (argv, reason) => {
    const decision = decidePrecomputeInvocation(argv)
    expect(decision.ok).toBe(false)
    if (decision.ok) return
    expect(decision.reason).toBe(reason)
  })

  it('treats any known flag as a manual run at the build constant', () => {
    const decision = decidePrecomputeInvocation(['--org', 'practice'])
    expect(decision).toMatchObject({
      ok: true,
      mode: 'manual',
      definitionVersion: DEFINITION_VERSION,
      dryRun: false,
      orgRaw: 'practice',
      trailingMonths: 13,
    })
    const equals = decidePrecomputeInvocation([
      '--org=practice',
      '--trailing-months=6',
      '--dry-run',
    ])
    expect(equals).toMatchObject({
      ok: true,
      mode: 'manual',
      dryRun: true,
      orgRaw: 'practice',
      trailingMonths: 6,
      definitionVersion: DEFINITION_VERSION,
    })
  })
})
