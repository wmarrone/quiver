import { hashFeedRowFromMap } from './applyFeedColumnMap'
import {
  ADJUSTMENT_FEED_COLUMN_MAP,
  HEARING_AID_FEED_COLUMN_MAP,
  LINE_ITEM_FEED_COLUMN_MAP,
  PATIENT_FEED_COLUMN_MAP,
  PAYMENT_FEED_COLUMN_MAP,
  REFUND_FEED_COLUMN_MAP,
  SALE_FEED_COLUMN_MAP,
  VISIT_FEED_COLUMN_MAP,
} from './columnMaps'

export const SUNO_PATIENT_FEED_HASH_VERSION = 1
export const SUNO_VISIT_FEED_HASH_VERSION = 1
export const SUNO_SALE_FEED_HASH_VERSION = 1
export const SUNO_LINE_ITEM_FEED_HASH_VERSION = 2
export const SUNO_PAYMENT_FEED_HASH_VERSION = 1
export const SUNO_REFUND_FEED_HASH_VERSION = 2
export const SUNO_ADJUSTMENT_FEED_HASH_VERSION = 1
export const SUNO_HEARING_AID_FEED_HASH_VERSION = 1

export function hashSunoPatientFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): { hex: string; hashVersion: number } {
  return hashFeedRowFromMap(headers, fields, PATIENT_FEED_COLUMN_MAP, SUNO_PATIENT_FEED_HASH_VERSION)
}

export function hashSunoVisitFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): { hex: string; hashVersion: number } {
  return hashFeedRowFromMap(headers, fields, VISIT_FEED_COLUMN_MAP, SUNO_VISIT_FEED_HASH_VERSION)
}

export function hashSunoSaleFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): { hex: string; hashVersion: number } {
  return hashFeedRowFromMap(headers, fields, SALE_FEED_COLUMN_MAP, SUNO_SALE_FEED_HASH_VERSION)
}

export function hashSunoLineItemFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): { hex: string; hashVersion: number } {
  return hashFeedRowFromMap(
    headers,
    fields,
    LINE_ITEM_FEED_COLUMN_MAP,
    SUNO_LINE_ITEM_FEED_HASH_VERSION,
  )
}

export function hashSunoPaymentFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): { hex: string; hashVersion: number } {
  return hashFeedRowFromMap(headers, fields, PAYMENT_FEED_COLUMN_MAP, SUNO_PAYMENT_FEED_HASH_VERSION)
}

export function hashSunoRefundFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): { hex: string; hashVersion: number } {
  return hashFeedRowFromMap(headers, fields, REFUND_FEED_COLUMN_MAP, SUNO_REFUND_FEED_HASH_VERSION)
}

export function hashSunoAdjustmentFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): { hex: string; hashVersion: number } {
  return hashFeedRowFromMap(
    headers,
    fields,
    ADJUSTMENT_FEED_COLUMN_MAP,
    SUNO_ADJUSTMENT_FEED_HASH_VERSION,
  )
}

export function hashSunoHearingAidFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): { hex: string; hashVersion: number } {
  return hashFeedRowFromMap(
    headers,
    fields,
    HEARING_AID_FEED_COLUMN_MAP,
    SUNO_HEARING_AID_FEED_HASH_VERSION,
  )
}
