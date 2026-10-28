import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  computeCompletedRatePercent,
  queryVcpPlannerPatientOpportunityActuals,
} from '../vcpPlannerPatientOpportunityActuals.js'
import type * as vcpPatientOpportunityQueries from '../vcpPatientOpportunityQueries.js'
import {
  queryOpportunityCountsFromMembership,
  queryScheduledOpportunityCountsForWindow,
} from '../vcpPatientOpportunityQueries.js'
import { trailingMonthWindow } from '../vcpTrailingWindow.js'

vi.mock('../vcpPlannerPatientCohortFacts.js', () => ({
  checkOrgCohortWatermarks: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../vcpPatientOpportunityQueries.js', async (importOriginal) => {
  const actual = await importOriginal<typeof vcpPatientOpportunityQueries>()
  return {
    ...actual,
    queryScheduledOpportunityCountsForWindow: vi.fn(),
    queryOpportunityCountsFromMembership: vi.fn(),
  }
})

describe('computeCompletedRatePercent', () => {
  it('returns null when scheduled count is zero', () => {
    expect(computeCompletedRatePercent(5, 0)).toBeNull()
  })

  it('computes percentage with two decimal places', () => {
    expect(computeCompletedRatePercent(50, 55)).toBe(90.91)
  })

  it('does not exceed 100 when all scheduled patients completed', () => {
    expect(computeCompletedRatePercent(10, 10)).toBe(100)
  })
})

describe('queryVcpPlannerPatientOpportunityActuals show-rate stability', () => {
  const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

  beforeEach(() => {
    vi.mocked(queryScheduledOpportunityCountsForWindow).mockResolvedValue({
      patientOppScheduledCount: 10,
      patientOppScheduledCompletedCount: 7,
      patientOppScheduledMonthlySeries: [],
      patientOppScheduledCompletedMonthlySeries: [],
    })
    vi.mocked(queryOpportunityCountsFromMembership).mockResolvedValue({
      patientOpportunityCount: 12,
      patientOpportunityMonthlySeries: [],
    })
  })

  it('exposes scheduled completed count without changing the completed rate', async () => {
    const result = await queryVcpPlannerPatientOpportunityActuals({} as never, {
      orgIds: [10],
      window,
    })

    expect(result.patientOppScheduledCompletedCountActual).toBe(7)
    expect(result.patientOppCompletedRateActual).toBe(70)
    expect(result.patientOppCompletedRateActual).toBe(
      computeCompletedRatePercent(
        result.patientOppScheduledCompletedCountActual ?? 0,
        result.patientOppScheduledCountActual ?? 0,
      ),
    )
  })
})
