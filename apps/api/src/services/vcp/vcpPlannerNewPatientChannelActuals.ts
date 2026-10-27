import type { DataSource } from 'typeorm'
import type { VcpNewPatientChannelMonthlySnapshot } from '@quiver/types'
import { attributedLocationSql } from './vcpAttributedLocation'
import { bookedChannelCaseSql } from '../metrics/bookedChannel'
import { firstQualifyingTestRankSql } from '../metrics/firstQualifyingTest'
import { managedCareInvoiceCondition } from '../metrics/billedChannel'
import { hearingTestEventsUnionParams, sqlHearingTestEventsUnion } from './vcpHearingTestEvents'
import { newPatientSaleJoin } from './vcpPlannerCloseRateActuals'
import {
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'
import {
  queryCloseReversalsByLocation,
  queryCloseReversalsByLocationMonthly,
  type CloseReversalLocationCounts,
  type CloseReversalMonthRow,
} from '../metrics/closeReversal'
import { applyCloseReversals, sumLocationReversals } from './vcpPlannerCloseReversalApply'

export type VcpPlannerNewPatientChannelParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerNewPatientChannelActuals = {
  newPatientTpaCountActual: number | null
  newPatientPrivateCountActual: number | null
  bookedTpaSoldPrivateCountActual: number | null
  bookedPrivateSoldTpaCountActual: number | null
  /** Booked-TPA new patients with any HAID close within 90 days. */
  bookedTpaClosedCountActual: number | null
  /**
   * Booked-TPA fit rate (0–100): booked-TPA closers ÷ booked-TPA new patients.
   * Null when there are no booked-TPA new patients.
   */
  tpaCloseRateActual: number | null
  newPatientChannelMonthlySeries: readonly VcpNewPatientChannelMonthlySnapshot[] | null
}

export type VcpPlannerChannelLocationPrimitives = {
  locationId: number
  newPatientTpaCount: number
  newPatientPrivateCount: number
  bookedTpaSoldPrivateCount: number
  bookedPrivateSoldTpaCount: number
  bookedTpaClosedCount: number
  /** Calendar month (1-based) private/tpa counts aligned to caller window when assembled. */
  monthly: Array<{ year: number; month: number; privateCount: number; tpaCount: number }>
}

type ChannelTotalsRow = {
  newPatientTpaCount: string | number | null
  newPatientPrivateCount: string | number | null
  bookedTpaSoldPrivateCount: string | number | null
  bookedPrivateSoldTpaCount: string | number | null
  bookedTpaClosedCount: string | number | null
}

type ChannelMonthRow = {
  year: string | number
  month: string | number
  privateCount: string | number | null
  tpaCount: string | number | null
}

type ChannelLocationTotalsRow = ChannelTotalsRow & {
  locationId: number | string
}

type ChannelLocationMonthRow = ChannelMonthRow & {
  locationId: number | string
}

function parseCount(value: string | number | null | undefined): number | null {
  if (value == null) return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return Math.round(n)
}

/** Match close-rate rounding: two decimal places of percent. */
function parseTpaCloseRatePercent(
  closedCount: number | null,
  tpaNewPatientCount: number | null,
): number | null {
  if (tpaNewPatientCount == null || tpaNewPatientCount === 0) return null
  if (closedCount == null || !Number.isFinite(closedCount)) return null
  return Math.round((closedCount / tpaNewPatientCount) * 10000) / 100
}

const emptyChannelActuals = (): VcpPlannerNewPatientChannelActuals => ({
  newPatientTpaCountActual: null,
  newPatientPrivateCountActual: null,
  bookedTpaSoldPrivateCountActual: null,
  bookedPrivateSoldTpaCountActual: null,
  bookedTpaClosedCountActual: null,
  tpaCloseRateActual: null,
  newPatientChannelMonthlySeries: null,
})

/**
 * Shared CTEs: first hearing test per patient with booked payer channel + location.
 * Booked channel defaults to `private` when appointment_type_id is null or
 * payer_channel is unmapped (AUDG-only / unmapped appointment types).
 */
function sqlWindowNewPatientsCtes(locationIds?: number[]): string {
  const locationClause = locationIds != null ? 'AND fht.location_id IN (?)' : ''
  return `
    WITH hearing_test_events AS (
      ${sqlHearingTestEventsUnion()}
    ),
    ranked_first_tests AS (
      SELECT
        org_id,
        patient_id,
        test_at,
        test_date,
        appointment_type_id,
        ${attributedLocationSql('location_id')} AS location_id,
        ${firstQualifyingTestRankSql()} AS rn
      FROM hearing_test_events
    ),
    first_hearing_test AS (
      SELECT org_id, patient_id, test_date AS first_test_date, appointment_type_id, location_id
      FROM ranked_first_tests
      WHERE rn = 1
    ),
    window_new_patients AS (
      SELECT
        fht.org_id,
        fht.patient_id,
        fht.first_test_date,
        fht.location_id,
        ${bookedChannelCaseSql('apt')} AS booked_channel
      FROM first_hearing_test fht
      LEFT JOIN cdr_appointment_type apt
        ON apt.id = fht.appointment_type_id
        AND apt.org_id = fht.org_id
        AND apt.deactivated_at IS NULL
      WHERE fht.first_test_date >= ?
        AND fht.first_test_date < ?
        ${locationClause}
    )
  `
}

function channelWindowBinds(
  params: VcpPlannerNewPatientChannelParams,
  includeCloseDays: boolean,
): unknown[] {
  const binds: unknown[] = [
    ...hearingTestEventsUnionParams(params.orgIds),
    params.window.startDateInclusive,
    params.window.endDateExclusive,
  ]
  if (params.locationIds != null) binds.push(params.locationIds)
  if (includeCloseDays) binds.push(...newPatientSaleJoin(params.window).binds)
  return binds
}

/**
 * Split new patients by booked payer channel (appointment-type mapping) and
 * compute booked-vs-sold crossover among HAID closers within 90 days.
 * Also returns a monthly private/TPA series for trend charts.
 */
export async function queryVcpPlannerNewPatientChannelActuals(
  dataSource: DataSource,
  params: VcpPlannerNewPatientChannelParams,
  reversalRows?: readonly CloseReversalLocationCounts[],
): Promise<VcpPlannerNewPatientChannelActuals> {
  if (params.orgIds.length === 0) {
    return emptyChannelActuals()
  }

  const managedCareCondition = managedCareInvoiceCondition('invoice')
  const windowCtes = sqlWindowNewPatientsCtes(params.locationIds)
  const saleJoin = newPatientSaleJoin(params.window)

  const [totalsRows, monthRows] = await Promise.all([
    dataSource.query<ChannelTotalsRow[]>(
      `
      ${windowCtes},
      closed_new_patients AS (
        SELECT
          wnp.org_id,
          wnp.patient_id,
          wnp.booked_channel,
          MAX(CASE WHEN ${managedCareCondition} THEN 1 ELSE 0 END) AS sold_tpa
        FROM window_new_patients wnp
        ${saleJoin.sql}
        GROUP BY wnp.org_id, wnp.patient_id, wnp.booked_channel
      )
      SELECT
        COUNT(DISTINCT CASE WHEN wnp.booked_channel = 'tpa' THEN wnp.patient_id END)
          AS newPatientTpaCount,
        COUNT(DISTINCT CASE WHEN wnp.booked_channel = 'private' THEN wnp.patient_id END)
          AS newPatientPrivateCount,
        COUNT(DISTINCT CASE
          WHEN cnp.booked_channel = 'tpa' AND cnp.sold_tpa = 0 THEN cnp.patient_id
        END) AS bookedTpaSoldPrivateCount,
        COUNT(DISTINCT CASE
          WHEN cnp.booked_channel = 'private' AND cnp.sold_tpa = 1 THEN cnp.patient_id
        END) AS bookedPrivateSoldTpaCount,
        COUNT(DISTINCT CASE
          WHEN cnp.booked_channel = 'tpa' THEN cnp.patient_id
        END) AS bookedTpaClosedCount
      FROM window_new_patients wnp
      LEFT JOIN closed_new_patients cnp
        ON cnp.org_id = wnp.org_id
        AND cnp.patient_id = wnp.patient_id
      `,
      channelWindowBinds(params, true),
    ),
    dataSource.query<ChannelMonthRow[]>(
      `
      ${windowCtes}
      SELECT
        YEAR(wnp.first_test_date) AS year,
        MONTH(wnp.first_test_date) AS month,
        COUNT(DISTINCT CASE WHEN wnp.booked_channel = 'private' THEN wnp.patient_id END)
          AS privateCount,
        COUNT(DISTINCT CASE WHEN wnp.booked_channel = 'tpa' THEN wnp.patient_id END)
          AS tpaCount
      FROM window_new_patients wnp
      GROUP BY YEAR(wnp.first_test_date), MONTH(wnp.first_test_date)
      ORDER BY year ASC, month ASC
      `,
      channelWindowBinds(params, false),
    ),
  ])

  const row = totalsRows[0]
  const tpa = parseCount(row?.newPatientTpaCount)
  const priv = parseCount(row?.newPatientPrivateCount)
  // Null only when the query returned nothing usable; zero counts are valid.
  if (tpa == null && priv == null) {
    return emptyChannelActuals()
  }

  const byMonth = new Map<string, { privateCount: number; tpaCount: number }>()
  for (const monthRow of monthRows) {
    const year = Number(monthRow.year)
    const month = Number(monthRow.month)
    if (!Number.isFinite(year) || !Number.isFinite(month)) continue
    // MySQL MONTH() is 1–12; utcMonthPeriodDates expects 0-based.
    const key = `${year}-${month}`
    byMonth.set(key, {
      privateCount: parseCount(monthRow.privateCount) ?? 0,
      tpaCount: parseCount(monthRow.tpaCount) ?? 0,
    })
  }

  const newPatientChannelMonthlySeries: VcpNewPatientChannelMonthlySnapshot[] = eachMonthInWindow(
    params.window,
  ).map(({ year, month }) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    const counts = byMonth.get(`${year}-${month + 1}`) ?? { privateCount: 0, tpaCount: 0 }
    return {
      periodStart,
      periodEnd,
      privateCount: counts.privateCount,
      tpaCount: counts.tpaCount,
    }
  })

  const tpaCount = tpa ?? 0
  const reversal = sumLocationReversals(
    reversalRows ?? (await queryCloseReversalsByLocation(dataSource, params)),
  )
  const adjusted = applyCloseReversals(
    {
      closeClosedCount: 0,
      tnsCount: 0,
      opportunisticOppClosedCount: 0,
      repurchasedCount: 0,
      channelBookedTpaClosedCount: parseCount(row?.bookedTpaClosedCount) ?? 0,
      channelBookedTpaSoldPrivateCount: parseCount(row?.bookedTpaSoldPrivateCount) ?? 0,
      channelBookedPrivateSoldTpaCount: parseCount(row?.bookedPrivateSoldTpaCount) ?? 0,
    },
    reversal,
  )

  return {
    newPatientTpaCountActual: tpaCount,
    newPatientPrivateCountActual: priv ?? 0,
    bookedTpaSoldPrivateCountActual: adjusted.channelBookedTpaSoldPrivateCount,
    bookedPrivateSoldTpaCountActual: adjusted.channelBookedPrivateSoldTpaCount,
    bookedTpaClosedCountActual: adjusted.channelBookedTpaClosedCount,
    tpaCloseRateActual: parseTpaCloseRatePercent(adjusted.channelBookedTpaClosedCount, tpaCount),
    newPatientChannelMonthlySeries,
  }
}

