import { describe, expect, it } from 'vitest'
import type { AudgDataV1 } from '@quiver/types'
import {
  UNAIDED_RESULTS_ASYMMETRY_THRESHOLD_DB_HL,
  analyzeUnaidedResults,
} from '../unaidedResultsAnalysis'
import type {
  UnaidedResultsAudiogramMeasureRow,
  UnaidedResultsVisitContext,
} from '../unaidedResultsStore'

function makeVisit(
  overrides: Partial<UnaidedResultsVisitContext> = {},
): UnaidedResultsVisitContext {
  return {
    patientId: 401,
    patientSlug: 'pat-unaided-001',
    visitId: '7001',
    visitSlug: 'vis-unaided-001',
    visitDate: '2026-11-30',
    timeZone: 'America/Chicago',
    ...overrides,
  }
}

function makeAudg(
  leftLevels: Partial<
    Record<
      number,
      number | { levelDb: number; levelUnit?: 'hl' | 'spl' | 'unknown'; status?: string }
    >
  >,
  rightLevels: Partial<
    Record<
      number,
      number | { levelDb: number; levelUnit?: 'hl' | 'spl' | 'unknown'; status?: string }
    >
  >,
  extraEars: AudgDataV1['ears'] = [],
): AudgDataV1 {
  const toPoints = (
    map: Partial<
      Record<
        number,
        number | { levelDb: number; levelUnit?: 'hl' | 'spl' | 'unknown'; status?: string }
      >
    >,
  ) =>
    Object.entries(map).map(([freq, val]) => {
      if (typeof val === 'number') {
        return {
          frequencyHz: Number(freq),
          levelDb: val,
          levelUnit: 'hl' as const,
          status: 'Normal' as const,
          masked: false,
        }
      }
      return {
        frequencyHz: Number(freq),
        levelDb: val!.levelDb,
        levelUnit: val!.levelUnit ?? 'hl',
        status: (val!.status ?? 'Normal') as 'Normal' | 'NoResponse',
        masked: false,
      }
    })

  return {
    noahStandardVersion: '502',
    ears: [
      {
        earSide: 'left',
        stimulusOutput: 'AC',
        hearingInstrumentCondition: 'unaided',
        tonePoints: toPoints(leftLevels),
      },
      {
        earSide: 'right',
        stimulusOutput: 'AC',
        hearingInstrumentCondition: 'unaided',
        tonePoints: toPoints(rightLevels),
      },
      ...extraEars,
    ],
  }
}

function makeRow(
  overrides: Partial<UnaidedResultsAudiogramMeasureRow> = {},
): UnaidedResultsAudiogramMeasureRow {
  return {
    id: '100',
    slug: 'msr-audg-100',
    observedAt: new Date('2026-11-30T16:00:00.000Z'),
    noahSource: 'noah_es_api',
    data: makeAudg(
      { 250: 20, 500: 25, 1000: 35, 2000: 45, 4000: 55, 8000: 60 },
      { 250: 15, 500: 20, 1000: 25, 2000: 30, 4000: 35, 8000: 40 },
    ) as unknown as Record<string, unknown>,
    ...overrides,
  }
}

