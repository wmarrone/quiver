import { describe, expect, it } from 'vitest'
import { audibleDotFraction, buildCountTheDots, COUNT_THE_DOTS_TOTAL } from '../asi-count-the-dots'

const band = (
  frequencyHz: number,
  audibility: number,
  importance: number,
  speechSplDb: number,
  thresholdSplDb: number,
) => ({
  frequencyHz,
  audibility,
  importance,
  speechSplDb,
  thresholdSplDb,
  source: 'measured' as const,
})

describe('asi-count-the-dots', () => {
  it('distributes approximately 100 dots weighted by importance', () => {
    const leftBands = [
      band(1000, 0.8, 0.0924, 25.65, 30),
      band(2000, 0.5, 0.0463, 17.35, 40),
      band(4000, 0.2, 0.0813, 6.05, 55),
    ]

    const { dots } = buildCountTheDots({ leftBands, rightBands: [] })
    expect(dots.length).toBe(COUNT_THE_DOTS_TOTAL)
  })

  it('keeps all dots within the audiogram chart domain (-10..120 dB HL)', () => {
    const leftBands = [
      band(250, 0.9, 0.041, 34.65, 25),
      band(500, 0.9, 0.1011, 31.65, 20),
      band(1000, 0.7, 0.0924, 25.65, 30),
      band(2000, 0.4, 0.0463, 17.35, 45),
      band(4000, 0.1, 0.0813, 6.05, 60),
      band(8000, 0.05, 0.0178, -3.55, 65),
    ]
    const { dots } = buildCountTheDots({ leftBands, rightBands: [] })
    expect(dots.length).toBeGreaterThan(0)
    for (const dot of dots) {
      expect(dot.levelDbHl).toBeGreaterThanOrEqual(-10)
      expect(dot.levelDbHl).toBeLessThanOrEqual(120)
    }
  })

  it('marks dots audible when below (louder than) the better-ear threshold line', () => {
    // Very good threshold -> most dots audible.
    const good = buildCountTheDots({
      leftBands: [band(1000, 0.9, 1, 25.65, 8)],
      rightBands: [],
      totalDots: 20,
    })
    // Very poor threshold -> no dots audible.
    const poor = buildCountTheDots({
      leftBands: [band(1000, 0.1, 1, 25.65, 95)],
      rightBands: [],
      totalDots: 20,
    })
    expect(audibleDotFraction(good.dots)).toBeGreaterThan(0.9)
    expect(audibleDotFraction(poor.dots)).toBe(0)
  })

  it('improves audibility as the effective threshold improves (aided vs unaided)', () => {
    const unaided = buildCountTheDots({
      leftBands: [band(1000, 0.3, 1, 25.65, 45)],
      rightBands: [],
    })
    const aided = buildCountTheDots({
      leftBands: [band(1000, 0.7, 1, 25.65, 20)],
      rightBands: [],
    })
    expect(audibleDotFraction(aided.dots)).toBeGreaterThan(audibleDotFraction(unaided.dots))
  })

  it('selects better ear per band by lower effective threshold', () => {
    const leftBands = [band(1000, 0.3, 0.0924, 25.65, 35)]
    const rightBands = [band(1000, 0.9, 0.0924, 25.65, 28)]

    const { thresholdCurve } = buildCountTheDots({ leftBands, rightBands })
    expect(thresholdCurve).toHaveLength(1)
    // Better ear = right (threshold 28 SPL), HL = 28 - RETSPL(1000)=5.5
    expect(thresholdCurve[0]?.levelDbHl).toBeCloseTo(28 - 5.5, 1)
  })

  it('returns threshold curve for better-ear bands', () => {
    const { thresholdCurve } = buildCountTheDots({
      leftBands: [band(1000, 0.5, 0.5, 25.65, 30)],
      rightBands: [band(2000, 0.5, 0.5, 17.35, 40)],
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
          importance: 0.0924,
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
