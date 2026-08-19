import { describe, expect, it } from 'vitest'
import {
  mergeOverride,
  resolveFrozenEnabled,
} from '../../../migrations/1745645100070-OrgFeatureGrantFreeze'

describe('freeze backfill resolve', () => {
  it('expands * per role and prefers role-specific enabled', () => {
    expect(mergeOverride('org_admin', [{ role_key: '*', enabled: 0 }])).toBe(false)
    expect(
      mergeOverride('org_admin', [
        { role_key: '*', enabled: 0 },
        { role_key: 'org_admin', enabled: 1 },
      ]),
    ).toBe(true)
    expect(
      mergeOverride('org_user', [
        { role_key: '*', enabled: 1 },
        { role_key: 'org_admin', enabled: 0 },
      ]),
    ).toBe(true)
  })

  it('before/after resolved access is identical except platform_admin all-on', () => {
    const defaultOn = new Set(['1\0org_admin\0vcp.calculator'])
    const fixtures: Array<{
      orgType: number
      role: string
      feature: string
      overrides: { role_key: string; enabled: number }[]
      expected: boolean
    }> = [
      {
        orgType: 1,
        role: 'org_admin',
        feature: 'cdr.clinical-review.read',
        overrides: [{ role_key: '*', enabled: 0 }],
        expected: false,
      },
      {
        orgType: 1,
        role: 'org_user',
        feature: 'cdr.clinical-review.read',
        overrides: [{ role_key: '*', enabled: 0 }],
        expected: false,
      },
      {
        orgType: 1,
        role: 'org_admin',
        feature: 'vcp.calculator',
        overrides: [],
        expected: true,
      },
      {
        orgType: 2,
        role: 'practice_manager',
        feature: 'bullseye.viewer',
        overrides: [{ role_key: 'practice_manager', enabled: 1 }],
        expected: true,
      },
    ]
    const diffs = fixtures.filter(
      (f) =>
        resolveFrozenEnabled(f.role, f.overrides, defaultOn, f.orgType, f.feature) !== f.expected,
    )
    expect(diffs).toEqual([])
  })
})
