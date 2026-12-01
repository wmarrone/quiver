import {
  FOUR_FREQUENCY_PTA_HZ,
  audgDataV1Schema,
  classifyAudiogramSeverity,
  hearingLevelDb,
  isAcScoringEar,
  isAidedHearingInstrumentCondition,
  isNoResponseStatus,
  isToneThreshold,
  toneThresholdPoints,
  unaidedResultsCounselingDtoSchema,
  type AudgDataV1,
  type AudiogramSeverityLabel,
  type UnaidedResultsCounselingDto,
  type UnaidedResultsEarClinical,
} from '@quiver/types'
import { buildAsiPreviewResponse } from '../arrowSpeechIndex/asiDiagnostics'
import { computeArrowSpeechIndex } from '../arrowSpeechIndex/asiEngine'
import { extractAsiMeasurements } from '../arrowSpeechIndex/asiMeasureExtract'
import { noahSourceRank, parseStoredNoahSource } from '../cdr/noahMeasureSourceRank'
import { calendarDateInZone, resolveCivilTimeZone } from '../time/civilDate'
import type {
  UnaidedResultsAudiogramMeasureRow,
  UnaidedResultsVisitContext,
} from './unaidedResultsStore'

/**
 * Provider-only clinical asymmetry threshold (dB HL).
 * Unconfigured until clinical SME sign-off (QVR-224 / FLO224-7) — never invent a number.
 */
export const UNAIDED_RESULTS_ASYMMETRY_THRESHOLD_DB_HL: number | null = null

export interface UnaidedResultsAnalysisOptions {
  asymmetryThresholdDbHl?: number | null
}

export interface AnalyzedUnaidedResults {
  measureSlug: string | null
  dto: UnaidedResultsCounselingDto
}

type ParsedCandidate = {
  row: UnaidedResultsAudiogramMeasureRow
  unaidedAudg: AudgDataV1
  measuredDate: string | null
  measuredOnVisitDate: boolean
  hasValidDbHl: boolean
  withheldSplCount: number
  withheldUnknownUnitCount: number
  priority: number
  observedAtMs: number
  sourceRank: number
}

function safeSourceRank(noahSource: string): {
  rank: number
  normalized: 'noah_es_api' | 'noah_kb_export' | 'suno_api' | null
} {
  try {
    const parsed = parseStoredNoahSource(noahSource)
    return { rank: noahSourceRank(parsed), normalized: parsed }
  } catch {
    return { rank: 0, normalized: null }
  }
}

function compareMeasureIdDesc(aId: string, bId: string): number {
  try {
    const a = BigInt(aId)
    const b = BigInt(bId)
    if (b > a) return 1
    if (b < a) return -1
    return 0
  } catch {
    return bId.localeCompare(aId)
  }
}

function filterUnaidedAudg(audg: AudgDataV1): AudgDataV1 {
  return {
    ...audg,
    ears: audg.ears.filter(
      (ear) => !isAidedHearingInstrumentCondition(ear.hearingInstrumentCondition),
    ),
  }
}

function inspectUnaidedAudg(unaidedAudg: AudgDataV1): {
  hasValidDbHl: boolean
  withheldSplCount: number
  withheldUnknownUnitCount: number
} {
  let hasValidDbHl = false
  let withheldSplCount = 0
  let withheldUnknownUnitCount = 0

  for (const ear of unaidedAudg.ears) {
    if (isAcScoringEar(ear)) {
      for (const pt of toneThresholdPoints(ear.tonePoints)) {
        if (hearingLevelDb(pt) != null) {
          hasValidDbHl = true
        }
      }
    }
    for (const pt of ear.tonePoints) {
      if (!Number.isFinite(pt.frequencyHz) || pt.frequencyHz <= 0) continue
      if (pt.levelDb == null || !Number.isFinite(pt.levelDb)) continue
      if (hearingLevelDb(pt) != null) continue
      if (pt.levelUnit === 'spl') withheldSplCount += 1
      else if (pt.levelUnit === 'unknown') withheldUnknownUnitCount += 1
    }
  }

  return { hasValidDbHl, withheldSplCount, withheldUnknownUnitCount }
}

function formatWithheldSplNote(spl: number, unknown: number): string | null {
  const parts: string[] = []
  if (spl > 0) {
    parts.push(`${spl} ${spl === 1 ? 'point' : 'points'} withheld (dB SPL)`)
  }
  if (unknown > 0) {
    parts.push(
      `${unknown} ${unknown === 1 ? 'point' : 'points'} withheld (level unit not recognised)`,
    )
  }
  return parts.length > 0 ? `${parts.join('. ')}.` : null
}

