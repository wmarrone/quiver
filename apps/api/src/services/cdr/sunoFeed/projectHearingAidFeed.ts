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
  const ehrId = numIdCell(fields, index, 'Product Id')
  const patientEhrId = numIdCell(fields, index, 'Patient Id')
  if (ehrId == null || patientEhrId == null) {
    return { error: 'identity' }
  }

  const hasSale = booleanCell(fields, index, 'Has Sale')
  const isInUseRaw = cellAt(fields, index, 'Is In Use')
  const isActiveRaw = cellAt(fields, index, 'Is Active')
  if (isInUseRaw.length > 0 && booleanCell(fields, index, 'Is In Use') == null) {
    return { error: 'boolean' }
  }
  if (isActiveRaw.length > 0 && booleanCell(fields, index, 'Is Active') == null) {
    return { error: 'boolean' }
  }
  const hasSaleRaw = cellAt(fields, index, 'Has Sale')
  if (hasSaleRaw.length > 0 && hasSale == null) {
    return { error: 'boolean' }
  }

  const saleEhrId = numIdCell(fields, index, 'Sale Id')
  const saleItemEhrId = numIdCell(fields, index, 'Sale Item Id')
  if (hasSale === true && saleEhrId == null && saleItemEhrId == null) {
    return { error: 'has_sale_ids' }
  }

  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'Discarded At'))
  if (!discarded.ok) return { error: 'discarded_at' }

  const out: HearingAidFeedProjected = {
    ehrId,
    patientEhrId,
    discardedAt: discarded.value,
  }
  setIfPresent(out, 'hasSale', hasSale)
  setIfPresent(out, 'isInUse', booleanCell(fields, index, 'Is In Use'))
  setIfPresent(out, 'isActive', booleanCell(fields, index, 'Is Active'))
  if (saleEhrId != null) out.saleEhrId = saleEhrId
  if (saleItemEhrId != null) out.saleItemEhrId = saleItemEhrId
  return out
}
