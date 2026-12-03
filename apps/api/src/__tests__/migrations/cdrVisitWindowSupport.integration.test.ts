import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { CdrAppointmentType } from '../../entities/CdrAppointmentType'
import { CdrIngestAcquireLatch } from '../../entities/CdrIngestAcquireLatch'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { CdrVisit } from '../../entities/CdrVisit'
import { CdrVisitWindowTickLease } from '../../entities/CdrVisitWindowTickLease'
import { Org } from '../../entities/Org'
import { PlatformJobRun } from '../../entities/PlatformJobRun'
import { queryLatestJobs } from '../../services/operator/platformStatusService'
import {
  acquireOrgIngestLease,
  createVisitWindowLeaseHolder,
  releaseOrgIngestLease,
  VISIT_WINDOW_ORG_LEASE_MS,
} from '../../services/cdr/orgIngestLease'
import {
  acquireScheduledOrgIngestLeaseWithWait,
  withScheduledHarvestPriority,
} from '../../services/cdr/scheduledHarvestPriority'
import {
  interruptStaleRunningIngests,
  SCHEDULED_INCREMENTAL_SOURCE_REF,
  VISIT_WINDOW_TIER2_SOURCE_REF,
} from '../../services/cdr/staleIngestRuns'
import { loadVisitWindowRoster } from '../../services/cdr/visitWindow/rosterQuery'
import {
  findAlreadyCaughtUpOrgIds,
  findScheduledActiveOrgIds,
} from '../../services/cdr/visitWindow/schedulingRules'
import {
  acquireVisitWindowTickLease,
  releaseVisitWindowTickLease,
  renewVisitWindowTickLease,
  VISIT_WINDOW_TICK_LEASE_ID,
} from '../../services/cdr/visitWindow/tickLease'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

