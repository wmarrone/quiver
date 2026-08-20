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
})
