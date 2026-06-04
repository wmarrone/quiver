import { describe, expect, it } from 'vitest'

import { computeBullseye, prototypeBullseyeMeasurements } from '../bullseyeEngine'

describe('computeBullseye', () => {
  it('matches prototype band highlight for demo fixture', () => {
    const result = computeBullseye({ measurements: prototypeBullseyeMeasurements() })

    expect(result.frequencies).toHaveLength(9)
    expect(result.highlight.bandId).toBe('high')
    expect(result.highlight.sign).toBe('under')
    expect(result.highlight.totalError).toBeGreaterThan(0)
    expect(result.bands.high.total).toBeGreaterThan(result.bands.low.total)
    expect(result.bands.high.total).toBeGreaterThan(result.bands.mid.total)
  })

  it('computes per-frequency weighted errors', () => {
    const result = computeBullseye({ measurements: prototypeBullseyeMeasurements() })
    const f4000 = result.perFrequency['4000']
    expect(f4000).toBeDefined()
    expect(f4000!.right.absError).toBeCloseTo(39.6, 1)
    expect(f4000!.right.sign).toBe('under')
    expect(f4000!.left.sign).toBe('under')
  })

  it('maps total error to ring via breakpoints', () => {
    const result = computeBullseye({ measurements: prototypeBullseyeMeasurements() })
    expect(result.chart.breakpoints).toEqual([5, 10, 15])
    expect(result.highlight.ring).toBeGreaterThan(0)
  })

  it('returns center ring when all errors are zero', () => {
    const measurements = prototypeBullseyeMeasurements()
    for (const freq of [250, 500, 1000, 1500, 2000, 3000, 4000, 6000, 8000] as const) {
      measurements.actualRem.left[freq] = measurements.targetRem.left[freq]
      measurements.actualRem.right[freq] = measurements.targetRem.right[freq]
    }
    const result = computeBullseye({ measurements })
    expect(result.highlight.bandId).toBeNull()
    expect(result.highlight.ring).toBe(0)
    expect(result.highlight.totalError).toBe(0)
  })

  it('exposes targetRemUnit and inputLevelDbSpl on the response', () => {
    const result = computeBullseye({ measurements: prototypeBullseyeMeasurements() })
    expect(result.targetRemUnit).toBe('gain')
    expect(result.inputLevelDbSpl).toBe(65)
    expect(result.measurements.reugGain).toBeDefined()
    expect(result.measurements.reagGain).toBeDefined()
  })

  it('applies operator config overrides for rings and breakpoints', () => {
    const result = computeBullseye({
      measurements: prototypeBullseyeMeasurements(),
      configOverrides: { rings: 2, breakpoints: [3, 8] },
    })
    expect(result.chart.rings).toBe(2)
    expect(result.chart.breakpoints).toEqual([3, 8])
  })
})
