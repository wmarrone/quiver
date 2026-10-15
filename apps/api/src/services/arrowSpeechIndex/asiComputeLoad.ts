import type { DataSource } from 'typeorm'
import { IsNull } from 'typeorm'
import { activeMeasureSql } from '../cdr/activeMeasure'
import { resolveChartPatient } from '../cdr/activePatient'
import type { ArrowSpeechIndexPreviewResponse } from '@quiver/types'

import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { remsDataV1Schema } from '../../cdr/adapters/suno/sunoNoahHimsaProjections'
import { selectRemsInNoahSession } from '../bullseye/selectRemsInNoahSession'
import { buildAsiPreviewResponse } from './asiDiagnostics'
import {
  extractAsiMeasurements,
  remsHasTargetGains,
  resolveRemsWithTargetFallback,
  selectedMeasuresLackTargets,
  type RemMeasureRef,
} from './asiMeasureExtract'
import type { AsiExtractedMeasurements } from './asiEngine'

export type AsiLoadParams = {
  orgId: number
  patientSlug: string
  audgMeasureSlug: string
  remsMeasureSlug: string
}

export type AsiLoadResult =
  | { ok: false; status: number; title: string; detail?: string }
  | {
      ok: true
      measurements: AsiExtractedMeasurements
      preview: ArrowSpeechIndexPreviewResponse
    }

export async function loadAsiMeasureContext(
  dataSource: DataSource,
  params: AsiLoadParams,
): Promise<AsiLoadResult> {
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
  let targetProvenance: ArrowSpeechIndexPreviewResponse['targetProvenance']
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

  const measurements = extractAsiMeasurements(audgMeasure.data, remsDataList, {
    targetProvenance,
  })

  const preview = buildAsiPreviewResponse({
    measurements,
    stillMissingTargets,
    targetProvenance,
  })

  return { ok: true, measurements, preview }
}
