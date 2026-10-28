import type { DataSource } from 'typeorm'
import { activeLineSql, countableInvoiceSql, priceConcessionTypeSql } from '@quiver/definitions'
import { managedCareInvoiceCondition } from './billedChannel'
import { deliveryDateExpr, netCentsExpr, passesDeliverySql } from './deliveredQuery'
import type { VcpPlannerInvoiceWindowParams } from './deliveredEvents'
import { UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'
import type { TrailingMonthWindow } from '../vcp/vcpTrailingWindow'
import { priceConcessionAdjustmentTypes } from './priceConcessionTypes'

export type ConcessionLine = {
  id: string
  preTaxCents: number
  invoiceId?: string
}

/**
 * Split a no-line concession across active lines by pre-tax amount.
 * Remainder cents go to the largest line. Ties go to the lowest id.
 * An empty line list, or a zero pre-tax total, drops the concession.
 */
export function allocateNoLineConcession(
  lines: readonly ConcessionLine[],
  cents: number,
): Map<string, number> {
  if (lines.length === 0 || !Number.isFinite(cents) || cents === 0) return new Map()
  const total = lines.reduce((sum, line) => sum + line.preTaxCents, 0)
  if (total === 0) return new Map()
  const parts = lines.map((line) => {
    const exact = (cents * line.preTaxCents) / total
    const base = Math.trunc(exact)
    return { id: line.id, preTaxCents: line.preTaxCents, base, fraction: exact - base }
  })
  let leftover = cents - parts.reduce((sum, part) => sum + part.base, 0)
  const step = leftover < 0 ? -1 : 1
  const ranked = [...parts].sort((a, b) => {
    if (b.preTaxCents !== a.preTaxCents) return b.preTaxCents - a.preTaxCents
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  let index = 0
  while (leftover !== 0 && ranked.length > 0) {
    ranked[index % ranked.length]!.base += step
    leftover -= step
    index += 1
    if (index > ranked.length * (Math.abs(cents) + 1)) break
  }
  return new Map(ranked.map((part) => [part.id, part.base]))
}

export type PostedConcession = {
  invoiceId: string
  lineId: string | null
  postedOn: string
  cents: number
}

export type FeeLineFact = {
  lineId: string
  invoiceId: string
  locationId: number
  role: string
  preTaxCents: number
  deliveredOn: string
}

/** Line-linked cents stay on that line. A null link is split across the invoice's active lines. */
export function feeAllocations(
  concessions: readonly PostedConcession[],
  lines: readonly ConcessionLine[],
): { lineId: string; postedOn: string; cents: number }[] {
  const out: { lineId: string; postedOn: string; cents: number }[] = []
  for (const concession of concessions) {
    if (concession.lineId != null) {
      out.push({
        lineId: concession.lineId,
        postedOn: concession.postedOn,
        cents: concession.cents,
      })
      continue
    }
    const parts = allocateNoLineConcession(
      lines.filter((line) => line.invoiceId === concession.invoiceId),
      concession.cents,
    )
    for (const [lineId, cents] of parts) out.push({ lineId, postedOn: concession.postedOn, cents })
  }
  return out
}

/**
 * Passing lines are those whose pre-tax plus concessions posted before as-of is greater than zero.
 * Delivery-month cents are the pre-tax of lines delivered in the window. Posting-month cents are
 * concessions posted in the window, including a concession on a line delivered earlier.
 */
export function foldPassingFeeTotals(
  lines: readonly FeeLineFact[],
  allocations: readonly { lineId: string; postedOn: string; cents: number }[],
  window: {
    startDateInclusive: string
    endDateExclusive: string
    salesThroughDateExclusive: string
  },
): Map<number, { fitCents: number; fitCount: number; addlCents: number }> {
  const byLine = new Map<string, { throughAsOf: number; inWindow: number }>()
  for (const allocation of allocations) {
    const cell = byLine.get(allocation.lineId) ?? { throughAsOf: 0, inWindow: 0 }
    const posted = allocation.postedOn < window.salesThroughDateExclusive
    if (posted) cell.throughAsOf += allocation.cents
    if (
      posted &&
      allocation.postedOn >= window.startDateInclusive &&
      allocation.postedOn < window.endDateExclusive
    ) {
      cell.inWindow += allocation.cents
    }
    byLine.set(allocation.lineId, cell)
  }
  const out = new Map<number, { fitCents: number; fitCount: number; addlCents: number }>()
  for (const line of lines) {
    const extra = byLine.get(line.lineId) ?? { throughAsOf: 0, inWindow: 0 }
    if (line.preTaxCents + extra.throughAsOf <= 0) continue
    const cell = out.get(line.locationId) ?? { fitCents: 0, fitCount: 0, addlCents: 0 }
    const deliveredInWindow =
      line.deliveredOn >= window.startDateInclusive && line.deliveredOn < window.endDateExclusive
    if (line.role === 'tpa_fitting_fee') {
      if (deliveredInWindow) {
        cell.fitCents += line.preTaxCents
        cell.fitCount += 1
      }
      cell.fitCents += extra.inWindow
    } else if (line.role === 'tpa_addl') {
      if (deliveredInWindow) cell.addlCents += line.preTaxCents
      cell.addlCents += extra.inWindow
    }
    out.set(line.locationId, cell)
  }
  return out
}

function isoDay(value: string | Date | null): string {
  if (value == null) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).slice(0, 10)
}

export async function queryPostedFeeConcessions(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<PostedConcession[]> {
  const typeSql = priceConcessionTypeSql('adj', priceConcessionAdjustmentTypes())
  const rows = await dataSource.query<
    Array<{
      invoiceId: string
      lineId: string | null
      postedOn: string | Date
      cents: string | number | null
    }>
  >(
    `
    SELECT adj.invoice_id AS invoiceId, adj.line_item_id AS lineId,
      DATE(adj.adjusted_at) AS postedOn, adj.amount_cents AS cents
    FROM cdr_adjustment adj
    INNER JOIN cdr_invoice invoice
      ON invoice.id = adj.invoice_id AND invoice.org_id = adj.org_id
    WHERE invoice.org_id IN (?)
      AND ${countableInvoiceSql('invoice')}
      AND ${typeSql}
      AND adj.adjusted_at IS NOT NULL
      AND DATE(adj.adjusted_at) >= ?
      AND DATE(adj.adjusted_at) < ?
      AND DATE(adj.adjusted_at) < ?
    `,
    [
      [...params.orgIds],
      params.window.startDateInclusive,
      params.window.endDateExclusive,
      params.window.salesThroughDateExclusive,
    ],
  )
  return rows.map((row) => ({
    invoiceId: String(row.invoiceId),
    lineId: row.lineId == null ? null : String(row.lineId),
    postedOn: isoDay(row.postedOn),
    cents: Number(row.cents) || 0,
  }))
}

export async function queryFeeLinesById(
  dataSource: DataSource,
  orgIds: readonly number[],
  lineIds: readonly string[],
  feeTypeCode: string,
): Promise<FeeLineFact[]> {
  const rows = await dataSource.query<
    Array<{
      locationId: string | number | null
      lineId: string
      invoiceId: string
      preTaxCents: string | number | null
      deliveredOn: string | Date | null
      feeRole: string | null
    }>
  >(
    `
    SELECT COALESCE(invoice.location_id, 0) AS locationId, line.id AS lineId, invoice.id AS invoiceId,
      ${netCentsExpr()} AS preTaxCents, ${deliveryDateExpr()} AS deliveredOn, fm.fee_role AS feeRole
    FROM cdr_line_item line
    INNER JOIN cdr_invoice invoice ON invoice.id = line.invoice_id AND invoice.org_id = line.org_id
    LEFT JOIN cdr_visit visit ON visit.id = invoice.visit_id AND visit.org_id = invoice.org_id AND visit.deactivated_at IS NULL
    INNER JOIN cdr_fee_mapping fm ON fm.org_id = line.org_id AND fm.description = line.description
    WHERE line.org_id IN (?)
      AND line.id IN (?)
      AND ${activeLineSql('line')}
      AND ${countableInvoiceSql('invoice')}
      AND line.type_code = ?
      AND ${passesDeliverySql()}
    `,
    [[...orgIds], [...lineIds], feeTypeCode],
  )
  return rows.map((row) => ({
    lineId: String(row.lineId),
    invoiceId: String(row.invoiceId),
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    role: row.feeRole ?? '',
    preTaxCents: Number(row.preTaxCents) || 0,
    deliveredOn: isoDay(row.deliveredOn),
  }))
}

/** Fee lines on these invoices, including a line delivered before the caller's window. */
export async function queryFeeLinesByInvoice(
  dataSource: DataSource,
  orgIds: readonly number[],
  invoiceIds: readonly string[],
  feeTypeCode: string,
): Promise<FeeLineFact[]> {
  if (invoiceIds.length === 0) return []
  const rows = await dataSource.query<
    Array<{
      locationId: string | number | null
      lineId: string
      invoiceId: string
      preTaxCents: string | number | null
      deliveredOn: string | Date | null
      feeRole: string | null
    }>
  >(
    `
    SELECT COALESCE(invoice.location_id, 0) AS locationId, line.id AS lineId, invoice.id AS invoiceId,
      ${netCentsExpr()} AS preTaxCents, ${deliveryDateExpr()} AS deliveredOn, fm.fee_role AS feeRole
    FROM cdr_line_item line
    INNER JOIN cdr_invoice invoice ON invoice.id = line.invoice_id AND invoice.org_id = line.org_id
    LEFT JOIN cdr_visit visit ON visit.id = invoice.visit_id AND visit.org_id = invoice.org_id AND visit.deactivated_at IS NULL
    INNER JOIN cdr_fee_mapping fm ON fm.org_id = line.org_id AND fm.description = line.description
    WHERE line.org_id IN (?)
      AND line.invoice_id IN (?)
      AND ${activeLineSql('line')}
      AND ${countableInvoiceSql('invoice')}
      AND line.type_code = ?
      AND ${passesDeliverySql()}
    `,
    [[...orgIds], [...invoiceIds], feeTypeCode],
  )
  return rows.map((row) => ({
    lineId: String(row.lineId),
    invoiceId: String(row.invoiceId),
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    role: row.feeRole ?? '',
    preTaxCents: Number(row.preTaxCents) || 0,
    deliveredOn: isoDay(row.deliveredOn),
  }))
}

export async function queryActiveLinePreTax(
  dataSource: DataSource,
  orgIds: readonly number[],
  invoiceIds: readonly string[],
): Promise<{ id: string; invoiceId: string; preTaxCents: number }[]> {
  const rows = await dataSource.query<
    Array<{ id: string; invoiceId: string; preTaxCents: string | number | null }>
  >(
    `
    SELECT line.id AS id, line.invoice_id AS invoiceId, ${netCentsExpr()} AS preTaxCents
    FROM cdr_line_item line
    INNER JOIN cdr_invoice invoice ON invoice.id = line.invoice_id AND invoice.org_id = line.org_id
    WHERE line.org_id IN (?)
      AND line.invoice_id IN (?)
      AND ${activeLineSql('line')}
    `,
    [[...orgIds], [...invoiceIds]],
  )
  return rows.map((row) => ({
    id: String(row.id),
    invoiceId: String(row.invoiceId),
    preTaxCents: Number(row.preTaxCents) || 0,
  }))
}

export type ConcessionMonthRow = {
  year: number
  month: number
  locationId: number
  cents: number
  privateCents: number
  tpaCents: number
}

/**
 * Price concessions on countable invoices, by the invoice location and the
 * posting month. The stored sign is kept. Adjustments after the as-of day
 * are excluded.
 */
export async function queryPriceConcessionsByLocationMonth(
  dataSource: DataSource,
  params: {
    orgIds: readonly number[]
    window: TrailingMonthWindow
    locationIds?: number[]
  },
): Promise<{ rows: ConcessionMonthRow[]; nullLinkCount: number }> {
  if (params.orgIds.length === 0) return { rows: [], nullLinkCount: 0 }
  const typeSql = priceConcessionTypeSql('adj', priceConcessionAdjustmentTypes())
  const locationClause =
    params.locationIds != null && params.locationIds.length > 0
      ? 'AND COALESCE(invoice.location_id, 0) IN (?)'
      : ''
  const binds: unknown[] = [
    params.window.startInclusive,
    params.window.endExclusive,
    params.window.salesThroughDateExclusive,
    [...params.orgIds],
  ]
  if (locationClause !== '') binds.push(params.locationIds)
  const rows = await dataSource.query<
    Array<{
      year: string | number
      month: string | number
      locationId: string | number | null
      cents: string | number | null
      privateCents: string | number | null
      tpaCents: string | number | null
      nullLinks: string | number | null
    }>
  >(
    `
    SELECT
      YEAR(adj.adjusted_at) AS year,
      MONTH(adj.adjusted_at) AS month,
      COALESCE(invoice.location_id, 0) AS locationId,
      COALESCE(SUM(adj.amount_cents), 0) AS cents,
      COALESCE(SUM(CASE WHEN ${managedCareInvoiceCondition('invoice')} THEN 0 ELSE adj.amount_cents END), 0) AS privateCents,
      COALESCE(SUM(CASE WHEN ${managedCareInvoiceCondition('invoice')} THEN adj.amount_cents ELSE 0 END), 0) AS tpaCents,
      COALESCE(SUM(CASE WHEN adj.line_item_id IS NULL THEN 1 ELSE 0 END), 0) AS nullLinks
    FROM cdr_adjustment adj
    INNER JOIN cdr_invoice invoice
      ON invoice.id = adj.invoice_id
      AND invoice.org_id = adj.org_id
    WHERE ${countableInvoiceSql('invoice')}
      AND ${typeSql}
      AND adj.adjusted_at IS NOT NULL
      AND adj.adjusted_at >= ?
      AND adj.adjusted_at < ?
      AND DATE(adj.adjusted_at) < ?
      AND invoice.org_id IN (?)
      AND EXISTS (
        SELECT 1 FROM cdr_line_item line
        WHERE line.invoice_id = invoice.id
          AND line.org_id = invoice.org_id
          AND line.deactivated_at IS NULL
      )
      ${locationClause}
    GROUP BY YEAR(adj.adjusted_at), MONTH(adj.adjusted_at), COALESCE(invoice.location_id, 0)
    `,
    binds,
  )
  let nullLinkCount = 0
  const mapped = rows.flatMap((row) => {
    nullLinkCount += Number(row.nullLinks) || 0
    const year = Number(row.year)
    const month = Number(row.month)
    if (!Number.isFinite(year) || !Number.isFinite(month)) return []
    return [
      {
        year,
        month,
        locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
        cents: Number(row.cents) || 0,
        privateCents: Number(row.privateCents) || 0,
        tpaCents: Number(row.tpaCents) || 0,
      },
    ]
  })
  return { rows: mapped, nullLinkCount }
}
