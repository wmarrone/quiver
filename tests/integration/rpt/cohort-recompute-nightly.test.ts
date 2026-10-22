import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { getCommitSha, getEnvName } from '../../../apps/api/src/config/env'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import type { Org } from '../../../apps/api/src/entities/Org'
import { ScheduledWorkItem } from '../../../apps/api/src/entities/ScheduledWorkItem'
import { setCohortRenewSchedulerForTests } from '../../../apps/api/src/services/rpt/cohortRecomputeClock'
import * as cohortFacts from '../../../apps/api/src/services/vcp/vcpPlannerPatientCohortFacts'
import { precomputeAllOrgs } from '../../../apps/api/src/services/vcp/precomputeVcpPlanner'
import {
  resetWorkQueueAcceptingForTests,
  shutdownWorkQueue,
} from '../../../apps/api/src/services/workQueue/runWorkQueueTick'
import { markWorkRunning } from '../../../apps/api/src/services/workQueue/scheduledWorkQueue'
import * as workHandlers from '../../../apps/api/src/services/workQueue/scheduledWorkHandlers'
import { describeDb } from '../setup'
import {
  COMPUTATION_VERSION,
  COMPLETED,
  INTENT,
  SKIPPED,
  auditRows,
  asRecord,
  detailsOf,
  installCohortRecomputeFixture,
  lockCount,
  makeOrg,
  tick,
  workRow,
} from './cohortRecomputeFixture'

