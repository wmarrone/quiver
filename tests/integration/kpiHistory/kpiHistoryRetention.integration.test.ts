import { afterAll, expect, it } from 'vitest'
import { DEFINITION_VERSION } from '@quiver/definitions'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { Location } from '../../../apps/api/src/entities/Location'
import { RptLocationMonthlyHours } from '../../../apps/api/src/entities/RptLocationMonthlyHours'
import { RptOrgLocationMonthlyKpiSnapshot } from '../../../apps/api/src/entities/RptOrgLocationMonthlyKpiSnapshot'
import { RptOrgMonthlyCohortMaterialized } from '../../../apps/api/src/entities/RptOrgMonthlyCohortMaterialized'
import { RptOrgMonthlyCohortMember } from '../../../apps/api/src/entities/RptOrgMonthlyCohortMember'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { getCommitSha, getEnvName } from '../../../apps/api/src/config/env'
import { KPI_HISTORY_COMPUTATION_VERSION } from '../../../apps/api/src/services/kpiHistory/kpiHistoryVersions'
import { emptyMonthlyKpiPrimitives } from '../../../apps/api/src/services/kpiHistory/poolMonthlyKpiPrimitives'
import { readKpiHistory } from '../../../apps/api/src/services/kpiHistory/kpiHistoryReadService'
import { resolveKpiHistoryWindow } from '../../../apps/api/src/services/kpiHistory/kpiHistoryWindow'
import { writeMonthlyKpiHistory } from '../../../apps/api/src/services/kpiHistory/writeMonthlyKpiHistory'
import type { KpiScopeHit } from '../../../apps/api/src/services/kpiHistory/kpiHistoryScopeService'
import { COHORT_RECOMPUTE_RUNNING_TTL_MS } from '../../../apps/api/src/services/rpt/cohortRecomputeClock'
import {
  acquireCohortRecomputeLock,
  releaseCohortRecomputeLock,
} from '../../../apps/api/src/services/rpt/cohortRecomputeLock'
import {
  COHORT_RECOMPUTE_ACTIONS,
  COHORT_RECOMPUTE_RESOURCE_TYPE,
  systemAuditIdentity,
} from '../../../apps/api/src/services/rpt/cohortRecomputeAudit'
import { payloadFromRun } from '../../../apps/api/src/services/rpt/cohortRecomputeRun'
import { patientCohortComputationVersion } from '../../../apps/api/src/services/rpt/patientCohortComputationVersion'
import { runGuardedCohortRecompute } from '../../../apps/api/src/services/rpt/runGuardedCohortRecompute'
import { insertCohortRecomputeWork } from '../../../apps/api/src/services/workQueue/scheduledWorkQueue'
import {
  precomputeAllOrgs,
  trailingPrecomputeRange,
} from '../../../apps/api/src/services/vcp/precomputeVcpPlanner'
import {
  deleteDeliveryFixtures,
  seedDeliveryPractice,
  seedPatient,
  type DeliveryFixture,
} from '../vcp/deliveryFixture'
import { describeDb } from '../setup'

const NEXT_VERSION = {
  computation: KPI_HISTORY_COMPUTATION_VERSION + 1,
  definition: DEFINITION_VERSION,
}

