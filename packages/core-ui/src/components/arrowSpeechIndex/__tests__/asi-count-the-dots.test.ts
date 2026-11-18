import { describe, expect, it } from 'vitest'
import {
  audibleDotFraction,
  bandSummedAudibility,
  bandSummedAudibilityBetterEar,
  buildCountTheDots,
  COUNT_THE_DOTS_TOTAL,
} from '../asi-count-the-dots'

const band = (
  frequencyHz: number,
  audibility: number | null,
  importance: number | null,
  speechSplDb: number | null,
  thresholdSplDb: number | null,
  source: 'measured' | 'interpolated' | 'missing' = 'measured',
) => ({
  frequencyHz,
  audibility,
  importance,
  speechSplDb,
  thresholdSplDb,
  source,
})

describe('asi-count-the-dots', () => {
  it('omits the overlay when server plotCoordinates are absent instead of recomputing locally', () => {
    expect(COUNT_THE_DOTS_TOTAL).toBe(100)
    expect(buildCountTheDots({})).toEqual({ dots: [], thresholdCurve: [] })
    expect(buildCountTheDots({ plotCoordinates: null })).toEqual({
      dots: [],
      thresholdCurve: [],
    })
    expect(audibleDotFraction([])).toBe(0)
  })

  it('returns server-provided dB HL dots and thresholdCurve verbatim with offScale preserved', () => {
    const built = buildCountTheDots({
      plotCoordinates: {
        bands: [
          {
            bandFrequencyHz: 1000,
            thresholdPoint: { frequencyHz: 1000, levelDbHl: 24, offScale: false },
            dots: [
              { frequencyHz: 990, levelDbHl: -14, audible: false, offScale: true },
              { frequencyHz: 1000, levelDbHl: 30, audible: true, offScale: false },
            ],
          },
        ],
        dots: [
          { frequencyHz: 990, levelDbHl: -14, audible: false, offScale: true },
          { frequencyHz: 1000, levelDbHl: 30, audible: true, offScale: false },
        ],
        thresholdCurve: [{ frequencyHz: 1000, levelDbHl: 24, offScale: false }],
      },
    })

    expect(built.dots).toEqual([
      { frequencyHz: 990, levelDbHl: -14, audible: false, offScale: true },
      { frequencyHz: 1000, levelDbHl: 30, audible: true, offScale: false },
    ])
    expect(built.thresholdCurve).toEqual([{ frequencyHz: 1000, levelDbHl: 24, offScale: false }])
    expect(audibleDotFraction(built.dots)).toBe(0.5)
  })

  it('computes band-summed audibility for monaural and better-ear glimpsing, including ties and missing bands', () => {
    expect(bandSummedAudibility([])).toBe(0)
    expect(bandSummedAudibility([band(1000, null, 0.5, null, null, 'missing')])).toBe(0)

    const left = [band(1000, 0.4, 0.5, 50, 40), band(2000, 0.6, 0.5, 45, 35)]
    const right = [
      band(1000, 0.8, 0.5, 50, 30),
      band(2000, 0.6, 0.5, 45, 32),
      band(4000, 0.5, 0.5, 40, 25),
    ]

    expect(bandSummedAudibility(left)).toBeCloseTo(0.5, 4)
    // Better ear picks 0.8 at 1000 Hz, tie-breaks 0.6 at 2000 Hz (lower threshold 32 < 35), and takes right 0.5 at 4000 Hz.
    expect(bandSummedAudibilityBetterEar(left, right)).toBeCloseTo((0.8 + 0.6 + 0.5) / 3, 4)
    expect(
      bandSummedAudibilityBetterEar(
        [band(1000, 0.7, 0.5, 50, 30), band(8000, 0.4, 0.5, 40, 20)],
        [band(1000, 0.2, 0.5, 50, 45), band(500, null, 0.5, null, null, 'missing')],
      ),
    ).toBeCloseTo((0.7 + 0.4) / 2, 4)
    expect(
      bandSummedAudibilityBetterEar(
        [band(1000, 0.5, 0.5, 50, null), band(2000, null, 0.5, null, null, 'missing')],
        [band(1000, 0.5, 0.5, 50, null), band(2000, null, 0.5, null, null, 'missing')],
      ),
    ).toBeCloseTo(0.5, 4)
  })
})
