import { describe, expect, it } from 'vitest'
import {
  VCP_PLAN_STATUSES,
  canTransitionVcpPlanStatus,
  normalizeVcpPlanActiveScenarioId,
  vcpPlanUnitScopeKey,
} from '@quiver/types'

describe('VCP plan status transitions', () => {
  it('allows the demo shortcut draft → approved', () => {
    expect(canTransitionVcpPlanStatus('draft', 'approved')).toBe(true)
  })

  it('allows the happy path draft → in_review → approved → active → closed', () => {
    expect(canTransitionVcpPlanStatus('draft', 'in_review')).toBe(true)
    expect(canTransitionVcpPlanStatus('in_review', 'approved')).toBe(true)
    expect(canTransitionVcpPlanStatus('approved', 'active')).toBe(true)
    expect(canTransitionVcpPlanStatus('active', 'closed')).toBe(true)
  })

  it('rejects illegal jumps', () => {
    expect(canTransitionVcpPlanStatus('draft', 'active')).toBe(false)
    expect(canTransitionVcpPlanStatus('closed', 'draft')).toBe(false)
    expect(canTransitionVcpPlanStatus('active', 'approved')).toBe(false)
  })

  it('enumerates five statuses', () => {
    expect(VCP_PLAN_STATUSES).toEqual(['draft', 'in_review', 'approved', 'active', 'closed'])
  })
})

describe('vcpPlanUnitScopeKey', () => {
  it('returns null for unbound units', () => {
    expect(vcpPlanUnitScopeKey(null, null)).toBeNull()
    expect(vcpPlanUnitScopeKey(null, null, null)).toBeNull()
  })

  it('builds org, location, and operating-unit keys', () => {
    expect(vcpPlanUnitScopeKey(3, null)).toBe('org:3')
    expect(vcpPlanUnitScopeKey(3, 9)).toBe('org:3:loc:9')
    expect(vcpPlanUnitScopeKey(3, null, 7)).toBe('org:3:ou:7')
    // Location binding wins when both are set (resolveBinding validates exclusivity).
    expect(vcpPlanUnitScopeKey(3, 9, 7)).toBe('org:3:loc:9')
  })
})

describe('normalizeVcpPlanActiveScenarioId', () => {
  it('does not persist calculator system tabs', () => {
    expect(normalizeVcpPlanActiveScenarioId('max')).toBeNull()
    expect(normalizeVcpPlanActiveScenarioId('actuals')).toBeNull()
    expect(normalizeVcpPlanActiveScenarioId('base')).toBeNull()
  })
})
