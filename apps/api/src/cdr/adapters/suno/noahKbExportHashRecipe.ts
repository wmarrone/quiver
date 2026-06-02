import { createHash } from 'node:crypto'
import { canonicalizeJson } from './sunoPatientHashRecipe'

export function normalizedContentHashPrefix(normalized: Record<string, unknown> | null): string {
  if (normalized == null) return ''
  const body = canonicalizeJson(normalized)
  const json = JSON.stringify(body)
  const prefix = json.length > 512 ? json.slice(0, 512) : json
  return createHash('sha256').update(prefix).digest('hex').slice(0, 16)
}

export function buildNoahKbExportStableActionKey(params: {
  noahPatientGuid: string
  actionDate: string
  typeOfData: string
  description: string | null
  normalized: Record<string, unknown> | null
}): string {
  const hashInput = {
    source: 'noah_kb_export',
    noahPatientGuid: params.noahPatientGuid,
    actionDate: params.actionDate,
    typeOfData: params.typeOfData,
    description: params.description ?? '',
    contentHashPrefix: normalizedContentHashPrefix(params.normalized),
  }
  const body = canonicalizeJson(hashInput)
  return createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 32)
}

export function noahKbExportMeasureEhrId(stableActionKey: string): string {
  return `noah-kb:${stableActionKey}`
}
