import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { parseClinicalMeasuresBackfillArgs, requireActiveOperator } from '../args'

const SHA = 'ab'.repeat(20)
const audPractice = ORG_TYPE_BY_KEY.get('aud_practice')!.code

describe('parseClinicalMeasuresBackfillArgs', () => {
  it('reads the org argument and the environment overrides', () => {
    const args = parseClinicalMeasuresBackfillArgs(['node', 'run.js', '--org=clinic-slug'], {
      CLINICAL_MEASURES_BACKFILL_DRY_RUN: 'false',
      CLINICAL_MEASURES_BACKFILL_OPERATOR: ' operator-slug ',
      QUIVER_COMMIT_SHA: `  ${SHA}  `,
      CLINICAL_MEASURES_BACKFILL_MARK_GO_URL: ' https://github.com/arrow-audiology/quiver/pull/31 ',
    })
    expect(args).toEqual({
      orgSlug: 'clinic-slug',
      dryRun: false,
      operatorSlug: 'operator-slug',
      commitSha: SHA,
      markGoUrl: 'https://github.com/arrow-audiology/quiver/pull/31',
    })
  })

  it('treats an unset or empty dry-run setting as a dry run', () => {
    expect(
      parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
        CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
      }).dryRun,
    ).toBe(true)
    expect(
      parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
        CLINICAL_MEASURES_BACKFILL_DRY_RUN: '',
        CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
      }).dryRun,
    ).toBe(true)
    expect(
      parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
        CLINICAL_MEASURES_BACKFILL_DRY_RUN: 'true',
        CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
      }).dryRun,
    ).toBe(true)
  })

  it('treats false and 0 as a writing run', () => {
    expect(
      parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
        CLINICAL_MEASURES_BACKFILL_DRY_RUN: 'false',
        CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
      }).dryRun,
    ).toBe(false)
    expect(
      parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
        CLINICAL_MEASURES_BACKFILL_DRY_RUN: '0',
        CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
      }).dryRun,
    ).toBe(false)
  })

  it('leaves a blank SHA and a blank go link unset', () => {
    const args = parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
      CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
      QUIVER_COMMIT_SHA: '  ',
      CLINICAL_MEASURES_BACKFILL_MARK_GO_URL: '',
    })
    expect(args.commitSha).toBeNull()
    expect(args.markGoUrl).toBeNull()
  })

  it('refuses a SHA or go link that would be stored as free text', () => {
    expect(() =>
      parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
        CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
        QUIVER_COMMIT_SHA: 'abc123',
      }),
    ).toThrow(/40 hex/)
    expect(() =>
      parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
        CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
        CLINICAL_MEASURES_BACKFILL_MARK_GO_URL: 'https://example.test/go',
      }),
    ).toThrow(/github.com/)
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
  const operator = {
    id: 4,
    slug: 'operator-slug',
    isAdmin: true,
    cognitoSub: 'cognito-sub',
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
  }

  it('returns a platform admin with a cognito subject and rejects a missing user', async () => {
    await expect(requireActiveOperator(async () => null, 'missing')).rejects.toThrow(/active user/)
    await expect(requireActiveOperator(async () => operator, 'operator-slug')).resolves.toEqual(
      operator,
    )
  })

  it('refuses a clinic admin, a non-admin platform user, and a user with no cognito subject', async () => {
    await expect(
      requireActiveOperator(
        async () => ({ ...operator, homeOrgType: audPractice }),
        'operator-slug',
      ),
    ).rejects.toThrow(/platform org admin/)
    await expect(
      requireActiveOperator(async () => ({ ...operator, isAdmin: false }), 'operator-slug'),
    ).rejects.toThrow(/platform org admin/)
    await expect(
      requireActiveOperator(async () => ({ ...operator, cognitoSub: null }), 'operator-slug'),
    ).rejects.toThrow(/platform org admin/)
    await expect(
      requireActiveOperator(async () => ({ ...operator, cognitoSub: '   ' }), 'operator-slug'),
    ).rejects.toThrow(/platform org admin/)
  })

  it('runs the operator check before the backfill call and waits for completion', () => {
    const source = readFileSync(join(__dirname, '../run.ts'), 'utf8')
    const operatorAt = source.indexOf('requireActiveOperator')
    const backfillAt = source.indexOf('runClinicalMeasuresBackfill')
    expect(operatorAt).toBeGreaterThan(0)
    expect(backfillAt).toBeGreaterThan(operatorAt)
    expect(source).toContain('awaitCompletion: true')
  })
})
