import type { DataSource } from 'typeorm'
import {
  addAdjustmentBuckets,
  emptyAdjustmentBuckets,
  PRODUCT_TYPE_BY_KEY,
  type AdjustmentBuckets,
} from '@quiver/types'
import { activeLineSql, countableInvoiceSql } from '@quiver/definitions'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrVisit } from '../../entities/CdrVisit'
import { UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import {
  feeAllocations,
  foldPassingFeeTotals,
  queryActiveLinePreTax,
  queryFeeLinesById,
  queryFeeLinesByInvoice,
  queryPostedFeeConcessions,
  type FeeLineFact,
} from '../metrics/priceConcessions'
import {
  DELIVERED_INVOICE_JOIN,
  DELIVERED_VISIT_JOIN,
  deliveryDateExpr,
  locationExpr,
  netCentsExpr,
  passesDeliverySql,
  plannerDeliveryWhere,
} from '../metrics/deliveredQuery'
import type { VcpPlannerInvoiceWindowParams } from '../metrics/deliveredEvents'

const FEE_TYPE_CODE = PRODUCT_TYPE_BY_KEY.get('fee')!.code

export type VcpPlannerTpaEconomicsActuals = {
  /** Average mapped TPA fitting-fee line amount, whole USD. */
  tpaFitFeeActual: number | null
  /**
   * Average mapped TPA add-on revenue per fitting-fee line in the window,
   * whole USD (total add-on cents ÷ fitting-fee line count).
   */
  tpaAddlRevenueActual: number | null
  fitBuckets: AdjustmentBuckets
  addlBuckets: AdjustmentBuckets
}

export type TpaEconomicsLocationRow = {
  locationId: number
  fitCents: number
  fitCount: number
  addlCents: number
  fitBuckets: AdjustmentBuckets
  addlBuckets: AdjustmentBuckets
}

export function computeTpaEconomicsActual(
  fitCents: number,
  fitCount: number,
  addlCents: number,
): Pick<VcpPlannerTpaEconomicsActuals, 'tpaFitFeeActual' | 'tpaAddlRevenueActual'> {
  if (fitCount <= 0) {
    return { tpaFitFeeActual: null, tpaAddlRevenueActual: null }
  }
  return {
    tpaFitFeeActual: Math.round(fitCents / fitCount / 100),
    tpaAddlRevenueActual: Math.round(addlCents / fitCount / 100),
  }
}

/**
 * Location-grained TPA economics. A passing line's pre-tax is greater than zero
 * after concessions posted on or before as-of. Concessions add cents in the month
 * they post, including a concession on a fee delivered before the window.
 */
export async function queryTpaEconomicsByLocation(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<TpaEconomicsLocationRow[]> {
  if (params.orgIds.length === 0) return []
  const loc = locationExpr()
  const rows = await dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin(CdrInvoice, 'invoice', DELIVERED_INVOICE_JOIN)
    .leftJoin(CdrVisit, 'visit', DELIVERED_VISIT_JOIN)
    .innerJoin(
      'cdr_fee_mapping',
      'fm',
      'fm.org_id = line.org_id AND fm.description = line.description',
    )
    .select(loc, 'locationId')
    .addSelect('line.id', 'lineId')
    .addSelect('invoice.id', 'invoiceId')
    .addSelect(netCentsExpr(), 'preTaxCents')
    .addSelect(deliveryDateExpr(), 'deliveredOn')
    .addSelect('fm.fee_role', 'feeRole')
    .where('invoice.org_id IN (:...orgIds)', { orgIds: params.orgIds })
    .andWhere(activeLineSql('line'))
    .andWhere(countableInvoiceSql('invoice'))
    .andWhere('line.type_code = :feeType', { feeType: FEE_TYPE_CODE })
    .andWhere(passesDeliverySql())
    .andWhere(plannerDeliveryWhere('win'), {
      winStart: params.window.startInclusive,
      winEnd: params.window.endExclusive,
    })
    .andWhere(params.locationIds != null ? `${loc} IN (:...locationIds)` : '1=1', {
      locationIds: params.locationIds ?? [],
    })
    .getRawMany<{
      locationId: string | number | null
      lineId: string
      invoiceId: string
      preTaxCents: string | number | null
      deliveredOn: string | Date | null
      feeRole: string | null
    }>()

  const lines: FeeLineFact[] = rows.map((row) => ({
    lineId: String(row.lineId),
    invoiceId: String(row.invoiceId),
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    role: row.feeRole ?? '',
    preTaxCents: Number(row.preTaxCents) || 0,
    deliveredOn: isoDay(row.deliveredOn),
  }))
  const concessions = await queryPostedFeeConcessions(dataSource, params)
  const known = new Set(lines.map((line) => line.lineId))
  const earlierIds = [
    ...new Set(
      concessions.flatMap((row) =>
        row.lineId != null && !known.has(row.lineId) ? [row.lineId] : [],
      ),
    ),
  ]
  if (earlierIds.length > 0) {
    lines.push(...(await queryFeeLinesById(dataSource, params.orgIds, earlierIds, FEE_TYPE_CODE)))
  }
  const noLineInvoices = [
    ...new Set(concessions.filter((row) => row.lineId == null).map((row) => row.invoiceId)),
  ]
  if (noLineInvoices.length > 0) {
    const knownIds = new Set(lines.map((line) => line.lineId))
    const earlierFees = await queryFeeLinesByInvoice(
      dataSource,
      params.orgIds,
      noLineInvoices,
      FEE_TYPE_CODE,
    )
    for (const line of earlierFees) {
      if (knownIds.has(line.lineId)) continue
      lines.push(line)
      knownIds.add(line.lineId)
    }
  }
  const splitLines =
    noLineInvoices.length === 0
      ? lines.map((line) => ({
          id: line.lineId,
          invoiceId: line.invoiceId,
          preTaxCents: line.preTaxCents,
        }))
      : await queryActiveLinePreTax(dataSource, params.orgIds, noLineInvoices)
  const allocations = feeAllocations(concessions, splitLines)
  const folded = foldPassingFeeTotals(lines, allocations, {
    startDateInclusive: params.window.startDateInclusive,
    endDateExclusive: params.window.endDateExclusive,
    salesThroughDateExclusive: params.window.salesThroughDateExclusive,
  })
  return [...folded.entries()].map(([locationId, cell]) => ({
    locationId,
    fitCents: cell.fitCents,
    fitCount: cell.fitCount,
    addlCents: cell.addlCents,
    fitBuckets: cell.fitBuckets,
    addlBuckets: cell.addlBuckets,
  }))
}

function isoDay(value: string | Date | null): string {
  if (value == null) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).slice(0, 10)
}

export async function queryVcpPlannerTpaEconomicsActuals(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<VcpPlannerTpaEconomicsActuals> {
  const byLocation = await queryTpaEconomicsByLocation(dataSource, params)
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scoped = byLocation.filter((row) => idSet == null || idSet.has(row.locationId))
  const fitCents = scoped.reduce((sum, row) => sum + row.fitCents, 0)
  const fitCount = scoped.reduce((sum, row) => sum + row.fitCount, 0)
  const addlCents = scoped.reduce((sum, row) => sum + row.addlCents, 0)
  return {
    ...computeTpaEconomicsActual(fitCents, fitCount, addlCents),
    fitBuckets: scoped.reduce(
      (sum, row) => addAdjustmentBuckets(sum, row.fitBuckets),
      emptyAdjustmentBuckets(),
    ),
    addlBuckets: scoped.reduce(
      (sum, row) => addAdjustmentBuckets(sum, row.addlBuckets),
      emptyAdjustmentBuckets(),
    ),
  }
}