describeDb('QVR-84 cohort recompute nightly and queue', () => {
  const fx = installCohortRecomputeFixture()

  it('skips the nightly snapshot when the cohort lock is held', async () => {
    fx.http = fx.adminAgent
    const accepted = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(accepted.status).toBe(202)
    const before = (await AppDataSource.query(
      'SELECT COUNT(*) AS n FROM rpt_org_planner_metric_snapshot WHERE org_id = ?',
      [fx.org.id],
    )) as Array<{ n: number | string }>
    const result = await precomputeAllOrgs(AppDataSource, { orgIds: [fx.org.id], dryRun: false })
    expect(result.results[0]?.cohortMonths).toBe(0)
    expect(result.results[0]?.snapshotCells).toBe(0)
    const after = (await AppDataSource.query(
      'SELECT COUNT(*) AS n FROM rpt_org_planner_metric_snapshot WHERE org_id = ?',
      [fx.org.id],
    )) as Array<{ n: number | string }>
    expect(Number(after[0]?.n ?? 0)).toBe(Number(before[0]?.n ?? 0))
    const skips = (await AppDataSource.query(
      `SELECT details FROM audit_log WHERE action = ? AND effective_org_id = ?`,
      [SKIPPED, fx.org.id],
    )) as Array<Record<string, unknown>>
    expect(skips).toHaveLength(1)
    expect(detailsOf(skips[0]!)).toMatchObject({
      reason: 'lock_held',
      systemActor: `vcp-nightly:${getEnvName()}`,
    })

    const dry = await precomputeAllOrgs(AppDataSource, { orgIds: [fx.bareOrg.id], dryRun: true })
    expect(dry.dryRun).toBe(true)
    const dryLocks = (await AppDataSource.query(
      'SELECT org_id FROM rpt_org_cohort_recompute_lock WHERE org_id = ?',
      [fx.bareOrg.id],
    )) as unknown[]
    expect(dryLocks).toHaveLength(0)
  })
  it('shuts down a cohort run without a successor row', async () => {
    fx.http = fx.adminAgent
    const accepted = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    const slug = accepted.body.slug as string
    const row = await workRow(slug)
    const payload = asRecord(row?.payloadJson) as { lockHolder: string }
    const claimed = {
      id: Number(
        (
          (await AppDataSource.query('SELECT id FROM scheduled_work_item WHERE slug = ?', [
            slug,
          ])) as Array<{ id: number }>
        )[0]?.id,
      ),
      slug,
      orgId: fx.org.id,
      kind: 'rpt.patient_cohorts_recompute' as const,
      payload,
      attempt: 0,
      requestedByUserId: fx.admin.id,
    }
    expect(
      await markWorkRunning(AppDataSource, claimed, 'worker-stop', new Date(fx.clock.getTime())),
    ).toBe(true)
    await shutdownWorkQueue(AppDataSource, 'worker-stop')
    resetWorkQueueAcceptingForTests()
    const finished = await workRow(slug)
    expect(finished?.status).toBe('interrupted')
    expect(finished?.outcome).toBe('interrupted')
    const pending = (await AppDataSource.query(
      `SELECT id FROM scheduled_work_item WHERE org_id = ? AND kind = ? AND status = 'pending' AND slug = ?`,
      [fx.org.id, 'rpt.patient_cohorts_recompute', slug],
    )) as unknown[]
    expect(pending).toHaveLength(0)
    const locks = (await AppDataSource.query(
      'SELECT holder FROM rpt_org_cohort_recompute_lock WHERE org_id = ? AND holder = ?',
      [fx.org.id, payload.lockHolder],
    )) as unknown[]
    expect(locks).toHaveLength(0)
  })
  it('renews across a five-minute jump and stops the next month when the renew does not run', async () => {
    let renew: (() => void) | null = null
    setCohortRenewSchedulerForTests((fn) => {
      renew = fn
      return () => {
        renew = null
      }
    })
    await AppDataSource.query(
      `DELETE FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month IN (1, 2)`,
      [fx.org.id],
    )
    const accepted = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-01', to: '2026-02' })
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    const holder = asRecord((await workRow(slug))?.payloadJson).lockHolder
    const started = fx.clock.getTime()
    const real = cohortFacts.materializeOrgMonth
    let calls = 0
    vi.spyOn(cohortFacts, 'materializeOrgMonth').mockImplementation(async (...args) => {
      calls += 1
      if (calls === 2) {
        fx.clock = new Date(started + 4 * 60 * 1000)
        renew?.()
        await vi.waitFor(async () => {
          const rows = (await AppDataSource.query(
            'SELECT holder, expires_at AS expiresAt FROM rpt_org_cohort_recompute_lock WHERE org_id = ?',
            [fx.org.id],
          )) as Array<{ holder: string; expiresAt: Date | string }>
          expect(rows[0]?.holder).toBe(holder)
          expect(new Date(rows[0]!.expiresAt).getTime()).toBeGreaterThan(started + 8 * 60 * 1000)
        })
        fx.clock = new Date(started + 6 * 60 * 1000)
      }
      return real(...args)
    })
    await tick([fx.org.id])
    expect(fx.clock.getTime()).toBeGreaterThan(started + 5 * 60 * 1000)
    const months = (await AppDataSource.query(
      `SELECT month FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month IN (1, 2)`,
      [fx.org.id],
    )) as Array<{ month: number }>
    expect(months.map((row) => Number(row.month)).sort()).toEqual([1, 2])
    expect((await workRow(slug))?.status).toBe('succeeded')

    vi.restoreAllMocks()
    setCohortRenewSchedulerForTests(() => () => {})
    fx.clock = new Date('2026-06-01T12:00:00.000Z')
    await AppDataSource.query('DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id = ?', [
      fx.org.id,
    ])
    await AppDataSource.query(
      `DELETE FROM scheduled_work_item WHERE org_id = ? AND kind = 'rpt.patient_cohorts_recompute'`,
      [fx.org.id],
    )
    await AppDataSource.query(
      `DELETE FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month = 2`,
      [fx.org.id],
    )
    const again = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-01', to: '2026-02' })
    expect(again.status).toBe(202)
    const againSlug = again.body.slug as string
    const realAgain = cohortFacts.materializeOrgMonth
    let secondCalls = 0
    vi.spyOn(cohortFacts, 'materializeOrgMonth').mockImplementation(async (...args) => {
      secondCalls += 1
      if (secondCalls === 2) fx.clock = new Date(fx.clock.getTime() + 6 * 60 * 1000)
      return realAgain(...args)
    })
    await tick([fx.org.id])
    const month2 = (await AppDataSource.query(
      `SELECT id FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month = 2`,
      [fx.org.id],
    )) as unknown[]
    expect(month2).toHaveLength(0)
    const failed = await workRow(againSlug)
    expect(failed?.status).toBe('failed')
    const done = await auditRows(COMPLETED, againSlug)
    expect(done).toHaveLength(1)
    expect(detailsOf(done[0]!).outcome).toBe('failed')
    const derived = await fx.http.get(`/api/rpt/patient-cohorts/recomputes/${againSlug}`)
    expect(derived.body.status).not.toBe('succeeded')
  })
  it('pairs the intent and completion, including an acting-as user', async () => {
    expect(
      (await fx.operatorAgent.post('/api/me/impersonate').send({ userId: fx.admin.id })).status,
    ).toBe(204)
    const accepted = await fx.operatorAgent
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-09', to: '2026-09' })
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    await tick([fx.org.id])
    const version = COMPUTATION_VERSION
    const who = {
      runSlug: slug,
      from: '2026-09',
      to: '2026-09',
      orgId: fx.org.id,
      oldVersion: version,
      newVersion: version,
      environment: getEnvName(),
      commitSha: getCommitSha(),
    }
    const intents = await auditRows(INTENT, slug)
    const done = await auditRows(COMPLETED, slug)
    expect(intents).toHaveLength(1)
    expect(done).toHaveLength(1)
    expect(detailsOf(intents[0]!)).toMatchObject(who)
    expect(detailsOf(done[0]!)).toMatchObject({
      ...who,
      outcome: 'succeeded',
      monthsVisited: expect.any(Number),
      rowsDeleted: expect.any(Number),
      rowsInserted: expect.any(Number),
    })
    expect(Number(intents[0]?.actorUserId)).toBe(fx.operatorUser.id)
    expect(Number(intents[0]?.actorOrgId)).toBe(fx.operatorUser.orgId)
    expect(Number(intents[0]?.effectiveOrgId)).toBe(fx.org.id)
    expect(Number(intents[0]?.actingAsUserId)).toBe(fx.admin.id)
    expect(Number(done[0]?.actingAsUserId)).toBe(Number(intents[0]?.actingAsUserId))
    expect(detailsOf(intents[0]!).lockHolder).toBeUndefined()
    expect(detailsOf(done[0]!).lockHolder).toBeUndefined()
  })
  it('runs two orgs in order, names the nightly actor, and accepts a 36-month post', async () => {
    const ordered = [fx.org, fx.foreignOrg].sort((left, right) => left.id - right.id)
    const prior = (await AppDataSource.query(
      'SELECT COALESCE(MAX(id), 0) AS id FROM audit_log',
    )) as Array<{
      id: number
    }>
    const priorId = Number(prior[0]?.id ?? 0)
    const result = await precomputeAllOrgs(AppDataSource, {
      orgIds: [fx.org.id, fx.foreignOrg.id],
      dryRun: false,
      trailingMonths: 1,
    })
    expect(result.results.map((row) => row.orgId)).toEqual(ordered.map((row) => row.id))
    const intents = (await AppDataSource.query(
      `SELECT id, effective_org_id AS effectiveOrgId, details, actor_user_id AS actorUserId
       FROM audit_log
       WHERE id > ? AND action = ? AND effective_org_id IN (?, ?)
       ORDER BY id ASC`,
      [priorId, INTENT, fx.org.id, fx.foreignOrg.id],
    )) as Array<Record<string, unknown>>
    expect(intents.map((row) => Number(row.effectiveOrgId))).toEqual(ordered.map((row) => row.id))
    for (const row of intents) {
      expect(detailsOf(row).systemActor).toBe(`vcp-nightly:${getEnvName()}`)
      expect(row.actorUserId).toBeNull()
    }
    expect(await lockCount(fx.org.id)).toBe(0)
    expect(await lockCount(fx.foreignOrg.id)).toBe(0)

    await AppDataSource.query('DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id = ?', [
      fx.bareOrg.id,
    ])
    const operator = await precomputeAllOrgs(AppDataSource, {
      orgIds: [fx.bareOrg.id],
      dryRun: false,
      trailingMonths: 1,
      cohortRequest: { actorUserId: fx.admin.id, actingAsUserId: null },
    })
    expect(operator.results[0]?.orgId).toBe(fx.bareOrg.id)
    const operatorIntent = (await AppDataSource.query(
      `SELECT actor_user_id AS actorUserId, details FROM audit_log
       WHERE action = ? AND effective_org_id = ?
       ORDER BY id DESC LIMIT 1`,
      [INTENT, fx.bareOrg.id],
    )) as Array<Record<string, unknown>>
    expect(Number(operatorIntent[0]?.actorUserId)).toBe(fx.admin.id)
    expect(detailsOf(operatorIntent[0]!).systemActor).toBeUndefined()

    const wide = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2023-01', to: '2025-12' })
    expect(wide.status).toBe(202)
    const wideIntent = await auditRows(INTENT, wide.body.slug as string)
    expect(detailsOf(wideIntent[0]!)).toMatchObject({ from: '2023-01', to: '2025-12' })
  })
  it('ignores a numeric body version and a string body version', async () => {
    const version = COMPUTATION_VERSION
    const numeric = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-10', to: '2026-10', version: 999 })
    expect(numeric.status).toBe(202)
    const numericSlug = numeric.body.slug as string
    expect(detailsOf((await auditRows(INTENT, numericSlug))[0]!)).toMatchObject({
      oldVersion: version,
      newVersion: version,
    })
    await tick([fx.org.id])
    expect(detailsOf((await auditRows(COMPLETED, numericSlug))[0]!)).toMatchObject({
      oldVersion: version,
      newVersion: version,
    })

    const text = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-11', to: '2026-11', version: 'from-the-client' })
    expect(text.status).toBe(202)
    expect(detailsOf((await auditRows(INTENT, text.body.slug as string))[0]!)).toMatchObject({
      oldVersion: version,
      newVersion: version,
    })
  })
  it('claims a recompute in the first pass while eight older heavy rows are still pending', async () => {
    const heavyOrgs: Org[] = []
    for (let index = 0; index < 8; index += 1) {
      heavyOrgs.push(await makeOrg(`Heavy ${generateSlug()}`, false))
    }
    const repo = AppDataSource.getRepository(ScheduledWorkItem)
    for (const heavy of heavyOrgs) {
      const row = new ScheduledWorkItem()
      row.orgId = heavy.id
      row.kind = 'vcp.precompute'
      row.payloadJson = {}
      row.status = 'pending'
      row.availableAt = new Date(fx.clock.getTime())
      row.attempt = 0
      await repo.save(row)
    }
    const accepted = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-12', to: '2026-12' })
    expect(accepted.status).toBe(202)
    const order: string[] = []
    const real = workHandlers.runScheduledWorkHandler
    vi.spyOn(workHandlers, 'runScheduledWorkHandler').mockImplementation(
      async (dataSource, item, throwIfLostLease, context) => {
        order.push(item.kind)
        if (item.kind === 'rpt.patient_cohorts_recompute') {
          return real(dataSource, item, throwIfLostLease, context)
        }
        return { outcome: 'completed', counts: {} }
      },
    )
    await tick([fx.org.id, ...heavyOrgs.map((heavy) => heavy.id)])
    const cohortAt = order.indexOf('rpt.patient_cohorts_recompute')
    expect(cohortAt).toBeGreaterThanOrEqual(0)
    expect(order.slice(0, cohortAt)).not.toContain('vcp.precompute')
    expect((await workRow(accepted.body.slug as string))?.status).toBe('succeeded')
  })
})
