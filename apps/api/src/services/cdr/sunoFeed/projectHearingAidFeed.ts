import type { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { booleanCell, cellAt, headerIndex, numIdCell, setIfPresent } from './csvRow'
import { projectDiscardedAtCell } from './discardedAtCell'

export type HearingAidFeedProjectError = {
  error: 'discarded_at' | 'boolean' | 'has_sale_ids' | 'identity'
}

export type HearingAidFeedProjected = Partial<CdrPatientDevice> & {
  ehrId: string
  patientEhrId: string
  saleEhrId?: string
  saleItemEhrId?: string
}

export function isHearingAidProjectError(
  row: HearingAidFeedProjected | HearingAidFeedProjectError,
): row is HearingAidFeedProjectError {
  return 'error' in row
}

export function projectHearingAidFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): HearingAidFeedProjected | HearingAidFeedProjectError {
  const index = headerIndex(headers)
  const ehrId = numIdCell(fields, index, 'product_id')
  const patientEhrId = numIdCell(fields, index, 'patient_id')
  if (ehrId == null || patientEhrId == null) {
    return { error: 'identity' }
  }

  const hasSale = booleanCell(fields, index, 'has_sale')
  const isInUseRaw = cellAt(fields, index, 'is_in_use')
  const isActiveRaw = cellAt(fields, index, 'is_active')
  if (isInUseRaw.length > 0 && booleanCell(fields, index, 'is_in_use') == null) {
    return { error: 'boolean' }
  }
  if (isActiveRaw.length > 0 && booleanCell(fields, index, 'is_active') == null) {
    return { error: 'boolean' }
  }
  const hasSaleRaw = cellAt(fields, index, 'has_sale')
  if (hasSaleRaw.length > 0 && hasSale == null) {
    return { error: 'boolean' }
  }

  const saleEhrId = numIdCell(fields, index, 'sale_id')
  const saleItemEhrId = numIdCell(fields, index, 'sale_item_id')
  if (hasSale === true && saleEhrId == null && saleItemEhrId == null) {
    return { error: 'has_sale_ids' }
  }

  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }

  const out: HearingAidFeedProjected = {
    ehrId,
    patientEhrId,
    discardedAt: discarded.value,
  }
  setIfPresent(out, 'hasSale', hasSale)
  setIfPresent(out, 'isInUse', booleanCell(fields, index, 'is_in_use'))
  setIfPresent(out, 'isActive', booleanCell(fields, index, 'is_active'))
  if (saleEhrId != null) out.saleEhrId = saleEhrId
  if (saleItemEhrId != null) out.saleItemEhrId = saleItemEhrId
  return out
}
