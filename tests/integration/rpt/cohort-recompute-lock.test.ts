import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import * as auditWriter from '../../../apps/api/src/services/audit/AuditLogWriter'
import { LostOrgIngestLeaseError } from '../../../apps/api/src/services/cdr/orgIngestLease'
import * as cohortLock from '../../../apps/api/src/services/rpt/cohortRecomputeLock'
import * as cohortFacts from '../../../apps/api/src/services/vcp/vcpPlannerPatientCohortFacts'
import { runScheduledWorkHandler } from '../../../apps/api/src/services/workQueue/scheduledWorkHandlers'
import {
  markWorkRunning,
  reclaimStaleRunningWork,
} from '../../../apps/api/src/services/workQueue/scheduledWorkQueue'
import * as workQueue from '../../../apps/api/src/services/workQueue/scheduledWorkQueue'
import { describeDb } from '../setup'
import {
  COMPLETED,
  INTENT,
  auditRows,
  asRecord,
  cohortWorkCount,
  detailsOf,
  installCohortRecomputeFixture,
  lockCount,
  memberCount,
  mysqlDuplicateKeyError,
  tick,
  workRow,
} from './cohortRecomputeFixture'

describeDb('QVR-84 cohort recompute lock and worker', () => {
  const fx = installCohortRecomputeFixture()

  it('fails the handoff when the pending lock expires before the worker renews', async () => {
    fx.http = fx.adminAgent
    const accepted = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({
      from: '2026-03',
      to: '2026-03',
    })
    expect(accepted.status).toBe(202)
    fx.clock = new Date(fx.clock.getTime() + 46 * 60 * 1000)
    await tick([fx.org.id])
    const row = await workRow(accepted.body.slug as string)
    expect(row?.status).toBe('failed')
    expect(row?.outcome).toBe('lock_expired_before_start')
    expect(await memberCount(fx.org.id)).toBe(0)
    const done = await auditRows(COMPLETED, accepted.body.slug as string)
    expect(done).toHaveLength(1)
    expect(detailsOf(done[0]!).outcome).toBe('failed')
    expect(detailsOf(done[0]!).reason).toBe('lock_expired_before_start')
  })
  it('reports interrupted when this run no longer holds the lock', async () => {
    fx.http = fx.adminAgent
    const accepted = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({
      from: '2026-04',
      to: '2026-04',
    })
    const slug = accepted.body.slug as string
    await AppDataSource.query(
      `UPDATE scheduled_work_item SET status = 'running', holder = 'worker' WHERE slug = ?`,
      [slug],
    )
    fx.clock = new Date(fx.clock.getTime() + 46 * 60 * 1000)
    const derived = await fx.http.get(`/api/rpt/patient-cohorts/recomputes/${slug}`)
    expect(derived.body.status).toBe('interrupted')

    await AppDataSource.query(
      `UPDATE rpt_org_cohort_recompute_lock SET holder = 'someone-else', expires_at = ? WHERE org_id = ?`,
      [new Date(fx.clock.getTime() + 5 * 60 * 1000), fx.org.id],
    )
    const replaced = await fx.http.get(`/api/rpt/patient-cohorts/recomputes/${slug}`)
    expect(replaced.body.status).toBe('interrupted')
  })
  it('keeps one succeeded completion and reports interrupted after a crash', async () => {
    fx.http = fx.adminAgent
    const accepted = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-05', to: '2026-05' })
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    const pending = await workRow(slug)
    const payload = asRecord(pending?.payloadJson) as { lockHolder: string }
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
      await markWorkRunning(AppDataSource, claimed, 'worker-crash', new Date(fx.clock.getTime())),
    ).toBe(true)
    const result = await runScheduledWorkHandler(AppDataSource, claimed)
    expect(result.outcome).toBe('completed')
    fx.clock = new Date(fx.clock.getTime() + 6 * 60 * 1000)
    await reclaimStaleRunningWork(AppDataSource, new Date(fx.clock.getTime()))
    const row = await workRow(slug)
    expect(row?.status).toBe('interrupted')
    const done = await auditRows(COMPLETED, slug)
    expect(done).toHaveLength(1)
    expect(detailsOf(done[0]!).outcome).toBe('succeeded')
    const derived = await fx.http.get(`/api/rpt/patient-cohorts/recomputes/${slug}`)
    expect(derived.body.status).toBe('interrupted')
    const successors = (await AppDataSource.query(
      `SELECT id FROM scheduled_work_item WHERE org_id = ? AND kind = ? AND status = 'pending'`,
      [fx.org.id, 'rpt.patient_cohorts_recompute'],
    )) as unknown[]
    expect(successors).toHaveLength(0)
  })
  it('does not write a completion when takeover misses a running row', async () => {
    fx.http = fx.adminAgent
    const first = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(first.status).toBe(202)
    const slug = first.body.slug as string
    await AppDataSource.query(`UPDATE scheduled_work_item SET status = 'running' WHERE slug = ?`, [
      slug,
    ])
    fx.clock = new Date(fx.clock.getTime() + 46 * 60 * 1000)
    const second = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(second.status).toBe(202)
    expect(await auditRows(COMPLETED, slug)).toHaveLength(0)
    expect(second.body.slug).not.toBe(slug)
  })
  it('writes one failed completion when takeover replaces a pending row', async () => {
    fx.http = fx.adminAgent
    const first = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(first.status).toBe(202)
    fx.clock = new Date(fx.clock.getTime() + 46 * 60 * 1000)
    const second = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(second.status).toBe(202)
    const done = await auditRows(COMPLETED, first.body.slug as string)
    expect(done).toHaveLength(1)
    expect(detailsOf(done[0]!).reason).toBe('lock_expired_before_start')
  })
  it('leaves the pending lockHolder unchanged and records duplicate_pending when the insert collides', async () => {
    fx.http = fx.adminAgent
    const first = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(first.status).toBe(202)
    const slug = first.body.slug as string
    const holder = asRecord((await workRow(slug))?.payloadJson).lockHolder

    const held = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(held.status).toBe(409)
    expect(asRecord((await workRow(slug))?.payloadJson).lockHolder).toBe(holder)
    expect(await auditRows(INTENT, slug)).toHaveLength(1)

    fx.clock = new Date(fx.clock.getTime() + 46 * 60 * 1000)
    const before = (await auditRows(COMPLETED)).filter(
      (row) => detailsOf(row).reason === 'duplicate_pending',
    ).length
    const workBefore = await cohortWorkCount(fx.org.id)
    vi.spyOn(workQueue, 'insertCohortRecomputeWork').mockRejectedValueOnce(mysqlDuplicateKeyError())
    const dup = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(dup.status).toBe(409)
    expect(dup.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(await cohortWorkCount(fx.org.id)).toBe(workBefore)
    expect(asRecord((await workRow(slug))?.payloadJson).lockHolder).toBe(holder)
    expect(await lockCount(fx.org.id)).toBe(0)
    const after = (await auditRows(COMPLETED)).filter(
      (row) => detailsOf(row).reason === 'duplicate_pending',
    ).length
    expect(after).toBe(before + 1)
  })
  it('retries a failed completion insert and fails closed when both attempts throw', async () => {
    fx.http = fx.adminAgent
    const accepted = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-01', to: '2026-01' })
    expect(accepted.status).toBe(202)
    const real = auditWriter.appendAuditEvent
    let failures = 0
    vi.spyOn(auditWriter, 'appendAuditEvent').mockImplementation(async (dataSource, event) => {
      if (event.action === COMPLETED && failures < 1) {
        failures += 1
        throw new Error('completion down')
      }
      return real(dataSource, event)
    })
    await tick([fx.org.id])
    expect(failures).toBe(1)
    const row = await workRow(accepted.body.slug as string)
    expect(row?.status).toBe('succeeded')
    expect(await auditRows(COMPLETED, accepted.body.slug as string)).toHaveLength(1)

    const again = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-02', to: '2026-02' })
    expect(again.status).toBe(202)
    vi.spyOn(auditWriter, 'appendAuditEvent').mockImplementation(async (dataSource, event) => {
      if (event.action === COMPLETED) throw new Error('completion down')
      return real(dataSource, event)
    })
    await tick([fx.org.id])
    const failed = await workRow(again.body.slug as string)
    expect(failed?.status).toBe('failed')
    expect(failed?.outcome).toBe('completion_audit_failed')
    expect(await auditRows(COMPLETED, again.body.slug as string)).toHaveLength(0)
  })
  it('aborts the month when the in-transaction fence loses the holder', async () => {
    fx.http = fx.adminAgent
    const accepted = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-01', to: '2026-02' })
    const slug = accepted.body.slug as string
    const pending = await workRow(slug)
    const payload = asRecord(pending?.payloadJson)
    await AppDataSource.query(
      `DELETE FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month = 1`,
      [fx.org.id],
    )
    let advanced = false
    const result = await runScheduledWorkHandler(
      AppDataSource,
      {
        id: Number(
          (
            (await AppDataSource.query('SELECT id FROM scheduled_work_item WHERE slug = ?', [
              slug,
            ])) as Array<{ id: number }>
          )[0]?.id,
        ),
        slug,
        orgId: fx.org.id,
        kind: 'rpt.patient_cohorts_recompute',
        payload,
        attempt: 0,
        requestedByUserId: fx.admin.id,
      },
      () => {
        if (advanced) return
        advanced = true
        fx.clock = new Date(fx.clock.getTime() + 6 * 60 * 1000)
      },
    )
    expect(result.outcome).toBe('cohort_lock_lost')
    const watermarks = (await AppDataSource.query(
      `SELECT id FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month = 1`,
      [fx.org.id],
    )) as unknown[]
    expect(watermarks).toHaveLength(0)
  })
  it('releases the lock when the handler throws, before the pending expiry', async () => {
    const accepted = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-08', to: '2026-08' })
    expect(accepted.status).toBe(202)
    const expires = (await AppDataSource.query(
      'SELECT expires_at AS expiresAt FROM rpt_org_cohort_recompute_lock WHERE org_id = ?',
      [fx.org.id],
    )) as Array<{ expiresAt: Date | string }>
    const expiresAt = new Date(expires[0]!.expiresAt).getTime()
    expect(expiresAt).toBeGreaterThan(fx.clock.getTime())
    vi.spyOn(cohortFacts, 'materializeOrgMonth').mockRejectedValue(
      new LostOrgIngestLeaseError(fx.org.id, 'worker'),
    )
    await tick([fx.org.id])
    expect((await workRow(accepted.body.slug as string))?.outcome).toBe('lost_lease')
    expect(fx.clock.getTime()).toBeLessThan(expiresAt)
    expect(await lockCount(fx.org.id)).toBe(0)
    expect(
      await cohortLock.acquireCohortRecomputeLock(AppDataSource, fx.org.id, generateSlug()),
    ).toBe(true)
  })
  it('does not mark a finished run interrupted when reclaim runs as the lock is released', async () => {
    const accepted = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-06', to: '2026-06' })
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    let reclaimed = false
    const real = cohortLock.releaseCohortRecomputeLock
    vi.spyOn(cohortLock, 'releaseCohortRecomputeLock').mockImplementation(
      async (dataSource, orgId, holder) => {
        if (!reclaimed && orgId === fx.org.id) {
          reclaimed = true
          await reclaimStaleRunningWork(dataSource, new Date(fx.clock.getTime()))
        }
        return real(dataSource, orgId, holder)
      },
    )
    await tick([fx.org.id])
    expect(reclaimed).toBe(true)
    const finished = await workRow(slug)
    expect(finished?.status).toBe('succeeded')
    expect(finished?.status).not.toBe('interrupted')
  })
})
