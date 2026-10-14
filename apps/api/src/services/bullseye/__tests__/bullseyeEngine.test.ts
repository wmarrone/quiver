import { describe, expect, it } from 'vitest'

import { BULLSEYE_FREQUENCIES } from '../bullseyeConfig'
import { computeBullseye, prototypeBullseyeMeasurements } from '../bullseyeEngine'

const MID_ONLY_WEIGHTS: Record<string, number> = Object.fromEntries(
  BULLSEYE_FREQUENCIES.map((freq) => [String(freq), freq === 1000 ? 1 : 0]),
)

/** Zero every actual to its target, then shift 1000 Hz (mid). Weight sits entirely on that bin. */
function scoreMidBand(leftDelta: number, rightDelta = 0) {
  const measurements = prototypeBullseyeMeasurements()
  for (const freq of BULLSEYE_FREQUENCIES) {
    measurements.actualRem.left[freq] = measurements.targetRem.left[freq]
    measurements.actualRem.right[freq] = measurements.targetRem.right[freq]
  }
  // Integer targets keep the weighted total equal to the absolute delta.
  measurements.targetRem.left[1000] = 20
  measurements.targetRem.right[1000] = 20
  measurements.actualRem.left[1000] = 20 + leftDelta
  measurements.actualRem.right[1000] = 20 + rightDelta
  return computeBullseye({
    measurements,
    configOverrides: { weights: MID_ONLY_WEIGHTS },
  })
}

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

  it('keeps the low over wedge when every error is zero', () => {
    const measurements = prototypeBullseyeMeasurements()
    for (const freq of BULLSEYE_FREQUENCIES) {
      measurements.actualRem.left[freq] = measurements.targetRem.left[freq]
      measurements.actualRem.right[freq] = measurements.targetRem.right[freq]
    }
    const result = computeBullseye({ measurements })
    expect(result.highlight.bandId).toBe('low')
    expect(result.highlight.sign).toBe('over')
    expect(result.highlight.ring).toBe(0)
    expect(result.highlight.totalError).toBe(0)
    expect(result.bands.low.selectedError).toBe('over')
  })

  it('keeps the mid over wedge for a total of 4 dB inside the first bucket', () => {
    const result = scoreMidBand(4)
    expect(result.highlight.bandId).toBe('mid')
    expect(result.highlight.sign).toBe('over')
    expect(result.highlight.ring).toBe(0)
    expect(result.highlight.totalError).toBe(4)
    expect(result.bands.mid.selectedError).toBe('over')
  })

  it('keeps the mid under wedge for a total of 4 dB under target', () => {
    const result = scoreMidBand(-4)
    expect(result.highlight.bandId).toBe('mid')
    expect(result.highlight.sign).toBe('under')
    expect(result.highlight.ring).toBe(0)
    expect(result.highlight.totalError).toBe(4)
    expect(result.bands.mid.selectedError).toBe('under')
  })

  it('picks over when the two sides are equal and positive', () => {
    const result = scoreMidBand(2, -2)
    expect(result.bands.mid.over).toBe(2)
    expect(result.bands.mid.under).toBe(2)
    expect(result.bands.mid.selectedError).toBe('over')
    expect(result.highlight.bandId).toBe('mid')
    expect(result.highlight.sign).toBe('over')
    expect(result.highlight.totalError).toBe(4)
    expect(result.highlight.ring).toBe(0)
  })

  it('keeps ring 0 on each catalog breakpoint and steps up just above it', () => {
    const edges = [
      { total: 5, ring: 0 },
      { total: 5 + 1e-6, ring: 1 },
      { total: 10, ring: 1 },
      { total: 10 + 1e-6, ring: 2 },
      { total: 15, ring: 2 },
      { total: 15 + 1e-6, ring: 3 },
    ]
    for (const edge of edges) {
      const result = scoreMidBand(edge.total)
      expect(result.highlight.bandId).toBe('mid')
      expect(result.highlight.sign).toBe('over')
      expect(result.highlight.ring).toBe(edge.ring)
      expect(result.highlight.totalError).toBeCloseTo(edge.total, 5)
    }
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
