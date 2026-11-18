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
import { applySplConversion } from '../../audiogram/splConversion/applySplConversion'
import { getActiveAudgReferenceTable } from '../../audiogram/splConversion/referenceTable'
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
        console.warn(`CDR NOAH unrecognized ${event.field} token=${event.token}`)
      }
      const himsaAudg =
        clinical.normalized != null
          ? projectAudgFromHimsa(clinical.normalized, earSide, warnUnrecognized)
          : null
      const { audg, usedPrivate } =
        clinical.rawSunoAction != null
          ? enrichAudgFromPrivateBlob(clinical.rawSunoAction, himsaAudg, warnUnrecognized)
          : { audg: himsaAudg, usedPrivate: false }
      if (audg == null) return null
      if (usedPrivate) {
        capture.sourceUsed = 'private_blob'
      }
      const convertedAudg = applySplConversion(audg, getActiveAudgReferenceTable())
      const aided = convertedAudg.ears.some((e) =>
        isAidedHearingInstrumentCondition(e.hearingInstrumentCondition),
      )
      if (aided) classCode = 'VERI'
      data = convertedAudg
      earSide = deriveMeasureEarSideFromAudg(convertedAudg)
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
    case 'SPCH':
      data = projectSpchFromVendor(clinical.normalized, earSide, clinical.actionDescription)
      break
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
