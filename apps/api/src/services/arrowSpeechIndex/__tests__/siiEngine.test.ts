import { describe, expect, it } from 'vitest'
import { bandWidthHz, tableImportanceSum, type SiiBandTable } from '../asiBandConfig'
import { SII_OCTAVE_BAND_TABLE, SII_OCTAVE_FREQUENCIES } from '../asiConfig'
import { assertThirdOctaveColumnShape, SII_THIRD_OCTAVE_BAND_TABLE } from '../asiThirdOctaveConfig'
import {
  buildAllBandInputsFromSourcedThresholds,
  buildBandInputsFromThresholdHl,
  computeBinauralSiiGlimpsing,
  computeBinauralSiiGlimpsingRenormalized,
  computeMonauralSiiFromBandTable,
  computeMonauralSiiFromSpectra,
  computeMonauralSiiRenormalized,
  computePrimaryMonauralSiiFromSpectra,
  computeStrictMonauralSii,
} from '../siiEngine'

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
      thresholdSplDb: [0, 0, 0, 0, 0, 0],
    })

    expect(result.sii).toBeGreaterThan(0.9)
  })

  it('renormalizes covered bands to full 0–100 scale', () => {
    const full = computeMonauralSiiFromSpectra({
      speechSplDb: [34.75, 34.27, 25.01, 17.32, 9.33, 1.13],
      noiseSplDb: [-50, -50, -50, -50, -50, -50],
      thresholdSplDb: [0, 0, 0, 0, 0, 0],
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
    const inputs = SII_OCTAVE_FREQUENCIES.map((frequencyHz) => ({
      frequencyHz,
      thresholdSplDb: 0,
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
      thresholdSplDb: [0, 0, 0, 0, 0, 0],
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
    const threshold = speech.map(() => 0)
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

  it('QVR-75-AC26: open gate uses converted HL as T with no RETSPL add', () => {
    const built = buildAllBandInputsFromSourcedThresholds({
      frequencies: [1000],
      thresholdByFreq: {
        1000: { valueDb: 59, source: 'measured' },
      },
    })

    expect(built.inputs).toEqual([
      {
        frequencyHz: 1000,
        thresholdSplDb: 59,
      },
    ])

    const withGain = buildAllBandInputsFromSourcedThresholds({
      frequencies: [1000],
      thresholdByFreq: {
        1000: { valueDb: 59, source: 'measured' },
      },
      insertionGainByFreq: {
        1000: { valueDb: 11, source: 'measured' },
      },
    })
    expect(withGain.inputs).toEqual([
      {
        frequencyHz: 1000,
        thresholdSplDb: 48,
      },
    ])
  })

  it('uses the hearing level minus gain, with no added offset', () => {
    const inputs = buildBandInputsFromThresholdHl(
      { 1000: 59, 2000: 40, 500: Number.NaN },
      { 1000: 9 },
    )
    expect(inputs).toEqual([
      { frequencyHz: 1000, thresholdSplDb: 50 },
      { frequencyHz: 2000, thresholdSplDb: 40 },
    ])
  })

  it('measures a synthetic band width and importance sum', () => {
    const withLimits: SiiBandTable = {
      procedure: 'one-third-octave-full',
      frequenciesHz: [1000],
      importance: [1],
      speechNormalSpl: [20],
      internalNoiseSpl: [0],
      lowerLimitHz: [800],
      upperLimitHz: [1200],
    }
    expect(bandWidthHz(withLimits, 0)).toBe(400)

    const withoutLimits: SiiBandTable = {
      procedure: 'octave-shortcut',
      frequenciesHz: [1000],
      importance: [0.2, 0.3, 0.5],
      speechNormalSpl: [20],
      internalNoiseSpl: [0],
    }
    expect(bandWidthHz(withoutLimits, 0)).toBeCloseTo(1000 * (2 ** (1 / 6) - 2 ** (-1 / 6)), 6)
    expect(tableImportanceSum(withoutLimits)).toBeCloseTo(1, 6)
  })

  it('rejects a synthetic band table whose columns disagree', () => {
    expect(() =>
      assertThirdOctaveColumnShape({ bandCount: 2, columnLengths: [2, 3], importanceSum: 1 }),
    ).toThrow(/array length 3 !== 2/)
    expect(() =>
      assertThirdOctaveColumnShape({ bandCount: 2, columnLengths: [2], importanceSum: 0.5 }),
    ).toThrow(/importance sum 0.5 !== 1/)
  })

  it('skips an unknown band and applies an explicit importance multiplier', () => {
    const scored = computeMonauralSiiFromBandTable({
      table: SII_OCTAVE_BAND_TABLE,
      bandInputs: [
        { frequencyHz: 1000, thresholdSplDb: 12 },
        { frequencyHz: 12345, thresholdSplDb: 12 },
      ],
      importanceMultipliers: { 1000: 0.5 },
    })
    expect(scored.bands).toHaveLength(1)
    expect(scored.bands[0]?.frequencyHz).toBe(1000)
    expect(scored.bands[0]?.effectiveImportance).toBeCloseTo(
      SII_OCTAVE_BAND_TABLE.importance[SII_OCTAVE_BAND_TABLE.frequenciesHz.indexOf(1000)]! * 0.5,
      6,
    )
  })

  it('returns null strict SII when the band list or a gain source is incomplete', () => {
    expect(computeStrictMonauralSii([], {})).toBeNull()
    const inputs = SII_OCTAVE_FREQUENCIES.map((frequencyHz) => ({
      frequencyHz,
      thresholdSplDb: 12,
    }))
    const measured = Object.fromEntries(
      SII_OCTAVE_FREQUENCIES.map((frequencyHz) => [frequencyHz, 'measured' as const]),
    )
    expect(computeStrictMonauralSii(inputs, {})).toBeNull()
    expect(
      computeStrictMonauralSii(inputs, measured, {
        ...measured,
        1000: 'missing',
      }),
    ).toBeNull()
    expect(computeStrictMonauralSii(inputs, measured, measured)?.siiPercent).toEqual(
      expect.any(Number),
    )
  })

  it('renormalizes to zero when no importance is covered', () => {
    const sample = computeMonauralSiiFromSpectra({
      speechSplDb: [10, 10, 10, 10, 10, 10],
      noiseSplDb: [0, 0, 0, 0, 0, 0],
      thresholdSplDb: [0, 0, 0, 0, 0, 0],
    })
    const none = computeMonauralSiiRenormalized(sample.bands, () => false, 0)
    expect(none.coverage).toBe(0)
    expect(none.renormalizedSii).toBe(0)
  })

  it('scores a missing ear as silence in the binaural glimpse', () => {
    const sample = computeMonauralSiiFromSpectra({
      speechSplDb: [10, 10, 10, 10, 10, 10],
      noiseSplDb: [0, 0, 0, 0, 0, 0],
      thresholdSplDb: [20, 20, 20, 20, 20, 20],
    })
    const glimpsed = computeBinauralSiiGlimpsing(sample.bands, [], SII_OCTAVE_BAND_TABLE)
    expect(glimpsed).toBeCloseTo(
      sample.bands.reduce((sum, band) => sum + band.effectiveImportance * band.audibility, 0),
      6,
    )
    const withheld = computeBinauralSiiGlimpsingRenormalized(
      [],
      [],
      SII_OCTAVE_BAND_TABLE,
      () => false,
      1,
    )
    expect(withheld.renormalizedSii).toBe(0)
    const emptyWeight = computeBinauralSiiGlimpsingRenormalized(
      sample.bands,
      [],
      SII_OCTAVE_BAND_TABLE,
      () => true,
      0,
    )
    expect(emptyWeight.coverage).toBe(0)
    expect(emptyWeight.renormalizedSiiPercent).toEqual(expect.any(Number))
  })
})
