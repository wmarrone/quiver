import { describe, expect, it } from 'vitest'
import { emptyVcpCalculatorMetrics } from '../helpers.js'
import { computeActiveDatabaseTrend, computeVcpTrajectoryProjection } from '../projections.js'
import { VCP_EQUILIBRIUM_SAMPLE_ACTUALS } from '../sampleData.js'
import type { VcpCalculatorMetrics } from '../metrics.js'

function sampleMetrics(): VcpCalculatorMetrics {
  const metrics = emptyVcpCalculatorMetrics()
  for (const [field, value] of Object.entries(VCP_EQUILIBRIUM_SAMPLE_ACTUALS)) {
    metrics[field as keyof typeof VCP_EQUILIBRIUM_SAMPLE_ACTUALS] = {
      ...metrics[field as keyof typeof VCP_EQUILIBRIUM_SAMPLE_ACTUALS],
      actual: value,
    }
  }
  return metrics
}

describe('computeActiveDatabaseTrend', () => {
  it('classifies growing, shrinking, and stable paths', () => {
    expect(computeActiveDatabaseTrend(100, 150)).toEqual({ trend: 'growing', change: 50 })
    expect(computeActiveDatabaseTrend(200, 150)).toEqual({ trend: 'shrinking', change: -50 })
    expect(computeActiveDatabaseTrend(100, 100.5)).toEqual({ trend: 'stable', change: 0.5 })
  })
})

describe('computeVcpTrajectoryProjection', () => {
  it('returns 12-month trajectory with seed from active database count', () => {
    const metrics = sampleMetrics()
    metrics.activeDatabaseCount.actual = 250

    const projection = computeVcpTrajectoryProjection(metrics)

    expect(projection).not.toBeNull()
    expect(projection!.points).toHaveLength(12)
    expect(projection!.startExistingCount).toBe(250)
    expect(projection!.points[0]!.existingCount).toBe(250)
    expect(projection!.equilibriumExistingCount).toBeGreaterThan(0)
    expect(projection!.terminal.monthlyRevenue).toBeGreaterThan(0)
    expect(projection!.terminal.annualizedRevenue).toBe(projection!.terminal.monthlyRevenue * 12)
    expect(projection!.activeDatabaseChange).toBe(
      projection!.terminal.existingCount - projection!.startExistingCount,
    )
    expect(['growing', 'shrinking', 'stable']).toContain(projection!.activeDatabaseTrend)
  })

  it('defaults seed to 0 when active database is blank and reports growth', () => {
    const metrics = sampleMetrics()
    metrics.activeDatabaseCount.actual = null

    const projection = computeVcpTrajectoryProjection(metrics)

    expect(projection).not.toBeNull()
    expect(projection!.startExistingCount).toBe(0)
    expect(projection!.points[0]!.existingCount).toBe(0)
    expect(projection!.activeDatabaseTrend).toBe('growing')
    expect(projection!.activeDatabaseChange).toBeGreaterThan(0)
  })

  it('returns null for incomplete equilibrium inputs', () => {
    expect(computeVcpTrajectoryProjection(emptyVcpCalculatorMetrics())).toBeNull()
  })
})
