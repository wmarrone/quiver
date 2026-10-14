import type { CdrAdjustment } from '../../../entities/CdrAdjustment'
import type { CdrInvoice } from '../../../entities/CdrInvoice'
import type { CdrLineItem } from '../../../entities/CdrLineItem'
import type { CdrPayment } from '../../../entities/CdrPayment'
import {
  applyFeedEhrTimestamps,
  parseFeedEhrUpdatedAt,
} from '../../../cdr/adapters/suno/sunoEhrTimestamps'
import { sunoCsvInvoiceStatusToKey } from '../../../cdr/adapters/suno/sunoInvoiceProjections'
import {
  sunoProductSubtypeLabelToCode,
  sunoProductTypeLabelToCode,
} from '../../../cdr/adapters/suno/sunoCodeSets'
import { applyFeedColumnMap } from './applyFeedColumnMap'
import {
  ADJUSTMENT_FEED_COLUMN_MAP,
  LINE_ITEM_FEED_COLUMN_MAP,
  PAYMENT_FEED_COLUMN_MAP,
  REFUND_FEED_COLUMN_MAP,
  SALE_FEED_COLUMN_MAP,
} from './columnMaps'
import { cellAt, headerIndex, nonemptyCell, numIdCell } from './csvRow'
import { projectDiscardedAtCell } from './discardedAtCell'

export class MissingFeedUpdatedAtError extends Error {
  constructor(kind: string) {
    super(`suno-feed: missing ${kind} updated_at`)
    this.name = 'MissingFeedUpdatedAtError'
  }
}

function requireUpdatedAt(payload: Record<string, unknown>, kind: string): void {
  if (parseFeedEhrUpdatedAt(payload) == null) {
    throw new MissingFeedUpdatedAtError(kind)
  }
}

export function projectCdrInvoiceFromSunoSaleFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): Partial<CdrInvoice> | { error: 'discarded_at' } {
  const index = headerIndex(headers)
  const stampPayload = {
    sale_created_at: cellAt(fields, index, 'sale_created_at'),
    sale_updated_at: cellAt(fields, index, 'sale_updated_at'),
  }
  requireUpdatedAt(stampPayload, 'sale')
  const out: Partial<CdrInvoice> = {}
  applyFeedColumnMap(out, fields, index, SALE_FEED_COLUMN_MAP)
  const statusRaw = nonemptyCell(fields, index, 'status')
  if (statusRaw != null) {
    out.status = sunoCsvInvoiceStatusToKey(statusRaw) ?? statusRaw.toLowerCase()
  }
  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'sale_discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }
  out.deactivatedAt = discarded.value
  applyFeedEhrTimestamps(stampPayload, out)
  return out
}

export function projectCdrLineItemFromSunoFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): Partial<CdrLineItem> | { error: 'discarded_at' } {
  const index = headerIndex(headers)
  const stampPayload = {
    item_created_at: cellAt(fields, index, 'item_created_at'),
    item_updated_at: cellAt(fields, index, 'item_updated_at'),
    line_item_created_at: cellAt(fields, index, 'line_item_created_at'),
    line_item_updated_at: cellAt(fields, index, 'line_item_updated_at'),
  }
  requireUpdatedAt(stampPayload, 'line_item')
  const out: Partial<CdrLineItem> = {}
  applyFeedColumnMap(out, fields, index, LINE_ITEM_FEED_COLUMN_MAP)
  assignMappedProductCodes(out)
  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'item_discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }
  out.deactivatedAt = discarded.value
  applyFeedEhrTimestamps(stampPayload, out)
  return out
}

/**
 * Write Quiver codes only when the vendor label maps. A present null would
 * wipe a code already stored (`copyKeys` writes a present null). A blank or
 * unknown label leaves the key off so the previous code survives.
 */
function assignMappedProductCodes(out: Partial<CdrLineItem>): void {
  const typeCode = sunoProductTypeLabelToCode(out.itemType)
  if (typeCode != null) out.typeCode = typeCode
  const subtypeCode = sunoProductSubtypeLabelToCode(out.itemSubtype)
  if (subtypeCode != null) out.subtypeCode = subtypeCode
}

export function projectCdrPaymentFromSunoPaymentFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): Partial<CdrPayment> | { error: 'discarded_at' } {
  const index = headerIndex(headers)
  const stampPayload = {
    payment_created_at: cellAt(fields, index, 'payment_created_at'),
    payment_updated_at: cellAt(fields, index, 'payment_updated_at'),
  }
  requireUpdatedAt(stampPayload, 'payment')
  const out: Partial<CdrPayment> = {}
  const paymentId = numIdCell(fields, index, 'payment_id')
  if (paymentId != null) out.ehrId = `payment:${paymentId}`
  out.transactionType = 'payment'
  applyFeedColumnMap(out, fields, index, PAYMENT_FEED_COLUMN_MAP)
  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'payment_discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }
  out.deactivatedAt = discarded.value
  applyFeedEhrTimestamps(stampPayload, out)
  return out
}

export function projectCdrPaymentFromSunoRefundFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): Partial<CdrPayment> | { error: 'discarded_at' } {
  const index = headerIndex(headers)
  const stampPayload = {
    refund_created_at: cellAt(fields, index, 'refund_created_at'),
    refund_updated_at: cellAt(fields, index, 'refund_updated_at'),
  }
  requireUpdatedAt(stampPayload, 'refund')
  const out: Partial<CdrPayment> = {}
  const refundId = numIdCell(fields, index, 'refund_id')
  if (refundId != null) out.ehrId = `refund:${refundId}`
  out.transactionType = 'refund'
  applyFeedColumnMap(out, fields, index, REFUND_FEED_COLUMN_MAP)
  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'refund_discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }
  out.deactivatedAt = discarded.value
  applyFeedEhrTimestamps(stampPayload, out)
  return out
}

export function projectCdrAdjustmentFromSunoFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): Partial<CdrAdjustment> | { error: 'discarded_at' } {
  const index = headerIndex(headers)
  const stampPayload = {
    adjustment_created_at: cellAt(fields, index, 'adjustment_created_at'),
    adjustment_updated_at: cellAt(fields, index, 'adjustment_updated_at'),
  }
  requireUpdatedAt(stampPayload, 'adjustment')
  const out: Partial<CdrAdjustment> = {}
  applyFeedColumnMap(out, fields, index, ADJUSTMENT_FEED_COLUMN_MAP)
  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'adjustment_discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }
  out.deactivatedAt = discarded.value
  applyFeedEhrTimestamps(stampPayload, out)
  return out
}
