import { createHash } from 'node:crypto'
import { DEFINITIONS } from './catalog.js'
import {
  DEVICE_PRODUCT_TYPE_KEYS,
  DEVICE_TYPE_CODES,
  EXCLUDED_INVOICE_STATUSES,
  HEARING_AID_TYPE_CODE,
  NEW_PATIENT_WINDOW_DAYS,
  SERIAL_PRODUCT_TYPE_KEYS,
  SERIAL_TYPE_CODES,
} from './rules.js'
import type { DefinitionEntry } from './schema.js'
import {
  RETURN_DOLLAR_MODE,
  deliveredDateSql,
  deliveredDeviceBranchSql,
  deliveredInWindowSql,
  deliveredServiceBranchSql,
  deliveredUnverifiedBranchSql,
  netLineCentsSql,
  returnDollarsCentsSql,
  returnedDateSql,
  returnedInWindowSql,
  unitEligibleHaidLineSql,
} from './deliverySql.js'
import {
  adjustmentBucketSql,
  adjustmentRoleJoinSql,
  nettedAdjustmentSql,
} from './priceConcession.js'
import {
  activeLineSql,
  countableInvoiceSql,
  haidLineSql,
  haidSaleWithinWindowJoinSql,
  testingAppointmentTypeSql,
  withinNewPatientWindowSql,
} from './sql.js'

/** Fields that change what a number means. Wording and review metadata stay out. */
const COMPUTATION_FIELDS = [
  'kind',
  'unit',
  'axis',
  'inputs',
  'bucketDate',
  'completionClock',
  'grain',
] as const

export type ComputationField = (typeof COMPUTATION_FIELDS)[number]

export function entryComputation(entry: DefinitionEntry): Record<ComputationField, unknown> {
  const source: Record<ComputationField, unknown> = {
    kind: entry.kind,
    unit: entry.unit,
    axis: entry.axis,
    inputs: [...entry.inputs],
    bucketDate: entry.bucketDate,
    completionClock: entry.completionClock,
    grain: entry.grain,
  }
  return Object.fromEntries(COMPUTATION_FIELDS.map((field) => [field, source[field]])) as Record<
    ComputationField,
    unknown
  >
}

/** SQL helpers at fixed aliases, so a wording-only edit does not move the hash. */
export function sqlComputation(): unknown {
  return {
    countableInvoice: countableInvoiceSql('invoice'),
    activeLine: activeLineSql('line'),
    haidLine: haidLineSql('line'),
    testingAppointment: testingAppointmentTypeSql('apt'),
    window: withinNewPatientWindowSql('sale_at', 'test_date'),
    haidSale: haidSaleWithinWindowJoinSql({
      testAlias: 'test',
      testDateColumn: 'test_date',
      salesThroughDateExclusive: '2026-01-01',
    }),
    deliveredDevice: deliveredDeviceBranchSql(),
    deliveredService: deliveredServiceBranchSql(),
    deliveredUnverified: deliveredUnverifiedBranchSql(),
    deliveredDate: deliveredDateSql(),
    deliveredInWindow: deliveredInWindowSql({
      device: 'device_window',
      service: 'service_window',
      serviceScheduledFallback: 'service_fallback_window',
      unverified: 'unverified_window',
    }),
    returnedDate: returnedDateSql(),
    returnedInWindow: returnedInWindowSql({
      returned: 'returned_window',
      exchanged: 'exchanged_window',
    }),
    netLineCents: netLineCentsSql(),
    unitEligibleHaid: unitEligibleHaidLineSql('line'),
    returnDollars: returnDollarsCentsSql(),
    nettedAdjustment: nettedAdjustmentSql('adj', 'invoice'),
    adjustmentRoleJoin: adjustmentRoleJoinSql('adj', 'map'),
    adjustmentBucket: adjustmentBucketSql('adj', 'map'),
  }
}

export function ruleComputation(): unknown {
  return {
    NEW_PATIENT_WINDOW_DAYS,
    EXCLUDED_INVOICE_STATUSES: [...EXCLUDED_INVOICE_STATUSES],
    HEARING_AID_TYPE_CODE,
    DEVICE_PRODUCT_TYPE_KEYS: [...DEVICE_PRODUCT_TYPE_KEYS],
    SERIAL_PRODUCT_TYPE_KEYS: [...SERIAL_PRODUCT_TYPE_KEYS],
    DEVICE_TYPE_CODES: [...DEVICE_TYPE_CODES],
    SERIAL_TYPE_CODES: [...SERIAL_TYPE_CODES],
    RETURN_DOLLAR_MODE,
  }
}

/**
 * Extra computation bound to a flagged id. A change here must move that id's
 * scope-test file, not only the shared fingerprint.
 */
export function flaggedRelatedComputation(id: string): unknown {
  switch (id) {
    case 'rule.countable-invoice':
      return {
        statuses: [...EXCLUDED_INVOICE_STATUSES],
        sql: countableInvoiceSql('invoice'),
      }
    case 'rule.device-product-types':
      return {
        keys: [...DEVICE_PRODUCT_TYPE_KEYS],
        codes: [...DEVICE_TYPE_CODES],
        haidLine: haidLineSql('line'),
        deliveredDevice: deliveredDeviceBranchSql(),
        deliveredDate: deliveredDateSql(),
        deliveredInWindow: deliveredInWindowSql({
          device: 'device_window',
          service: 'service_window',
          serviceScheduledFallback: 'service_fallback_window',
          unverified: 'unverified_window',
        }),
      }
    case 'rule.serial-product-types':
      return {
        keys: [...SERIAL_PRODUCT_TYPE_KEYS],
        codes: [...SERIAL_TYPE_CODES],
      }
    case 'rule.price-concession-types':
      return {
        nettedAdjustment: nettedAdjustmentSql('adj', 'invoice'),
        adjustmentRoleJoin: adjustmentRoleJoinSql('adj', 'map'),
        adjustmentBucket: adjustmentBucketSql('adj', 'map'),
      }
    case 'rule.upcoming-opportunity-visit':
    case 'datapoint.qualifying-hearing-test':
    case 'rule.kept-visit-statuses':
      return {
        testingAppointment: testingAppointmentTypeSql('apt'),
        window: withinNewPatientWindowSql('sale_at', 'test_date'),
      }
    default:
      return {}
  }
}

export function sha256Canonical(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function computationFingerprintFrom(entries: readonly DefinitionEntry[]): string {
  const byId: Record<string, Record<ComputationField, unknown>> = {}
  for (const entry of [...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    byId[entry.id] = entryComputation(entry)
  }
  return sha256Canonical({
    sql: sqlComputation(),
    rules: ruleComputation(),
    entries: byId,
  })
}

export function computationFingerprint(): string {
  return computationFingerprintFrom(DEFINITIONS)
}

export function flaggedEntryHash(id: string): string {
  const entry = DEFINITIONS.find((item) => item.id === id)
  if (entry == null) {
    throw new Error(`Flagged definition is not in the catalog: ${id}`)
  }
  return sha256Canonical({
    entry: entryComputation(entry),
    related: flaggedRelatedComputation(id),
  })
}
