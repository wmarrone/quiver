import type { CdrPatientMeasure } from '../../../entities/CdrPatientMeasure'
import { routeSunoNoahDataType } from './sunoNoahDataTypeMap'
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
import {
  decodeSunoNoahAction,
  extractSunoNoahActionDate,
  extractSunoNoahActionId,
  extractSunoNoahDataType,
} from './sunoNoahXmlDecode'
import {
  buildSunoNoahActionSlimCapture,
  buildSunoNoahSessionMeta,
  type SunoNoahActionSlimCapture,
} from './sunoNoahActionSlimCapture'
import { isRecord } from './guards'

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

function parseObservedAt(
  action: unknown,
  sessionMeta: { session_date: string | null },
): Date | null {
  return (
    extractSunoNoahActionDate(action) ??
    (sessionMeta.session_date != null ? new Date(sessionMeta.session_date) : null)
  )
}

export function buildMeasureCaptureFromNoahAction(
  action: unknown,
  session: unknown,
  patientEhrId: string,
  decodeTimeoutMs?: number,
): MeasureProjectionResult | null {
  const dataType = extractSunoNoahDataType(action)
  if (dataType == null) return null
  const actionDescription =
    isRecord(action) && typeof action.action_description === 'string'
      ? action.action_description
      : null
  const route = routeSunoNoahDataType(dataType, actionDescription)
  if (route.target !== 'measure' || route.typeCode == null || route.classCode == null) {
    return null
  }

  const ehrId = extractSunoNoahActionId(action)
  if (ehrId == null) return null

  const sessionMeta = buildSunoNoahSessionMeta(session, patientEhrId)
  const { normalized, sourceUsed } = decodeSunoNoahAction(action, {
    timeoutMs: decodeTimeoutMs,
  })
  const capture = buildSunoNoahActionSlimCapture(action, sessionMeta, normalized, sourceUsed)
  if (capture == null) return null

  const observedAt = parseObservedAt(action, sessionMeta)
  if (observedAt == null) return null

  let earSide = extractEarSideFromNormalized(normalized, dataType, actionDescription)
  let data: Record<string, unknown>
  let classCode = route.classCode

  switch (route.typeCode) {
    case 'AUDG': {
      const himsaAudg = normalized != null ? projectAudgFromHimsa(normalized, earSide) : null
      const { audg, usedPrivate } = enrichAudgFromPrivateBlob(action, himsaAudg)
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
      const projected = normalized != null ? projectRemsFromHimsa(normalized, earSide) : null
      if (projected == null) return null
      data = projected
      break
    }
    case 'TYMP': {
      const projected = normalized != null ? projectTympFromHimsa(normalized, earSide) : null
      if (projected == null) return null
      data = projected
      break
    }
    case 'SPCH':
      data = projectSpchFromVendor(normalized, earSide, actionDescription)
      break
    case 'USLG':
      data = projectUslgFromMetadata(actionDescription, normalized)
      break
    default:
      return null
  }

  return {
    partial: {
      ehrId,
      classCode,
      typeCode: route.typeCode,
      data,
      dataSchemaVersion: 1,
      observedAt,
    },
    capture,
    observedAt,
    earSide,
  }
}
