import type { CdrAdjustment } from '../../../entities/CdrAdjustment'
import type { CdrInvoice } from '../../../entities/CdrInvoice'
import type { CdrLineItem } from '../../../entities/CdrLineItem'
import type { CdrPayment } from '../../../entities/CdrPayment'
import { applyFeedEhrTimestamps, parseFeedEhrUpdatedAt } from '../../../cdr/adapters/suno/sunoEhrTimestamps'
import {
  parseSunoCsvDateToIso,
  parseSunoCsvDateToUtcDate,
  parseSunoCsvMoneyToCents,
} from '../../../cdr/adapters/suno/sunoCsvValueParsers'
import { sunoCsvInvoiceStatusToKey } from '../../../cdr/adapters/suno/sunoInvoiceProjections'
import { cellAt, headerIndex, nonemptyCell, numIdCell, setIfPresent } from './csvRow'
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

function centsCell(
  fields: readonly string[],
  index: Map<string, number>,
  header: string,
): string | undefined {
  const raw = nonemptyCell(fields, index, header)
  if (raw == null) return undefined
  const cents = parseSunoCsvMoneyToCents(raw)
  return cents != null ? String(cents) : undefined
}

function dateCell(
  fields: readonly string[],
  index: Map<string, number>,
  header: string,
): string | undefined {
  const raw = nonemptyCell(fields, index, header)
  if (raw == null) return undefined
  return parseSunoCsvDateToIso(raw) ?? undefined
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
  setIfPresent(out, 'ehrId', numIdCell(fields, index, 'sale_id'))
  const serviceDate = nonemptyCell(fields, index, 'sale_service_date')
  if (serviceDate != null) {
    const issued = parseSunoCsvDateToUtcDate(serviceDate)
    if (issued != null) out.issuedAt = issued
  }
  const statusRaw = nonemptyCell(fields, index, 'status')
  if (statusRaw != null) {
    out.status = sunoCsvInvoiceStatusToKey(statusRaw) ?? statusRaw.toLowerCase()
  }
  setIfPresent(out, 'claimStatus', nonemptyCell(fields, index, 'claim_status'))
  setIfPresent(out, 'paymentSource', nonemptyCell(fields, index, 'payment_source'))
  setIfPresent(out, 'paymentSourceName', nonemptyCell(fields, index, 'payment_source_name'))
  setIfPresent(out, 'referralSource', nonemptyCell(fields, index, 'referral_source'))
  setIfPresent(out, 'subReferralSource', nonemptyCell(fields, index, 'sub_referral_source'))
  setIfPresent(out, 'createdByName', nonemptyCell(fields, index, 'created_by'))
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
  setIfPresent(out, 'ehrId', numIdCell(fields, index, 'sale_item_id'))
  setIfPresent(out, 'description', nonemptyCell(fields, index, 'description') ?? nonemptyCell(fields, index, 'item'))
  setIfPresent(out, 'itemType', nonemptyCell(fields, index, 'item_type'))
  setIfPresent(out, 'itemSubtype', nonemptyCell(fields, index, 'item_subtype'))
  setIfPresent(out, 'tier', nonemptyCell(fields, index, 'product_tier'))
  setIfPresent(out, 'serialNumber', nonemptyCell(fields, index, 'serial_number'))
  setIfPresent(out, 'assignedTags', nonemptyCell(fields, index, 'assigned_tags'))
  setIfPresent(out, 'manufacturerWarrantyExpiration', dateCell(fields, index, 'manufacturer_warranty_expiration'))
  setIfPresent(out, 'lossAndDamageWarrantyExpiration', dateCell(fields, index, 'loss_and_damage_warranty_expiration'))
  setIfPresent(out, 'costCents', centsCell(fields, index, 'supplier_price'))
  setIfPresent(out, 'lineAmountPaidCents', centsCell(fields, index, 'amount_paid'))
  setIfPresent(out, 'unitAmountCents', centsCell(fields, index, 'unit_price') ?? centsCell(fields, index, 'price'))
  setIfPresent(out, 'totalAmountCents', centsCell(fields, index, 'total') ?? centsCell(fields, index, 'line_total'))
  setIfPresent(out, 'quantity', nonemptyCell(fields, index, 'quantity'))
  setIfPresent(out, 'cptCode', nonemptyCell(fields, index, 'cpt_code'))
  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'item_discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }
  out.deactivatedAt = discarded.value
  applyFeedEhrTimestamps(stampPayload, out)
  return out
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
  setIfPresent(out, 'amountCents', centsCell(fields, index, 'payment_amount'))
  setIfPresent(out, 'paymentMethod', nonemptyCell(fields, index, 'payment_method'))
  setIfPresent(out, 'payerType', nonemptyCell(fields, index, 'payer_type'))
  setIfPresent(out, 'insurer', nonemptyCell(fields, index, 'insurer'))
  setIfPresent(out, 'paymentReference', nonemptyCell(fields, index, 'payment_reference'))
  setIfPresent(out, 'description', nonemptyCell(fields, index, 'description'))
  setIfPresent(out, 'region', nonemptyCell(fields, index, 'region'))
  const paidDate = nonemptyCell(fields, index, 'payment_date') ?? nonemptyCell(fields, index, 'date')
  if (paidDate != null) {
    const paidAt = parseSunoCsvDateToUtcDate(paidDate)
    if (paidAt != null) out.paidAt = paidAt
  }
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
  setIfPresent(out, 'amountCents', centsCell(fields, index, 'amount'))
  setIfPresent(out, 'refundReason', nonemptyCell(fields, index, 'refund_reason'))
  setIfPresent(out, 'refundedTo', nonemptyCell(fields, index, 'refunded_to'))
  setIfPresent(out, 'insurer', nonemptyCell(fields, index, 'insurer'))
  setIfPresent(out, 'description', nonemptyCell(fields, index, 'description'))
  const paidDate = nonemptyCell(fields, index, 'refund_date') ?? nonemptyCell(fields, index, 'date')
  if (paidDate != null) {
    const paidAt = parseSunoCsvDateToUtcDate(paidDate)
    if (paidAt != null) out.paidAt = paidAt
  }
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
  setIfPresent(out, 'ehrId', numIdCell(fields, index, 'adjustment_id'))
  setIfPresent(out, 'adjustmentType', nonemptyCell(fields, index, 'type'))
  setIfPresent(out, 'description', nonemptyCell(fields, index, 'description'))
  setIfPresent(out, 'insurer', nonemptyCell(fields, index, 'insurer'))
  setIfPresent(out, 'amountCents', centsCell(fields, index, 'amount'))
  const adjDate = nonemptyCell(fields, index, 'adjustment_date') ?? nonemptyCell(fields, index, 'date')
  if (adjDate != null) {
    const adjustedAt = parseSunoCsvDateToUtcDate(adjDate)
    if (adjustedAt != null) out.adjustedAt = adjustedAt
  }
  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'adjustment_discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }
  out.deactivatedAt = discarded.value
  applyFeedEhrTimestamps(stampPayload, out)
  return out
}