describeDb('integration: KPI history backfill and retention', () => {
  const orgs: DeliveryFixture[] = []

  afterAll(async () => {
    if (!AppDataSource.isInitialized || orgs.length === 0) return
    const ids = orgs.map((row) => row.org.id)
    await AppDataSource.query(
      `DELETE FROM rpt_org_location_monthly_kpi_snapshot WHERE org_id IN (?)`,
      [ids],
    )
    await AppDataSource.query(`DELETE FROM rpt_location_monthly_hours WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?)`, [
      ids,
    ])
    await AppDataSource.query(`DELETE FROM scheduled_work_item WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(
      `DELETE FROM audit_log WHERE actor_org_id IN (?) OR effective_org_id IN (?) OR (resource_type = ? AND resource_id IN (?))`,
      [ids, ids, COHORT_RECOMPUTE_RESOURCE_TYPE, ids],
    )
    await deleteDeliveryFixtures()
  })

  it('keeps a 100-month row through a 36-month run and finishes a stopped chunk', async () => {
    const fx = await seedDeliveryPractice('kpi-retention')
    orgs.push(fx)
    await seedPatient(fx, 'Retention')
    await saveVisit(fx, '2026-10-15')
    await saveSnapshot(fx.org.id, fx.location.id, 2018, 7, { hours: 96 })
    await saveSnapshot(fx.org.id, -1, 2018, 7, { hours: 96 })

    await withLock(fx.org.id, async (holder) => {
      await writeMonthlyKpiHistory(
        AppDataSource,
        fx.org.id,
        { year: 2023, month: 11 },
        { year: 2026, month: 10 },
        { holder },
      )
    })
    expect((await snapshotAt(fx.org.id, -1, 2018, 7))?.primitives.hours).toBe(96)
    expect((await snapshotAt(fx.org.id, fx.location.id, 2018, 7))?.primitives.hours).toBe(96)
    await saveVisit(fx, '2025-10-15')

    let stopped = false
    await withLock(fx.org.id, async (holder) => {
      let calls = 0
      await expect(
        writeMonthlyKpiHistory(
          AppDataSource,
          fx.org.id,
          { year: 2025, month: 10 },
          { year: 2026, month: 10 },
          {
            holder,
            throwIfStopped: () => {
              calls += 1
              if (calls >= 2) throw new Error('stopped')
            },
          },
        ),
      ).rejects.toThrow('stopped')
      stopped = calls >= 2
    })
    expect(stopped).toBe(true)
    expect(await snapshotAt(fx.org.id, fx.location.id, 2025, 10)).toBeNull()
    const newestAfterStop = await snapshotAt(fx.org.id, fx.location.id, 2026, 10)
    expect(newestAfterStop).not.toBeNull()

    await withLock(fx.org.id, async (holder) => {
      await writeMonthlyKpiHistory(
        AppDataSource,
        fx.org.id,
        { year: 2025, month: 10 },
        { year: 2026, month: 10 },
        { holder },
      )
    })
    expect(await snapshotAt(fx.org.id, fx.location.id, 2025, 10)).not.toBeNull()
    expect((await snapshotAt(fx.org.id, fx.location.id, 2026, 10))?.primitives).toEqual(
      newestAfterStop?.primitives,
    )
    expect((await snapshotAt(fx.org.id, -1, 2018, 7))?.primitives.hours).toBe(96)
  }, 180_000)

  it('keeps a 96-month row in the KPI table and the cohort and hours tables', async () => {
    const fx = await seedDeliveryPractice('kpi-old-row')
    orgs.push(fx)
    const patient = await seedPatient(fx, 'Oldrow')
    await saveSnapshot(fx.org.id, fx.location.id, 2018, 11, { hours: 4 })
    await saveSnapshot(fx.org.id, -1, 2018, 11, { hours: 4 })
    const member = new RptOrgMonthlyCohortMember()
    member.orgId = fx.org.id
    member.locationId = fx.location.id
    member.year = 2018
    member.month = 11
    member.cohortType = 'new_patient'
    member.patientId = patient.id
    member.testDate = '2018-11-15'
    member.computedAt = new Date('2018-11-15T00:00:00.000Z')
    member.definitionVersion = DEFINITION_VERSION
    await AppDataSource.getRepository(RptOrgMonthlyCohortMember).save(member)
    const watermark = new RptOrgMonthlyCohortMaterialized()
    watermark.orgId = fx.org.id
    watermark.year = 2018
    watermark.month = 11
    watermark.computedAt = new Date('2018-11-15T00:00:00.000Z')
    watermark.definitionVersion = DEFINITION_VERSION
    await AppDataSource.getRepository(RptOrgMonthlyCohortMaterialized).save(watermark)
    const hours = new RptLocationMonthlyHours()
    hours.orgId = fx.org.id
    hours.locationId = fx.location.id
    hours.year = 2018
    hours.month = 11
    hours.hours = '4.00'
    hours.source = 'manual'
    hours.updatedByUserId = null
    await AppDataSource.getRepository(RptLocationMonthlyHours).save(hours)

    const version = patientCohortComputationVersion()
    const previous = process.env.AUTH_SYSTEM_AUDIT_ORG_ID
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(fx.org.id)
    try {
      const precompute = await precomputeAllOrgs(AppDataSource, {
        orgIds: [fx.org.id],
        trailingMonths: 1,
        asOf: new Date('2026-11-08T18:00:00.000Z'),
      })
      const visited = precompute.results.find((row) => row.orgId === fx.org.id)
      expect(visited?.cohortMonths).toBeGreaterThan(0)

      const guarded = await runGuardedCohortRecompute({
        dataSource: AppDataSource,
        orgId: fx.org.id,
        from: '2026-10',
        to: '2026-10',
        runSlug: generateSlug(),
        identity: systemAuditIdentity(fx.org.id, 'kpi-history-retention', null, null),
        oldVersion: version,
        newVersion: version,
        environment: getEnvName(),
        commitSha: getCommitSha(),
        writeIntent: true,
      })
      expect(guarded.outcome).toBe('completed')
    } finally {
      if (previous == null) delete process.env.AUTH_SYSTEM_AUDIT_ORG_ID
      else process.env.AUTH_SYSTEM_AUDIT_ORG_ID = previous
    }

    expect((await snapshotAt(fx.org.id, -1, 2018, 11))?.primitives.hours).toBe(4)
    expect(
      await AppDataSource.getRepository(RptOrgMonthlyCohortMember).findOne({
        where: { orgId: fx.org.id, year: 2018, month: 11, patientId: patient.id },
      }),
    ).not.toBeNull()
    expect(
      await AppDataSource.getRepository(RptOrgMonthlyCohortMaterialized).findOne({
        where: { orgId: fx.org.id, year: 2018, month: 11 },
      }),
    ).not.toBeNull()
    expect(
      await AppDataSource.getRepository(RptLocationMonthlyHours).findOne({
        where: { orgId: fx.org.id, year: 2018, month: 11 },
      }),
    ).not.toBeNull()

    const intent = await AppDataSource.getRepository(AuditLog).findOne({
      where: {
        action: COHORT_RECOMPUTE_ACTIONS.intent,
        resourceType: COHORT_RECOMPUTE_RESOURCE_TYPE,
        resourceId: fx.org.id,
      },
      order: { id: 'DESC' },
    })
    expect(intent?.details.from).toBe('2026-10')
    expect(intent?.details.to).toBe('2026-10')
    const written = await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).find({
      where: { orgId: fx.org.id, year: 2026, month: 10 },
    })
    expect(written.length).toBeGreaterThan(0)
  }, 180_000)

  it('runs the nightly bump once, audits the widened range, and leaves a mixed group blank', async () => {
    const asOf = new Date('2026-11-08T18:00:00.000Z')
    const trailing = trailingPrecomputeRange(1, asOf)
    expect(trailing).toEqual({ from: { year: 2026, month: 11 }, to: { year: 2026, month: 11 } })
    const widened = [{ year: 2026, month: 9 }, { year: 2026, month: 10 }, trailing.to]

    const bumped = await seedDeliveryPractice('kpi-nightly-bump')
    const behind = await seedDeliveryPractice('kpi-nightly-behind')
    const onboarded = await seedDeliveryPractice('kpi-nightly-new')
    orgs.push(bumped, behind, onboarded)
    await seedPatient(bumped, 'Bump')
    await seedPatient(behind, 'Behind')
    await saveVisit(onboarded, '2026-11-15')

    const closed = new Location()
    closed.orgId = bumped.org.id
    closed.name = 'Closed after history'
    closed.type = 'clinic'
    closed.timeZone = 'America/Chicago'
    closed.internalCode = generateSlug()
    closed.operatingUnitId = null
    closed.deactivatedAt = null
    const savedClosed = await AppDataSource.getRepository(Location).save(closed)
    for (const point of widened) {
      await saveSnapshot(
        bumped.org.id,
        bumped.location.id,
        point.year,
        point.month,
        { hours: 4 },
        0,
      )
      await saveSnapshot(bumped.org.id, 0, point.year, point.month, { hours: 4 }, 0)
      await saveSnapshot(bumped.org.id, -1, point.year, point.month, { hours: 4 }, 0)
    }
    await saveSnapshot(bumped.org.id, savedClosed.id, 2026, 9, { hours: 2 }, 0)
    savedClosed.deactivatedAt = new Date('2026-09-01T00:00:00.000Z')
    await AppDataSource.getRepository(Location).save(savedClosed)
    await saveSnapshot(behind.org.id, -1, 2026, 9, { hours: 9 }, 0)

    const first = await nightly([bumped.org.id, onboarded.org.id], asOf)
    const bumpedResult = first.results.find((row) => row.orgId === bumped.org.id)
    const onboardedResult = first.results.find((row) => row.orgId === onboarded.org.id)
    expect(bumpedResult?.cohortMonths).toBe(widened.length)
    expect(bumpedResult?.hoursCells).toBe(widened.length)
    expect(onboardedResult?.cohortMonths).toBe(1)
    expect(onboardedResult?.hoursCells).toBe(1)

    const bumpedRows = await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).find({
      where: { orgId: bumped.org.id },
    })
    expect(monthKeys(bumpedRows)).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(
      bumpedRows.every((row) => row.computationVersion === KPI_HISTORY_COMPUTATION_VERSION),
    ).toBe(true)
    expect(bumpedRows.every((row) => row.definitionVersion === DEFINITION_VERSION)).toBe(true)
    expect(bumpedRows.filter((row) => row.locationId === savedClosed.id)).toHaveLength(1)
    const onboardedRows = await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).find({
      where: { orgId: onboarded.org.id },
    })
    expect(onboardedRows.length).toBeGreaterThan(0)
    expect(
      onboardedRows.every((row) => row.computationVersion === KPI_HISTORY_COMPUTATION_VERSION),
    ).toBe(true)

    const bumpedIntent = await latestIntent(bumped.org.id)
    expect(bumpedIntent).toMatchObject({ from: '2026-09', to: '2026-11' })
    expect(await latestIntent(onboarded.org.id)).toMatchObject({ from: '2026-11', to: '2026-11' })
    const bumpedCompletion = await latestCompletion(bumped.org.id)
    expect(bumpedCompletion?.monthsVisited).toBe(widened.length)
    expect(bumpedCompletion?.from).toBe('2026-09')
    expect(bumpedCompletion?.to).toBe('2026-11')
    expect(await intentCount(bumped.org.id)).toBe(1)
    expect(await hoursCount(bumped.org.id)).toBe(widened.length)

    const mixed = await groupMonth([bumped.org.id, behind.org.id], { year: 2026, month: 9 }, asOf)
    for (const cells of Object.values(mixed.scope.values)) {
      expect(cells[0]).toEqual({ value: null, nullReason: 'mixed_versions_pending_recompute' })
    }

    await nightly([behind.org.id], asOf)
    const settled = await groupMonth([bumped.org.id, behind.org.id], { year: 2026, month: 9 }, asOf)
    expect(settled.scope.values['vcp.hours-available']?.[0]?.nullReason).not.toBe(
      'mixed_versions_pending_recompute',
    )

    const preserved = {
      kpi: (await snapshotAt(bumped.org.id, -1, 2026, 9))?.computedAt.getTime(),
      hours: (await hoursAt(bumped.org.id, bumped.location.id, 2026, 9))?.updatedAt.getTime(),
      cohort: (await cohortAt(bumped.org.id, 2026, 9))?.computedAt.getTime(),
    }
    expect(preserved.kpi).toEqual(expect.any(Number))
    const second = await nightly([bumped.org.id], asOf)
    expect(second.results.find((row) => row.orgId === bumped.org.id)).toMatchObject({
      cohortMonths: 1,
      hoursCells: 0,
    })
    expect(await latestIntent(bumped.org.id)).toMatchObject({ from: '2026-11', to: '2026-11' })
    expect(await intentCount(bumped.org.id)).toBe(2)
    expect((await snapshotAt(bumped.org.id, -1, 2026, 9))?.computedAt.getTime()).toBe(preserved.kpi)
    expect((await hoursAt(bumped.org.id, bumped.location.id, 2026, 9))?.updatedAt.getTime()).toBe(
      preserved.hours,
    )
    expect((await cohortAt(bumped.org.id, 2026, 9))?.computedAt.getTime()).toBe(preserved.cohort)
    expect(await hoursCount(bumped.org.id)).toBe(widened.length)
  }, 180_000)

  it('finishes a stopped version chunk without growing a deactivated location', async () => {
    const fx = await seedDeliveryPractice('kpi-version')
    orgs.push(fx)
    const closed = new Location()
    closed.orgId = fx.org.id
    closed.name = 'Closed after history'
    closed.type = 'clinic'
    closed.timeZone = 'America/Chicago'
    closed.internalCode = generateSlug()
    closed.operatingUnitId = null
    closed.deactivatedAt = null
    const savedClosed = await AppDataSource.getRepository(Location).save(closed)
    for (const point of monthsEnding({ year: 2026, month: 10 }, 13)) {
      await saveSnapshot(fx.org.id, fx.location.id, point.year, point.month, { hours: 1 }, 0)
      await saveSnapshot(fx.org.id, 0, point.year, point.month, { hours: 1 }, 0)
      await saveSnapshot(fx.org.id, -1, point.year, point.month, { hours: 1 }, 0)
    }
    await saveSnapshot(fx.org.id, savedClosed.id, 2026, 10, { hours: 2 }, 0)
    savedClosed.deactivatedAt = new Date('2026-10-01T00:00:00.000Z')
    await AppDataSource.getRepository(Location).save(savedClosed)

    const first = await resolveKpiHistoryWindow(
      AppDataSource,
      fx.org.id,
      { year: 2026, month: 10 },
      { year: 2026, month: 10 },
      NEXT_VERSION,
    )
    expect(first.widened).toBe(true)
    expect(first.from).toEqual({ year: 2025, month: 10 })
    await withLock(fx.org.id, async (holder) => {
      let calls = 0
      await expect(
        writeMonthlyKpiHistory(
          AppDataSource,
          fx.org.id,
          first.from,
          { year: 2026, month: 10 },
          {
            holder,
            throwIfStopped: () => {
              calls += 1
              if (calls >= 2) throw new Error('stopped')
            },
            versions: NEXT_VERSION,
          },
        ),
      ).rejects.toThrow('stopped')
    })
    expect((await snapshotAt(fx.org.id, fx.location.id, 2025, 10))?.computationVersion).toBe(0)
    expect((await snapshotAt(fx.org.id, savedClosed.id, 2026, 10))?.computationVersion).toBe(
      NEXT_VERSION.computation,
    )

    await withLock(fx.org.id, async (holder) => {
      await writeMonthlyKpiHistory(
        AppDataSource,
        fx.org.id,
        first.from,
        { year: 2026, month: 10 },
        { holder, versions: NEXT_VERSION },
      )
    })
    const rows = await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).find({
      where: { orgId: fx.org.id },
    })
    expect(rows.every((row) => row.computationVersion === NEXT_VERSION.computation)).toBe(true)
    expect(rows.every((row) => row.definitionVersion === NEXT_VERSION.definition)).toBe(true)
    expect(rows.filter((row) => row.locationId === savedClosed.id)).toHaveLength(1)

    const quiet = await resolveKpiHistoryWindow(
      AppDataSource,
      fx.org.id,
      { year: 2026, month: 10 },
      { year: 2026, month: 10 },
      NEXT_VERSION,
    )
    expect(quiet).toEqual({ from: { year: 2026, month: 10 }, widened: false })
    await withLock(fx.org.id, async (holder) => {
      await writeMonthlyKpiHistory(
        AppDataSource,
        fx.org.id,
        { year: 2026, month: 11 },
        { year: 2026, month: 11 },
        { holder, versions: NEXT_VERSION },
      )
    })
    const closedRows = await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).find({
      where: { orgId: fx.org.id, locationId: savedClosed.id },
    })
    expect(closedRows).toHaveLength(1)

    const previous = process.env.AUTH_SYSTEM_AUDIT_ORG_ID
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(fx.org.id)
    try {
      const from = '2026-08'
      const to = '2026-09'
      const version = patientCohortComputationVersion()
      const details = {
        runSlug: generateSlug(),
        from,
        to,
        orgId: fx.org.id,
        oldVersion: version,
        newVersion: version,
        environment: getEnvName(),
        commitSha: getCommitSha(),
      }
      await insertCohortRecomputeWork(AppDataSource, {
        slug: details.runSlug,
        orgId: fx.org.id,
        requestedByUserId: null,
        availableAt: new Date('2026-11-08T18:00:00.000Z'),
        payload: payloadFromRun(
          generateSlug(),
          systemAuditIdentity(fx.org.id, 'kpi-history-queue', null, null),
          details,
        ),
      })
      const stored = await AppDataSource.query<Array<{ status: string; payloadJson: unknown }>>(
        `SELECT status, payload_json AS payloadJson FROM scheduled_work_item WHERE slug = ?`,
        [details.runSlug],
      )
      expect(stored[0]?.status).toBe('pending')
      const raw = stored[0]?.payloadJson
      const payload = (typeof raw === 'string' ? JSON.parse(raw) : raw) as {
        from?: string
        to?: string
      }
      expect(payload.from).toBe(from)
      expect(payload.to).toBe(to)
    } finally {
      if (previous == null) delete process.env.AUTH_SYSTEM_AUDIT_ORG_ID
      else process.env.AUTH_SYSTEM_AUDIT_ORG_ID = previous
    }
  }, 180_000)
})

async function withLock(orgId: number, run: (holder: string) => Promise<void>): Promise<void> {
  const holder = generateSlug()
  expect(
    await acquireCohortRecomputeLock(AppDataSource, orgId, holder, COHORT_RECOMPUTE_RUNNING_TTL_MS),
  ).toBe(true)
  try {
    await run(holder)
  } finally {
    await releaseCohortRecomputeLock(AppDataSource, orgId, holder)
  }
}

async function saveSnapshot(
  orgId: number,
  locationId: number,
  year: number,
  month: number,
  primitives: Partial<ReturnType<typeof emptyMonthlyKpiPrimitives>>,
  computationVersion = KPI_HISTORY_COMPUTATION_VERSION,
): Promise<void> {
  const row = new RptOrgLocationMonthlyKpiSnapshot()
  row.orgId = orgId
  row.locationId = locationId
  row.year = year
  row.month = month
  row.primitives = { ...emptyMonthlyKpiPrimitives(), ...primitives }
  row.computationVersion = computationVersion
  row.definitionVersion = DEFINITION_VERSION
  row.computedAt = new Date('2026-10-31T00:00:00.000Z')
  await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).save(row)
}

async function snapshotAt(
  orgId: number,
  locationId: number,
  year: number,
  month: number,
): Promise<RptOrgLocationMonthlyKpiSnapshot | null> {
  return AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).findOne({
    where: { orgId, locationId, year, month },
  })
}

function monthsEnding(
  end: { year: number; month: number },
  count: number,
): Array<{ year: number; month: number }> {
  const out: Array<{ year: number; month: number }> = []
  for (let i = count - 1; i >= 0; i -= 1) {
    const index = end.year * 12 + (end.month - 1) - i
    out.push({ year: Math.floor(index / 12), month: (index % 12) + 1 })
  }
  return out
}

async function nightly(orgIds: number[], asOf: Date) {
  const previous = process.env.AUTH_SYSTEM_AUDIT_ORG_ID
  process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(orgIds[0])
  try {
    return await precomputeAllOrgs(AppDataSource, { orgIds, trailingMonths: 1, asOf })
  } finally {
    if (previous == null) delete process.env.AUTH_SYSTEM_AUDIT_ORG_ID
    else process.env.AUTH_SYSTEM_AUDIT_ORG_ID = previous
  }
}

async function groupMonth(practiceIds: number[], end: { year: number; month: number }, asOf: Date) {
  const scope: KpiScopeHit = {
    ok: true,
    kind: 'practiceGroup',
    slug: 'group',
    label: 'Group',
    practiceIds,
    locationIds: null,
    includedPracticeCount: practiceIds.length,
  }
  return readKpiHistory(AppDataSource, scope, {
    count: 1,
    end,
    includeCurrent: false,
    homeOrgId: practiceIds[0] ?? 0,
    asOf,
  })
}

async function latestIntent(orgId: number): Promise<{ from?: string; to?: string } | undefined> {
  const row = await AppDataSource.getRepository(AuditLog).findOne({
    where: {
      action: COHORT_RECOMPUTE_ACTIONS.intent,
      resourceType: COHORT_RECOMPUTE_RESOURCE_TYPE,
      resourceId: orgId,
    },
    order: { id: 'DESC' },
  })
  return row?.details as { from?: string; to?: string } | undefined
}

async function latestCompletion(
  orgId: number,
): Promise<{ from?: string; to?: string; monthsVisited?: number } | undefined> {
  const row = await AppDataSource.getRepository(AuditLog).findOne({
    where: {
      action: COHORT_RECOMPUTE_ACTIONS.completed,
      resourceType: COHORT_RECOMPUTE_RESOURCE_TYPE,
      resourceId: orgId,
    },
    order: { id: 'DESC' },
  })
  return row?.details as { from?: string; to?: string; monthsVisited?: number } | undefined
}

async function intentCount(orgId: number): Promise<number> {
  return AppDataSource.getRepository(AuditLog).count({
    where: {
      action: COHORT_RECOMPUTE_ACTIONS.intent,
      resourceType: COHORT_RECOMPUTE_RESOURCE_TYPE,
      resourceId: orgId,
    },
  })
}

async function hoursCount(orgId: number): Promise<number> {
  return AppDataSource.getRepository(RptLocationMonthlyHours).count({ where: { orgId } })
}

async function hoursAt(
  orgId: number,
  locationId: number,
  year: number,
  month: number,
): Promise<RptLocationMonthlyHours | null> {
  return AppDataSource.getRepository(RptLocationMonthlyHours).findOne({
    where: { orgId, locationId, year, month },
  })
}

async function cohortAt(
  orgId: number,
  year: number,
  month: number,
): Promise<RptOrgMonthlyCohortMaterialized | null> {
  return AppDataSource.getRepository(RptOrgMonthlyCohortMaterialized).findOne({
    where: { orgId, year, month },
  })
}

function monthKeys(rows: readonly { year: number; month: number }[]): string[] {
  return [...new Set(rows.map((row) => `${row.year}-${String(row.month).padStart(2, '0')}`))].sort()
}

async function saveVisit(fx: DeliveryFixture, day: string): Promise<void> {
  const visit = new CdrVisit()
  visit.orgId = fx.org.id
  visit.patientId = (await seedPatient(fx, day)).id
  visit.locationId = fx.location.id
  visit.sourceCaptureId = fx.captureId
  visit.scheduledAt = new Date(`${day}T15:00:00.000Z`)
  visit.scheduledEndAt = new Date(`${day}T15:30:00.000Z`)
  visit.status = 'completed'
  visit.visitAnchorDate = day
  visit.deactivatedAt = null
  await AppDataSource.getRepository(CdrVisit).save(visit)
}
