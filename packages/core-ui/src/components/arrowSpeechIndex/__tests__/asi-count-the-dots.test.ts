import { describe, expect, it } from 'vitest'
import {
  audibleDotFraction,
  bandSummedAudibilityBetterEar,
  buildCountTheDots,
  COUNT_THE_DOTS_TOTAL,
} from '../asi-count-the-dots'

const band = (
  frequencyHz: number,
  audibility: number,
  importance: number,
  speechSplDb: number,
  thresholdSplDb: number,
  source: 'measured' | 'interpolated' | 'missing' = 'measured',
) => ({
  frequencyHz,
  audibility,
  importance,
  speechSplDb,
  thresholdSplDb,
  source,
})

/** Effective disturbance dB HL for a band (mirrors the count-the-dots module). */
function disturbanceDbHl(speechSplDb: number, audibility: number, retspl: number): number {
  return speechSplDb + 15 - 30 * Math.max(0, Math.min(1, audibility)) - retspl
}

describe('asi-count-the-dots', () => {
  it('distributes approximately 100 dots weighted by importance', () => {
    const leftBands = [
      band(1000, 0.8, 0.0818, 25.01, 30),
      band(2000, 0.5, 0.0898, 17.32, 40),
      band(4000, 0.2, 0.0771, 9.33, 55),
    ]

    const { dots } = buildCountTheDots({ leftBands, rightBands: [] })
    expect(dots.length).toBe(COUNT_THE_DOTS_TOTAL)
  })

  it('audible-dot fraction tracks band-summed audibility for a single band', () => {
    const audibility = 0.6
    const leftBands = [band(1000, audibility, 1, 25.01, 28)]
    const { dots } = buildCountTheDots({ leftBands, rightBands: [], totalDots: 100 })
    const expected = bandSummedAudibilityBetterEar(leftBands, [])
    const actual = audibleDotFraction(dots)
    expect(actual).toBeCloseTo(expected, 1)
    expect(actual).toBeCloseTo(audibility, 1)
  })

  it('audible-dot fraction tracks binaural ASI across multiple weighted bands', () => {
    const leftBands = [
      band(500, 0.85, 0.0578, 34.27, 30),
      band(1000, 0.6, 0.0818, 25.01, 40),
      band(2000, 0.35, 0.0898, 17.32, 48),
      band(4000, 0.1, 0.0771, 9.33, 60),
    ]
    const { dots } = buildCountTheDots({ leftBands, rightBands: [] })
    const expected = bandSummedAudibilityBetterEar(leftBands, [])
    expect(audibleDotFraction(dots)).toBeCloseTo(expected, 1)
  })

  it('marks more dots audible when threshold improves (aided vs unaided)', () => {
    const unaided = buildCountTheDots({
      leftBands: [band(1000, 0.3, 1, 25.01, 45)],
      rightBands: [],
    })
    const aided = buildCountTheDots({
      leftBands: [band(1000, 0.7, 1, 25.01, 20)],
      rightBands: [],
    })
    expect(audibleDotFraction(aided.dots)).toBeGreaterThan(audibleDotFraction(unaided.dots))
  })

  it('selects better ear per band by higher audibility', () => {
    const leftBands = [band(1000, 0.3, 0.0818, 25.01, 35)]
    const rightBands = [band(1000, 0.9, 0.0818, 25.01, 28)]

    const { thresholdCurve } = buildCountTheDots({ leftBands, rightBands })
    expect(thresholdCurve).toHaveLength(1)
    expect(thresholdCurve[0]?.levelDbHl).toBeCloseTo(disturbanceDbHl(25.01, 0.9, 5.5), 1)
  })

  it('returns threshold curve for better-ear bands', () => {
    const { thresholdCurve } = buildCountTheDots({
      leftBands: [band(1000, 0.5, 0.5, 25.01, 30)],
      rightBands: [band(2000, 0.5, 0.5, 17.32, 40)],
    })
    expect(thresholdCurve).toHaveLength(2)
    expect(thresholdCurve.map((p) => p.frequencyHz)).toEqual([1000, 2000])
  })

  it('skips missing bands', () => {
    const { dots } = buildCountTheDots({
      leftBands: [
        {
          frequencyHz: 1000,
          audibility: null,
          importance: 0.0818,
          speechSplDb: null,
          thresholdSplDb: null,
          source: 'missing',
        },
      ],
      rightBands: [],
    })
    expect(dots).toHaveLength(0)
  })
})
