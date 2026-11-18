import { BULLSEYE_FALLBACK_CHART } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { SII_THIRD_OCTAVE_BAND_TABLE } from '../../arrowSpeechIndex/asiThirdOctaveConfig'
import {
  BULLSEYE_DEFAULT_BREAKPOINTS,
  BULLSEYE_DEFAULT_RINGS,
  BULLSEYE_DEFAULT_WEIGHTS,
  BULLSEYE_FREQUENCIES,
  resolveBullseyeConfig,
} from '../bullseyeConfig'

/** Third-octave bands (Hz) summed into each Bullseye frequency; 630 Hz is shared 500/1000. */
const BULLSEYE_GROUPING: Record<number, ReadonlyArray<readonly [bandHz: number, share: number]>> = {
  250: [
    [160, 1],
    [200, 1],
    [250, 1],
  ],
  500: [
    [315, 1],
    [400, 1],
    [500, 1],
    [630, 0.5],
  ],
  1000: [
    [630, 0.5],
    [800, 1],
    [1000, 1],
  ],
  1500: [
    [1250, 1],
    [1600, 1],
  ],
  2000: [[2000, 1]],
  3000: [
    [2500, 1],
    [3150, 1],
  ],
  4000: [[4000, 1]],
  6000: [
    [5000, 1],
    [6300, 1],
  ],
  8000: [[8000, 1]],
}

describe('BULLSEYE_DEFAULT_WEIGHTS provenance', () => {
  it('equals ANSI S3.5-1997 (R2007) Table 3 band importance regrouped onto the Bullseye frequencies', () => {
    const importanceByBand = new Map(
      SII_THIRD_OCTAVE_BAND_TABLE.frequenciesHz.map((hz, i) => [
        hz,
        SII_THIRD_OCTAVE_BAND_TABLE.importance[i] as number,
      ]),
    )
    for (const freq of BULLSEYE_FREQUENCIES) {
      const expected = BULLSEYE_GROUPING[freq]!.reduce(
        (sum, [bandHz, share]) => sum + share * (importanceByBand.get(bandHz) as number),
        0,
      )
      expect(BULLSEYE_DEFAULT_WEIGHTS[freq]).toBeCloseTo(expected, 9)
    }
  })

  it('uses every third-octave band exactly once, so the weights sum to 1', () => {
    const used = new Map<number, number>()
    for (const group of Object.values(BULLSEYE_GROUPING)) {
      for (const [bandHz, share] of group) used.set(bandHz, (used.get(bandHz) ?? 0) + share)
    }
    expect([...used.keys()].sort((a, b) => a - b)).toEqual([
      ...SII_THIRD_OCTAVE_BAND_TABLE.frequenciesHz,
    ])
    for (const total of used.values()) expect(total).toBeCloseTo(1, 12)
    const sum = BULLSEYE_FREQUENCIES.reduce((s, f) => s + BULLSEYE_DEFAULT_WEIGHTS[f], 0)
    expect(sum).toBeCloseTo(1, 9)
  })
})

describe('resolveBullseyeConfig', () => {
  it('keeps the catalog fallback and the config constants in lockstep', () => {
    expect(BULLSEYE_DEFAULT_RINGS).toBe(BULLSEYE_FALLBACK_CHART.rings)
    expect(BULLSEYE_DEFAULT_BREAKPOINTS).toEqual([...BULLSEYE_FALLBACK_CHART.breakpoints])
    expect(resolveBullseyeConfig()).toMatchObject({
      rings: 3,
      breakpoints: [5, 10, 15],
    })
  })

  it('uses a passed base, then pads or seeds overrides from that base', () => {
    const base = { rings: 4, breakpoints: [3, 6, 10, 15] }
    expect(resolveBullseyeConfig(undefined, base)).toMatchObject({
      rings: 4,
      breakpoints: [3, 6, 10, 15],
    })
    expect(resolveBullseyeConfig({ rings: 2, breakpoints: [1, 2] }, base)).toMatchObject({
      rings: 2,
      breakpoints: [1, 2],
    })
    expect(resolveBullseyeConfig({ rings: 5, breakpoints: [3, 6, 10, 17] }, base)).toMatchObject({
      rings: 5,
      breakpoints: [3, 6, 10, 17, 24],
    })
    expect(resolveBullseyeConfig({ breakpoints: [] }, base).breakpoints).toEqual([3, 6, 10, 15])
    expect(resolveBullseyeConfig({ breakpoints: [] }).breakpoints).toEqual([5, 10, 15])
  })
})
