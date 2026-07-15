import type { BullseyeEarFreqMap, BullseyeMeasurementMaps } from '@quiver/types'
import { describe, expect, it } from 'vitest'

import { asiMeasurementsFromEarFreqMaps, hasAnyTargetRem } from '../asiSimulator'

function bothEars(values: Record<string, number | null>): BullseyeEarFreqMap {
  return { left: values, right: values }
}

describe('asiMeasurementsFromEarFreqMaps', () => {
  it('preserves exact values and interpolates manual maps onto ASI bands', () => {
    const maps: BullseyeMeasurementMaps = {
      audiogram: bothEars({ '500': 30, '1000': 40, '2000': 50, '4000': 60 }),
      targetRem: bothEars({ '500': 10, '1000': 15, '2000': 25, '4000': 30 }),
      actualRem: bothEars({ '500': 8, '1000': 13, '2000': 20, '4000': 24 }),
    }

    const measurements = asiMeasurementsFromEarFreqMaps(maps)

    expect(measurements.audiogramPrimary.left[1000]).toEqual({
      valueDb: 40,
      source: 'measured',
    })
    expect(measurements.audiogramPrimary.left[1250]?.source).toBe('interpolated')
    expect(measurements.targetRemStrict.right[2000]).toEqual({
      valueDb: 25,
      source: 'measured',
    })
    expect(measurements.signalLevelDbSpl).toBe(65)
    expect(hasAnyTargetRem(maps)).toBe(true)
  })
})
