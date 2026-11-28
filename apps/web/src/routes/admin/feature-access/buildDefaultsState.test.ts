import { describe, expect, it } from 'vitest'
import {
  defaultsMatricesEqual,
  defaultsPayloadToMatrix,
  matrixToDefaultsPayload,
} from './buildDefaultsState'

describe('defaults matrix round-trip', () => {
  it('emits enabled false for every missing cell', () => {
    const matrix = defaultsPayloadToMatrix({
      featureDefaults: [
        {
          orgType: 1,
          roleKey: 'org_admin',
          featureKey: 'bullseye.viewer',
          enabled: false,
        },
        {
          orgType: 1,
          roleKey: 'org_user',
          featureKey: 'bullseye.viewer',
          enabled: true,
        },
      ],
    })
    const payload = matrixToDefaultsPayload(matrix)
    const viewer = payload.featureDefaults.filter((r) => r.featureKey === 'bullseye.viewer')
    expect(viewer).toEqual(
      expect.arrayContaining([
        { orgType: 1, roleKey: 'org_admin', featureKey: 'bullseye.viewer', enabled: false },
        { orgType: 1, roleKey: 'org_user', featureKey: 'bullseye.viewer', enabled: true },
      ]),
    )
    expect(defaultsMatricesEqual(matrix, defaultsPayloadToMatrix(payload))).toBe(true)
  })

  it('QVR-261-AC7: preserves both regular Network (org_*) and Practice group (practice_*) rows on full-replace save', () => {
    const matrix = defaultsPayloadToMatrix({
      featureDefaults: [
        { orgType: 1, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
        {
          orgType: 1,
          roleKey: 'org_user',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        },
        {
          orgType: 1,
          roleKey: 'practice_manager',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        },
        { orgType: 1, roleKey: 'practice_provider', featureKey: 'vcp.calculator', enabled: true },
        { orgType: 1, roleKey: 'practice_pcc', featureKey: 'vcp.calculator', enabled: true },
      ],
    })
    // Edit only a practice-group cell
    matrix.features[1]!['operational.facilities.manage'] = {
      ...(matrix.features[1]!['operational.facilities.manage'] ?? {}),
      practice_provider: 'enabled',
    }
    const payload = matrixToDefaultsPayload(matrix)
    const net = payload.featureDefaults.filter((r) => r.orgType === 1)
    expect(net).toEqual(
      expect.arrayContaining([
        { orgType: 1, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
        {
          orgType: 1,
          roleKey: 'org_user',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        },
        {
          orgType: 1,
          roleKey: 'practice_manager',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        },
        {
          orgType: 1,
          roleKey: 'practice_provider',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        },
        {
          orgType: 1,
          roleKey: 'practice_pcc',
          featureKey: 'operational.facilities.manage',
          enabled: false,
        },
        { orgType: 1, roleKey: 'practice_pcc', featureKey: 'vcp.calculator', enabled: true },
      ]),
    )
    expect(defaultsMatricesEqual(matrix, defaultsPayloadToMatrix(payload))).toBe(true)
  })
})
