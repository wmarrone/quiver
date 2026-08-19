import { describe, expect, it } from 'vitest'
import {
  matrixToOverridesPayload,
  overridesMatricesEqual,
  overridesPayloadToMatrix,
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
