import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import type { ArrowSpeechIndexPreviewResponse } from '@quiver/types'

import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { remsDataV1Schema } from '../../cdr/adapters/suno/sunoNoahHimsaProjections'
import { noahSessionIdFromCapturePayload } from '../bullseye/noahSessionFromCapture'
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
  const patient = await dataSource.getRepository(CdrPatient).findOne({
    where: { slug: params.patientSlug, orgId: params.orgId },
  })
  if (patient == null) {
    return { ok: false, status: 404, title: 'Patient not found' }
  }

  const measureRepo = dataSource.getRepository(CdrPatientMeasure)
  const audgMeasure = await measureRepo.findOne({
    where: { slug: params.audgMeasureSlug, patientId: patient.id, orgId: params.orgId },
  })
  const remsMeasure = await measureRepo.findOne({
    where: { slug: params.remsMeasureSlug, patientId: patient.id, orgId: params.orgId },
  })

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
      },
    })

    const captureRepo = dataSource.getRepository(CdrSourceCapture)
    const captureIds = [
      remsMeasure.sourceCaptureId,
      ...siblingRems.map((m) => m.sourceCaptureId),
    ].filter((id): id is string => id != null)
    const captures =
      captureIds.length > 0 ? await captureRepo.find({ where: { id: In(captureIds) } }) : []
    const sessionByCaptureId = new Map(
      captures.map((c) => [c.id, noahSessionIdFromCapturePayload(c.rawPayload)]),
    )
    const selectedSessionId =
      remsMeasure.sourceCaptureId != null
        ? (sessionByCaptureId.get(remsMeasure.sourceCaptureId) ?? null)
        : null

    for (const m of siblingRems) {
      if (m.slug === remsMeasure.slug || m.data == null) continue
      if (selectedSessionId != null) {
        const siblingSessionId =
          m.sourceCaptureId != null ? (sessionByCaptureId.get(m.sourceCaptureId) ?? null) : null
        if (siblingSessionId !== selectedSessionId) continue
      }
      selectedRemMeasures.push(m)
    }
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
