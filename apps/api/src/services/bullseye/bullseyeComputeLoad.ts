import type { DataSource } from 'typeorm'
import { IsNull } from 'typeorm'
import { activeMeasureSql } from '../cdr/activeMeasure'
import { resolveChartPatient } from '../cdr/activePatient'
import type { BullseyePreviewResponse, BullseyeTargetProvenance } from '@quiver/types'

import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { remsDataV1Schema } from '../../cdr/adapters/suno/sunoNoahHimsaProjections'
import { selectRemsInNoahSession } from './selectRemsInNoahSession'
import { BULLSEYE_FREQUENCIES, BULLSEYE_INPUT_LEVEL_DB_SPL } from './bullseyeConfig'
import { buildBullseyeIssues, canComputeBullseye } from './bullseyeDiagnostics'
import {
  extractBullseyeMeasurements,
  remsHasTargetGains,
  resolveRemsWithTargetFallback,
  selectedMeasuresLackTargets,
  toAudiogramConvertedMap,
  toEarFreqMap,
  type BullseyeExtractedMeasurements,
  type RemMeasureRef,
} from './bullseyeMeasureExtract'

export type BullseyeLoadParams = {
  orgId: number
  patientSlug: string
  audgMeasureSlug: string
  remsMeasureSlug: string
}

/** Preview before the controller attaches the platform chart. */
export type BullseyePreviewDraft = Omit<BullseyePreviewResponse, 'chart'>

export type BullseyeLoadResult =
  | { ok: false; status: number; title: string; detail?: string }
  | {
      ok: true
      measurements: BullseyeExtractedMeasurements | null
      preview: BullseyePreviewDraft
    }

function emptyMeasurementMaps(): BullseyePreviewResponse['measurements'] {
  const side = (): Record<string, number | null> => {
    const out: Record<string, number | null> = {}
    for (const freq of BULLSEYE_FREQUENCIES) {
      out[String(freq)] = null
    }
    return out
  }
  return {
    audiogram: { left: side(), right: side() },
    targetRem: { left: side(), right: side() },
    actualRem: { left: side(), right: side() },
    reugGain: { left: side(), right: side() },
    reagGain: { left: side(), right: side() },
    reurSpl: { left: side(), right: side() },
    rearSpl: { left: side(), right: side() },
  }
}

function toPreviewResponse(
  measurements: BullseyeExtractedMeasurements | null,
  stillMissingTargets: boolean,
  targetProvenance?: BullseyeTargetProvenance,
): BullseyePreviewDraft {
  const issues = buildBullseyeIssues(measurements, stillMissingTargets)
  return {
    inputLevelDbSpl: measurements?.signalLevelDbSpl ?? BULLSEYE_INPUT_LEVEL_DB_SPL,
    targetRemUnit: 'gain',
    frequencies: [...BULLSEYE_FREQUENCIES],
    measurements:
      measurements != null
        ? {
            audiogram: toEarFreqMap(measurements.audiogram),
            targetRem: toEarFreqMap(measurements.targetRem),
            actualRem: toEarFreqMap(measurements.actualRem),
            reugGain: toEarFreqMap(measurements.reugGain),
            reagGain: toEarFreqMap(measurements.reagGain),
            reurSpl: toEarFreqMap(measurements.reurSpl),
            rearSpl: toEarFreqMap(measurements.rearSpl),
            ...(toAudiogramConvertedMap(measurements.audiogramConverted) != null
              ? { audiogramConverted: toAudiogramConvertedMap(measurements.audiogramConverted) }
              : {}),
          }
        : emptyMeasurementMaps(),
    targetProvenance,
    issues,
    canCompute: canComputeBullseye(issues, measurements),
  }
}

export async function loadBullseyeMeasureContext(
  dataSource: DataSource,
  params: BullseyeLoadParams,
): Promise<BullseyeLoadResult> {
  const patient = await resolveChartPatient(dataSource, params.orgId, params.patientSlug)
  if (patient == null) {
    return { ok: false, status: 404, title: 'Patient not found' }
  }

  const measureRepo = dataSource.getRepository(CdrPatientMeasure)
  const audgMeasure = await measureRepo
    .createQueryBuilder('measure')
    .where('measure.slug = :slug', { slug: params.audgMeasureSlug })
    .andWhere('measure.patientId = :patientId', { patientId: patient.id })
    .andWhere('measure.orgId = :orgId', { orgId: params.orgId })
    .andWhere(activeMeasureSql('measure'))
    .getOne()
  const remsMeasure = await measureRepo
    .createQueryBuilder('measure')
    .where('measure.slug = :slug', { slug: params.remsMeasureSlug })
    .andWhere('measure.patientId = :patientId', { patientId: patient.id })
    .andWhere('measure.orgId = :orgId', { orgId: params.orgId })
    .andWhere(activeMeasureSql('measure'))
    .getOne()

  if (audgMeasure == null) {
    return { ok: false, status: 404, title: 'Audiogram measure not found' }
  }
  if (remsMeasure == null) {
    return { ok: false, status: 404, title: 'REM measure not found' }
  }
  if (audgMeasure.typeCode !== 'AUDG') {
    return { ok: false, status: 400, title: 'Selected measure is not an audiogram' }
  }
  if (remsMeasure.typeCode !== 'REMS') {
    return { ok: false, status: 400, title: 'Selected measure is not a REM measure' }
  }

  const selectedRemMeasures: CdrPatientMeasure[] = [remsMeasure]
  if (remsMeasure.visitId != null) {
    const siblingRems = await measureRepo.find({
      where: {
        patientId: patient.id,
        orgId: params.orgId,
        typeCode: 'REMS',
        visitId: remsMeasure.visitId,
        deactivatedAt: IsNull(),
      },
    })

    selectedRemMeasures.push(...selectRemsInNoahSession(remsMeasure, siblingRems))
  }

  const toMeasureRef = (m: CdrPatientMeasure): RemMeasureRef => ({
    slug: m.slug,
    observedAt: m.observedAt,
    data: m.data,
  })

  const selectedRefs = selectedRemMeasures.map(toMeasureRef)
  let remsDataList: unknown[]
  let targetProvenance: BullseyeTargetProvenance | undefined
  let stillMissingTargets = false

  if (selectedMeasuresLackTargets(selectedRefs)) {
    const allRemMeasures = await measureRepo.find({
      where: {
        patientId: patient.id,
        orgId: params.orgId,
        typeCode: 'REMS',
        deactivatedAt: IsNull(),
      },
      order: { observedAt: 'DESC' },
    })
    const allRefs = allRemMeasures.filter((m) => m.data != null).map(toMeasureRef)
    const resolved = resolveRemsWithTargetFallback({
      audgObservedAt: audgMeasure.observedAt,
      selectedMeasures: selectedRefs,
      allPatientRemMeasures: allRefs,
    })
    remsDataList = resolved.remsDataList
    targetProvenance = resolved.targetProvenance
    stillMissingTargets = remsDataList.some((data) => {
      const parsed = remsDataV1Schema.safeParse(data)
      return parsed.success && !remsHasTargetGains(parsed.data)
    })
  } else {
    remsDataList = selectedRefs.map((m) => m.data)
  }

  const measurements = extractBullseyeMeasurements(audgMeasure.data, remsDataList, {
    targetProvenance,
  })

  return {
    ok: true,
    measurements,
    preview: toPreviewResponse(measurements, stillMissingTargets, targetProvenance),
  }
}
