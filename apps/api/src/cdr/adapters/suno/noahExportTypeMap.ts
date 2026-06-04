import { isRecord } from './guards'
import { routeSunoNoahDataType, type NoahDataTypeRoute } from './sunoNoahDataTypeMap'

export type ExportTypeMapping = {
  dataType: number
  descriptionHint?: string
}

const EXPORT_TYPE_OF_DATA_MAP: ReadonlyArray<{ pattern: RegExp; dataType: number }> = [
  { pattern: /^audiogram$/i, dataType: 1 },
  { pattern: /^real\s*ear/i, dataType: 3 },
  { pattern: /^impedance/i, dataType: 16 },
  { pattern: /^speech/i, dataType: 125 },
  { pattern: /^question/i, dataType: 126 },
  { pattern: /^journal/i, dataType: 256 },
  { pattern: /^remote/i, dataType: 257 },
  { pattern: /^hearing\s*instrument\s*fitting/i, dataType: 131 },
  { pattern: /^hearing\s*instrument\s*selection/i, dataType: 129 },
]

const XML_ROOT_TO_DATA_TYPE: ReadonlyMap<string, number> = new Map([
  ['HIMSAAudiometricStandard', 1],
  ['HIMSARemStandard', 3],
  ['AcousticImpedanceCompleteMeasurement', 16],
  ['QuickSIN', 125],
  ['HearingInstrumentFitting', 131],
  ['HearingInstrumentSelection', 129],
  ['PrivateFittingData', 131],
])

const SKIP_EXPORT_TYPES = new Set([
  'journal entry',
  'questionaire information',
  'questionnaire information',
  'remote control selection',
])

export function detectXmlRootKey(normalized: Record<string, unknown> | null): string | null {
  if (normalized == null) return null
  for (const key of Object.keys(normalized)) {
    if (XML_ROOT_TO_DATA_TYPE.has(key)) return key
  }
  return null
}

export function mapExportTypeOfData(
  typeOfData: string | null | undefined,
  xmlRoot?: string | null,
): ExportTypeMapping | null {
  const trimmed = typeOfData?.trim() ?? ''
  if (trimmed.length > 0 && SKIP_EXPORT_TYPES.has(trimmed.toLowerCase())) {
    return null
  }

  if (xmlRoot != null) {
    const fromRoot = XML_ROOT_TO_DATA_TYPE.get(xmlRoot)
    if (fromRoot != null) {
      return { dataType: fromRoot, descriptionHint: trimmed.length > 0 ? trimmed : undefined }
    }
  }

  if (trimmed.length === 0) return null

  for (const entry of EXPORT_TYPE_OF_DATA_MAP) {
    if (entry.pattern.test(trimmed)) {
      return { dataType: entry.dataType, descriptionHint: trimmed }
    }
  }

  return null
}

export function routeNoahClinicalDataType(
  input: { dataType?: number | null; typeOfData?: string | null },
  actionDescription?: string | null,
  normalized?: Record<string, unknown> | null,
): NoahDataTypeRoute {
  if (input.dataType != null) {
    return routeSunoNoahDataType(input.dataType, actionDescription)
  }

  const xmlRoot = detectXmlRootKey(normalized ?? null)
  const mapped = mapExportTypeOfData(input.typeOfData, xmlRoot)
  if (mapped == null) return { target: 'skip' }
  return routeSunoNoahDataType(mapped.dataType, actionDescription ?? mapped.descriptionHint)
}

export function isProjectableClinicalAction(clinical: {
  dataType: number | null
  typeOfData: string | null
  normalized: Record<string, unknown> | null
  actionDescription: string | null
}): boolean {
  return (
    routeNoahClinicalDataType(
      { dataType: clinical.dataType, typeOfData: clinical.typeOfData },
      clinical.actionDescription,
      clinical.normalized,
    ).target !== 'skip'
  )
}

export function xmlRootFromNormalized(value: unknown): string | null {
  return isRecord(value) ? detectXmlRootKey(value) : null
}
