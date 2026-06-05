import type { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { PRODUCT_TYPE_BY_KEY } from '@quiver/types'
import { isRecord } from './guards'
import {
  earSideKeyFromDataType,
  earSideKeyFromDescription,
  earSideKeyToCode,
  type EarSideKey,
} from './sunoEarSide'
import {
  buildSunoNoahActionSlimCapture,
  type SunoNoahActionSlimCapture,
} from './sunoNoahActionSlimCapture'
import { routeNoahClinicalDataType } from './noahExportTypeMap'
import type { NoahClinicalAction } from './noahClinicalAction'
import { adaptSunoNoahAction } from './noahClinicalAction'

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

export function buildNoahDeviceEnrichmentFromClinicalAction(
  clinical: NoahClinicalAction,
): NoahDeviceEnrichmentResult | null {
  const route = routeNoahClinicalDataType(
    { dataType: clinical.dataType, typeOfData: clinical.typeOfData },
    clinical.actionDescription,
    clinical.normalized,
  )
  if (route.target !== 'device') return null

  const dataType = clinical.dataType
  if (dataType == null) return null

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

  const enrichment = extractSelectionFromNormalized(
    clinical.normalized,
    dataType,
    clinical.actionDescription,
  )
  enrichment.observedAt =
    clinical.actionDate ?? (clinical.sessionDate != null ? new Date(clinical.sessionDate) : null)

  return { enrichment, capture, ehrId: clinical.canonicalEhrId }
}

export function buildNoahDeviceEnrichmentFromAction(
  action: unknown,
  session: unknown,
  patientEhrId: string,
  decodeTimeoutMs?: number,
): NoahDeviceEnrichmentResult | null {
  const clinical = adaptSunoNoahAction(action, session, patientEhrId, decodeTimeoutMs)
  if (clinical == null) return null
  return buildNoahDeviceEnrichmentFromClinicalAction(clinical)
}

export function inferNoahProductTypeCode(dataType: number): string | null {
  if (dataType >= 129 && dataType <= 132) {
    return PRODUCT_TYPE_BY_KEY.get('hearing_aid')?.code ?? null
  }
  if (dataType === 133) {
    return PRODUCT_TYPE_BY_KEY.get('accessory')?.code ?? null
  }
  return null
}

export function mergeNoahEnrichmentIntoDevice(
  existing: Partial<CdrPatientDevice>,
  enrichment: NoahDeviceEnrichment,
  options?: { defaultTypeCode?: string | null },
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
  if (merged.typeCode == null && options?.defaultTypeCode != null) {
    merged.typeCode = options.defaultTypeCode
  }
  return merged
}

export function modelsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeModel(a ?? null)
  const nb = normalizeModel(b ?? null)
  if (na == null || nb == null) return false
  return na === nb || na.includes(nb) || nb.includes(na)
}
