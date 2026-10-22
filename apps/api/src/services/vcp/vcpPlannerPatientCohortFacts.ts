import { In, type DataSource } from 'typeorm'
import type { VcpPlannerFacts } from '@quiver/types'
import { isVcpPlannerLazyMaterialize } from '../../config/env'
import { assertCohortFence } from '../rpt/cohortRecomputeLock'
import { RptOrgMonthlyCohortMaterialized } from '../../entities/RptOrgMonthlyCohortMaterialized'
import {
  RptOrgMonthlyCohortMember,
  type RptOrgMonthlyCohortType,
} from '../../entities/RptOrgMonthlyCohortMember'
import {
  queryCohortCountsFromMembership,
  queryPatientCohortMembershipForMonth,
} from './vcpPatientCohortQueries'
import type { TrailingMonthWindow } from './vcpTrailingWindow'
import { eachMonthInWindow } from './vcpTrailingWindow'

export type VcpPlannerPatientCohortParams = {
  orgIds: readonly number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

/** In-flight ensures keyed by orgIds + window so parallel actuals share one pass. */
const inFlightEnsures = new Map<string, Promise<void>>()

function ensureKey(orgIds: readonly number[], window: TrailingMonthWindow): string {
  return `${[...orgIds].sort((a, b) => a - b).join(',')}|${window.periodStart}|${window.periodEnd}`
}

export async function queryVcpPlannerPatientCohortFacts(
  dataSource: DataSource,
  params: VcpPlannerPatientCohortParams,
): Promise<VcpPlannerFacts> {
  if (params.orgIds.length === 0) {
    return {
      newPatientCount: null,
      newPatientCohortMonthlySeries: null,
      repurchaseOppCount: null,
      repurchaseCohortMonthlySeries: null,
    }
  }

  await ensureOrgCohortMonths(dataSource, params.orgIds, params.window)

  const actuals = await queryCohortCountsFromMembership(
    dataSource,
    params.orgIds,
    params.window,
    params.locationIds,
  )
  return {
    newPatientCount: actuals.newPatientCount,
    newPatientCohortMonthlySeries: actuals.newPatientCohortMonthlySeries,
    repurchaseOppCount: actuals.repurchaseOppCount,
    repurchaseCohortMonthlySeries: actuals.repurchaseCohortMonthlySeries,
  }
}

/**
 * Ensure cohort membership is materialized for every (org, month) in the window.
 * Batches the existence check into one query and materializes only missing cells
 * in parallel. Concurrent callers for the same org set + window share one in-flight promise.
 */
export async function ensureOrgCohortMonths(
  dataSource: DataSource,
  orgIds: readonly number[] | number,
  window: TrailingMonthWindow,
): Promise<void> {
  const ids = typeof orgIds === 'number' ? [orgIds] : [...orgIds]
  if (ids.length === 0) {
    return
  }

  const key = ensureKey(ids, window)
  let pending = inFlightEnsures.get(key)
  if (pending == null) {
    pending = ensureOrgCohortMonthsImpl(dataSource, ids, window).finally(() => {
      inFlightEnsures.delete(key)
    })
    inFlightEnsures.set(key, pending)
  }
  return pending
}

async function ensureOrgCohortMonthsImpl(
  dataSource: DataSource,
  orgIds: readonly number[],
  window: TrailingMonthWindow,
): Promise<void> {
  const months = eachMonthInWindow(window)
  if (months.length === 0) {
    return
  }

  const calendarMonths = months.map(({ year, month }) => ({ year, month: month + 1 }))
  const years = [...new Set(calendarMonths.map((m) => m.year))]
  const monthNumbers = [...new Set(calendarMonths.map((m) => m.month))]
  const needed = new Set(calendarMonths.map((m) => `${m.year}-${m.month}`))

  const existing = await dataSource.getRepository(RptOrgMonthlyCohortMaterialized).find({
    where: {
      orgId: In([...orgIds]),
      year: In(years),
      month: In(monthNumbers),
    },
    select: ['orgId', 'year', 'month'],
  })

  const existingKeys = new Set(
    existing
      .filter((row) => needed.has(`${row.year}-${row.month}`))
      .map((row) => `${row.orgId}:${row.year}-${row.month}`),
  )

  const missing: Array<{ orgId: number; year: number; month: number }> = []
  for (const orgId of orgIds) {
    for (const { year, month } of calendarMonths) {
      if (!existingKeys.has(`${orgId}:${year}-${month}`)) {
        missing.push({ orgId, year, month })
      }
    }
  }

  if (missing.length === 0) {
    return
  }

  if (!isVcpPlannerLazyMaterialize()) {
    console.warn(
      `[vcp-cohorts] lazy materialize off; skipping ${missing.length} missing cohort month(s) ` +
        `(precompute owns fills)`,
    )
    return
  }

  await Promise.all(
    missing.map(({ orgId, year, month }) => materializeOrgMonth(dataSource, orgId, year, month)),
  )
}

export type MaterializeOrgMonthOptions = {
  throwIfLostLease?: () => void
  fence?: { holder: string }
}

export type MaterializeOrgMonthCounts = {
  rowsDeleted: number
  rowsInserted: number
}

export async function materializeOrgMonth(
  dataSource: DataSource,
  orgId: number,
  year: number,
  month: number,
  options?: MaterializeOrgMonthOptions,
): Promise<MaterializeOrgMonthCounts> {
  const monthIndex0 = month - 1
  const membership = await queryPatientCohortMembershipForMonth(
    dataSource,
    [orgId],
    year,
    monthIndex0,
  )
  options?.throwIfLostLease?.()
  const computedAt = new Date()
  let rowsDeleted = 0
  let rowsInserted = 0

  await dataSource.transaction(async (manager) => {
    if (options?.fence != null) {
      await assertCohortFence(
        (sql, params) => manager.query(sql, params),
        orgId,
        options.fence.holder,
      )
    }
    rowsDeleted = await manager.count(RptOrgMonthlyCohortMember, {
      where: { orgId, year, month },
    })
    await manager.delete(RptOrgMonthlyCohortMember, { orgId, year, month })

    const memberRows: Array<{
      orgId: number
      locationId: number
      year: number
      month: number
      cohortType: RptOrgMonthlyCohortType
      patientId: number
      testDate: string
      computedAt: Date
    }> = []

    for (const member of membership.newPatientMembers) {
      memberRows.push({
        orgId,
        locationId: member.locationId,
        year,
        month,
        cohortType: 'new_patient',
        patientId: member.patientId,
        testDate: member.testDate,
        computedAt,
      })
    }
    for (const member of membership.repurchaseMembers) {
      memberRows.push({
        orgId,
        locationId: member.locationId,
        year,
        month,
        cohortType: 'repurchase',
        patientId: member.patientId,
        testDate: member.testDate,
        computedAt,
      })
    }

    rowsInserted = memberRows.length
    if (memberRows.length > 0) {
      await manager.save(RptOrgMonthlyCohortMember, memberRows)
    }

    const materializedRepo = manager.getRepository(RptOrgMonthlyCohortMaterialized)
    const existing = await materializedRepo.findOne({ where: { orgId, year, month } })
    if (existing != null) {
      existing.computedAt = computedAt
      await materializedRepo.save(existing)
      return
    }
    await materializedRepo.save(
      materializedRepo.create({
        orgId,
        year,
        month,
        computedAt,
      }),
    )
  })
  return { rowsDeleted, rowsInserted }
}
