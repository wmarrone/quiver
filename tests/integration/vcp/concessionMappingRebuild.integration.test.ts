import { afterAll, expect, it } from 'vitest'
import { DEFINITION_VERSION } from '@quiver/definitions'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import {
  KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID,
  RptOrgLocationMonthlyKpiSnapshot,
} from '../../../apps/api/src/entities/RptOrgLocationMonthlyKpiSnapshot'
import { KPI_HISTORY_COMPUTATION_VERSION } from '../../../apps/api/src/services/kpiHistory/kpiHistoryVersions'
import { ScheduledWorkItem } from '../../../apps/api/src/entities/ScheduledWorkItem'
import { emptyMonthlyKpiPrimitives } from '../../../apps/api/src/services/kpiHistory/poolMonthlyKpiPrimitives'
import { readKpiHistory } from '../../../apps/api/src/services/kpiHistory/kpiHistoryReadService'
import type { KpiScopeHit } from '../../../apps/api/src/services/kpiHistory/kpiHistoryScopeService'
import { LostOrgIngestLeaseError } from '../../../apps/api/src/services/cdr/orgIngestLease'
import { systemAuditIdentity } from '../../../apps/api/src/services/rpt/cohortRecomputeAudit'
import {
  acquireCohortRecomputeLock,
  releaseCohortRecomputeLock,
} from '../../../apps/api/src/services/rpt/cohortRecomputeLock'
import { COHORT_RECOMPUTE_ACTIONS } from '../../../apps/api/src/services/rpt/cohortRecomputeRun'
import {
  runScheduledWorkHandler,
  workOutcomeFailed,
} from '../../../apps/api/src/services/workQueue/scheduledWorkHandlers'
import { rebuildConcessionHistory } from '../../../apps/api/src/services/vcp/concessionMappingRebuild'
import {
  bumpRevision,
  isDirty,
  readRevision,
  reconcileOrg,
} from '../../../apps/api/src/services/vcp/concessionMappingRevision'
import { getActualsFromSnapshot } from '../../../apps/api/src/services/vcp/vcpPlannerMetricSnapshot'
import { lastCompletedMonthEnd } from '../../../apps/api/src/services/vcp/vcpTrailingWindow'
import { deleteDeliveryFixtures, seedDeliveryPractice } from './deliveryFixture'
import { seedUser } from '../seed'
import { describeDb } from '../setup'

