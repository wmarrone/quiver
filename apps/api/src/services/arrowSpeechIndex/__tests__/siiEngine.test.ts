import { describe, expect, it } from 'vitest'
import { computeMonauralSiiFromSpectra } from '../siiEngine'

/**
 * ANSI S3.5-1997 Annex C Example C.1 — octave-band procedure.
 * Expected SII ≈ 0.504 (50.4%).
 */
describe('siiEngine', () => {
  it('matches ANSI Annex C Example C.1', () => {
    const result = computeMonauralSiiFromSpectra({
      speechSplDb: [50.0, 40.0, 40.0, 30.0, 20.0, 0.0],
      noiseSplDb: [70.0, 65.0, 45.0, 25.0, 1.0, -15.0],
      thresholdSplDb: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    })

    expect(result.sii).toBeCloseTo(0.504, 2)
    expect(result.siiPercent).toBeCloseTo(50.4, 1)
  })

  it('returns zero SII when speech is fully masked by noise and threshold', () => {
    const result = computeMonauralSiiFromSpectra({
      speechSplDb: [34.75, 34.27, 25.01, 17.32, 9.33, 1.13],
      noiseSplDb: [90, 90, 90, 90, 90, 90],
      thresholdSplDb: [80, 80, 80, 80, 80, 80],
    })

    expect(result.sii).toBe(0)
    expect(result.siiPercent).toBe(0)
  })

  it('returns high SII for normal hearing in quiet', () => {
    const result = computeMonauralSiiFromSpectra({
      speechSplDb: [34.75, 34.27, 25.01, 17.32, 9.33, 1.13],
      noiseSplDb: [-50, -50, -50, -50, -50, -50],
      thresholdSplDb: [25.5, 13.5, 8.5, 9.0, 9.5, 9.5],
    })

    expect(result.sii).toBeGreaterThan(0.9)
  })
})