function selectAudiogramForVisit(
  visit: UnaidedResultsVisitContext,
  measures: readonly UnaidedResultsAudiogramMeasureRow[],
): ParsedCandidate | null {
  const timeZone = resolveCivilTimeZone(visit.timeZone)
  const candidates: ParsedCandidate[] = []

  for (const row of measures) {
    const parsed = audgDataV1Schema.safeParse(row.data)
    if (!parsed.success) continue

    const measuredDate =
      row.observedAt != null && !Number.isNaN(row.observedAt.getTime())
        ? calendarDateInZone(row.observedAt, timeZone)
        : null

    // Never select an audiogram dated strictly after a historical visit (Flo Q5).
    if (visit.visitDate != null && measuredDate != null && measuredDate > visit.visitDate) {
      continue
    }

    const unaidedAudg = filterUnaidedAudg(parsed.data)
    const { hasValidDbHl, withheldSplCount, withheldUnknownUnitCount } =
      inspectUnaidedAudg(unaidedAudg)
    const hasWithheld = withheldSplCount > 0 || withheldUnknownUnitCount > 0
    if (!hasValidDbHl && !hasWithheld) continue

    const measuredOnVisitDate =
      visit.visitDate != null && measuredDate != null && measuredDate === visit.visitDate
    const priority = hasValidDbHl ? (measuredOnVisitDate ? 3 : 2) : 1
    const observedAtMs =
      row.observedAt != null && !Number.isNaN(row.observedAt.getTime())
        ? row.observedAt.getTime()
        : Number.NEGATIVE_INFINITY

    candidates.push({
      row,
      unaidedAudg,
      measuredDate,
      measuredOnVisitDate,
      hasValidDbHl,
      withheldSplCount,
      withheldUnknownUnitCount,
      priority,
      observedAtMs,
      sourceRank: safeSourceRank(row.noahSource).rank,
    })
  }

  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority
    if (b.observedAtMs !== a.observedAtMs) return b.observedAtMs - a.observedAtMs
    if (b.sourceRank !== a.sourceRank) return b.sourceRank - a.sourceRank
    return compareMeasureIdDesc(a.row.id, b.row.id)
  })

  return candidates[0] ?? null
}

/**
 * Per-ear 4-frequency PTA (`500, 1000, 2000, 4000 Hz`) — interim rule (Bob #3, FLO224P-2):
 * any missing frequency, withheld SPL/unknown point, or `NoResponse` yields `null` rather than
 * a partial average until clinical SME sign-off (FLO224-7).
 */
function computeStrictEarPta4(
  unaidedAudg: AudgDataV1,
  side: 'left' | 'right',
): { pta4DbHl: number | null; severityLabel: AudiogramSeverityLabel | null } {
  const byFreq = new Map<number, number>()
  const acEars = unaidedAudg.ears.filter(
    (ear) =>
      isAcScoringEar(ear) &&
      !isAidedHearingInstrumentCondition(ear.hearingInstrumentCondition) &&
      ear.earSide === side,
  )

  for (const ear of acEars) {
    for (const pt of ear.tonePoints) {
      if (!isToneThreshold(pt.status) || isNoResponseStatus(pt.status)) continue
      const dbHl = hearingLevelDb(pt)
      if (dbHl == null) continue
      byFreq.set(pt.frequencyHz, dbHl)
    }
  }

  let sum = 0
  for (const hz of FOUR_FREQUENCY_PTA_HZ) {
    const val = byFreq.get(hz)
    if (val == null) {
      return { pta4DbHl: null, severityLabel: null }
    }
    sum += val
  }

  const pta4DbHl = sum / FOUR_FREQUENCY_PTA_HZ.length
  return {
    pta4DbHl,
    severityLabel: classifyAudiogramSeverity(pta4DbHl),
  }
}

function emptyEarClinical(): UnaidedResultsEarClinical {
  return {
    pta4DbHl: null,
    severityLabel: null,
    asiPercent: null,
    strictSiiPercent: null,
    coverage: 0,
  }
}

function computeAsymmetryFlag(
  leftPta4: number | null,
  rightPta4: number | null,
  thresholdDbHl: number | null,
): boolean | null {
  if (thresholdDbHl == null || !Number.isFinite(thresholdDbHl)) return null
  if (leftPta4 == null || rightPta4 == null) return null
  return Math.abs(leftPta4 - rightPta4) >= thresholdDbHl
}

function buildEmptyUnaidedDto(overrides: {
  measuredOnVisitDate: boolean
  measuredDate: string | null
  splWithheld: boolean
  measureSlug: string | null
  noahSource: 'noah_es_api' | 'noah_kb_export' | 'suno_api' | null
  withheldSplCount: number
  withheldUnknownUnitCount: number
  withheldSplNote: string | null
}): UnaidedResultsCounselingDto {
  return unaidedResultsCounselingDtoSchema.parse({
    measuredOnVisitDate: overrides.measuredOnVisitDate,
    measuredDate: overrides.measuredDate,
    audiogramAvailable: false,
    splWithheld: overrides.splWithheld,
    score: null,
    perEarImpact: [],
    providerMeta: {
      measureSlug: overrides.measureSlug,
      noahSource: overrides.noahSource,
      perEarClinical: { left: emptyEarClinical(), right: emptyEarClinical() },
      binauralAsiPercent: null,
      binauralStrictSiiPercent: null,
      binauralCoverage: 0,
      asymmetryFlag: null,
      withheldSplCount: overrides.withheldSplCount,
      withheldUnknownUnitCount: overrides.withheldUnknownUnitCount,
      withheldSplNote: overrides.withheldSplNote,
      intakeChiefConcern: null,
      asiIssues: [],
    },
  })
}

