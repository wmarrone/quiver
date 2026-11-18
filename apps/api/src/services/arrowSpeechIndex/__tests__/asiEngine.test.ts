import { describe, expect, it } from 'vitest'
import { buildAsiIssues, canComputeAsi, buildAsiPreviewResponse } from '../asiDiagnostics'
import {
  buildConditionPlotCoordinatesFromBands,
  computeArrowSpeechIndex,
  prototypeAsiMeasurements,
  type AsiEarSourcedFreqValues,
  type AsiOctaveSourcedLevel,
} from '../asiEngine'
import { extractAsiMeasurements } from '../asiMeasureExtract'
import { SII_THIRD_OCTAVE_FREQUENCIES } from '../asiThirdOctaveConfig'

describe('asiEngine', () => {
  it('computes all three conditions with binaural headline', () => {
    const measurements = prototypeAsiMeasurements()
    const preview = buildAsiPreviewResponse({
      measurements,
      stillMissingTargets: false,
    })

    const result = computeArrowSpeechIndex({ measurements, preview })

    expect(result.conditions.unaided.available).toBe(true)
    expect(result.conditions.unaided.perEar.left.percent).not.toBeNull()
    expect(result.conditions.unaided.binaural.percent).not.toBeNull()
    expect(result.conditions.unaided.binaural.strictSiiPercent).not.toBeNull()
    expect(result.conditions.unaided.binaural.coverage).toBeLessThanOrEqual(1)

    expect(result.conditions.aidedToTarget.available).toBe(true)
    expect(result.conditions.actualAided.available).toBe(true)

    const unaidedLeft = result.conditions.unaided.perEar.left.percent!
    const targetLeft = result.conditions.aidedToTarget.perEar.left.percent!
    const actualLeft = result.conditions.actualAided.perEar.left.percent!
    expect(targetLeft).toBeGreaterThan(unaidedLeft)
    expect(actualLeft).toBeGreaterThan(unaidedLeft)
  })

  it('uses one-third-octave primary procedure with 18 bands', () => {
    const measurements = prototypeAsiMeasurements()
    const preview = buildAsiPreviewResponse({ measurements, stillMissingTargets: false })
    const result = computeArrowSpeechIndex({ measurements, preview })

    expect(preview.procedure.bandProcedure).toBe('one-third-octave')
    expect(preview.frequencies).toHaveLength(18)
    expect(result.conditions.unaided.perEar.left.bands).toHaveLength(18)
    expect(
      result.conditions.unaided.perEar.left.bands.find((b) => b.frequencyHz === 250)
        ?.thresholdSplDb,
    ).not.toBeNull()
    expect(
      result.conditions.unaided.perEar.left.bands.find((b) => b.frequencyHz === 250)?.speechSplDb,
    ).not.toBeNull()
    expect(
      result.conditions.unaided.perEar.left.bands.find((b) => b.frequencyHz === 250)?.importance,
    ).not.toBeNull()
  })

  it('binaural headline uses better-ear glimpsing when both ears present', () => {
    const measurements = prototypeAsiMeasurements()
    const preview = buildAsiPreviewResponse({ measurements, stillMissingTargets: false })
    const result = computeArrowSpeechIndex({ measurements, preview })

    const unaided = result.conditions.unaided
    const left = unaided.perEar.left.percent!
    const right = unaided.perEar.right.percent!
    const binaural = unaided.binaural.percent!

    expect(binaural).toBeGreaterThanOrEqual(Math.min(left, right))
    expect(binaural).toBeLessThanOrEqual(Math.max(left, right) + 0.1)
  })

  it('computes ASI with interpolation while strict SII is N/A on partial audiogram', () => {
    const measurements = extractAsiMeasurements(
      {
        noahStandardVersion: '501',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            tonePoints: [
              { frequencyHz: 250, levelDb: 25, status: 'normal', masked: false },
              { frequencyHz: 500, levelDb: 30, status: 'normal', masked: false },
              { frequencyHz: 1000, levelDb: 40, status: 'normal', masked: false },
              { frequencyHz: 2000, levelDb: 50, status: 'normal', masked: false },
              { frequencyHz: 3000, levelDb: 55, status: 'normal', masked: false },
              { frequencyHz: 6000, levelDb: 65, status: 'normal', masked: false },
            ],
          },
        ],
      },
      [],
    )

    const preview = buildAsiPreviewResponse({ measurements, stillMissingTargets: false })
    const result = computeArrowSpeechIndex({ measurements, preview })

    expect(result.conditions.unaided.available).toBe(true)
    expect(result.conditions.unaided.perEar.left.percent).not.toBeNull()
    expect(result.conditions.unaided.perEar.left.strictSiiPercent).toBeNull()
    expect(result.conditions.unaided.perEar.left.coverage).toBeLessThanOrEqual(1)
    expect(
      result.conditions.unaided.perEar.left.bands.find((b) => b.frequencyHz === 4000)?.source,
    ).toBe('interpolated')
    expect(
      result.conditions.unaided.perEar.left.bands.find((b) => b.frequencyHz === 8000)?.source,
    ).toBe('missing')
  })

  it('3 kHz notch maps to 3150 Hz band as measured and diverges from strict octave SII', () => {
    const measurements = extractAsiMeasurements(
      {
        noahStandardVersion: '501',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            tonePoints: [
              { frequencyHz: 250, levelDb: 20, status: 'normal', masked: false },
              { frequencyHz: 500, levelDb: 20, status: 'normal', masked: false },
              { frequencyHz: 1000, levelDb: 20, status: 'normal', masked: false },
              { frequencyHz: 2000, levelDb: 25, status: 'normal', masked: false },
              { frequencyHz: 3000, levelDb: 70, status: 'normal', masked: false },
              { frequencyHz: 4000, levelDb: 25, status: 'normal', masked: false },
              { frequencyHz: 8000, levelDb: 30, status: 'normal', masked: false },
            ],
          },
        ],
      },
      [],
    )

    const preview = buildAsiPreviewResponse({ measurements, stillMissingTargets: false })
    const result = computeArrowSpeechIndex({ measurements, preview })

    const band3150 = result.conditions.unaided.perEar.left.bands.find((b) => b.frequencyHz === 3150)
    expect(band3150?.source).toBe('measured')

    const primary = result.conditions.unaided.perEar.left.percent!
    const strict = result.conditions.unaided.perEar.left.strictSiiPercent!
    expect(primary).not.toBeCloseTo(strict, 0)
    expect(band3150?.audibility).toBeLessThan(0.5)
  })

  it('reports octave centers measured and inter-octave bands estimated on complete octave audiogram', () => {
    const measurements = prototypeAsiMeasurements()
    const preview = buildAsiPreviewResponse({ measurements, stillMissingTargets: false })
    const result = computeArrowSpeechIndex({ measurements, preview })

    const octaveCenters = new Set([250, 500, 1000, 2000, 4000, 8000])
    for (const band of result.conditions.unaided.perEar.left.bands) {
      if (octaveCenters.has(band.frequencyHz)) {
        expect(band.source).toBe('measured')
      } else if (
        SII_THIRD_OCTAVE_FREQUENCIES.includes(
          band.frequencyHz as (typeof SII_THIRD_OCTAVE_FREQUENCIES)[number],
        )
      ) {
        expect(['measured', 'interpolated', 'missing']).toContain(band.source)
      }
    }
  })
})