describe('analyzeUnaidedResults (QVR-224-AC1a..d, AC3, AC7c)', () => {
  it('computes binaural unaided Speech Access Score and exact 4F-PTA severity labels on a visit-day audiogram', () => {
    expect(UNAIDED_RESULTS_ASYMMETRY_THRESHOLD_DB_HL).toBeNull()

    const { measureSlug, dto } = analyzeUnaidedResults(makeVisit(), [makeRow()])

    expect(measureSlug).toBe('msr-audg-100')
    expect(dto.measuredOnVisitDate).toBe(true)
    expect(dto.measuredDate).toBe('2026-11-30')
    expect(dto.audiogramAvailable).toBe(true)
    expect(dto.splWithheld).toBe(false)
    expect(dto.score).not.toBeNull()
    expect(dto.score?.kind).toBe('asi')
    expect(dto.score?.scaleMax).toBe(100)
    expect(dto.score?.wallLabel).toBe('Your Speech Access Score')
    expect(dto.score!.value).toBeGreaterThanOrEqual(0)
    expect(dto.score!.value).toBeLessThanOrEqual(100)

    // Left 4F-PTA = (25+35+45+55)/4 = 40 -> Mild; Right 4F-PTA = (20+25+30+35)/4 = 27.5 -> Mild
    expect(dto.perEarImpact).toEqual([
      { ear: 'left', severityLabel: 'Mild' },
      { ear: 'right', severityLabel: 'Mild' },
    ])
    expect(dto.providerMeta.perEarClinical.left.pta4DbHl).toBe(40)
    expect(dto.providerMeta.perEarClinical.right.pta4DbHl).toBe(27.5)
    expect(dto.providerMeta.asymmetryFlag).toBeNull()
    expect(dto.providerMeta.noahSource).toBe('noah_es_api')
    // Must never leak aided/REM-only diagnostics into unaided results.
    for (const issue of dto.providerMeta.asiIssues) {
      expect(issue.code).not.toBe('missing_rem_data')
      expect(issue.code).not.toBe('cross_level_stimulus')
    }
  })

  it('excludes aided ears before computing unaided ASI and 4F-PTA', () => {
    const withAidedEar = makeAudg(
      { 500: 55, 1000: 60, 2000: 65, 4000: 70 },
      { 500: 55, 1000: 60, 2000: 65, 4000: 70 },
      [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          hearingInstrumentCondition: 'aided',
          tonePoints: [
            { frequencyHz: 500, levelDb: 10, levelUnit: 'hl', status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 10, levelUnit: 'hl', status: 'Normal', masked: false },
            { frequencyHz: 2000, levelDb: 10, levelUnit: 'hl', status: 'Normal', masked: false },
            { frequencyHz: 4000, levelDb: 10, levelUnit: 'hl', status: 'Normal', masked: false },
          ],
        },
      ],
    )
    const { dto } = analyzeUnaidedResults(makeVisit(), [
      makeRow({ data: withAidedEar as unknown as Record<string, unknown> }),
    ])
    // Aided ear at 10 dB HL must NOT overwrite the unaided 62.5 dB HL Moderately Severe PTA.
    expect(dto.providerMeta.perEarClinical.left.pta4DbHl).toBe(62.5)
    expect(dto.perEarImpact[0]?.severityLabel).toBe('Moderately severe')
  })

  it('returns null 4F-PTA and null severityLabel when a 4F frequency is missing or NoResponse (no partial average)', () => {
    const partialAudg = makeAudg(
      { 500: 30, 1000: 35, 2000: 40 }, // missing 4000 Hz
      {
        500: 30,
        1000: 35,
        2000: { levelDb: 95, status: 'NoResponse' },
        4000: 50,
      },
    )
    const { dto } = analyzeUnaidedResults(makeVisit(), [
      makeRow({ data: partialAudg as unknown as Record<string, unknown> }),
    ])
    expect(dto.audiogramAvailable).toBe(true)
    expect(dto.perEarImpact).toEqual([
      { ear: 'left', severityLabel: null },
      { ear: 'right', severityLabel: null },
    ])
    expect(dto.providerMeta.perEarClinical.left.pta4DbHl).toBeNull()
    expect(dto.providerMeta.perEarClinical.right.pta4DbHl).toBeNull()
  })

  it('withholds SPL-only audiograms without inventing RETSPL conversion (AC3)', () => {
    const splOnly = makeAudg(
      {
        500: { levelDb: 60, levelUnit: 'spl' },
        1000: { levelDb: 65, levelUnit: 'spl' },
      },
      {
        500: { levelDb: 58, levelUnit: 'spl' },
        1000: { levelDb: 62, levelUnit: 'unknown' },
      },
    )
    const { measureSlug, dto } = analyzeUnaidedResults(makeVisit(), [
      makeRow({ slug: 'msr-spl-only', data: splOnly as unknown as Record<string, unknown> }),
    ])
    expect(measureSlug).toBe('msr-spl-only')
    expect(dto.audiogramAvailable).toBe(false)
    expect(dto.splWithheld).toBe(true)
    expect(dto.score).toBeNull()
    expect(dto.perEarImpact).toEqual([])
    expect(dto.providerMeta.withheldSplCount).toBe(3)
    expect(dto.providerMeta.withheldUnknownUnitCount).toBe(1)
    expect(dto.providerMeta.withheldSplNote).toContain('dB SPL')
    expect(dto.providerMeta.withheldSplNote).toContain('level unit not recognised')
  })

  it('applies visit-date preference, excludes future audiograms on historical visits, and breaks ties by source rank then id', () => {
    const visit = makeVisit({ visitDate: '2026-11-20' })
    const futureRow = makeRow({
      id: '500',
      slug: 'msr-future',
      observedAt: new Date('2026-11-25T15:00:00.000Z'),
    })
    const visitDaySuno = makeRow({
      id: '300',
      slug: 'msr-suno',
      observedAt: new Date('2026-11-20T15:00:00.000Z'),
      noahSource: 'suno_api',
    })
    const visitDayNoahEs = makeRow({
      id: '200',
      slug: 'msr-noah-es',
      observedAt: new Date('2026-11-20T15:00:00.000Z'),
      noahSource: 'noah_es_api',
    })
    const olderRow = makeRow({
      id: '100',
      slug: 'msr-older',
      observedAt: new Date('2026-10-15T15:00:00.000Z'),
    })

    const picked = analyzeUnaidedResults(visit, [futureRow, visitDaySuno, visitDayNoahEs, olderRow])
    expect(picked.measureSlug).toBe('msr-noah-es')
    expect(picked.dto.measuredOnVisitDate).toBe(true)
    expect(picked.dto.measuredDate).toBe('2026-11-20')

    // Historical visit with only an older valid audiogram and a future audiogram picks the older one.
    const olderOnly = analyzeUnaidedResults(visit, [futureRow, olderRow])
    expect(olderOnly.measureSlug).toBe('msr-older')
    expect(olderOnly.dto.measuredOnVisitDate).toBe(false)
    expect(olderOnly.dto.measuredDate).toBe('2026-10-15')

    // Tie on observedAt + source rank falls back to highest numeric id.
    const tieId = analyzeUnaidedResults(visit, [
      makeRow({ id: '401', slug: 'msr-401', observedAt: new Date('2026-11-20T15:00:00.000Z') }),
      makeRow({ id: '409', slug: 'msr-409', observedAt: new Date('2026-11-20T15:00:00.000Z') }),
    ])
    expect(tieId.measureSlug).toBe('msr-409')
  })

  it('returns an empty unavailable DTO when no valid or withheld AUDG measures exist', () => {
    const { measureSlug, dto } = analyzeUnaidedResults(makeVisit(), [
      makeRow({ data: { corrupt: true } }),
    ])
    expect(measureSlug).toBeNull()
    expect(dto.audiogramAvailable).toBe(false)
    expect(dto.splWithheld).toBe(false)
    expect(dto.score).toBeNull()
    expect(dto.perEarImpact).toEqual([])
  })

  it('computes asymmetryFlag only when a clinical threshold option is explicitly supplied', () => {
    const asymmetric = makeRow({
      data: makeAudg(
        { 500: 15, 1000: 15, 2000: 15, 4000: 15 },
        { 500: 45, 1000: 45, 2000: 45, 4000: 45 },
      ) as unknown as Record<string, unknown>,
    })
    expect(
      analyzeUnaidedResults(makeVisit(), [asymmetric]).dto.providerMeta.asymmetryFlag,
    ).toBeNull()
    expect(
      analyzeUnaidedResults(makeVisit(), [asymmetric], { asymmetryThresholdDbHl: 15 }).dto
        .providerMeta.asymmetryFlag,
    ).toBe(true)
    expect(
      analyzeUnaidedResults(makeVisit(), [asymmetric], { asymmetryThresholdDbHl: 40 }).dto
        .providerMeta.asymmetryFlag,
    ).toBe(false)
  })

  it('handles unknown noahSource, non-numeric id ties, null observedAt, singular withheld units, and aided/bone-only ears', () => {
    const singularSpl = makeAudg({ 500: { levelDb: 60, levelUnit: 'spl' } }, {})
    const singularUnknown = makeAudg({ 500: { levelDb: 60, levelUnit: 'unknown' } }, {})
    const aidedOnlyAudg = {
      ...makeAudg({ 500: 20, 1000: 25, 2000: 30, 4000: 35 }, {}),
      ears: [
        {
          ear: 'left',
          transducer: 'headphone',
          conduction: 'air',
          hearingInstrumentCondition: 'aided',
          tonePoints: [{ frequencyHz: 500, levelDb: 20, levelUnit: 'hl', status: 'Normal' }],
        },
      ],
    }

    // Aided-only row is excluded; singular SPL & unknown notes use singular 'point'; unknown noahSource falls back cleanly.
    const resSpl = analyzeUnaidedResults(makeVisit(), [
      makeRow({ id: 'a', slug: 'msr-aided', data: aidedOnlyAudg as Record<string, unknown> }),
      makeRow({
        id: 'b',
        slug: 'msr-spl-1',
        noahSource: 'legacy_unknown',
        observedAt: null,
        data: singularSpl as unknown as Record<string, unknown>,
      }),
    ])
    expect(resSpl.dto.providerMeta.noahSource).toBeNull()
    expect(resSpl.dto.providerMeta.withheldSplNote).toBe('1 point withheld (dB SPL).')
    expect(resSpl.dto.measuredDate).toBeNull()

    const resUnknown = analyzeUnaidedResults(makeVisit(), [
      makeRow({
        id: 'non-num-1',
        slug: 'msr-unk-1',
        observedAt: new Date('2026-11-30T15:00:00.000Z'),
        data: singularUnknown as unknown as Record<string, unknown>,
      }),
      makeRow({
        id: 'non-num-2',
        slug: 'msr-unk-2',
        observedAt: new Date('2026-11-30T15:00:00.000Z'),
        data: singularUnknown as unknown as Record<string, unknown>,
      }),
    ])
    expect(resUnknown.measureSlug).toBe('msr-unk-2')
    expect(resUnknown.dto.providerMeta.withheldSplNote).toBe(
      '1 point withheld (level unit not recognised).',
    )

    // Single non-speech frequency produces valid dB HL audiogram with unavailable ASI score (null).
    const singleLowFreq = makeAudg({ 125: 25 }, {})
    const lowFreqRes = analyzeUnaidedResults(makeVisit(), [
      makeRow({
        id: '900',
        slug: 'msr-125',
        data: singleLowFreq as unknown as Record<string, unknown>,
      }),
    ])
    expect(lowFreqRes.dto.audiogramAvailable).toBe(true)
    expect(lowFreqRes.dto.score).toBeNull()
  })
})
