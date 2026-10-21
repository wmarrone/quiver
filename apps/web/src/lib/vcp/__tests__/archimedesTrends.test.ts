import { ARCHIMEDES_TREND_DEFINITIONS } from '@/lib/vcp/archimedesTrends'
import type { VcpPlannerActualsResponse } from '@quiver/types'
import { describe, expect, it } from 'vitest'

function actuals(scope?: VcpPlannerActualsResponse['scope']): VcpPlannerActualsResponse {
  return {
    horizon: 'T12',
    computedAt: '2026-07-01T00:00:00.000Z',
    periodStart: '2025-07-01',
    periodEnd: '2026-06-30',
    practiceOrgCount: 2,
    practiceOrgSlugs: ['a', 'b'],
    revenueMonthlySeries: [
      { periodStart: '2025-07-01', periodEnd: '2025-07-31', revenueCents: 100, revenue: 1 },
    ],
    newPatientChannelMonthlySeries: [
      { periodStart: '2025-07-01', periodEnd: '2025-07-31', privateCount: 1, tpaCount: 0 },
    ],
    scope,
  } as unknown as VcpPlannerActualsResponse
}

describe('archimedes trend copy', () => {
  it('names a clinic instead of the practice rollup', () => {
    const text = ARCHIMEDES_TREND_DEFINITIONS.revenue.description(
      actuals({ kind: 'location', locationId: 42, locationCount: 1, excludesUnattributed: true }),
      { surface: 'calculator', scopeLabel: 'Main Clinic' },
    )
    expect(text).toContain('scoped to Main Clinic')
    expect(text).not.toContain('rolled up across')
    expect(text).toContain('sum of active line amounts')
  })

  it('names the Unattributed bucket when location id is 0', () => {
    const text = ARCHIMEDES_TREND_DEFINITIONS.revenue.description(
      actuals({ kind: 'location', locationId: 0, locationCount: 1, excludesUnattributed: false }),
    )
    expect(text).toContain('scoped to the Unattributed bucket')
  })

  it('keeps the practice rollup and the lever sentence in the calculator', () => {
    const text = ARCHIMEDES_TREND_DEFINITIONS.availNew.description(actuals(), {
      surface: 'calculator',
    })
    expect(text).toContain('rolled up across 2 practice orgs')
    expect(text).toContain('first-ever hearing test at the practice')
    expect(text).toContain('Lever value is the window total converted to a monthly rate.')
    expect(text).not.toContain("not this plan's sites")
  })

  it('drops the lever sentence on Plan Details and says the chart is live practice actuals', () => {
    const text = ARCHIMEDES_TREND_DEFINITIONS.availNew.description(
      actuals({ kind: 'practice', locationCount: 2, excludesUnattributed: false }),
      { surface: 'planDetails' },
    )
    expect(text).toContain('rolled up across 2 practice orgs')
    expect(text).toContain('first-ever hearing test at the practice')
    expect(text).not.toContain('Lever value')
    expect(text).toContain(
      "This is the practice trailing 12 from live actuals, not this plan's sites and not the projection.",
    )
  })
})
