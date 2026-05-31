import { routeSunoNoahDataType } from './sunoNoahDataTypeMap'
import {
  buildSunoNoahActionSlimCapture,
  buildSunoNoahSessionMeta,
  type SunoNoahActionSlimCapture,
} from './sunoNoahActionSlimCapture'
import { fitgMeasureEhrId, projectFitgFromNormalized } from './sunoNoahFittingProjections'
import { isRecord } from './guards'
import {
  decodeSunoNoahAction,
  extractSunoNoahActionDate,
  extractSunoNoahActionId,
  extractSunoNoahDataType,
} from './sunoNoahXmlDecode'
import type { CdrPatientMeasurePartial } from './sunoPatientMeasureProjections'
import type { EarSideKey } from './sunoEarSide'

export type FittingMeasureProjectionResult = {
  partial: CdrPatientMeasurePartial
  capture: SunoNoahActionSlimCapture
  observedAt: Date
  earSide: EarSideKey
} | null

function parseObservedAt(
  action: unknown,
  sessionMeta: { session_date: string | null },
): Date | null {
  return (
    extractSunoNoahActionDate(action) ??
    (sessionMeta.session_date != null ? new Date(sessionMeta.session_date) : null)
  )
}

export function buildFittingMeasureFromNoahAction(
  action: unknown,
  session: unknown,
  patientEhrId: string,
  decodeTimeoutMs?: number,
): FittingMeasureProjectionResult | null {
  const dataType = extractSunoNoahDataType(action)
  if (dataType == null) return null
  const actionDescription =
    isRecord(action) && typeof action.action_description === 'string'
      ? action.action_description
      : null
  if (routeSunoNoahDataType(dataType, actionDescription).target !== 'device') {
    return null
  }

  const actionEhrId = extractSunoNoahActionId(action)
  if (actionEhrId == null) return null

  const sessionMeta = buildSunoNoahSessionMeta(session, patientEhrId)
  const { normalized, sourceUsed } = decodeSunoNoahAction(action, {
    timeoutMs: decodeTimeoutMs,
  })
  const fitg = projectFitgFromNormalized(normalized, dataType, actionDescription)
  if (fitg == null) return null

  const capture = buildSunoNoahActionSlimCapture(action, sessionMeta, normalized, sourceUsed)
  if (capture == null) return null

  const observedAt = parseObservedAt(action, sessionMeta)
  if (observedAt == null) return null

  return {
    partial: {
      ehrId: fitgMeasureEhrId(actionEhrId),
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
