import { describe, expect, it } from 'vitest'
import { TPA_FEE_ROLES, isTpaFeeRoleKey } from '../tpaFeeRoles.js'
import { putCdrFeeMappingRequestSchema } from '../schemas/cdrFeeMappings.js'

describe('TPA_FEE_ROLES', () => {
  it('defines the four TPA fee roles', () => {
    expect(TPA_FEE_ROLES).toHaveLength(4)
    expect(TPA_FEE_ROLES.map((r) => r.key)).toEqual([
      'tpa_fitting_fee',
      'tpa_testing_fee',
      'tpa_addl',
      'ignore',
    ])
  })

  it('identifies valid TPA fee role keys', () => {
    expect(isTpaFeeRoleKey('tpa_fitting_fee')).toBe(true)
    expect(isTpaFeeRoleKey('tpa_testing_fee')).toBe(true)
    expect(isTpaFeeRoleKey('tpa_addl')).toBe(true)
    expect(isTpaFeeRoleKey('ignore')).toBe(true)
    expect(isTpaFeeRoleKey('fitting')).toBe(false)
    expect(isTpaFeeRoleKey('invalid')).toBe(false)
  })
})

describe('putCdrFeeMappingRequestSchema', () => {
  it('accepts a mapped role and null (clear)', () => {
    expect(
      putCdrFeeMappingRequestSchema.parse({
        description: 'TH Premium Select Fitting Fee',
        feeRole: 'tpa_fitting_fee',
      }),
    ).toEqual({
      description: 'TH Premium Select Fitting Fee',
      feeRole: 'tpa_fitting_fee',
    })
    expect(
      putCdrFeeMappingRequestSchema.parse({
        description: 'Hear.com Diagnostic Audiogram',
        feeRole: null,
      }),
    ).toEqual({
      description: 'Hear.com Diagnostic Audiogram',
      feeRole: null,
    })
  })

  it('rejects empty description and unknown roles', () => {
    expect(() =>
      putCdrFeeMappingRequestSchema.parse({ description: '', feeRole: 'tpa_fitting_fee' }),
    ).toThrow()
    expect(() =>
      putCdrFeeMappingRequestSchema.parse({
        description: 'TH Premium Select Fitting Fee',
        feeRole: 'fitting',
      }),
    ).toThrow()
  })
})
