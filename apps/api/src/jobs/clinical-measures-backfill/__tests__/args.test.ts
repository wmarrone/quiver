import { describe, expect, it } from 'vitest'
import { parseClinicalMeasuresBackfillArgs, requireActiveOperator } from '../args'

describe('parseClinicalMeasuresBackfillArgs', () => {
  it('reads the org argument and the environment overrides', () => {
    const args = parseClinicalMeasuresBackfillArgs(['node', 'run.js', '--org=clinic-slug'], {
      CLINICAL_MEASURES_BACKFILL_DRY_RUN: 'false',
      CLINICAL_MEASURES_BACKFILL_OPERATOR: ' operator-slug ',
      QUIVER_COMMIT_SHA: '  ',
      CLINICAL_MEASURES_BACKFILL_MARK_GO_URL: ' https://example.test/go ',
    })
    expect(args).toEqual({
      orgSlug: 'clinic-slug',
      dryRun: false,
      operatorSlug: 'operator-slug',
      commitSha: null,
      markGoUrl: 'https://example.test/go',
    })
  })

  it('treats 0 and an empty dry-run flag as not a dry run', () => {
    expect(
      parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
        CLINICAL_MEASURES_BACKFILL_DRY_RUN: '0',
        CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
      }).dryRun,
    ).toBe(false)
    expect(
      parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
        CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
      }).dryRun,
    ).toBe(false)
  })

  it('refuses to start without an org or an operator', () => {
    expect(() => parseClinicalMeasuresBackfillArgs([], {})).toThrow(/--org/)
    expect(() =>
      parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
        CLINICAL_MEASURES_BACKFILL_OPERATOR: '   ',
      }),
    ).toThrow(/OPERATOR/)
  })
})

describe('requireActiveOperator', () => {
  it('returns the active user and rejects a missing one', async () => {
    await expect(requireActiveOperator(async () => null, 'missing')).rejects.toThrow(/active user/)
    await expect(
      requireActiveOperator(async () => ({ id: 4, slug: 'operator-slug' }), 'operator-slug'),
    ).resolves.toEqual({ id: 4, slug: 'operator-slug' })
  })
})
