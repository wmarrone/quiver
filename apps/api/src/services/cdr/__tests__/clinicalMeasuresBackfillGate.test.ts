import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyAudgBackfillCounts } from '../audgBackfillAccounting'
import {
  assertClinicalMeasuresBackfillStart,
  clinicalMeasuresAudgSummaryCounts,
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

  it('puts audg_tone_status_unrecognized on the dry run and the write', () => {
    const audg = emptyAudgBackfillCounts()
    audg.audg_tone_status_unrecognized = 4
    audg.audg_stimulus_undetermined = 1
    audg.projectionCount = 2
    const dry = clinicalMeasuresAudgSummaryCounts(true, audg)
    const write = clinicalMeasuresAudgSummaryCounts(false, audg)
    expect(dry.audg_tone_status_unrecognized).toBe(4)
    expect(write.audg_tone_status_unrecognized).toBe(4)
    expect(dry.audg_stimulus_undetermined).toBe(1)
    expect(dry.audg_projection_would_change).toBe(2)
    expect(write.audg_projection_changed).toBe(2)
    expect(dry.audg_weber_only_created).toBe(0)
    expect(dry.audg_masking_only_created).toBe(0)
    expect(write.audg_weber_and_masking_only_created).toBe(0)
    expect(dry).not.toHaveProperty('audg_projection_changed')
    expect(write).not.toHaveProperty('audg_projection_would_change')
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
