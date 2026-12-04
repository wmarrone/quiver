import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { SunoAuthError } from '../../../apps/api/src/cdr/adapters/suno/SunoClient'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrIntakeSnapshot } from '../../../apps/api/src/entities/CdrIntakeSnapshot'
import { OrgEhrConnection } from '../../../apps/api/src/entities/OrgEhrConnection'
import type { EncryptedFieldService } from '../../../apps/api/src/services/crypto/EncryptedFieldService'
import {
  assertNoRunningIngestForOrg,
  hasLiveOrgIngestRun,
} from '../../../apps/api/src/services/cdr/ingestRunRegistry'
import {
  acquireIntakeVisitDayLease,
  releaseIntakeVisitDayLease,
  renewIntakeVisitDayLease,
} from '../../../apps/api/src/services/cdr/intake/intakeVisitDayLease'
import { runVisitDayIntakeForDueOrgs } from '../../../apps/api/src/services/cdr/intake/visitDayIntakePull'
import {
  acquireOrgIngestLease,
  releaseOrgIngestLease,
} from '../../../apps/api/src/services/cdr/orgIngestLease'
import {
  SCHEDULED_INCREMENTAL_SOURCE_REF,
  VISIT_DAY_INTAKE_SOURCE_REF,
  interruptRunningIngestsForOrg,
  interruptRunningVisitDayIntakeForOrg,
} from '../../../apps/api/src/services/cdr/staleIngestRuns'
import type { OpenVisitWindowCandidate } from '../../../apps/api/src/services/cdr/visitWindow/candidateSelection'
import { runVisitWindowRefreshTick } from '../../../apps/api/src/services/cdr/visitWindow/visitWindowRefreshJob'
import { describeDb } from '../setup'
import {
  SUNO_EHR_SYSTEM,
  makeStaticIntakeClient,
  makeSyntheticSubmissionPayload,
  seedAssignmentWithMapping,
  seedOrgEhrConnection,
  seedPracticeOrg,
} from './intakeFixture'

const FAKE_ENCRYPTED_FIELDS = {
  decryptForOrg: async () => 'synthetic-plaintext-token',
  decrypt: async () => 'synthetic-plaintext-token',
} as unknown as EncryptedFieldService

function toCandidate(
  org: Awaited<ReturnType<typeof seedPracticeOrg>>,
  connection: OrgEhrConnection,
): OpenVisitWindowCandidate {
  return {
    org,
    connection,
    orgId: org.id,
    trigger: 'tier2',
    sourceRef: 'suno-visit-window-tier2',
    earliestTodayVisitMs: Date.parse('2026-11-10T15:00:00.000Z'),
    earliestOpenTier1VisitMs: null,
    lastVisitWindowStartedAtMs: null,
  }
}

