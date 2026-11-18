import { describe, expect, it } from 'vitest'
import {
  buildAllBandInputsFromSourcedThresholds,
  computeMonauralSiiFromSpectra,
  computeMonauralSiiRenormalized,
  computePrimaryMonauralSiiFromSpectra,
  computeStrictMonauralSii,
} from '../siiEngine'
import { SII_OCTAVE_FREQUENCIES } from '../asiConfig'
import { SII_THIRD_OCTAVE_BAND_TABLE } from '../asiThirdOctaveConfig'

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

  it('renormalizes covered bands to full 0–100 scale', () => {
    const full = computeMonauralSiiFromSpectra({
      speechSplDb: [34.75, 34.27, 25.01, 17.32, 9.33, 1.13],
      noiseSplDb: [-50, -50, -50, -50, -50, -50],
      thresholdSplDb: [25.5, 13.5, 8.5, 9.0, 9.5, 9.5],
    })

    const partialBands = full.bands.slice(0, 4)
    const renormalized = computeMonauralSiiRenormalized(partialBands, () => true, 1)

    expect(renormalized.coverage).toBeLessThan(1)
    expect(renormalized.coverage).toBeGreaterThan(0.5)
    expect(renormalized.renormalizedSii).toBeGreaterThan(renormalized.rawSii)
    expect(renormalized.renormalizedSiiPercent).toBeGreaterThan(90)
    expect(renormalized.renormalizedSiiPercent).toBeLessThanOrEqual(100)
  })

  it('returns null strict SII when any band is interpolated', () => {
    const inputs = SII_OCTAVE_FREQUENCIES.map((frequencyHz, index) => ({
      frequencyHz,
      thresholdSplDb: [25.5, 13.5, 8.5, 9.0, 9.5, 9.5][index]!,
    }))
    const sources = Object.fromEntries(
      SII_OCTAVE_FREQUENCIES.map((freq, index) => [
        freq,
        index === 4 ? ('interpolated' as const) : ('measured' as const),
      ]),
    )

    expect(computeStrictMonauralSii(inputs, sources)).toBeNull()
  })

  it('returns strict SII when all six bands are measured', () => {
    const result = computeMonauralSiiFromSpectra({
      speechSplDb: [34.75, 34.27, 25.01, 17.32, 9.33, 1.13],
      noiseSplDb: [-50, -50, -50, -50, -50, -50],
      thresholdSplDb: [25.5, 13.5, 8.5, 9.0, 9.5, 9.5],
    })
    const inputs = result.bands.map((b) => ({
      frequencyHz: b.frequencyHz,
      thresholdSplDb: b.thresholdSplDb,
    }))
    const sources = Object.fromEntries(
      SII_OCTAVE_FREQUENCIES.map((freq) => [freq, 'measured' as const]),
    )
    const strict = computeStrictMonauralSii(inputs, sources)
    expect(strict?.siiPercent).toBeCloseTo(result.siiPercent, 1)
  })

  it('returns high third-octave SII for normal hearing in quiet', () => {
    const speech = [...SII_THIRD_OCTAVE_BAND_TABLE.speechNormalSpl]
    const noise = speech.map(() => -50)
    const threshold = SII_THIRD_OCTAVE_BAND_TABLE.retsplDb.map((retspl) => retspl)
    const result = computePrimaryMonauralSiiFromSpectra({
      speechSplDb: speech,
      noiseSplDb: noise,
      thresholdSplDb: threshold,
    })
    expect(result.sii).toBeGreaterThan(0.9)
  })

  it('third-octave importance table sums to 1', () => {
    const sum = SII_THIRD_OCTAVE_BAND_TABLE.importance.reduce((a, b) => a + b, 0)
    expect(sum).toBeCloseTo(1, 6)
  })

  it('QVR-75-AC26: converted HL plus invented server offset', () => {
    // Invented fixture only: converted HL = 59, invented server offset = 77 -> band threshold = 136 dB SPL.
    const built = buildAllBandInputsFromSourcedThresholds({
      frequencies: [1000],
      retsplByFreq: new Map([[1000, 77]]),
      thresholdByFreq: {
        1000: { valueDb: 59, source: 'measured' },
      },
    })

    expect(built.inputs).toEqual([
      {
        frequencyHz: 1000,
        thresholdSplDb: 136,
      },
    ])
  })
})
