import { describe, expect, it } from 'vitest'
import { canCreateVcpPlanFromActuals, canPersistVcpPlans } from './vcpPlanAccess'

const both = { features: ['vcp.calculator', 'vcp.planner'] }
const calcOnly = { features: ['vcp.calculator'] }

describe('canPersistVcpPlans', () => {
  it('is true when a VCP key is granted and scope is unrestricted or omitted', () => {
    expect(canPersistVcpPlans(calcOnly, undefined)).toBe(true)
    expect(canPersistVcpPlans(both, 'unrestricted')).toBe(true)
  })

  it('is false without a VCP grant or when scope is units or none', () => {
    expect(canPersistVcpPlans({ features: [] }, 'unrestricted')).toBe(false)
    expect(canPersistVcpPlans(both, 'units')).toBe(false)
    expect(canPersistVcpPlans(both, 'none')).toBe(false)
  })
})

describe('canCreateVcpPlanFromActuals', () => {
  it('requires planner, nonempty ops scope, unrestricted persist, and a settled query', () => {
    expect(
      canCreateVcpPlanFromActuals({
        features: both,
        nonclinicalScopeKind: 'unrestricted',
        operationalScopeOrgCount: 2,
        opsScopeReady: true,
      }),
    ).toBe(true)
    expect(
      canCreateVcpPlanFromActuals({
        features: both,
        nonclinicalScopeKind: 'unrestricted',
        operationalScopeOrgCount: 0,
        opsScopeReady: true,
      }),
    ).toBe(false)
    expect(
      canCreateVcpPlanFromActuals({
        features: both,
        nonclinicalScopeKind: 'unrestricted',
        operationalScopeOrgCount: 2,
        opsScopeReady: false,
      }),
    ).toBe(false)
    expect(
      canCreateVcpPlanFromActuals({
        features: calcOnly,
        nonclinicalScopeKind: 'unrestricted',
        operationalScopeOrgCount: 2,
        opsScopeReady: true,
      }),
    ).toBe(false)
    expect(
      canCreateVcpPlanFromActuals({
        features: both,
        nonclinicalScopeKind: 'units',
        operationalScopeOrgCount: 2,
        opsScopeReady: true,
      }),
    ).toBe(false)
  })
})