describeDb('integration: concession mapping rebuild and reconcile', () => {
  afterAll(async () => {
    if (!AppDataSource.isInitialized) return
    const ids = (
      await AppDataSource.query(`SELECT id FROM org WHERE name LIKE 'VCP delivery Concession%'`)
    ).map((row: { id: number }) => row.id)
    if (ids.length > 0) {
      await AppDataSource.query(`DELETE FROM rpt_org_planner_metric_snapshot WHERE org_id IN (?)`, [
        ids,
      ])
      await AppDataSource.query(`DELETE FROM scheduled_work_item WHERE org_id IN (?)`, [ids])
      await AppDataSource.query(`DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?)`, [
        ids,
      ])
      await AppDataSource.query(`DELETE FROM user_org_membership WHERE org_id IN (?)`, [ids])
      await AppDataSource.query(
        `DELETE p FROM user_feature_assignment_practice p
           INNER JOIN user_feature_assignment a ON a.id = p.assignment_id
           INNER JOIN user u ON u.id = a.user_id
           WHERE u.org_id IN (?)`,
        [ids],
      )
      await AppDataSource.query(
        `DELETE a FROM user_feature_assignment a INNER JOIN user u ON u.id = a.user_id WHERE u.org_id IN (?)`,
        [ids],
      )
      await AppDataSource.query('DELETE FROM `user` WHERE org_id IN (?)', [ids])
    }
    await deleteDeliveryFixtures()
  })

  it('rewrites a stored month older than 84 months, ignores a gap and the open month, and stamps the revision it started', async () => {
    const fx = await seedDeliveryPractice('Concession rebuild')
    const closed = closedMonth()
    const open = shiftMonth(closed.year, closed.month, 1)
    const old = shiftMonth(closed.year, closed.month, -88)
    const gap = shiftMonth(old.year, old.month, 1)
    await seedMonth(fx.org.id, fx.location.id, old, 1)
    await seedMonth(fx.org.id, fx.location.id, closed, 1)
    await seedMonth(fx.org.id, fx.location.id, open, 1)
    await setRevision(fx.org.id, 2, 1)

    await reconcileOrg(AppDataSource, fx.org.id, {
      origin: 'concession-mapping-reconcile',
      requestedByUserId: null,
      actingAsUserId: null,
    })
    const queued = await AppDataSource.getRepository(ScheduledWorkItem).find({
      where: { orgId: fx.org.id, kind: 'vcp.precompute' },
      order: { id: 'DESC' },
      take: 1,
    })
    const work = queued[0]
    expect(work?.origin).toBe('concession-mapping-reconcile')
    expect(work?.requestedByUserId).toBeNull()
    expect(work?.actingAsUserId).toBeNull()

    const running = runScheduledWorkHandler(AppDataSource, {
      id: work!.id,
      slug: work!.slug,
      orgId: fx.org.id,
      kind: 'vcp.precompute',
      payload: work!.payloadJson ?? {},
      attempt: work!.attempt,
      requestedByUserId: null,
      origin: 'concession-mapping-reconcile',
      actingAsUserId: null,
    })
    await waitUntilIntent(fx.org.id)
    await AppDataSource.query(
      `UPDATE cdr_concession_mapping_revision SET current_revision = current_revision + 1 WHERE org_id = ?`,
      [fx.org.id],
    )
    const first = await running
    expect(first.outcome).toBe('completed')
    expect(workOutcomeFailed(first.outcome)).toBe(false)

    const started = await readRevision(AppDataSource, fx.org.id)
    expect(started.currentRevision).toBe(3)
    expect(started.recomputedRevision).toBe(2)
    expect(isDirty(started)).toBe(true)
    expect(await revisionOf(fx.org.id, fx.location.id, old)).toBe(2)
    expect(await revisionOf(fx.org.id, fx.location.id, closed)).toBe(2)
    expect(await revisionOf(fx.org.id, fx.location.id, open)).toBe(1)
    expect(await monthCount(fx.org.id, gap)).toBe(0)
    const completions = await completionRows(fx.org.id)
    expect(completions).toHaveLength(1)
    expect(completions[0]).toMatchObject({ outcome: 'succeeded', revision: 2 })

    const pending = await readKpiHistory(
      AppDataSource,
      practiceScope(fx.org.id, fx.org.slug, fx.org.name),
      {
        count: 1,
        end: closed,
        includeCurrent: false,
        homeOrgId: fx.org.id,
      },
    )
    expect(pending.adjustments?.revenue?.[0]).toEqual({
      value: null,
      nullReason: 'concession_mapping_recompute_pending',
    })
    expect(pending.scope.values['vcp.revenue-cents']?.[0]?.value).toEqual(expect.any(Number))
    const miss = await getActualsFromSnapshot(AppDataSource, [fx.org.id], 'T3', [])
    expect(miss.ok).toBe(false)
    if (!miss.ok) expect(miss.missReason).toBe('mappingRevisionMismatch')

    const second = await runScheduledWorkHandler(AppDataSource, {
      id: work!.id,
      slug: `${work!.slug}-again`,
      orgId: fx.org.id,
      kind: 'vcp.precompute',
      payload: {},
      attempt: work!.attempt + 1,
      requestedByUserId: null,
      origin: 'concession-mapping-reconcile',
      actingAsUserId: null,
    })
    expect(second.outcome).toBe('completed')
    const finished = await readRevision(AppDataSource, fx.org.id)
    expect(finished.currentRevision).toBe(3)
    expect(finished.recomputedRevision).toBe(3)
    expect(isDirty(finished)).toBe(false)
    expect(await revisionOf(fx.org.id, fx.location.id, old)).toBe(3)
    expect(await revisionOf(fx.org.id, fx.location.id, closed)).toBe(3)
    expect(await revisionOf(fx.org.id, fx.location.id, open)).toBe(1)
    const fresh = await readKpiHistory(
      AppDataSource,
      practiceScope(fx.org.id, fx.org.slug, fx.org.name),
      {
        count: 1,
        end: closed,
        includeCurrent: false,
        homeOrgId: fx.org.id,
      },
    )
    expect(fresh.adjustments?.revenue?.[0]).not.toMatchObject({
      nullReason: 'concession_mapping_recompute_pending',
    })
    expect(fresh.scope.values['vcp.revenue-cents']?.[0]?.value).toBe(0)
  })

  it('logs an incomplete rebuild as failed and leaves the marker dirty', async () => {
    const fx = await seedDeliveryPractice('Concession incomplete')
    const closed = closedMonth()
    await seedMonth(fx.org.id, KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID, closed, 1)
    await setRevision(fx.org.id, 1, 1)
    const before = await AppDataSource.getRepository(ScheduledWorkItem).count({
      where: { orgId: fx.org.id },
    })
    await reconcileOrg(AppDataSource, fx.org.id, {
      origin: 'concession-mapping-reconcile',
      requestedByUserId: null,
      actingAsUserId: null,
    })
    expect(
      await AppDataSource.getRepository(ScheduledWorkItem).count({ where: { orgId: fx.org.id } }),
    ).toBe(before)

    await setRevision(fx.org.id, 2, 1)
    await reconcileOrg(AppDataSource, fx.org.id, {
      origin: 'concession-mapping-reconcile',
      requestedByUserId: null,
      actingAsUserId: null,
    })
    const queued = await AppDataSource.getRepository(ScheduledWorkItem).find({
      where: { orgId: fx.org.id, kind: 'vcp.precompute' },
      order: { id: 'DESC' },
      take: 1,
    })
    const work = queued[0]
    const requester = await seedUser(AppDataSource, {
      orgId: fx.org.id,
      email: `concession-requester-${fx.org.slug}@example.com`,
    })
    const refused = await runScheduledWorkHandler(AppDataSource, {
      id: work!.id,
      slug: work!.slug,
      orgId: fx.org.id,
      kind: 'vcp.precompute',
      payload: {},
      attempt: 0,
      requestedByUserId: requester.id,
      origin: 'concession-mapping-reconcile',
      actingAsUserId: null,
    })
    expect(refused.outcome).toBe('handler_failed')

    const result = await runScheduledWorkHandler(AppDataSource, {
      id: work!.id,
      slug: work!.slug,
      orgId: fx.org.id,
      kind: 'vcp.precompute',
      payload: {},
      attempt: 0,
      requestedByUserId: null,
      origin: 'concession-mapping-reconcile',
      actingAsUserId: null,
    })
    expect(result.outcome).toBe('handler_failed')
    expect(workOutcomeFailed(result.outcome)).toBe(true)
    const revision = await readRevision(AppDataSource, fx.org.id)
    expect(revision.currentRevision).toBe(2)
    expect(revision.recomputedRevision).toBe(1)
    expect(isDirty(revision)).toBe(true)
    const completions = await completionRows(fx.org.id)
    expect(completions.some((row) => row.outcome === 'succeeded')).toBe(false)
    expect(completions.some((row) => row.outcome === 'failed' && row.reason === 'incomplete')).toBe(
      true,
    )
  })

  it('a lost lease mid-run leaves the marker dirty', async () => {
    const fx = await seedDeliveryPractice('Concession lost lease')
    const closed = closedMonth()
    await seedMonth(fx.org.id, fx.location.id, closed, 1)
    await setRevision(fx.org.id, 2, 1)
    const result = await rebuildConcessionHistory({
      dataSource: AppDataSource,
      orgId: fx.org.id,
      receiptSlug: `lost-${fx.org.id}`,
      throwIfLostLease: () => {
        throw new LostOrgIngestLeaseError()
      },
      identity: systemAuditIdentity(fx.org.id, 'concession-mapping-test', null, null),
    })
    expect(result).toEqual({ rewrote: false, reason: 'fence_lost' })
    const revision = await readRevision(AppDataSource, fx.org.id)
    expect(revision.currentRevision).toBe(2)
    expect(revision.recomputedRevision).toBe(1)
  })

  it('two edits during one run finish at the final revision', async () => {
    const fx = await seedDeliveryPractice('Concession two edits')
    const closed = closedMonth()
    await seedMonth(fx.org.id, fx.location.id, closed, 1)
    await setRevision(fx.org.id, 2, 1)
    await reconcileOrg(AppDataSource, fx.org.id, {
      origin: 'concession-mapping-reconcile',
      requestedByUserId: null,
      actingAsUserId: null,
    })
    const work = await latestWork(fx.org.id)
    const running = runScheduledWorkHandler(AppDataSource, workItem(work, fx.org.id))
    await waitUntilIntent(fx.org.id)
    await bumpRevision(AppDataSource.manager, fx.org.id)
    await bumpRevision(AppDataSource.manager, fx.org.id)
    const first = await running
    expect(first.outcome).toBe('completed')
    const mid = await readRevision(AppDataSource, fx.org.id)
    expect(mid.currentRevision).toBe(4)
    expect(mid.recomputedRevision).toBe(2)

    await reconcileOrg(AppDataSource, fx.org.id, {
      origin: 'concession-mapping-reconcile',
      requestedByUserId: null,
      actingAsUserId: null,
    })
    const second = await runScheduledWorkHandler(
      AppDataSource,
      workItem(await latestWork(fx.org.id), fx.org.id),
    )
    expect(second.outcome).toBe('completed')
    const done = await readRevision(AppDataSource, fx.org.id)
    expect(done.currentRevision).toBe(4)
    expect(done.recomputedRevision).toBe(4)
  })

  it('an edit while the cohort lock is held stays dirty until a later pass', async () => {
    const fx = await seedDeliveryPractice('Concession lock held')
    const closed = closedMonth()
    await seedMonth(fx.org.id, fx.location.id, closed, 1)
    await setRevision(fx.org.id, 1, 1)
    expect(await acquireCohortRecomputeLock(AppDataSource, fx.org.id, 'other-runner')).toBe(true)
    await bumpRevision(AppDataSource.manager, fx.org.id)
    await reconcileOrg(AppDataSource, fx.org.id, {
      origin: 'concession-mapping-reconcile',
      requestedByUserId: null,
      actingAsUserId: null,
    })
    const blocked = await runScheduledWorkHandler(
      AppDataSource,
      workItem(await latestWork(fx.org.id), fx.org.id),
    )
    expect(blocked.outcome).toBe('completed')
    const held = await readRevision(AppDataSource, fx.org.id)
    expect(held.currentRevision).toBe(2)
    expect(held.recomputedRevision).toBe(1)
    await releaseCohortRecomputeLock(AppDataSource, fx.org.id, 'other-runner')
    const finished = await runScheduledWorkHandler(
      AppDataSource,
      workItem(await latestWork(fx.org.id), fx.org.id),
    )
    expect(finished.outcome).toBe('completed')
    const after = await readRevision(AppDataSource, fx.org.id)
    expect(after.currentRevision).toBe(2)
    expect(after.recomputedRevision).toBe(2)
  })
})

