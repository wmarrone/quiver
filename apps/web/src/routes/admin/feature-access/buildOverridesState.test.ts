import { describe, expect, it } from 'vitest'
import {
  matrixToOverridesPayload,
  overrideRoleColumnsForOrg,
  overridesMatricesEqual,
  overridesPayloadToMatrix,
  partitionTemplateDiff,
  type OverridesMatrix,
} from './buildOverridesState'

const columns = ['org_admin', 'org_user'] as const

describe('overrides matrix round-trip', () => {
  it('emits enabled false for deny cells', () => {
    const matrix: OverridesMatrix = {
      features: {
        'bullseye.viewer': { org_admin: 'disabled', org_user: 'enabled' },
      },
    }
    const payload = matrixToOverridesPayload(matrix, columns)
    const viewer = payload.featureOverrides.filter((r) => r.featureKey === 'bullseye.viewer')
    expect(viewer).toEqual(
      expect.arrayContaining([
        { roleKey: 'org_admin', featureKey: 'bullseye.viewer', enabled: false },
        { roleKey: 'org_user', featureKey: 'bullseye.viewer', enabled: true },
      ]),
    )
  })

  it('dirty check sees a deny as different from an allow', () => {
    const withDeny = overridesPayloadToMatrix({
      featureOverrides: [{ roleKey: 'org_admin', featureKey: 'bullseye.viewer', enabled: false }],
    })
    const withAllow = overridesPayloadToMatrix({
      featureOverrides: [{ roleKey: 'org_admin', featureKey: 'bullseye.viewer', enabled: true }],
    })
    expect(overridesMatricesEqual(withDeny, withAllow, columns)).toBe(false)
  })

  it('treats a missing cell as disabled', () => {
    const withDeny = overridesPayloadToMatrix({
      featureOverrides: [{ roleKey: 'org_admin', featureKey: 'bullseye.viewer', enabled: false }],
    })
    const empty: OverridesMatrix = { features: {} }
    expect(overridesMatricesEqual(withDeny, empty, columns)).toBe(true)
  })
})

describe('partitionTemplateDiff', () => {
  it('splits turn-ons and turn-offs and ignores unchanged cells', () => {
    const { turnOns, turnOffs } = partitionTemplateDiff([
      { roleKey: 'org_admin', featureKey: 'vcp.calculator', current: false, next: true },
      { roleKey: 'org_admin', featureKey: 'bullseye.viewer', current: true, next: false },
      { roleKey: 'org_user', featureKey: 'vcp.planner', current: true, next: true },
    ])
    expect(turnOns).toEqual([
      { roleKey: 'org_admin', featureKey: 'vcp.calculator', current: false, next: true },
    ])
    expect(turnOffs).toEqual([
      { roleKey: 'org_admin', featureKey: 'bullseye.viewer', current: true, next: false },
    ])
  })

  it('returns empty groups for an empty changes list', () => {
    expect(partitionTemplateDiff([])).toEqual({ turnOns: [], turnOffs: [] })
  })
})

describe('overrideRoleColumnsForOrg (QVR-261)', () => {
  it('returns practice columns for practice groups and org columns for regular Networks', () => {
    expect(overrideRoleColumnsForOrg(1, true)).toEqual([
      'practice_manager',
      'practice_provider',
      'practice_pcc',
    ])
    expect(overrideRoleColumnsForOrg(1, false)).toEqual(['org_admin', 'org_user'])
    expect(overrideRoleColumnsForOrg(2, false)).toEqual([
      'practice_manager',
      'practice_provider',
      'practice_pcc',
    ])
    expect(overrideRoleColumnsForOrg(0, true)).toEqual(['platform_admin', 'platform_user'])
  })
})