describe('asiDiagnostics', () => {
  it('requires audiogram for compute', () => {
    const measurements = prototypeAsiMeasurements()
    measurements.audiogramPrimary = { left: {}, right: {} }
    measurements.audiogramStrict = { left: {}, right: {} }
    const issues = buildAsiIssues(measurements, false)
    expect(canComputeAsi(issues)).toBe(false)
    expect(issues.some((i) => i.code === 'missing_audiogram')).toBe(true)
  })

  it('allows unaided when REM is missing', () => {
    const measurements = prototypeAsiMeasurements()
    measurements.targetRemPrimary = { left: {}, right: {} }
    measurements.actualRemPrimary = { left: {}, right: {} }
    measurements.targetRemStrict = { left: {}, right: {} }
    measurements.actualRemStrict = { left: {}, right: {} }
    const issues = buildAsiIssues(measurements, false)
    expect(canComputeAsi(issues)).toBe(true)
    expect(issues.some((i) => i.code === 'missing_rem_data')).toBe(true)
  })

  it('does not emit partial_frequency warning for complete octave audiogram', () => {
    const measurements = prototypeAsiMeasurements()
    const issues = buildAsiIssues(measurements, false)
    const partial = issues.filter((i) => i.code === 'partial_frequency')
    expect(partial).toHaveLength(0)
  })

  it('emits partial_frequency warning for in-range missing bands', () => {
    const sourced = (valueDb: number, source: AsiOctaveSourcedLevel['source']) => ({
      valueDb,
      source,
    })
    const audiogramPrimary: AsiEarSourcedFreqValues = {
      left: {
        250: sourced(25, 'measured'),
        500: sourced(30, 'measured'),
        1000: sourced(40, 'measured'),
        2000: sourced(50, 'measured'),
        3150: sourced(55, 'interpolated'),
        6300: sourced(65, 'measured'),
      },
      right: {},
    }
    const measurements = {
      ...prototypeAsiMeasurements(),
      audiogramPrimary,
    }
    const issues = buildAsiIssues(measurements, false)
    const partial = issues.filter((i) => i.code === 'partial_frequency')
    expect(partial.length).toBeGreaterThan(0)
    expect(partial[0]?.severity).toBe('warning')
    expect(partial.some((i) => i.message.match(/gaps within the tested range/i))).toBe(true)
  })

  it('includes measurementSources in preview', () => {
    const measurements = prototypeAsiMeasurements()
    const preview = buildAsiPreviewResponse({ measurements, stillMissingTargets: false })
    expect(preview.measurementSources.audiogram.left['250']).toBe('measured')
    expect(preview.procedure.strictBandProcedure).toBe('octave')
    expect(preview.procedure.thresholdReference).toEqual({
      tableId: 'sii_one_third_octave_unverified',
      verified: false,
    })
  })

  it('QVR-75-AC19: missing aided gain band yields no dots and is marked missing', () => {
    const base = prototypeAsiMeasurements()
    // Keep target gain ONLY at 1000 Hz on left ear; omit 2000 Hz and all other bands.
    const measurements = {
      ...base,
      targetRemPrimary: {
        left: { 1000: { valueDb: 15, source: 'measured' as const } },
        right: {},
      },
      targetRemStrict: { left: {}, right: {} },
      actualRemPrimary: { left: {}, right: {} },
      actualRemStrict: { left: {}, right: {} },
    }
    const preview = buildAsiPreviewResponse({ measurements, stillMissingTargets: false })
    const result = computeArrowSpeechIndex({ measurements, preview })

    const aidedTarget = result.conditions.aidedToTarget
    expect(aidedTarget.available).toBe(true)

    const band1000 = aidedTarget.perEar.left.bands.find((b) => b.frequencyHz === 1000)
    const band2000 = aidedTarget.perEar.left.bands.find((b) => b.frequencyHz === 2000)
    expect(band1000?.source).toBe('measured')
    expect(band2000?.source).toBe('missing')
    expect(band2000?.audibility).toBeNull()
    expect(band2000?.thresholdSplDb).toBeNull()

    const plotBand1000 = aidedTarget.plotCoordinates?.bands.find((b) => b.bandFrequencyHz === 1000)
    const plotBand2000 = aidedTarget.plotCoordinates?.bands.find((b) => b.bandFrequencyHz === 2000)
    expect(plotBand1000?.dots.length).toBeGreaterThan(0)
    expect(plotBand2000?.dots).toEqual([])
    expect(plotBand2000?.thresholdPoint).toBeNull()

    // When all aided gain bands are missing, actualAided is unavailable (data-needed) with zero dots.
    expect(result.conditions.actualAided.available).toBe(false)
    expect(result.conditions.actualAided.plotCoordinates?.dots).toEqual([])
  })

  it('QVR-75-AC19: coordinate outside AUDIOGRAM_DB_HL_DOMAIN is returned with offScale true', () => {
    // Invented fixture numbers only — no production reference offsets read.
    const coords = buildConditionPlotCoordinatesFromBands({
      leftBands: [
        {
          frequencyHz: 1000,
          audibility: 1,
          source: 'measured',
          thresholdSplDb: 10,
          speechSplDb: 10,
          importance: 0.5,
        },
      ],
      rightBands: [
        {
          frequencyHz: 1000,
          audibility: 1,
          source: 'measured',
          thresholdSplDb: 8,
          speechSplDb: 10,
          importance: 0.5,
        },
        {
          frequencyHz: 2000,
          audibility: 0,
          source: 'measured',
          thresholdSplDb: 160,
          speechSplDb: 130,
          importance: 0.5,
        },
      ],
      internalNoiseByFreq: new Map([
        [1000, 12],
        [2000, 2],
      ]),
      totalDots: 10,
    })

    // At 1000 Hz: low end is (10 − 15) − 12 = −17 dB HL (offScale).
    // At 2000 Hz: high end is (130 + 15) − 2 = 143 dB HL (offScale).
    expect(coords.dots.some((d) => d.levelDbHl < -10 && d.offScale)).toBe(true)
    expect(coords.dots.some((d) => d.levelDbHl > 120 && d.offScale)).toBe(true)
    expect(coords.dots.some((d) => d.levelDbHl >= -10 && d.levelDbHl <= 120 && !d.offScale)).toBe(
      true,
    )
    expect(coords.thresholdCurve.find((p) => p.frequencyHz === 1000)?.offScale).toBe(true)
    const band1000Levels = coords.dots
      .filter((d) => d.frequencyHz > 900 && d.frequencyHz < 1100)
      .map((d) => d.levelDbHl)
    expect(Math.min(...band1000Levels)).toBe(-17)
    expect(Math.max(...band1000Levels)).toBe(13)
    expect(coords.thresholdCurve.find((p) => p.frequencyHz === 1000)?.levelDbHl).toBe(-17)

    const empty = buildConditionPlotCoordinatesFromBands({
      leftBands: [
        {
          frequencyHz: 1000,
          audibility: null,
          source: 'missing',
          thresholdSplDb: null,
          speechSplDb: null,
          importance: 0.5,
        },
      ],
      rightBands: [],
      internalNoiseByFreq: new Map(),
    })
    expect(empty.dots).toEqual([])
    expect(empty.thresholdCurve).toEqual([])
  })
})