function closedMonth(): { year: number; month: number } {
  const end = lastCompletedMonthEnd(new Date())
  return { year: end.getUTCFullYear(), month: end.getUTCMonth() + 1 }
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

async function seedMonth(
  orgId: number,
  locationId: number,
  month: { year: number; month: number },
  revision: number,
): Promise<void> {
  const row = new RptOrgLocationMonthlyKpiSnapshot()
  row.orgId = orgId
  row.locationId = locationId
  row.year = month.year
  row.month = month.month
  const primitives = emptyMonthlyKpiPrimitives()
  primitives.revenueCents = 12500
  row.primitives = primitives
  row.computationVersion = KPI_HISTORY_COMPUTATION_VERSION
  row.definitionVersion = DEFINITION_VERSION
  row.concessionMappingRevision = revision
  row.computedAt = new Date('2026-01-15T00:00:00.000Z')
  await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).save(row)
}

async function latestWork(orgId: number): Promise<ScheduledWorkItem> {
  const queued = await AppDataSource.getRepository(ScheduledWorkItem).find({
    where: { orgId, kind: 'vcp.precompute' },
    order: { id: 'DESC' },
    take: 1,
  })
  const work = queued[0]
  if (work == null) throw new Error('expected a queued precompute')
  return work
}

function workItem(work: ScheduledWorkItem, orgId: number) {
  return {
    id: work.id,
    slug: work.slug,
    orgId,
    kind: 'vcp.precompute' as const,
    payload: work.payloadJson ?? {},
    attempt: work.attempt,
    requestedByUserId: null,
    origin: 'concession-mapping-reconcile' as const,
    actingAsUserId: null,
  }
}

