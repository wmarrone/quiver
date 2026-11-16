import { afterAll, expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { Location } from '../../../apps/api/src/entities/Location'
import { RptOrgLocationMonthlyKpiSnapshot } from '../../../apps/api/src/entities/RptOrgLocationMonthlyKpiSnapshot'
import { emptyMonthlyKpiPrimitives } from '../../../apps/api/src/services/kpiHistory/poolMonthlyKpiPrimitives'
import { resolveKpiHistoryWindow } from '../../../apps/api/src/services/kpiHistory/kpiHistoryWindow'
import { writeMonthlyKpiHistory } from '../../../apps/api/src/services/kpiHistory/writeMonthlyKpiHistory'
import { acquireCohortRecomputeLock } from '../../../apps/api/src/services/rpt/cohortRecomputeLock'
import { COHORT_RECOMPUTE_RUNNING_TTL_MS } from '../../../apps/api/src/services/rpt/cohortRecomputeClock'
import { queryActiveDatabaseCountsByLocation } from '../../../apps/api/src/services/metrics/activeDatabaseByLocation'
import { queryActiveDatabasePracticeDistinct } from '../../../apps/api/src/services/vcp/vcpPlannerActiveDatabaseActuals'
import { deleteDeliveryFixtures, seedDeliveryPractice, seedPatient } from '../vcp/deliveryFixture'
import { describeDb } from '../setup'

const holder = 'kpi-history-write'
const september = { year: 2026, month: 9 }

describeDb('integration: KPI history write', () => {
  afterAll(async () => {
    if (!AppDataSource.isInitialized) return
    const orgIds = (
      await AppDataSource.query(`SELECT id FROM org WHERE name LIKE 'VCP delivery KPI history%'`)
    ).map((row: { id: number }) => row.id)
    if (orgIds.length > 0) {
      await AppDataSource.query(
        `DELETE FROM rpt_org_location_monthly_kpi_snapshot WHERE org_id IN (?)`,
        [orgIds],
      )
      await AppDataSource.query(`DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?)`, [
        orgIds,
      ])
    }
    await deleteDeliveryFixtures()
  })

  it('counts one patient at two locations once, then a second run does not widen', async () => {
    const fx = await seedDeliveryPractice('KPI history')
    const other = new Location()
    other.orgId = fx.org.id
    other.name = 'Other clinic'
    other.type = 'clinic'
    other.timeZone = 'America/Chicago'
    other.internalCode = `kpi-${fx.org.id}`
    other.deactivatedAt = null
    const savedOther = await AppDataSource.getRepository(Location).save(other)
    const patient = await seedPatient(fx, 'Shared')
    await saveVisit(fx.org.id, fx.captureId, patient.id, fx.location.id)
    await saveVisit(fx.org.id, fx.captureId, patient.id, savedOther.id)

    const byLocation = await queryActiveDatabaseCountsByLocation(AppDataSource, {
      orgId: fx.org.id,
      year: 2026,
      month: 8,
    })
    expect(byLocation.get(fx.location.id)).toBe(1)
    expect(byLocation.get(savedOther.id)).toBe(1)
    const distinct = await queryActiveDatabasePracticeDistinct(AppDataSource, {
      orgId: fx.org.id,
      year: 2026,
      month: 8,
    })
    expect(distinct).toBe(1)

    const stale = new RptOrgLocationMonthlyKpiSnapshot()
    stale.orgId = fx.org.id
    stale.locationId = fx.location.id
    stale.year = 2026
    stale.month = 8
    stale.primitives = emptyMonthlyKpiPrimitives()
    stale.computationVersion = 0
    stale.definitionVersion = 2
    stale.computedAt = new Date('2026-08-01T00:00:00.000Z')
    await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).save(stale)

    const first = await resolveKpiHistoryWindow(AppDataSource, fx.org.id, september, september)
    expect(first.widened).toBe(true)
    expect(first.from).toEqual({ year: 2026, month: 8 })
    expect(
      await acquireCohortRecomputeLock(
        AppDataSource,
        fx.org.id,
        holder,
        COHORT_RECOMPUTE_RUNNING_TTL_MS,
      ),
    ).toBe(true)
    await writeMonthlyKpiHistory(AppDataSource, fx.org.id, first.from, september, { holder })

    const rows = await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).find({
      where: { orgId: fx.org.id, year: 2026, month: 9 },
    })
    const practice = rows.find((row) => row.locationId === -1)
    expect(practice?.primitives.activeDatabasePracticeDistinct).toBe(1)
    const locations = rows.filter((row) => row.locationId > 0)
    expect(locations.map((row) => row.primitives.activeDatabase).sort()).toEqual([1, 1])

    const quiet = await resolveKpiHistoryWindow(AppDataSource, fx.org.id, september, september)
    expect(quiet).toEqual({ from: september, widened: false })
    const before = await monthKeys(fx.org.id)
    await writeMonthlyKpiHistory(AppDataSource, fx.org.id, quiet.from, september, { holder })
    expect(await monthKeys(fx.org.id)).toEqual(before)
  })
})

async function saveVisit(
  orgId: number,
  captureId: string,
  patientId: number,
  locationId: number,
): Promise<void> {
  const visit = new CdrVisit()
  visit.orgId = orgId
  visit.patientId = patientId
  visit.locationId = locationId
  visit.sourceCaptureId = captureId
  visit.scheduledAt = new Date('2026-09-15T15:00:00.000Z')
  visit.scheduledEndAt = new Date('2026-09-15T15:30:00.000Z')
  visit.status = 'completed'
  visit.visitAnchorDate = '2026-09-15'
  visit.deactivatedAt = null
  await AppDataSource.getRepository(CdrVisit).save(visit)
}

async function monthKeys(orgId: number): Promise<string[]> {
  const rows = await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).find({
    where: { orgId },
    select: ['year', 'month'],
  })
  return [...new Set(rows.map((row) => `${row.year}-${row.month}`))].sort()
}
