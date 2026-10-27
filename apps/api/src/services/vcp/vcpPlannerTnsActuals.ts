import type { DataSource } from 'typeorm'
import { haidSaleWithinWindowJoinSql } from '@quiver/definitions'
import { checkOrgCohortWatermarks } from './vcpPlannerPatientCohortFacts'
import { eachMonthInWindow, type TrailingMonthWindow } from './vcpTrailingWindow'
import {
  queryCloseReversalsByLocation,
  type CloseReversalLocationCounts,
} from '../metrics/closeReversal'
import { applyCloseReversals, sumLocationReversals } from './vcpPlannerCloseReversalApply'

export type VcpPlannerTnsParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerTnsActuals = {
  patientTestedNotSoldCountActual: number | null
}

export type VcpPlannerTnsLocationCount = {
  locationId: number
  tnsCount: number
}

type TnsCountRow = {
  tnsCount: string | number | null
}

type TnsLocationRow = {
  locationId: number | string
  tnsCount: string | number | null
}

function buildMonthFilterClause(monthCount: number): string {
  return Array.from({ length: monthCount }, () => '(year = ? AND month = ?)').join(' OR ')
}

function parseTnsCount(value: string | number | null | undefined): number {
  const count = Number(value)
  return Number.isFinite(count) ? count : 0
}

function tnsSaleJoin(window: TrailingMonthWindow) {
  return haidSaleWithinWindowJoinSql({
    testAlias: 'wo',
    testDateColumn: 'test_date',
    salesThroughDateExclusive: window.salesThroughDateExclusive,
  })
}

function windowOppsCte(
  monthsLength: number,
  window: TrailingMonthWindow,
  locationIds?: number[],
): string {
  const locationClause = locationIds != null ? 'AND location_id IN (?)' : ''
  return `
    WITH window_opps AS (
      SELECT org_id, patient_id, test_date, location_id
      FROM rpt_org_monthly_cohort_member
      WHERE org_id IN (?)
        AND test_date IS NOT NULL
        AND (${buildMonthFilterClause(monthsLength)})
        ${locationClause}
    ),
    sold_opps AS (
      SELECT DISTINCT wo.org_id, wo.patient_id, wo.test_date
      FROM window_opps wo
      ${tnsSaleJoin(window).sql}
    )
  `
}

function tnsBinds(
  orgIds: number[],
  window: TrailingMonthWindow,
  locationIds: number[] | undefined,
): unknown[] {
  const monthParams = eachMonthInWindow(window).flatMap(({ year, month }) => [year, month + 1])
  const binds: unknown[] = [orgIds, ...monthParams]
  if (locationIds != null) binds.push(locationIds)
  binds.push(...tnsSaleJoin(window).binds)
  return binds
}

export async function queryVcpPlannerTnsActuals(
  dataSource: DataSource,
  params: VcpPlannerTnsParams,
  reversalRows?: readonly CloseReversalLocationCounts[],
): Promise<VcpPlannerTnsActuals> {
  if (params.orgIds.length === 0) {
    return { patientTestedNotSoldCountActual: null }
  }

  await checkOrgCohortWatermarks(dataSource, params.orgIds, params.window)

  const months = eachMonthInWindow(params.window)
  const rows = await dataSource.query<TnsCountRow[]>(
    `
    ${windowOppsCte(months.length, params.window, params.locationIds)}
    SELECT COUNT(*) AS tnsCount
    FROM window_opps wo
    LEFT JOIN sold_opps so
      ON so.org_id = wo.org_id
      AND so.patient_id = wo.patient_id
      AND so.test_date = wo.test_date
    WHERE so.patient_id IS NULL
    `,
    tnsBinds(params.orgIds, params.window, params.locationIds),
  )

  const row = rows[0]
  const reversal = sumLocationReversals(
    reversalRows ?? (await queryCloseReversalsByLocation(dataSource, params)),
  )
  const adjusted = applyCloseReversals(
    {
      closeClosedCount: 0,
      tnsCount: parseTnsCount(row?.tnsCount),
      opportunisticOppClosedCount: 0,
      repurchasedCount: 0,
      channelBookedTpaClosedCount: 0,
      channelBookedTpaSoldPrivateCount: 0,
      channelBookedPrivateSoldTpaCount: 0,
    },
    reversal,
  )
  return {
    patientTestedNotSoldCountActual: adjusted.tnsCount,
  }
}

/** Per-location TNS counts for snapshot gather (practice = sum of locations). */
export async function queryTnsCountsByLocation(
  dataSource: DataSource,
  params: { orgIds: number[]; window: TrailingMonthWindow },
): Promise<VcpPlannerTnsLocationCount[]> {
  if (params.orgIds.length === 0) return []

  await checkOrgCohortWatermarks(dataSource, params.orgIds, params.window)

  const months = eachMonthInWindow(params.window)
  const rows = await dataSource.query<TnsLocationRow[]>(
    `
    ${windowOppsCte(months.length, params.window)}
    SELECT wo.location_id AS locationId, COUNT(*) AS tnsCount
    FROM window_opps wo
    LEFT JOIN sold_opps so
      ON so.org_id = wo.org_id
      AND so.patient_id = wo.patient_id
      AND so.test_date = wo.test_date
    WHERE so.patient_id IS NULL
    GROUP BY wo.location_id
    `,
    tnsBinds(params.orgIds, params.window, undefined),
  )

  return rows.map((row) => ({
    locationId: Number(row.locationId) || 0,
    tnsCount: parseTnsCount(row.tnsCount),
  }))
}
