import type { CdrPatientMeasure } from '../../../entities/CdrPatientMeasure'
import { isRecord } from './guards'
import { routeNoahClinicalDataType } from './noahExportTypeMap'
import type { NoahClinicalAction } from './noahClinicalAction'
import { extractEarSideFromNormalized, type EarSideKey } from './sunoEarSide'
import {
  isAidedHearingInstrumentCondition,
  projectAudgFromHimsa,
  projectRemsFromHimsa,
  projectSpchFromVendor,
  projectTympFromHimsa,
  projectUslgFromMetadata,
} from './sunoNoahHimsaProjections'
import {
  deriveMeasureEarSideFromAudg,
  enrichAudgFromPrivateBlob,
} from './sunoNoahPrivateAudiogramProjections'
import type { UnrecognizedTokenLog } from './stimulusSignalOutput'
import {
  buildSunoNoahActionSlimCapture,
  type SunoNoahActionSlimCapture,
} from './sunoNoahActionSlimCapture'
import { adaptSunoNoahAction } from './noahClinicalAction'
import { applyEhrTimestamps } from './sunoEhrTimestamps'

export type CdrPatientMeasurePartial = Partial<CdrPatientMeasure> & {
  ehrId: string
  classCode: string
  typeCode: string
  data: Record<string, unknown>
}

export type MeasureProjectionResult = {
  partial: CdrPatientMeasurePartial
  capture: SunoNoahActionSlimCapture
  observedAt: Date
  earSide: EarSideKey
} | null

function parseObservedAt(clinical: NoahClinicalAction): Date | null {
  return (
    clinical.actionDate ?? (clinical.sessionDate != null ? new Date(clinical.sessionDate) : null)
  )
}

function buildCaptureFromClinical(clinical: NoahClinicalAction): SunoNoahActionSlimCapture | null {
  return buildSunoNoahActionSlimCapture(
    {
      id: clinical.captureFields.id,
      action_id: clinical.captureFields.action_id,
      action_date: clinical.captureFields.action_date,
      action_description: clinical.actionDescription,
      data_type: clinical.captureFields.data_type,
      data_type_display: clinical.captureFields.data_type_display,
    },
    {
      session_id: clinical.captureFields.session_id,
      session_date: clinical.sessionDate,
      patient_id: clinical.captureFields.patient_id,
    },
    clinical.normalized,
    clinical.sourceUsed,
  )
}

export function buildMeasureCaptureFromClinicalAction(
  clinical: NoahClinicalAction,
): MeasureProjectionResult | null {
  const route = routeNoahClinicalDataType(
    { dataType: clinical.dataType, typeOfData: clinical.typeOfData },
    clinical.actionDescription,
    clinical.normalized,
  )
  if (route.target !== 'measure' || route.typeCode == null || route.classCode == null) {
    return null
  }

  const capture = buildCaptureFromClinical(clinical)
  if (capture == null) return null

  const observedAt = parseObservedAt(clinical)
  if (observedAt == null) return null

  const dataType = clinical.dataType ?? 0
  let earSide = extractEarSideFromNormalized(
    clinical.normalized,
    dataType,
    clinical.actionDescription,
  )
  let data: Record<string, unknown>
  let classCode = route.classCode

  switch (route.typeCode) {
    case 'AUDG': {
      const warnUnrecognized = (event: UnrecognizedTokenLog) => {
        if (event.field === 'Weber' || event.field === 'AdditionalMasking') {
          const count =
            event.shape === 'non-normal-status' ? ` omittedCount=${event.omittedCount}` : ''
          console.warn(`CDR NOAH unrecognized ${event.field} shape=${event.shape}${count}`)
          return
        }
        console.warn(`CDR NOAH unrecognized ${event.field} token=${event.token}`)
      }
      const himsaAudg =
        clinical.normalized != null
          ? projectAudgFromHimsa(clinical.normalized, earSide, warnUnrecognized)
          : null
      const enriched =
        clinical.rawSunoAction != null
          ? enrichAudgFromPrivateBlob(clinical.rawSunoAction, himsaAudg, warnUnrecognized)
          : { audg: himsaAudg, usedPrivate: false }
      addClinicalRejections(clinical, enriched.rejections)
      const { audg, usedPrivate } = enriched
      if (audg == null) return null
      if (usedPrivate) {
        capture.sourceUsed = 'private_blob'
      }
      const aided = audg.ears.some((e) =>
        isAidedHearingInstrumentCondition(e.hearingInstrumentCondition),
      )
      if (aided) classCode = 'VERI'
      data = audg
      earSide = deriveMeasureEarSideFromAudg(audg)
      break
    }
    case 'REMS': {
      const projected =
        clinical.normalized != null ? projectRemsFromHimsa(clinical.normalized, earSide) : null
      if (projected == null) return null
      data = projected
      break
    }
    case 'TYMP': {
      const projected =
        clinical.normalized != null ? projectTympFromHimsa(clinical.normalized, earSide) : null
      if (projected == null) return null
      data = projected
      break
    }
    case 'SPCH': {
      const quickSinRejections: NonNullable<NoahClinicalAction['rejections']> = []
      data = projectSpchFromVendor(
        clinical.normalized,
        earSide,
        clinical.actionDescription,
        quickSinRejections,
      )
      addClinicalRejections(clinical, quickSinRejections)
      break
    }
    case 'USLG':
      data = projectUslgFromMetadata(clinical.actionDescription, clinical.normalized)
      break
    default:
      return null
  }

  const partial: CdrPatientMeasurePartial = {
    ehrId: clinical.canonicalEhrId,
    classCode,
    typeCode: route.typeCode,
    data,
    dataSchemaVersion: 1,
    observedAt,
  }
  if (isRecord(clinical.rawSunoAction)) {
    applyEhrTimestamps(clinical.rawSunoAction, partial)
  }

  return {
    partial,
    capture,
    observedAt,
    earSide,
  }
}

function addClinicalRejections(
  clinical: NoahClinicalAction,
  extra: NoahClinicalAction['rejections'],
): void {
  if (extra == null || extra.length === 0) return
  const current = clinical.rejections ?? []
  for (const rejection of extra) {
    const seen = current.some(
      (row) => row.reason === rejection.reason && row.byteSize === rejection.byteSize,
    )
    if (!seen) current.push(rejection)
  }
  clinical.rejections = current
}

/** @deprecated Prefer `buildMeasureCaptureFromClinicalAction` with `adaptSunoNoahAction`. */
export function buildMeasureCaptureFromNoahAction(
  action: unknown,
  session: unknown,
  patientEhrId: string,
  decodeTimeoutMs?: number,
): MeasureProjectionResult | null {
  const clinical = adaptSunoNoahAction(action, session, patientEhrId, decodeTimeoutMs)
  if (clinical == null) return null
  return buildMeasureCaptureFromClinicalAction(clinical)
}
