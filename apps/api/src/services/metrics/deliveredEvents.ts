import type { DataSource } from 'typeorm'
import { emptyAdjustmentBuckets, type AdjustmentBuckets } from '@quiver/types'
import {
  activeLineSql,
  adjustmentBucketSql,
  adjustmentRoleJoinSql,
  countableInvoiceSql,
  deliveredUnverifiedBranchSql,
  haidLineSql,
  netLineCentsSql,
  nettedAdjustmentSql,
  unitEligibleHaidLineSql,
} from '@quiver/definitions'
import { managedCareInvoiceCondition } from './billedChannel'
import { adjustmentBucketSelect, adjustmentBucketsFrom } from './priceConcessions'
import {
  deliveryDateExpr,
  lineItemQuery,
  locationExpr,
  netCentsExpr,
  passesDeliverySql,
  plannerDeliveryWhere,
  plannerReturnWhere,
  returnDateExpr,
  returnDollarExpr,
  unitQtyExpr,
} from './deliveredQuery'
import { UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'
import type { TrailingMonthWindow } from '../vcp/vcpTrailingWindow'

export type DeliveredMonthRow = {
  year: number
  month: number
  locationId: number
  netCents: number
  tpaNetCents: number
  units: number
  tpaUnits: number
  unverifiedCents: number
}

export type PlannerWindowParams = {
  orgIds: readonly number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerInvoiceWindowParams = PlannerWindowParams

type MonthRaw = {
  year: string | number
  month: string | number
  locationId: string | number | null
  netCents: string | number | null
  tpaNetCents: string | number | null
  units: string | number | null
  tpaUnits: string | number | null
  unverifiedCents: string | number | null
}

function monthKey(row: DeliveredMonthRow): string {
  return `${row.year}-${row.month}-${row.locationId}`
}

function addRows(target: Map<string, DeliveredMonthRow>, rows: DeliveredMonthRow[]): void {
  for (const row of rows) {
    const key = monthKey(row)
    const existing = target.get(key)
    if (existing == null) {
      target.set(key, { ...row })
      continue
    }
    existing.netCents += row.netCents
    existing.tpaNetCents += row.tpaNetCents
    existing.units += row.units
    existing.tpaUnits += row.tpaUnits
    existing.unverifiedCents += row.unverifiedCents
  }
}

async function queryEventMonths(
  dataSource: DataSource,
  params: PlannerWindowParams,
  kind: 'delivery' | 'return',
): Promise<DeliveredMonthRow[]> {
  if (params.orgIds.length === 0) return []
  const dateExpr = kind === 'delivery' ? deliveryDateExpr() : returnDateExpr()
  const where =
    kind === 'delivery'
      ? plannerDeliveryWhere('win')
      : `(${plannerReturnWhere('win')} AND ${passesDeliverySql()})`
  const cents = kind === 'delivery' ? netCentsExpr() : returnDollarExpr()
  const units = unitQtyExpr(kind === 'delivery' ? 1 : -1)
  const managed = managedCareInvoiceCondition('invoice')
  const loc = locationExpr()
  const qb = lineItemQuery(dataSource)
    .select(`YEAR(${dateExpr})`, 'year')
    .addSelect(`MONTH(${dateExpr})`, 'month')
    .addSelect(loc, 'locationId')
    .addSelect(`COALESCE(SUM(${cents}), 0)`, 'netCents')
    .addSelect(`COALESCE(SUM(CASE WHEN ${managed} THEN ${cents} ELSE 0 END), 0)`, 'tpaNetCents')
    .addSelect(`COALESCE(SUM(${units}), 0)`, 'units')
    .addSelect(`COALESCE(SUM(CASE WHEN ${managed} THEN ${units} ELSE 0 END), 0)`, 'tpaUnits')
    .addSelect(
      `COALESCE(SUM(CASE WHEN ${deliveredUnverifiedBranchSql()} THEN ${cents} ELSE 0 END), 0)`,
      'unverifiedCents',
    )
    .andWhere('invoice.org_id IN (:...orgIds)', { orgIds: [...params.orgIds] })
    .andWhere(where, { winStart: params.window.startInclusive, winEnd: params.window.endExclusive })
    .groupBy(`YEAR(${dateExpr})`)
    .addGroupBy(`MONTH(${dateExpr})`)
    .addGroupBy(loc)
  if (params.locationIds != null && params.locationIds.length > 0) {
    qb.andWhere(`${loc} IN (:...locationIds)`, { locationIds: params.locationIds })
  }
  const rows = await qb.getRawMany<MonthRaw>()
  return rows.flatMap((row) => {
    const year = Number(row.year)
    const month = Number(row.month)
    if (!Number.isFinite(year) || !Number.isFinite(month)) return []
    return [
      {
        year,
        month,
        locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
        netCents: Number(row.netCents) || 0,
        tpaNetCents: Number(row.tpaNetCents) || 0,
        units: Number(row.units) || 0,
        tpaUnits: Number(row.tpaUnits) || 0,
        unverifiedCents: Number(row.unverifiedCents) || 0,
      },
    ]
  })
}

/** Delivery events plus return events, by location and calendar month. */
export async function queryDeliveredByLocationMonth(
  dataSource: DataSource,
  params: PlannerWindowParams,
): Promise<DeliveredMonthRow[]> {
  const [delivered, returned] = await Promise.all([
    queryEventMonths(dataSource, params, 'delivery'),
    queryEventMonths(dataSource, params, 'return'),
  ])
  const merged = new Map<string, DeliveredMonthRow>()
  addRows(merged, delivered)
  addRows(merged, returned)
  return [...merged.values()]
}

export type AtpLocationShare = {
  locationId: number
  weightedCents: number
  shareSum: number
  privateWeightedCents: number
  privateShareSum: number
  /** Signed adjustment cents on invoices that stay in the ATP pool. Not share-weighted. */
  buckets: AdjustmentBuckets
  privateBuckets: AdjustmentBuckets
}

type AtpRaw = {
  locationId: string | number | null
  haidQty: string | number | null
  netCents: string | number | null
  dq: string | number | null
  managedCare: string | number | null
  priceConcessionCents: string | number | null
  writeOffCents: string | number | null
  negotiatedRateCents: string | number | null
  otherCents: string | number | null
}

/**
 * One row per invoice that delivers or returns a unit in the window.
 * Share is the in-window unit delta divided by the invoice's unit-eligible quantity.
 * Net price includes concessions posted before the as-of day.
 */
export async function queryAtpSharesByLocation(
  dataSource: DataSource,
  params: PlannerWindowParams,
): Promise<AtpLocationShare[]> {
  if (params.orgIds.length === 0) return []
  const unit = unitEligibleHaidLineSql('line2')
  const active = activeLineSql('line2')
  const bucketSql = adjustmentBucketSql('adj', 'map')
  const atpSql = `
    SELECT
      COALESCE(invoice.location_id, 0) AS locationId,
      (
        SELECT COALESCE(SUM(line2.quantity), 0)
        FROM cdr_line_item line2
        WHERE line2.invoice_id = invoice.id
          AND line2.org_id = invoice.org_id
          AND ${unit}
      ) AS haidQty,
      (
        SELECT COALESCE(SUM(${netLineCentsSql({ line: 'line2' })}), 0)
        FROM cdr_line_item line2
        WHERE line2.invoice_id = invoice.id
          AND line2.org_id = invoice.org_id
          AND ${active}
      ) + COALESCE(netadj.netAdjCents, 0) AS netCents,
      COALESCE(netadj.priceConcessionCents, 0) AS priceConcessionCents,
      COALESCE(netadj.writeOffCents, 0) AS writeOffCents,
      COALESCE(netadj.negotiatedRateCents, 0) AS negotiatedRateCents,
      COALESCE(netadj.otherCents, 0) AS otherCents,
      (
        SELECT COALESCE(SUM(
          (CASE
            WHEN ${unit}
              AND line2.delivered_at IS NOT NULL
              AND line2.delivered_at >= ?
              AND line2.delivered_at < ?
              THEN line2.quantity
            ELSE 0
          END)
          -
          (CASE
            WHEN ${unit}
              AND line2.delivered_at IS NOT NULL
              AND (
                (line2.returned_at IS NOT NULL AND line2.returned_at >= ? AND line2.returned_at < ?)
                OR (line2.returned_at IS NULL AND line2.exchanged_at IS NOT NULL AND line2.exchanged_at >= ? AND line2.exchanged_at < ?)
              )
              THEN line2.quantity
            ELSE 0
          END)
        ), 0)
        FROM cdr_line_item line2
        WHERE line2.invoice_id = invoice.id
          AND line2.org_id = invoice.org_id
          AND ${activeLineSql('line2')}
      ) AS dq,
      CASE WHEN ${managedCareInvoiceCondition('invoice')} THEN 1 ELSE 0 END AS managedCare
    FROM cdr_invoice invoice
    LEFT JOIN (
      SELECT adj.invoice_id AS invoiceId,
        COALESCE(SUM(adj.amount_cents), 0) AS netAdjCents,
        ${adjustmentBucketSelect(bucketSql, 'adj.amount_cents')}
      FROM cdr_adjustment adj
      INNER JOIN cdr_invoice inv2
        ON inv2.id = adj.invoice_id AND inv2.org_id = adj.org_id
      ${adjustmentRoleJoinSql('adj', 'map')}
      WHERE ${nettedAdjustmentSql('adj', 'inv2')}
        AND adj.adjusted_at IS NOT NULL
        AND DATE(adj.adjusted_at) < ?
        AND inv2.org_id IN (?)
      GROUP BY adj.invoice_id
    ) netadj ON netadj.invoiceId = invoice.id
    WHERE invoice.org_id IN (?)
      AND ${countableInvoiceSql('invoice')}
      AND EXISTS (
        SELECT 1 FROM cdr_line_item line
        WHERE line.invoice_id = invoice.id
          AND line.org_id = invoice.org_id
          AND ${activeLineSql('line')}
          AND ${haidLineSql('line')}
          AND (
            (line.delivered_at IS NOT NULL AND line.delivered_at >= ? AND line.delivered_at < ?)
            OR (line.returned_at IS NOT NULL AND line.returned_at >= ? AND line.returned_at < ?)
            OR (line.returned_at IS NULL AND line.exchanged_at IS NOT NULL AND line.exchanged_at >= ? AND line.exchanged_at < ?)
          )
      )
    `
  const rows = await dataSource.query<AtpRaw[]>(atpSql, [
    params.window.startInclusive,
    params.window.endExclusive,
    params.window.startInclusive,
    params.window.endExclusive,
    params.window.startInclusive,
    params.window.endExclusive,
    params.window.salesThroughDateExclusive,
    [...params.orgIds],
    [...params.orgIds],
    params.window.startInclusive,
    params.window.endExclusive,
    params.window.startInclusive,
    params.window.endExclusive,
    params.window.startInclusive,
    params.window.endExclusive,
  ])
  const byLocation = new Map<number, AtpLocationShare>()
  const scope = params.locationIds != null ? new Set(params.locationIds) : null
  for (const row of rows) {
    const locationId = Number(row.locationId) || UNATTRIBUTED_LOCATION_ID
    if (scope != null && !scope.has(locationId)) continue
    const haidQty = Number(row.haidQty) || 0
    const net = Number(row.netCents) || 0
    const dq = Number(row.dq) || 0
    if (haidQty <= 0 || net <= 0 || dq === 0) continue
    const share = dq / haidQty
    const buckets = adjustmentBucketsFrom(row)
    const cell = byLocation.get(locationId) ?? {
      locationId,
      weightedCents: 0,
      shareSum: 0,
      privateWeightedCents: 0,
      privateShareSum: 0,
      buckets: emptyAdjustmentBuckets(),
      privateBuckets: emptyAdjustmentBuckets(),
    }
    cell.weightedCents += net * share
    cell.shareSum += share
    for (const key of Object.keys(buckets) as (keyof AdjustmentBuckets)[]) {
      cell.buckets[key] += buckets[key]
    }
    if (Number(row.managedCare) !== 1) {
      cell.privateWeightedCents += net * share
      cell.privateShareSum += share
      for (const key of Object.keys(buckets) as (keyof AdjustmentBuckets)[]) {
        cell.privateBuckets[key] += buckets[key]
      }
    }
    byLocation.set(locationId, cell)
  }
  return [...byLocation.values()]
}
