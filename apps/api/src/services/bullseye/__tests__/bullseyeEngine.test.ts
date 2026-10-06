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
    expect(result.highlight.totalError).toBeCloseTo(20.26881, 5)
    expect(result.highlight.bandId).toBe('high')
    expect(result.highlight.sign).toBe('under')
    expect(result.highlight.ring).toBe(3)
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
    expect(result.highlight.ring).toBe(2)
  })

  it('keeps the same ring index for the same breakpoints as the 09239db1 engine', () => {
    const base = computeBullseye({ measurements: prototypeBullseyeMeasurements() })
    const interior = computeBullseye({
      measurements: prototypeBullseyeMeasurements(),
      configOverrides: { rings: 3, breakpoints: [10, 25, 40] },
    })
    const wider = computeBullseye({
      measurements: prototypeBullseyeMeasurements(),
      configOverrides: { rings: 4, breakpoints: [1, 2, 30, 50] },
    })
    expect(interior.highlight.ring).toBe(1)
    expect(wider.highlight.ring).toBe(2)
    expect(interior.chart.breakpoints).toHaveLength(interior.chart.rings)
    expect(wider.chart.breakpoints).toHaveLength(wider.chart.rings)

    const T = base.highlight.totalError
    const onBreakpoint = computeBullseye({
      measurements: prototypeBullseyeMeasurements(),
      configOverrides: { rings: 3, breakpoints: [5, T, 40] },
    })
    const justUnder = computeBullseye({
      measurements: prototypeBullseyeMeasurements(),
      configOverrides: { rings: 3, breakpoints: [5, T - 1e-6, 40] },
    })
    expect(onBreakpoint.highlight.ring).toBe(1)
    expect(justUnder.highlight.ring).toBe(2)
  })
})