function buildValidUnaidedDto(
  selected: ParsedCandidate,
  noahSource: 'noah_es_api' | 'noah_kb_export' | 'suno_api' | null,
  splWithheld: boolean,
  withheldSplNote: string | null,
  thresholdDbHl: number | null,
): UnaidedResultsCounselingDto {
  // Call existing server-side asiEngine directly; discard aidedToTarget and actualAided (Bob L1).
  const measurements = extractAsiMeasurements(selected.unaidedAudg, [])
  const preview = buildAsiPreviewResponse({ measurements, stillMissingTargets: false })
  const computed = computeArrowSpeechIndex({ measurements, preview })
  const unaided = computed.conditions.unaided

  const leftPta = computeStrictEarPta4(selected.unaidedAudg, 'left')
  const rightPta = computeStrictEarPta4(selected.unaidedAudg, 'right')

  const score =
    unaided.available && unaided.binaural.percent != null
      ? {
          kind: 'asi' as const,
          value: unaided.binaural.percent,
          scaleMax: 100 as const,
          wallLabel: 'Your Speech Access Score' as const,
        }
      : null

  const asiIssues = preview.issues
    .filter(
      (issue) =>
        issue.condition === 'unaided' ||
        (issue.condition == null && issue.code !== 'cross_level_stimulus'),
    )
    .map((issue) => ({ code: issue.code, severity: issue.severity, message: issue.message }))

  return unaidedResultsCounselingDtoSchema.parse({
    measuredOnVisitDate: selected.measuredOnVisitDate,
    measuredDate: selected.measuredDate,
    audiogramAvailable: true,
    splWithheld,
    score,
    perEarImpact: [
      { ear: 'left', severityLabel: leftPta.severityLabel },
      { ear: 'right', severityLabel: rightPta.severityLabel },
    ],
    providerMeta: {
      measureSlug: selected.row.slug,
      noahSource,
      perEarClinical: {
        left: {
          pta4DbHl: leftPta.pta4DbHl,
          severityLabel: leftPta.severityLabel,
          asiPercent: unaided.perEar.left.percent,
          strictSiiPercent: unaided.perEar.left.strictSiiPercent,
          coverage: unaided.perEar.left.coverage,
        },
        right: {
          pta4DbHl: rightPta.pta4DbHl,
          severityLabel: rightPta.severityLabel,
          asiPercent: unaided.perEar.right.percent,
          strictSiiPercent: unaided.perEar.right.strictSiiPercent,
          coverage: unaided.perEar.right.coverage,
        },
      },
      binauralAsiPercent: unaided.binaural.percent,
      binauralStrictSiiPercent: unaided.binaural.strictSiiPercent,
      binauralCoverage: unaided.binaural.coverage,
      asymmetryFlag: computeAsymmetryFlag(leftPta.pta4DbHl, rightPta.pta4DbHl, thresholdDbHl),
      withheldSplCount: selected.withheldSplCount,
      withheldUnknownUnitCount: selected.withheldUnknownUnitCount,
      withheldSplNote,
      intakeChiefConcern: null,
      asiIssues,
    },
  })
}

export function analyzeUnaidedResults(
  visit: UnaidedResultsVisitContext,
  measures: readonly UnaidedResultsAudiogramMeasureRow[],
  options: UnaidedResultsAnalysisOptions = {},
): AnalyzedUnaidedResults {
  const thresholdDbHl =
    options.asymmetryThresholdDbHl === undefined
      ? UNAIDED_RESULTS_ASYMMETRY_THRESHOLD_DB_HL
      : options.asymmetryThresholdDbHl

  const selected = selectAudiogramForVisit(visit, measures)

  if (selected == null) {
    return {
      measureSlug: null,
      dto: buildEmptyUnaidedDto({
        measuredOnVisitDate: false,
        measuredDate: null,
        splWithheld: false,
        measureSlug: null,
        noahSource: null,
        withheldSplCount: 0,
        withheldUnknownUnitCount: 0,
        withheldSplNote: null,
      }),
    }
  }

  const { normalized: noahSource } = safeSourceRank(selected.row.noahSource)
  const splWithheld = selected.withheldSplCount > 0 || selected.withheldUnknownUnitCount > 0
  const withheldSplNote = formatWithheldSplNote(
    selected.withheldSplCount,
    selected.withheldUnknownUnitCount,
  )

  if (!selected.hasValidDbHl) {
    return {
      measureSlug: selected.row.slug,
      dto: buildEmptyUnaidedDto({
        measuredOnVisitDate: selected.measuredOnVisitDate,
        measuredDate: selected.measuredDate,
        splWithheld,
        measureSlug: selected.row.slug,
        noahSource,
        withheldSplCount: selected.withheldSplCount,
        withheldUnknownUnitCount: selected.withheldUnknownUnitCount,
        withheldSplNote,
      }),
    }
  }

  return {
    measureSlug: selected.row.slug,
    dto: buildValidUnaidedDto(selected, noahSource, splWithheld, withheldSplNote, thresholdDbHl),
  }
}
