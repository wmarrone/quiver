import { In, type DataSource } from 'typeorm'
import type { VcpPlannerFacts } from '@quiver/types'
import { assertCohortFence } from '../rpt/cohortRecomputeLock'
import { patientCohortComputationVersion } from '../rpt/patientCohortComputationVersion'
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

  await checkOrgCohortWatermarks(dataSource, params.orgIds, params.window)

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
 * Report missing cohort watermarks for the window. Never writes member rows.
 * Precompute and the admin recompute are the only writers. A live-path snapshot
 * miss logs once from each reader that calls this.
 */
export async function checkOrgCohortWatermarks(
  dataSource: DataSource,
  orgIds: readonly number[],
  window: TrailingMonthWindow,
): Promise<void> {
  if (orgIds.length === 0) {
    return
  }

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

  let missing = 0
  for (const orgId of orgIds) {
    for (const { year, month } of calendarMonths) {
      if (!existingKeys.has(`${orgId}:${year}-${month}`)) {
        missing += 1
      }
    }
  }

  if (missing === 0) {
    return
  }

  console.warn(
    `[vcp-cohorts] ${missing} missing cohort month(s) left empty; precompute or admin recompute fills them`,
  )
}

export type MaterializeOrgMonthOptions = {
  throwIfLostLease?: () => void
  fence: { holder: string }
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
  options: MaterializeOrgMonthOptions,
): Promise<MaterializeOrgMonthCounts> {
  // A cast or mock can omit the fence. Throw before any query or transaction.
  const holder = (options as MaterializeOrgMonthOptions | undefined)?.fence?.holder
  if (holder == null || holder.length === 0) {
    throw new Error('materializeOrgMonth requires a cohort fence')
  }
  const monthIndex0 = month - 1
  const membership = await queryPatientCohortMembershipForMonth(
    dataSource,
    [orgId],
    year,
    monthIndex0,
  )
  options.throwIfLostLease?.()
  const computedAt = new Date()
  const definitionVersion = patientCohortComputationVersion()
  let rowsDeleted = 0
  let rowsInserted = 0

  await dataSource.transaction(async (manager) => {
    await assertCohortFence(
      (sql, params) => manager.query(sql, params),
      orgId,
      options.fence.holder,
    )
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
      definitionVersion: number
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
        definitionVersion,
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
        definitionVersion,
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
      existing.definitionVersion = definitionVersion
      await materializedRepo.save(existing)
      return
    }
    await materializedRepo.save(
      materializedRepo.create({
        orgId,
        year,
        month,
        computedAt,
        definitionVersion,
      }),
    )
  })
  return { rowsDeleted, rowsInserted }
}