async function setRevision(orgId: number, current: number, recomputed: number): Promise<void> {
  await AppDataSource.query(
    `
    INSERT INTO cdr_concession_mapping_revision (
      org_id, current_revision, recomputed_revision, updated_at
    ) VALUES (?, ?, ?, CURRENT_TIMESTAMP(3))
    ON DUPLICATE KEY UPDATE
      current_revision = VALUES(current_revision),
      recomputed_revision = VALUES(recomputed_revision)
    `,
    [orgId, current, recomputed],
  )
}

async function revisionOf(
  orgId: number,
  locationId: number,
  month: { year: number; month: number },
): Promise<number | null> {
  const rows = (await AppDataSource.query(
    `
    SELECT concession_mapping_revision AS revision
      FROM rpt_org_location_monthly_kpi_snapshot
     WHERE org_id = ? AND location_id = ? AND year = ? AND month = ?
    `,
    [orgId, locationId, month.year, month.month],
  )) as Array<{ revision: number | null }>
  return rows[0]?.revision ?? null
}

async function monthCount(orgId: number, month: { year: number; month: number }): Promise<number> {
  const rows = (await AppDataSource.query(
    `
    SELECT COUNT(*) AS n
      FROM rpt_org_location_monthly_kpi_snapshot
     WHERE org_id = ? AND year = ? AND month = ?
    `,
    [orgId, month.year, month.month],
  )) as Array<{ n: number | string }>
  return Number(rows[0]?.n ?? 0)
}

