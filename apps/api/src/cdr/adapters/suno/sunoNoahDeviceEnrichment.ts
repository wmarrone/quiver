import type { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { isRecord } from './guards'
import {
  earSideKeyFromDataType,
  earSideKeyFromDescription,
  earSideKeyToCode,
  type EarSideKey,
} from './sunoEarSide'
import {
  buildSunoNoahActionSlimCapture,
  buildSunoNoahSessionMeta,
  type SunoNoahActionSlimCapture,
} from './sunoNoahActionSlimCapture'
import {
  decodeSunoNoahAction,
  extractSunoNoahActionDate,
  extractSunoNoahActionId,
  extractSunoNoahDataType,
} from './sunoNoahXmlDecode'
import { routeSunoNoahDataType } from './sunoNoahDataTypeMap'

export type NoahDeviceEnrichment = {
  serialNumber: string | null
  model: string | null
  ear: number | null
  observedAt: Date | null
  syntheticEhrId: string | null
}

export type NoahDeviceEnrichmentResult = {
  enrichment: NoahDeviceEnrichment
  capture: SunoNoahActionSlimCapture
  ehrId: string
} | null

function normalizeModel(value: string | null): string | null {
  if (value == null) return null
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function extractSelectionFromNormalized(
  normalized: Record<string, unknown> | null,
  dataType: number,
  actionDescription: string | null,
): NoahDeviceEnrichment {
  let earKey: EarSideKey = earSideKeyFromDataType(dataType)
  if (earKey === 'unknown') {
    earKey = earSideKeyFromDescription(actionDescription)
  }
  let serialNumber: string | null = null
  let model: string | null = actionDescription

  const sel = normalized?.HearingInstrumentSelection
  if (isRecord(sel)) {
    serialNumber =
      typeof sel.SerialNumber === 'string' && sel.SerialNumber.trim().length > 0
        ? sel.SerialNumber.trim()
        : null
    model =
      typeof sel.InstrumentTypeName === 'string' && sel.InstrumentTypeName.trim().length > 0
        ? sel.InstrumentTypeName.trim()
        : model
  }

  const fitting = normalized?.HearingInstrumentFitting ?? normalized?.PrivateFittingData
  if (isRecord(fitting)) {
    model =
      typeof fitting.ProductName === 'string'
        ? fitting.ProductName
        : typeof fitting.InstrumentTypeName === 'string'
          ? fitting.InstrumentTypeName
          : model
    if (typeof fitting.Side === 'string') {
      const side = fitting.Side.toLowerCase()
      if (side.includes('left')) earKey = 'left'
      if (side.includes('right')) earKey = 'right'
    }
  }

  const ear = earSideKeyToCode(earKey)
  const syntheticEhrId =
    serialNumber != null && earKey !== 'unknown'
      ? `noah:${earKey}:${serialNumber}`
      : serialNumber != null
        ? `noah:serial:${serialNumber}`
        : model != null && earKey !== 'unknown'
          ? `noah:${earKey}:${normalizeModel(model)?.slice(0, 64)}`
          : null

  return {
    serialNumber,
    model,
    ear,
    observedAt: null,
    syntheticEhrId,
  }
}

export function buildNoahDeviceEnrichmentFromAction(
  action: unknown,
  session: unknown,
  patientEhrId: string,
  decodeTimeoutMs?: number,
): NoahDeviceEnrichmentResult | null {
  const dataType = extractSunoNoahDataType(action)
  if (dataType == null) return null
  const actionDescription =
    isRecord(action) && typeof action.action_description === 'string'
      ? action.action_description
      : null
  const route = routeSunoNoahDataType(dataType, actionDescription)
  if (route.target !== 'device') return null

  const ehrId = extractSunoNoahActionId(action)
  if (ehrId == null) return null

  const sessionMeta = buildSunoNoahSessionMeta(session, patientEhrId)
  const { normalized, sourceUsed } = decodeSunoNoahAction(action, {
    timeoutMs: decodeTimeoutMs,
  })
  const capture = buildSunoNoahActionSlimCapture(action, sessionMeta, normalized, sourceUsed)
  if (capture == null) return null

  const enrichment = extractSelectionFromNormalized(normalized, dataType, actionDescription)
  enrichment.observedAt =
    extractSunoNoahActionDate(action) ??
    (sessionMeta.session_date != null ? new Date(sessionMeta.session_date) : null)

  return { enrichment, capture, ehrId }
}

export function mergeNoahEnrichmentIntoDevice(
  existing: Partial<CdrPatientDevice>,
  enrichment: NoahDeviceEnrichment,
): Partial<CdrPatientDevice> {
  const merged = { ...existing }
  if (enrichment.model != null && (merged.model == null || enrichment.observedAt != null)) {
    merged.model = enrichment.model
  }
  if (enrichment.serialNumber != null) {
    merged.serialNumber = enrichment.serialNumber
  }
  if (enrichment.ear != null) {
    merged.ear = enrichment.ear
  }
  if (enrichment.observedAt != null) {
    if (
      merged.observedAt == null ||
      enrichment.observedAt.getTime() >= merged.observedAt.getTime()
    ) {
      merged.observedAt = enrichment.observedAt
    }
  }
  return merged
}

export function modelsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeModel(a ?? null)
  const nb = normalizeModel(b ?? null)
  if (na == null || nb == null) return false
  return na === nb || na.includes(nb) || nb.includes(na)
}
