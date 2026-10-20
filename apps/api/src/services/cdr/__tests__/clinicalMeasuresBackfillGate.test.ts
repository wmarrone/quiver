import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assertClinicalMeasuresBackfillStart,
  clinicalMeasuresProjectionCountName,
  parseClinicalMeasuresCommitSha,
  parseClinicalMeasuresMarkGoUrl,
  resolveClinicalMeasuresBackfillOptions,
} from '../clinicalMeasuresBackfillGate'

const SHA = 'ab'.repeat(20)

describe('clinical measures backfill gate', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('names the dry-run count and the write count separately', () => {
    expect(clinicalMeasuresProjectionCountName(true)).toBe('audg_projection_would_change')
    expect(clinicalMeasuresProjectionCountName(false)).toBe('audg_projection_changed')
  })

  it('accepts a 40-hex SHA and an https go link on an allowlisted host', () => {
    expect(parseClinicalMeasuresCommitSha(`  ${SHA.toUpperCase()}  `)).toBe(SHA)
    expect(parseClinicalMeasuresCommitSha('')).toBeNull()
    expect(parseClinicalMeasuresCommitSha(null)).toBeNull()
    expect(
      parseClinicalMeasuresMarkGoUrl('https://github.com/arrow-audiology/quiver/pull/31'),
    ).toBe('https://github.com/arrow-audiology/quiver/pull/31')
    expect(parseClinicalMeasuresMarkGoUrl('https://linear.app/arrow/issue/QVR-69')).toBe(
      'https://linear.app/arrow/issue/QVR-69',
    )
    expect(parseClinicalMeasuresMarkGoUrl('   ')).toBeNull()
  })

  it('rejects a short SHA and a go link that is not https on the allowlist', () => {
    expect(() => parseClinicalMeasuresCommitSha('abc')).toThrow(/40 hex/)
    expect(() => parseClinicalMeasuresMarkGoUrl('https://example.test/go')).toThrow(/github.com/)
    expect(() =>
      parseClinicalMeasuresMarkGoUrl('http://github.com/arrow-audiology/quiver'),
    ).toThrow(/github.com/)
    expect(() => parseClinicalMeasuresMarkGoUrl('https://user:pass@github.com/a')).toThrow(
      /github.com/,
    )
    expect(() => parseClinicalMeasuresMarkGoUrl('https://github.com.evil/a')).toThrow(/github.com/)
    expect(() => parseClinicalMeasuresMarkGoUrl('not a url')).toThrow(/github.com/)
  })

  it('refuses a prod dry run that is missing the operator even when the SHA is present', () => {
    vi.stubEnv('QUIVER_ENV', 'prod')
    expect(() =>
      assertClinicalMeasuresBackfillStart(
        resolveClinicalMeasuresBackfillOptions({ dryRun: true, commitSha: SHA }),
      ),
    ).toThrow(/operator/)
  })

  it('refuses a prod dry run that is missing the SHA even when the operator is present', () => {
    vi.stubEnv('QUIVER_ENV', 'prod')
    expect(() =>
      assertClinicalMeasuresBackfillStart(
        resolveClinicalMeasuresBackfillOptions({ dryRun: true, operatorSlug: 'op' }),
      ),
    ).toThrow(/commit SHA/)
  })

  it('allows a prod dry run with SHA and operator and no go link', () => {
    vi.stubEnv('QUIVER_ENV', 'prod')
    expect(() =>
      assertClinicalMeasuresBackfillStart(
        resolveClinicalMeasuresBackfillOptions({
          dryRun: true,
          commitSha: SHA,
          operatorSlug: 'op',
        }),
      ),
    ).not.toThrow()
  })

  it('refuses a prod write without a go link unless the UI confirmed it', () => {
    vi.stubEnv('QUIVER_ENV', 'prod')
    expect(() =>
      assertClinicalMeasuresBackfillStart(
        resolveClinicalMeasuresBackfillOptions({
          dryRun: false,
          commitSha: SHA,
          operatorSlug: 'op',
        }),
      ),
    ).toThrow(/Mark/)
    expect(() =>
      assertClinicalMeasuresBackfillStart(
        resolveClinicalMeasuresBackfillOptions({
          dryRun: false,
          commitSha: SHA,
          operatorSlug: 'op',
          uiConfirmed: true,
        }),
      ),
    ).not.toThrow()
  })

  it('does not apply the prod gate outside prod', () => {
    expect(() =>
      assertClinicalMeasuresBackfillStart(
        resolveClinicalMeasuresBackfillOptions({ dryRun: false }),
      ),
    ).not.toThrow()
  })
})