async function waitUntilIntent(orgId: number): Promise<void> {
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    const rows = (await AppDataSource.query(
      `
      SELECT id
        FROM audit_log
       WHERE resource_type = 'rpt_org_monthly_cohort_materialized'
         AND resource_id = ?
         AND action = ?
       LIMIT 1
      `,
      [orgId, COHORT_RECOMPUTE_ACTIONS.intent],
    )) as Array<{ id: number }>
    if (rows.length > 0) return
    await new Promise((resolve) => setTimeout(resolve, 15))
  }
  throw new Error('rebuild did not record the run it started')
}

async function completionRows(
  orgId: number,
): Promise<Array<{ outcome?: string; reason?: string; revision?: number }>> {
  const rows = (await AppDataSource.query(
    `
    SELECT details
      FROM audit_log
     WHERE resource_type = 'rpt_org_monthly_cohort_materialized'
       AND resource_id = ?
       AND action = ?
     ORDER BY id
    `,
    [orgId, COHORT_RECOMPUTE_ACTIONS.completed],
  )) as Array<{ details: { outcome?: string; reason?: string; revision?: number } | string }>
  return rows.map((row) =>
    typeof row.details === 'string'
      ? (JSON.parse(row.details) as { outcome?: string; reason?: string; revision?: number })
      : row.details,
  )
}

function practiceScope(orgId: number, slug: string, label: string): KpiScopeHit {
  return {
    ok: true,
    kind: 'practice',
    slug,
    label,
    practiceIds: [orgId],
    locationIds: null,
  }
}