/** Per-location channel primitives for snapshot gather. */
export async function queryChannelPrimitivesByLocation(
  dataSource: DataSource,
  params: { orgIds: number[]; window: TrailingMonthWindow },
): Promise<VcpPlannerChannelLocationPrimitives[]> {
  if (params.orgIds.length === 0) return []

  const managedCareCondition = managedCareInvoiceCondition('invoice')
  const windowCtes = sqlWindowNewPatientsCtes()
  const saleJoin = newPatientSaleJoin(params.window)
  const hearingParams = hearingTestEventsUnionParams(params.orgIds)
  const windowParams = [params.window.startDateInclusive, params.window.endDateExclusive] as const

  const [totalsRows, monthRows] = await Promise.all([
    dataSource.query<ChannelLocationTotalsRow[]>(
      `
      ${windowCtes},
      closed_new_patients AS (
        SELECT
          wnp.org_id,
          wnp.patient_id,
          wnp.booked_channel,
          wnp.location_id,
          MAX(CASE WHEN ${managedCareCondition} THEN 1 ELSE 0 END) AS sold_tpa
        FROM window_new_patients wnp
        ${saleJoin.sql}
        GROUP BY wnp.org_id, wnp.patient_id, wnp.booked_channel, wnp.location_id
      )
      SELECT
        wnp.location_id AS locationId,
        COUNT(DISTINCT CASE WHEN wnp.booked_channel = 'tpa' THEN wnp.patient_id END)
          AS newPatientTpaCount,
        COUNT(DISTINCT CASE WHEN wnp.booked_channel = 'private' THEN wnp.patient_id END)
          AS newPatientPrivateCount,
        COUNT(DISTINCT CASE
          WHEN cnp.booked_channel = 'tpa' AND cnp.sold_tpa = 0 THEN cnp.patient_id
        END) AS bookedTpaSoldPrivateCount,
        COUNT(DISTINCT CASE
          WHEN cnp.booked_channel = 'private' AND cnp.sold_tpa = 1 THEN cnp.patient_id
        END) AS bookedPrivateSoldTpaCount,
        COUNT(DISTINCT CASE
          WHEN cnp.booked_channel = 'tpa' THEN cnp.patient_id
        END) AS bookedTpaClosedCount
      FROM window_new_patients wnp
      LEFT JOIN closed_new_patients cnp
        ON cnp.org_id = wnp.org_id
        AND cnp.patient_id = wnp.patient_id
      GROUP BY wnp.location_id
      `,
      [...hearingParams, ...windowParams, ...saleJoin.binds],
    ),
    dataSource.query<ChannelLocationMonthRow[]>(
      `
      ${windowCtes}
      SELECT
        wnp.location_id AS locationId,
        YEAR(wnp.first_test_date) AS year,
        MONTH(wnp.first_test_date) AS month,
        COUNT(DISTINCT CASE WHEN wnp.booked_channel = 'private' THEN wnp.patient_id END)
          AS privateCount,
        COUNT(DISTINCT CASE WHEN wnp.booked_channel = 'tpa' THEN wnp.patient_id END)
          AS tpaCount
      FROM window_new_patients wnp
      GROUP BY wnp.location_id, YEAR(wnp.first_test_date), MONTH(wnp.first_test_date)
      `,
      [...hearingParams, ...windowParams],
    ),
  ])

  const byLocation = new Map<number, VcpPlannerChannelLocationPrimitives>()
  for (const row of totalsRows) {
    const locationId = Number(row.locationId) || 0
    byLocation.set(locationId, {
      locationId,
      newPatientTpaCount: parseCount(row.newPatientTpaCount) ?? 0,
      newPatientPrivateCount: parseCount(row.newPatientPrivateCount) ?? 0,
      bookedTpaSoldPrivateCount: parseCount(row.bookedTpaSoldPrivateCount) ?? 0,
      bookedPrivateSoldTpaCount: parseCount(row.bookedPrivateSoldTpaCount) ?? 0,
      bookedTpaClosedCount: parseCount(row.bookedTpaClosedCount) ?? 0,
      monthly: [],
    })
  }
  for (const row of monthRows) {
    const locationId = Number(row.locationId) || 0
    let cell = byLocation.get(locationId)
    if (cell == null) {
      cell = {
        locationId,
        newPatientTpaCount: 0,
        newPatientPrivateCount: 0,
        bookedTpaSoldPrivateCount: 0,
        bookedPrivateSoldTpaCount: 0,
        bookedTpaClosedCount: 0,
        monthly: [],
      }
      byLocation.set(locationId, cell)
    }
    cell.monthly.push({
      year: Number(row.year),
      month: Number(row.month),
      privateCount: parseCount(row.privateCount) ?? 0,
      tpaCount: parseCount(row.tpaCount) ?? 0,
    })
  }

  return [...byLocation.values()]
}

