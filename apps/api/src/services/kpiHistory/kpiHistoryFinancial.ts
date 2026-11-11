import type { DataSource } from 'typeorm'
import { parseCentsStrict } from '../financial/financialCents'
import { queryAdjustmentLocationInstants } from '../metrics/adjustmentsByLocationInstant'
import { queryCollectedFamilyInstants } from '../metrics/collectedByLocationInstant'
import type { LocationInstantWindow } from '../metrics/invoicedByLocationDay'
import { queryInvoicedLocationInstants } from '../metrics/invoicedByLocationDay'

export type KpiMonthMoney = {
  invoicedCents: number
  collectedCents: number
  adjustmentCents: number
  draftPaymentCents: number
  refundCents: number
}

function emptyMoney(): KpiMonthMoney {
  return {
    invoicedCents: 0,
    collectedCents: 0,
    adjustmentCents: 0,
    draftPaymentCents: 0,
    refundCents: 0,
  }
}

function locationIdOf(value: string | number | null): number {
  const id = Number(value)
  return Number.isInteger(id) ? id : 0
}

function strictCents(value: string | number | null): number {
  if (value == null) return 0
  return parseCentsStrict(String(value))
}

function add(
  into: Map<number, KpiMonthMoney>,
  locationId: number,
  field: keyof KpiMonthMoney,
  cents: number,
): void {
  const row = into.get(locationId) ?? emptyMoney()
  row[field] += cents
  into.set(locationId, row)
}

function monthWindow(
  column: string,
  prefix: string,
  start: Date,
  end: Date,
): LocationInstantWindow {
  return {
    sql: `${column} >= :${prefix}Start AND ${column} < :${prefix}End`,
    params: { [`${prefix}Start`]: start, [`${prefix}End`]: end },
  }
}

/**
 * Month totals for the financial primitives besides delivered cents.
 * Delivered and its unverified part stay on `queryDeliveredByLocationMonth`.
 */
export async function queryKpiHistoryMonthMoney(
  dataSource: DataSource,
  input: { orgId: number; locationIds: readonly number[]; start: Date; end: Date },
): Promise<Map<number, KpiMonthMoney>> {
  const into = new Map<number, KpiMonthMoney>()
  if (input.locationIds.length === 0) return into
  const orgIds = [input.orgId]
  const locationIds = [...input.locationIds]
  const [invoiced, collected, adjustments] = await Promise.all([
    queryInvoicedLocationInstants(dataSource, {
      orgIds,
      locationIds,
      window: monthWindow('invoice.issued_at', 'inv', input.start, input.end),
    }),
    queryCollectedFamilyInstants(dataSource, {
      orgIds,
      locationIds,
      window: monthWindow('payment.paid_at', 'pay', input.start, input.end),
    }),
    queryAdjustmentLocationInstants(dataSource, {
      orgIds,
      locationIds,
      window: monthWindow('adj.adjusted_at', 'adj', input.start, input.end),
    }),
  ])
  for (const row of invoiced) {
    add(into, locationIdOf(row.locationId), 'invoicedCents', strictCents(row.cents))
  }
  for (const row of collected) {
    const id = locationIdOf(row.locationId)
    add(into, id, 'collectedCents', strictCents(row.collectedCents))
    add(into, id, 'refundCents', strictCents(row.refundsCents))
    add(into, id, 'draftPaymentCents', strictCents(row.draftPaymentsCents))
  }
  for (const row of adjustments) {
    add(into, locationIdOf(row.locationId), 'adjustmentCents', strictCents(row.cents))
  }
  return into
}
