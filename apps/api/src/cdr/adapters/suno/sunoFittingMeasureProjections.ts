import { routeNoahClinicalDataType } from './noahExportTypeMap'
import type { NoahClinicalAction } from './noahClinicalAction'
import {
  buildSunoNoahActionSlimCapture,
  type SunoNoahActionSlimCapture,
} from './sunoNoahActionSlimCapture'
import { fitgMeasureEhrId, projectFitgFromNormalized } from './sunoNoahFittingProjections'
import { adaptSunoNoahAction } from './noahClinicalAction'
import type { CdrPatientMeasurePartial } from './sunoPatientMeasureProjections'
import type { EarSideKey } from './sunoEarSide'

export type FittingMeasureProjectionResult = {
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

export function buildFittingMeasureFromClinicalAction(
  clinical: NoahClinicalAction,
): FittingMeasureProjectionResult | null {
  const route = routeNoahClinicalDataType(
    { dataType: clinical.dataType, typeOfData: clinical.typeOfData },
    clinical.actionDescription,
    clinical.normalized,
  )
  if (route.target !== 'device') return null

  const dataType = clinical.dataType
  if (dataType == null) return null

  const fitg = projectFitgFromNormalized(clinical.normalized, dataType, clinical.actionDescription)
  if (fitg == null) return null

  const capture = buildSunoNoahActionSlimCapture(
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
  if (capture == null) return null

  const observedAt = parseObservedAt(clinical)
  if (observedAt == null) return null

  return {
    partial: {
      ehrId: fitgMeasureEhrId(clinical.canonicalEhrId),
      classCode: 'VERI',
      typeCode: 'FITG',
      data: fitg,
      dataSchemaVersion: 1,
      observedAt,
    },
    capture,
    observedAt,
    earSide: fitg.earSide,
  }
}

export function buildFittingMeasureFromNoahAction(
  action: unknown,
  session: unknown,
  patientEhrId: string,
  decodeTimeoutMs?: number,
): FittingMeasureProjectionResult | null {
  const clinical = adaptSunoNoahAction(action, session, patientEhrId, decodeTimeoutMs)
  if (clinical == null) return null
  return buildFittingMeasureFromClinicalAction(clinical)
}