export type CloserLocationMonthRow = {
  locationId: number
  year: number
  month: number
  privateClosedCount: number
  tpaClosedCount: number
}

/**
 * Month-additive HAID closers by booked channel, first-test location and
 * first-test calendar month. Not invoice-month units.
 */
export async function queryClosersByLocationMonthly(
  dataSource: DataSource,
  params: {
    orgIds: number[]
    window: TrailingMonthWindow
    /** Month-grain reversals already loaded for this window. Skips a second scan. */
    reversalRows?: readonly CloseReversalMonthRow[]
  },
): Promise<CloserLocationMonthRow[]> {
  if (params.orgIds.length === 0) return []
  const windowCtes = sqlWindowNewPatientsCtes()
  const saleJoin = newPatientSaleJoin(params.window)
  const hearingParams = hearingTestEventsUnionParams(params.orgIds)
  const windowParams = [params.window.startDateInclusive, params.window.endDateExclusive] as const
  const [rows, reversals] = await Promise.all([
    dataSource.query<
      Array<{
        locationId: string | number
        year: string | number
        month: string | number
        privateClosedCount: string | number | null
        tpaClosedCount: string | number | null
      }>
    >(
      `
      ${windowCtes},
      closed_new_patients AS (
        SELECT
          wnp.org_id,
          wnp.patient_id,
          wnp.booked_channel,
          wnp.location_id,
          wnp.first_test_date
        FROM window_new_patients wnp
        ${saleJoin.sql}
        GROUP BY wnp.org_id, wnp.patient_id, wnp.booked_channel, wnp.location_id, wnp.first_test_date
      )
      SELECT
        cnp.location_id AS locationId,
        YEAR(cnp.first_test_date) AS year,
        MONTH(cnp.first_test_date) AS month,
        COUNT(DISTINCT CASE WHEN cnp.booked_channel = 'private' THEN cnp.patient_id END)
          AS privateClosedCount,
        COUNT(DISTINCT CASE WHEN cnp.booked_channel = 'tpa' THEN cnp.patient_id END)
          AS tpaClosedCount
      FROM closed_new_patients cnp
      GROUP BY cnp.location_id, YEAR(cnp.first_test_date), MONTH(cnp.first_test_date)
      `,
      [...hearingParams, ...windowParams, ...saleJoin.binds],
    ),
    params.reversalRows != null
      ? Promise.resolve(params.reversalRows)
      : queryCloseReversalsByLocationMonthly(dataSource, params),
  ])
  const closers = rows.map((row) => ({
    locationId: Number(row.locationId) || 0,
    year: Number(row.year),
    month: Number(row.month),
    privateClosedCount: parseCount(row.privateClosedCount) ?? 0,
    tpaClosedCount: parseCount(row.tpaClosedCount) ?? 0,
  }))
  return applyMonthlyCloserReversals(closers, reversals)
}

/**
 * Subtract return-month reversals from first-test-month closers.
 * A return month with no closer row stays in the series as a negative count.
 */
export function applyMonthlyCloserReversals(
  closers: readonly CloserLocationMonthRow[],
  reversals: readonly CloseReversalMonthRow[],
): CloserLocationMonthRow[] {
  const byKey = new Map<string, CloserLocationMonthRow>()
  for (const row of closers) {
    byKey.set(`${row.locationId}-${row.year}-${row.month}`, { ...row })
  }
  for (const reversal of reversals) {
    const key = `${reversal.locationId}-${reversal.returnYear}-${reversal.returnMonth}`
    const cell = byKey.get(key) ?? {
      locationId: reversal.locationId,
      year: reversal.returnYear,
      month: reversal.returnMonth,
      privateClosedCount: 0,
      tpaClosedCount: 0,
    }
    if (reversal.bookedChannel === 'private') cell.privateClosedCount -= reversal.count
    else cell.tpaClosedCount -= reversal.count
    byKey.set(key, cell)
  }
  return [...byKey.values()]
}