describeOrSkip(
  'CdrVisitWindowSupport migration & real-MySQL visit-window coordination (set QUIVER_INTEGRATION_DB=1)',
  () => {
    let openedConnection = false

    beforeAll(async () => {
      if (!AppDataSource.isInitialized) {
        await AppDataSource.initialize()
        await AppDataSource.runMigrations()
        openedConnection = true
      }
    })

    afterAll(async () => {
      if (openedConnection && AppDataSource.isInitialized) {
        await AppDataSource.destroy()
      }
    })

    it('creates tick lease id=1, priority columns on ingest latch, and IX_cdr_ingestion_run_org_started', async () => {
      const tickRow = await AppDataSource.getRepository(CdrVisitWindowTickLease).findOne({
        where: { id: VISIT_WINDOW_TICK_LEASE_ID },
      })
      expect(tickRow).not.toBeNull()

      const latchRow = await AppDataSource.getRepository(CdrIngestAcquireLatch).findOne({
        where: { id: 1 },
      })
      expect(latchRow).not.toBeNull()
      expect('scheduledPriorityHolder' in (latchRow as object)).toBe(true)
      expect('scheduledPriorityExpiresAt' in (latchRow as object)).toBe(true)

      const indexes = (await AppDataSource.query(
        `SHOW INDEX FROM cdr_ingestion_run WHERE Key_name = 'IX_cdr_ingestion_run_org_started'`,
      )) as Array<{ Key_name: string }>
      expect(indexes.length).toBeGreaterThanOrEqual(2)
    })

    it('acquires, blocks overlap, renews, and releases cdr_visit_window_tick_lease against MySQL', async () => {
      const t0 = new Date('2026-09-15T15:00:00.000Z')
      const h1 = createVisitWindowLeaseHolder()
      const h2 = createVisitWindowLeaseHolder()

      // Ensure clean slate
      await AppDataSource.getRepository(CdrVisitWindowTickLease).update(
        VISIT_WINDOW_TICK_LEASE_ID,
        {
          holder: '',
          expiresAt: new Date(0),
        },
      )

      await expect(acquireVisitWindowTickLease(AppDataSource, h1, t0)).resolves.toBe(true)
      await expect(acquireVisitWindowTickLease(AppDataSource, h2, t0)).resolves.toBe(false)
      await expect(
        renewVisitWindowTickLease(AppDataSource, h1, new Date(t0.getTime() + 30_000)),
      ).resolves.toBe(true)
      await releaseVisitWindowTickLease(AppDataSource, h1)
      await expect(acquireVisitWindowTickLease(AppDataSource, h2, t0)).resolves.toBe(true)
      await releaseVisitWindowTickLease(AppDataSource, h2)
    })

    it('queries real cdr_visit + cdr_appointment_type roster, honors scheduled priority wait, and sweeps 90s stale visit-window runs', async () => {
      const now = new Date('2026-09-15T15:00:00.000Z')
      const org = await AppDataSource.getRepository(Org).save(
        AppDataSource.getRepository(Org).create({
          name: `VW Integration ${generateSlug()}`,
          type: 2,
          isHipaaCe: true,
          isPracticeGroup: false,
          ehrSystem: 1,
          ehrPracticeId: `vw-${generateSlug()}`,
        }),
      )
      try {
        const runRepo = AppDataSource.getRepository(CdrIngestionRun)
        const seedRun = await runRepo.save(
          runRepo.create({
            orgId: org.id,
            ehrSystem: 1,
            importMechanism: 1,
            sourceRef: 'suno-incremental-sync',
            status: 'succeeded',
            startedAt: new Date(now.getTime() - 3_600_000),
            finishedAt: new Date(now.getTime() - 3_500_000),
          }),
        )
        const capture = await AppDataSource.getRepository(CdrSourceCapture).save(
          AppDataSource.getRepository(CdrSourceCapture).create({
            orgId: org.id,
            firstRunId: seedRun.id,
            lastRunId: seedRun.id,
            ehrSystem: 1,
            ehrRecordKind: 'visit',
            ehrRecordId: `cap-${generateSlug()}`,
            payloadHash: 'a'.repeat(64),
            hashVersion: 1,
            rawPayload: {},
            firstSeenAt: now,
            lastSeenAt: now,
          }),
        )
        const patient = await AppDataSource.getRepository(CdrPatient).save(
          AppDataSource.getRepository(CdrPatient).create({
            orgId: org.id,
            sourceCaptureId: capture.id,
            ehrSystem: 1,
            ehrId: `pat-${generateSlug()}`,
            givenName: 'Test',
            familyName: 'Roster',
          }),
        )
        const apptType = await AppDataSource.getRepository(CdrAppointmentType).save(
          AppDataSource.getRepository(CdrAppointmentType).create({
            orgId: org.id,
            sourceCaptureId: capture.id,
            ehrSystem: 1,
            ehrId: `at-${generateSlug()}`,
            name: 'Eval',
            defaultDurationSeconds: 2700,
          }),
        )

        // Active cancelled visit + soft-deleted visit
        await AppDataSource.getRepository(CdrVisit).save([
          AppDataSource.getRepository(CdrVisit).create({
            orgId: org.id,
            patientId: patient.id,
            appointmentTypeId: apptType.id,
            sourceCaptureId: capture.id,
            ehrSystem: 1,
            ehrId: `v1-${generateSlug()}`,
            scheduledAt: new Date('2026-09-15T15:30:00.000Z'),
            scheduledEndAt: null,
            status: 'cancelled',
            deactivatedAt: null,
          }),
          AppDataSource.getRepository(CdrVisit).create({
            orgId: org.id,
            patientId: patient.id,
            appointmentTypeId: apptType.id,
            sourceCaptureId: capture.id,
            ehrSystem: 1,
            ehrId: `v2-${generateSlug()}`,
            scheduledAt: new Date('2026-09-15T15:30:00.000Z'),
            scheduledEndAt: null,
            status: 'scheduled',
            deactivatedAt: new Date('2026-09-15T12:00:00.000Z'),
          }),
        ])

        const roster = await loadVisitWindowRoster(AppDataSource, [org.id], now, false)
        expect(roster.get(org.id)).toHaveLength(1)
        expect(roster.get(org.id)?.[0]?.defaultDurationSeconds).toBe(2700)

        // Priority gate blocks visit-window acquisition while scheduled harvest waits & acquires
        const vwHolder = createVisitWindowLeaseHolder()
        const schedHolder = `sched-int-${generateSlug()}`
        const caps = { maxConcurrent: 1, maxConcurrentHeavy: 1 }

        const vwAcq = await acquireOrgIngestLease(AppDataSource, {
          orgId: org.id,
          holder: vwHolder,
          class: 'incremental',
          countTowardCap: true,
          caps,
          now,
          leaseMs: VISIT_WINDOW_ORG_LEASE_MS,
          yieldToScheduled: true,
        })
        expect(vwAcq).toEqual({ ok: true, tookOverStale: false })

        const schedAcq = await withScheduledHarvestPriority(
          AppDataSource,
          schedHolder,
          async () => {
            const blocked = await acquireOrgIngestLease(AppDataSource, {
              orgId: org.id + 99999,
              holder: vwHolder,
              class: 'incremental',
              countTowardCap: true,
              caps,
              now,
              leaseMs: VISIT_WINDOW_ORG_LEASE_MS,
              yieldToScheduled: true,
            })
            expect(blocked).toEqual({ ok: false, reason: 'scheduled-priority' })

            return acquireScheduledOrgIngestLeaseWithWait(AppDataSource, {
              orgId: org.id,
              holder: schedHolder,
              class: 'incremental',
              countTowardCap: true,
              caps,
              nowFn: () => now,
              waitMs: 5_000,
              pollMs: 50,
              sleep: async () => {
                await releaseOrgIngestLease(AppDataSource, org.id, vwHolder)
              },
            })
          },
          { now: () => now },
        )
        expect(schedAcq).toEqual({ ok: true, tookOverStale: false })
        await releaseOrgIngestLease(AppDataSource, org.id, schedHolder)

        // Real cdr_ingestion_run queries: stale 90s visit-window sweep vs scheduled-active & catch-up dedup
        const staleVwRun = await runRepo.save(
          runRepo.create({
            orgId: org.id,
            ehrSystem: 1,
            importMechanism: 1,
            sourceRef: VISIT_WINDOW_TIER2_SOURCE_REF,
            status: 'running',
            startedAt: new Date(now.getTime() - 120_000),
            updatedAt: new Date(now.getTime() - 120_000),
          }),
        )
        // Force updated_at past 90s since TypeORM @UpdateDateColumn sets current timestamp on insert
        await AppDataSource.query(`UPDATE cdr_ingestion_run SET updated_at = ? WHERE id = ?`, [
          new Date(now.getTime() - 120_000),
          staleVwRun.id,
        ])

        const swept = await interruptStaleRunningIngests(AppDataSource, { now })
        expect(swept).toBeGreaterThanOrEqual(1)
        const reloadedStale = await runRepo.findOneByOrFail({ id: staleVwRun.id })
        expect(reloadedStale.status).toBe('interrupted')

        await runRepo.save(
          runRepo.create({
            orgId: org.id,
            ehrSystem: 1,
            importMechanism: 1,
            sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
            status: 'succeeded',
            startedAt: new Date(now.getTime() - 120_000),
            finishedAt: new Date(now.getTime() - 60_000),
          }),
        )
        const activeSet = await findScheduledActiveOrgIds(AppDataSource, [org.id], now)
        expect(activeSet.has(org.id)).toBe(true)
        const caughtSet = await findAlreadyCaughtUpOrgIds(AppDataSource, [org.id], now)
        expect(caughtSet.has(org.id)).toBe(true)
      } finally {
        await AppDataSource.query(`DELETE FROM cdr_org_ingest_lease WHERE org_id = ?`, [org.id])
        await AppDataSource.getRepository(Org).update({ id: org.id }, { deactivatedAt: new Date() })
      }
    })

    it('RD247C1-1: queryLatestJobs treats running and finished-then-running ticks as not overdue, and flags stale finished & stuck running rows in real MySQL', async () => {
      const repo = AppDataSource.getRepository(PlatformJobRun)
      const now = new Date('2026-12-01T15:00:00.000Z')
      const insertedIds: string[] = []
      const min = 60_000

      try {
        // 1. Running tick (2 min old, no finished row) -> NOT overdue
        const runningOnly = await repo.save(
          repo.create({
            jobKey: 'cdr_visit_window',
            startedAt: new Date(now.getTime() - 2 * min),
            finishedAt: null,
            outcome: null,
            counts: null,
            errorCode: null,
          }),
        )
        insertedIds.push(runningOnly.id)
        let jobs = await queryLatestJobs(AppDataSource, now)
        let vw = jobs.find((j) => j.key === 'cdr_visit_window')!
        expect(vw.overdue).toBe(false)
        expect(vw.lastFinishedAt).toBeNull()

        // 2. Stuck unfinished row (15 min old, no finished row) -> overdue
        await repo.update(runningOnly.id, { startedAt: new Date(now.getTime() - 15 * min) })
        jobs = await queryLatestJobs(AppDataSource, now)
        vw = jobs.find((j) => j.key === 'cdr_visit_window')!
        expect(vw.overdue).toBe(true)

        // 3. Finished-then-running (fresh finished 4m ago + newer running 1m ago) -> NOT overdue, keeps finished outcome
        await repo.update(runningOnly.id, {
          startedAt: new Date(now.getTime() - 6 * min),
          finishedAt: new Date(now.getTime() - 4 * min),
          outcome: 'failed',
          errorCode: 'tick_error',
        })
        const newerRunning = await repo.save(
          repo.create({
            jobKey: 'cdr_visit_window',
            startedAt: new Date(now.getTime() - 1 * min),
            finishedAt: null,
            outcome: null,
            counts: null,
            errorCode: null,
          }),
        )
        insertedIds.push(newerRunning.id)
        jobs = await queryLatestJobs(AppDataSource, now)
        vw = jobs.find((j) => j.key === 'cdr_visit_window')!
        expect(vw.overdue).toBe(false)
        expect(vw.lastOutcome).toBe('failed')
        expect(vw.lastErrorCode).toBe('tick_error')
        expect(vw.lastFinishedAt).toBe(new Date(now.getTime() - 4 * min).toISOString())

        // 4. Stale finished with no running row (15m ago) -> overdue
        await repo.delete(newerRunning.id)
        insertedIds.pop()
        await repo.update(runningOnly.id, {
          startedAt: new Date(now.getTime() - 16 * min),
          finishedAt: new Date(now.getTime() - 15 * min),
          outcome: 'ok',
          errorCode: null,
        })
        jobs = await queryLatestJobs(AppDataSource, now)
        vw = jobs.find((j) => j.key === 'cdr_visit_window')!
        expect(vw.overdue).toBe(true)
        expect(vw.lastOutcome).toBe('ok')
      } finally {
        if (insertedIds.length > 0) {
          await repo.delete(insertedIds)
        }
      }
    })
  },
)
