import { describe, expect, it } from 'vitest'
import {
  p02ScreenDataSchema,
  p02WallViewModelSchema,
  unaidedResultsCounselingDtoSchema,
  unaidedResultsScoreSchema,
} from '../unaidedResults.js'

function makeSampleDto() {
  return {
    measuredOnVisitDate: true,
    measuredDate: '2026-11-30',
    audiogramAvailable: true,
    splWithheld: false,
    score: {
      kind: 'asi' as const,
      value: 68,
      scaleMax: 100 as const,
      wallLabel: 'Your Speech Access Score' as const,
    },
    perEarImpact: [
      { ear: 'left' as const, severityLabel: 'Mild' as const },
      { ear: 'right' as const, severityLabel: 'Moderate' as const },
    ],
    providerMeta: {
      measureSlug: 'm'.repeat(24),
      noahSource: 'noah_es_api' as const,
      perEarClinical: {
        left: {
          pta4DbHl: 33.75,
          severityLabel: 'Mild' as const,
          asiPercent: 70,
          strictSiiPercent: 64,
          coverage: 1,
        },
        right: {
          pta4DbHl: 48.75,
          severityLabel: 'Moderate' as const,
          asiPercent: 58,
          strictSiiPercent: 52,
          coverage: 1,
        },
      },
      binauralAsiPercent: 68,
      binauralStrictSiiPercent: 62,
      binauralCoverage: 1,
      asymmetryFlag: null,
      withheldSplCount: 0,
      withheldUnknownUnitCount: 0,
      withheldSplNote: null,
      intakeChiefConcern: null,
      asiIssues: [],
    },
  }
}

describe('QVR-224-AC2 & QVR-224-AC4: unaided results DTO and strict P02 wall schemas', () => {
  it('accepts valid ASI and HearNumber discriminated union variants and rejects mismatched labels (AC2)', () => {
    expect(
      unaidedResultsScoreSchema.safeParse({
        kind: 'asi',
        value: 74,
        scaleMax: 100,
        wallLabel: 'Your Speech Access Score',
      }).success,
    ).toBe(true)

    expect(
      unaidedResultsScoreSchema.safeParse({
        kind: 'hear_number',
        value: 84,
        scaleMax: 100,
        wallLabel: 'Your HearNumber',
        formulaVersion: 'v1',
      }).success,
    ).toBe(true)

    expect(
      unaidedResultsScoreSchema.safeParse({
        kind: 'asi',
        value: 70,
        scaleMax: 100,
        wallLabel: 'Your HearNumber',
      }).success,
    ).toBe(false)

    expect(
      unaidedResultsScoreSchema.safeParse({
        kind: 'hear_number',
        value: 84,
        scaleMax: 100,
        wallLabel: 'Your Speech Access Score',
        formulaVersion: 'v1',
      }).success,
    ).toBe(false)
  })

  it('rejects top-level and nested extra keys on p02WallViewModelSchema (BH224P-1)', () => {
    const validVm = {
      readiness: 'ready',
      score: {
        kind: 'asi',
        value: 64,
        scaleMax: 100,
        wallLabel: 'Your Speech Access Score',
      },
      perEarImpact: [
        { ear: 'left', severityLabel: 'Mild' },
        { ear: 'right', severityLabel: null },
      ],
      olderResultBanner: 'Results from March 2025',
      footer: 'Next steps with your provider',
    }
    expect(p02WallViewModelSchema.safeParse(validVm).success).toBe(true)

    // Top-level extra key
    expect(p02WallViewModelSchema.safeParse({ ...validVm, target: 80 }).success).toBe(false)
    expect(
      p02WallViewModelSchema.safeParse({ ...validVm, referralRemovedReason: 'entered_in_error' })
        .success,
    ).toBe(false)

    // Nested extra key inside perEarImpact item (BH224P-1)
    expect(
      p02WallViewModelSchema.safeParse({
        ...validVm,
        perEarImpact: [{ ear: 'left', severityLabel: 'Mild', pta4DbHl: 32 }],
      }).success,
    ).toBe(false)

    // Nested extra key inside score variant (BH224P-1)
    expect(
      p02WallViewModelSchema.safeParse({
        ...validVm,
        score: { ...validVm.score, target: 80 },
      }).success,
    ).toBe(false)
  })

  it('requires month-and-year-only olderResultBanner and rejects any day of month (BH224P-2)', () => {
    const baseVm = {
      readiness: 'ready',
      score: {
        kind: 'asi',
        value: 64,
        scaleMax: 100,
        wallLabel: 'Your Speech Access Score',
      },
      perEarImpact: [],
      footer: 'Next steps with your provider',
    }

    expect(
      p02WallViewModelSchema.safeParse({ ...baseVm, olderResultBanner: 'Results from March 2025' })
        .success,
    ).toBe(true)
    expect(
      p02WallViewModelSchema.safeParse({
        ...baseVm,
        olderResultBanner: 'Results from December 2025',
      }).success,
    ).toBe(true)
    expect(
      p02WallViewModelSchema.safeParse({
        ...baseVm,
        olderResultBanner: 'Results from March 14, 2025',
      }).success,
    ).toBe(false)
    expect(
      p02WallViewModelSchema.safeParse({ ...baseVm, olderResultBanner: 'Results from 2025-03-14' })
        .success,
    ).toBe(false)
  })

  it('validates UnaidedResultsCounselingDto and P02ScreenData strictly and rejects workspace edit fields', () => {
    const dto = makeSampleDto()
    expect(unaidedResultsCounselingDtoSchema.safeParse(dto).success).toBe(true)
    expect(
      p02ScreenDataSchema.safeParse({ results: dto, presentEarlierAudiogram: false }).success,
    ).toBe(true)

    // Bob d8047d9a #1: hasLaterVisitTakenPlace must never live on the results DTO
    expect(
      unaidedResultsCounselingDtoSchema.safeParse({ ...dto, hasLaterVisitTakenPlace: false })
        .success,
    ).toBe(false)
    expect(
      unaidedResultsCounselingDtoSchema.safeParse({
        ...dto,
        providerMeta: { ...dto.providerMeta, hasLaterVisitTakenPlace: false },
      }).success,
    ).toBe(false)
  })
})
