import { describe, expect, it } from 'vitest'
import { vcpPlansPaths } from './vcpPlansPaths'

describe('vcpPlansPaths', () => {
  it('uses the global plans list outside org context', () => {
    const p = vcpPlansPaths('/vcp/plans')
    expect(p.listPath).toBe('/vcp/plans')
    expect(p.detailPath('plan-1')).toBe('/vcp/plans/plan-1')
    expect(p.unitPath('plan-1', 'site 1')).toBe('/vcp/plans/plan-1/units/site%201')
  })

  it('scopes list and detail to the loaded org for operators', () => {
    const p = vcpPlansPaths('/admin/orgs/acme/vcp/planner')
    expect(p.listPath).toBe('/admin/orgs/acme/vcp/plans')
    expect(p.detailPath('plan-1')).toBe('/admin/orgs/acme/vcp/plans/plan-1')
    expect(p.unitPath('plan-1', 'clinic')).toBe('/admin/orgs/acme/vcp/plans/plan-1/units/clinic')
  })
})