describeDb('QVR-221 MySQL integration: Lane B visit-day intake pull, leases, predicate isolation, kill switch & auth stop (AC7)', () => {
  it('filters due roster to assigned orgs and runs independently even when Lane A org lease is busy (AC7(1), AC7(3))', async () => {
    const assignedOrg = await seedPracticeOrg(AppDataSource, { name: 'Synthetic LaneB Assigned' })
    const unassignedOrg = await seedPracticeOrg(AppDataSource, { name: 'Synthetic LaneB Unassigned' })
    const assignedConn = await seedOrgEhrConnection(AppDataSource, assignedOrg.id)
    const unassignedConn = await seedOrgEhrConnection(AppDataSource, unassignedOrg.id)
    await seedAssignmentWithMapping(AppDataSource, assignedOrg.id)

    const now = new Date('2026-11-10T14:00:00.000Z')
    // Hold Lane A's cdr_org_ingest_lease on assignedOrg to prove Lane B is NOT blocked by Lane A
    const laneALease = await acquireOrgIngestLease(AppDataSource, {
      orgId: assignedOrg.id,
      holder: 'lane-a-holder-busy',
      class: 'incremental',
      countTowardCap: true,
      caps: { maxConcurrent: 4, maxConcurrentHeavy: 1 },
      now,
      leaseMs: 90_000,
    })
    expect(laneALease.ok).toBe(true)

    const createClientSpy = vi.fn(() =>
      makeStaticIntakeClient([
        makeSyntheticSubmissionPayload({
          id: 'sub-lane-b-1',
          submittedAt: '2026-11-10T13:50:00.000Z',
        }),
      ]),
    )

    try {
      const results = await runVisitDayIntakeForDueOrgs({
        dataSource: AppDataSource,
        encryptedFields: FAKE_ENCRYPTED_FIELDS,
        openCandidates: [
          toCandidate(assignedOrg, assignedConn),
          toCandidate(unassignedOrg, unassignedConn),
        ],
        holder: 'lane-b-holder-1',
        nowFn: () => now,
        tickSignal: new AbortController().signal,
        createClient: createClientSpy,
      })

      expect(results).toHaveLength(1)
      expect(results[0]!.orgId).toBe(assignedOrg.id)
      expect(results[0]!.status).toBe('succeeded')
      expect(results[0]!.created).toBe(1)
      expect(createClientSpy).toHaveBeenCalledTimes(1)

      const snaps = await AppDataSource.getRepository(CdrIntakeSnapshot).count({
        where: { orgId: assignedOrg.id, sunoSubmissionId: 'sub-lane-b-1' },
      })
      expect(snaps).toBe(1)
    } finally {
      await releaseOrgIngestLease(AppDataSource, assignedOrg.id, 'lane-a-holder-busy')
    }
  })

  it('enforces lease TTL, heartbeat renewal, expired takeover, and shared live-org-ingest predicate isolation (AC7(2), AC7(5), Bob SF4)', async () => {
    const org = await seedPracticeOrg(AppDataSource)
    const t0 = new Date('2026-11-10T14:00:00.000Z')

    expect(
      await acquireIntakeVisitDayLease(AppDataSource, {
        orgId: org.id,
        holder: 'holder-1',
        now: t0,
        leaseMs: 90_000,
      }),
    ).toBe(true)

    // Second holder blocked while lease is live
    expect(
      await acquireIntakeVisitDayLease(AppDataSource, {
        orgId: org.id,
        holder: 'holder-2',
        now: new Date(t0.getTime() + 30_000),
        leaseMs: 90_000,
      }),
    ).toBe(false)

    // Heartbeat renewal extends lease for holder-1 and rejects holder-2
    expect(
      await renewIntakeVisitDayLease(AppDataSource, {
        orgId: org.id,
        holder: 'holder-1',
        now: new Date(t0.getTime() + 60_000),
        leaseMs: 90_000,
      }),
    ).toBe(true)
    expect(
      await renewIntakeVisitDayLease(AppDataSource, {
        orgId: org.id,
        holder: 'holder-2',
        now: new Date(t0.getTime() + 60_000),
        leaseMs: 90_000,
      }),
    ).toBe(false)

    // Still live at t0 + 120s (expires at t0 + 150s)
    expect(
      await acquireIntakeVisitDayLease(AppDataSource, {
        orgId: org.id,
        holder: 'holder-2',
        now: new Date(t0.getTime() + 120_000),
        leaseMs: 90_000,
      }),
    ).toBe(false)

    // Expired at t0 + 160s -> holder-2 takes over cleanly
    expect(
      await acquireIntakeVisitDayLease(AppDataSource, {
        orgId: org.id,
        holder: 'holder-2',
        now: new Date(t0.getTime() + 160_000),
        leaseMs: 90_000,
      }),
    ).toBe(true)
    await releaseIntakeVisitDayLease(AppDataSource, { orgId: org.id, holder: 'holder-2' })

    // Shared live-org-ingest predicate isolation on real MySQL:
    // Insert a running Lane B run + a running regular incremental run
    const runRepo = AppDataSource.getRepository(CdrIngestionRun)
    const laneBRun = await runRepo.save(
      runRepo.create({
        slug: generateSlug(),
        orgId: org.id,
        ehrSystem: SUNO_EHR_SYSTEM,
        importMechanism: 1,
        sourceRef: VISIT_DAY_INTAKE_SOURCE_REF,
        status: 'running',
        startedAt: t0,
      }),
    )

    // With ONLY Lane B running, regular org ingest is NOT blocked
    expect(await hasLiveOrgIngestRun(AppDataSource, org.id)).toBe(false)
    await expect(assertNoRunningIngestForOrg(AppDataSource, org.id)).resolves.toBeUndefined()

    const regularRun = await runRepo.save(
      runRepo.create({
        slug: generateSlug(),
        orgId: org.id,
        ehrSystem: SUNO_EHR_SYSTEM,
        importMechanism: 1,
        sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
        status: 'running',
        startedAt: t0,
      }),
    )
    expect(await hasLiveOrgIngestRun(AppDataSource, org.id)).toBe(true)

    // interruptRunningIngestsForOrg interrupts regularRun ONLY, leaving laneBRun untouched
    const interruptedRegular = await interruptRunningIngestsForOrg(AppDataSource, org.id, {
      now: new Date(t0.getTime() + 5_000),
    })
    expect(interruptedRegular).toBe(1)
    expect((await runRepo.findOneByOrFail({ id: regularRun.id })).status).toBe('interrupted')
    expect((await runRepo.findOneByOrFail({ id: laneBRun.id })).status).toBe('running')

    // interruptRunningVisitDayIntakeForOrg interrupts laneBRun
    const interruptedLaneB = await interruptRunningVisitDayIntakeForOrg(AppDataSource, org.id, {
      now: new Date(t0.getTime() + 6_000),
    })
    expect(interruptedLaneB).toBe(1)
    expect((await runRepo.findOneByOrFail({ id: laneBRun.id })).status).toBe('interrupted')
  })

  it('honors visit-window kill switch (0 calls) and increments 3-strike auth failure streak on 401/403 (AC7(6)-(7))', async () => {
    const laneBSpy = vi.fn()
    const disabledResult = await runVisitWindowRefreshTick({
      dataSource: AppDataSource,
      encryptedFields: FAKE_ENCRYPTED_FIELDS,
      platformSettings: {
        getVisitWindowRefreshEnabled: async () => false,
      } as never,
      runIntakeLane: laneBSpy,
    })
    expect(disabledResult.enabled).toBe(false)
    expect(laneBSpy).not.toHaveBeenCalled()

    // 3 consecutive 401 auth errors in Lane B pause auto-sync on OrgEhrConnection
    const org = await seedPracticeOrg(AppDataSource)
    const conn = await seedOrgEhrConnection(AppDataSource, org.id)
    await seedAssignmentWithMapping(AppDataSource, org.id)

    const authFailClient = () => ({
      // eslint-disable-next-line require-yield
      async *listIntakeFormSubmissions(): AsyncGenerator<unknown> {
        throw new SunoAuthError('Unauthorized', undefined, 401)
      },
    })

    for (let strike = 1; strike <= 3; strike++) {
      const res = await runVisitDayIntakeForDueOrgs({
        dataSource: AppDataSource,
        encryptedFields: FAKE_ENCRYPTED_FIELDS,
        openCandidates: [toCandidate(org, conn)],
        holder: `lane-b-auth-strike-${strike}`,
        nowFn: () => new Date(`2026-11-10T14:0${strike}:00.000Z`),
        tickSignal: new AbortController().signal,
        createClient: authFailClient,
      })
      expect(res[0]!.status).toBe('failed')
    }

    const updatedConn = await AppDataSource.getRepository(OrgEhrConnection).findOneByOrFail({
      id: conn.id,
    })
    expect(updatedConn.scheduledFailureStreak).toBe(3)
    expect(updatedConn.autoSyncPausedAt).not.toBeNull()
    expect(updatedConn.autoSyncPauseReason).toBe('consecutive_failures')
  })
})
