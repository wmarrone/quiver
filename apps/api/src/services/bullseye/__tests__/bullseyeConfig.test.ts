import { BULLSEYE_FALLBACK_CHART } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  BULLSEYE_DEFAULT_BREAKPOINTS,
  BULLSEYE_DEFAULT_RINGS,
  resolveBullseyeConfig,
} from '../bullseyeConfig'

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
