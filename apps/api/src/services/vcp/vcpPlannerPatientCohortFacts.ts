import type { DataSource } from 'typeorm'
import type { VcpPlannerFacts } from '@quiver/types'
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

  for (const orgId of params.orgIds) {
    await ensureOrgCohortMonths(dataSource, orgId, params.window)
  }

  const actuals = await queryCohortCountsFromMembership(dataSource, params.orgIds, params.window)
  return {
    newPatientCount: actuals.newPatientCount,
    newPatientCohortMonthlySeries: actuals.newPatientCohortMonthlySeries,
    repurchaseOppCount: actuals.repurchaseOppCount,
    repurchaseCohortMonthlySeries: actuals.repurchaseCohortMonthlySeries,
  }
}

export async function ensureOrgCohortMonths(
  dataSource: DataSource,
  orgId: number,
  window: TrailingMonthWindow,
): Promise<void> {
  const months = eachMonthInWindow(window)
  const repo = dataSource.getRepository(RptOrgMonthlyCohortMaterialized)
  for (const { year, month } of months) {
    const calendarMonth = month + 1
    const existing = await repo.findOne({ where: { orgId, year, month: calendarMonth } })
    if (existing == null) {
      await materializeOrgMonth(dataSource, orgId, year, calendarMonth)
    }
  }
}

export async function materializeOrgMonth(
  dataSource: DataSource,
  orgId: number,
  year: number,
  month: number,
): Promise<void> {
  const monthIndex0 = month - 1
  const membership = await queryPatientCohortMembershipForMonth(
    dataSource,
    [orgId],
    year,
    monthIndex0,
  )
  const computedAt = new Date()

  await dataSource.transaction(async (manager) => {
    await manager.delete(RptOrgMonthlyCohortMember, { orgId, year, month })

    const memberRows: Array<{
      orgId: number
      year: number
      month: number
      cohortType: RptOrgMonthlyCohortType
      patientId: number
      testAt: Date
      computedAt: Date
    }> = []

    for (const member of membership.newPatientMembers) {
      memberRows.push({
        orgId,
        year,
        month,
        cohortType: 'new_patient',
        patientId: member.patientId,
        testAt: member.testAt,
        computedAt,
      })
    }
    for (const member of membership.repurchaseMembers) {
      memberRows.push({
        orgId,
        year,
        month,
        cohortType: 'repurchase',
        patientId: member.patientId,
        testAt: member.testAt,
        computedAt,
      })
    }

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
}
