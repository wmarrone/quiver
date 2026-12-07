import { expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrIntakeSnapshot } from '../../../apps/api/src/entities/CdrIntakeSnapshot'
import { CdrIntakeSnapshotLink } from '../../../apps/api/src/entities/CdrIntakeSnapshotLink'
import { syncOrgIntakeSubmissions } from '../../../apps/api/src/services/cdr/intake/CdrIntakeImportService'
import {
  getPatientIntakeForChart,
  getPatientIntakeForVisit,
  listUnmatchedIntakesForOrg,
} from '../../../apps/api/src/services/cdr/intake/cdrIntakeReadService'
import {
  RETRY_UNLINKED_BATCH_LIMIT_SCHEDULED,
  retryUnlinkedIntakeSnapshots,
} from '../../../apps/api/src/services/cdr/intake/intakePatientLinker'
import { describeDb } from '../setup'
import {
  makeStaticIntakeClient,
  makeSyntheticSubmissionPayload,
  seedAssignmentWithMapping,
  seedCdrPatient,
  seedCdrVisit,
  seedIngestionRun,
  seedLocation,
  seedPracticeOrg,
  seedSourceCapture,
} from './intakeFixture'

describeDb('QVR-221 MySQL integration: unmatched queue SQL, bounded retry, discrepancies, and visit cutoff (AC6, Bob SF2)', () => {
  it('deduplicates multi-version unmatched submissions, matches count SQL === list SQL, isolates orgs, and flags retryExpired (AC6, Bob SF2)', async () => {
    const orgA = await seedPracticeOrg(AppDataSource, { name: 'Synthetic Queue Org A' })
    const orgB = await seedPracticeOrg(AppDataSource, { name: 'Synthetic Queue Org B' })
    const runA = await seedIngestionRun(AppDataSource, orgA.id)
    const runB = await seedIngestionRun(AppDataSource, orgB.id)
    await seedAssignmentWithMapping(AppDataSource, orgA.id)
    await seedAssignmentWithMapping(AppDataSource, orgB.id)

    const capA = await seedSourceCapture(AppDataSource, orgA.id, runA.id)
    const linkedPatient = await seedCdrPatient(AppDataSource, {
      orgId: orgA.id,
      sourceCaptureId: capA.id,
      ehrId: 'pat-already-linked',
    })

    // Org A has:
    // 1) sub-multi: 2 versions (v1 + v2), both unlinked -> must produce ONE row (v2) with originalSubmittedAt from v1
    // 2) sub-missing-id: missing patient_id -> missing_patient_id reason, retryExpired false
    // 3) sub-expired: patient_not_synced > 30 days ago -> retryExpired true
    // 4) sub-linked: already linked to linkedPatient -> excluded from BOTH count and list
    await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: orgA.id,
      runId: runA.id,
      client: makeStaticIntakeClient([
        makeSyntheticSubmissionPayload({
          id: 'sub-multi',
          patientId: 'pat-not-yet-1',
          submittedAt: '2026-11-20T10:00:00.000Z',
          updatedAt: '2026-11-20T10:00:00.000Z',
          firstName: 'FirstV1',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-multi',
          patientId: 'pat-not-yet-1',
          submittedAt: '2026-11-20T10:00:00.000Z',
          updatedAt: '2026-11-22T10:00:00.000Z',
          firstName: 'FirstV2',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-missing-id',
          patientId: null,
          submittedAt: '2026-11-25T10:00:00.000Z',
          firstName: 'NoLink',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-expired',
          patientId: 'pat-very-old',
          submittedAt: '2026-10-01T10:00:00.000Z',
          firstName: 'ExpiredWait',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-linked',
          patientId: linkedPatient.ehrId,
          submittedAt: '2026-11-26T10:00:00.000Z',
          firstName: 'AlreadyLinked',
        }),
      ]),
      mode: 'full',
      nowFn: () => new Date('2026-11-28T10:00:00.000Z'),
    })

    // Org B has its own unmatched submission -> must NOT appear in Org A count or list
    await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: orgB.id,
      runId: runB.id,
      client: makeStaticIntakeClient([
        makeSyntheticSubmissionPayload({
          id: 'sub-org-b-only',
          patientId: 'pat-org-b-missing',
          submittedAt: '2026-11-21T10:00:00.000Z',
          firstName: 'OrgBOnly',
        }),
      ]),
      mode: 'full',
      nowFn: () => new Date('2026-11-28T10:00:00.000Z'),
    })

    const resAsc = await listUnmatchedIntakesForOrg(AppDataSource, {
      orgId: orgA.id,
      query: { page: 1, limit: 25, sort: 'originalSubmittedAt', order: 'asc' },
      now: new Date('2026-11-30T10:00:00.000Z'),
    })

    // Bob SF2: count SQL and list SQL use one shared subquery -> exact equality
    expect(resAsc.total).toBe(3)
    expect(resAsc.items).toHaveLength(3)
    expect(resAsc.items.map((i) => i.sunoSubmissionId)).toEqual([
      'sub-expired',
      'sub-multi',
      'sub-missing-id',
    ])

    const multiRow = resAsc.items.find((i) => i.sunoSubmissionId === 'sub-multi')!
    expect(multiRow.snapshotVersion).toBe(2)
    expect(multiRow.originalSubmittedAt).toBe('2026-11-20T10:00:00.000Z')
    expect(multiRow.submittedAt).toBe('2026-11-22T10:00:00.000Z')
    expect(multiRow.unmatchedReason).toBe('patient_not_synced')
    expect(multiRow.retryExpired).toBe(false)
    expect((multiRow as Record<string, unknown>).answers).toBeUndefined()

    const expiredRow = resAsc.items.find((i) => i.sunoSubmissionId === 'sub-expired')!
    expect(expiredRow.unmatchedReason).toBe('patient_not_synced')
    expect(expiredRow.retryExpired).toBe(true)

    const missingRow = resAsc.items.find((i) => i.sunoSubmissionId === 'sub-missing-id')!
    expect(missingRow.unmatchedReason).toBe('missing_patient_id')
    expect(missingRow.retryExpired).toBe(false)

    // Verify DESC sorting on submittedAt works cleanly on real MySQL
    const resDesc = await listUnmatchedIntakesForOrg(AppDataSource, {
      orgId: orgA.id,
      query: { page: 1, limit: 25, sort: 'submittedAt', order: 'desc' },
      now: new Date('2026-11-30T10:00:00.000Z'),
    })
    expect(resDesc.total).toBe(3)
    expect(resDesc.items.map((i) => i.sunoSubmissionId)).toEqual([
      'sub-missing-id',
      'sub-multi',
      'sub-expired',
    ])
  })

  it('bounds retryUnlinkedIntakeSnapshots to 30 days, links all versions + visit, computes latest-only discrepancies, and honors visitEndCutoff', async () => {
    const org = await seedPracticeOrg(AppDataSource)
    const run = await seedIngestionRun(AppDataSource, org.id)
    await seedAssignmentWithMapping(AppDataSource, org.id)
    const cap = await seedSourceCapture(AppDataSource, org.id, run.id)
    const location = await seedLocation(AppDataSource, org.id, 'America/Chicago')

    // Import 3 unlinked submissions:
    // - sub-relink: v1 (before visit) + v2 (after visit) with appointment_id -> both within 30d
    // - sub-too-old: >30 days old -> MUST be skipped by bounded retry
    // - sub-no-pat: missing_patient_id -> MUST be skipped by bounded retry
    await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: org.id,
      runId: run.id,
      client: makeStaticIntakeClient([
        makeSyntheticSubmissionPayload({
          id: 'sub-relink',
          patientId: 'pat-arrive-later',
          appointmentId: 'apt-arrive-later',
          submittedAt: '2026-11-20T14:00:00.000Z',
          updatedAt: '2026-11-20T14:00:00.000Z',
          email: 'old.intake@example.test',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-relink',
          patientId: 'pat-arrive-later',
          appointmentId: 'apt-arrive-later',
          submittedAt: '2026-11-20T14:00:00.000Z',
          updatedAt: '2026-11-22T14:00:00.000Z',
          email: 'differs.from.cdr@example.test',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-too-old',
          patientId: 'pat-old-later',
          submittedAt: '2026-10-01T10:00:00.000Z',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-no-pat',
          patientId: null,
          submittedAt: '2026-11-25T10:00:00.000Z',
        }),
      ]),
      mode: 'full',
      nowFn: () => new Date('2026-11-25T12:00:00.000Z'),
    })

    // Backdate sub-too-old imported_at to >30 days ago
    await AppDataSource.getRepository(CdrIntakeSnapshot).update(
      { orgId: org.id, sunoSubmissionId: 'sub-too-old' },
      { importedAt: new Date('2026-10-01T10:05:00.000Z') },
    )

    // Both patients and the visit now arrive in CDR
    const patient = await seedCdrPatient(AppDataSource, {
      orgId: org.id,
      sourceCaptureId: cap.id,
      ehrId: 'pat-arrive-later',
      email: 'cdr.canonical@example.test',
    })
    await seedCdrPatient(AppDataSource, {
      orgId: org.id,
      sourceCaptureId: cap.id,
      ehrId: 'pat-old-later',
    })
    const visit = await seedCdrVisit(AppDataSource, {
      orgId: org.id,
      patientId: patient.id,
      sourceCaptureId: cap.id,
      ehrId: 'apt-arrive-later',
      locationId: location.id,
      scheduledAt: new Date('2026-11-20T16:00:00.000Z'),
      endedAt: new Date('2026-11-20T17:00:00.000Z'),
    })

    const retry = await retryUnlinkedIntakeSnapshots(AppDataSource, {
      orgId: org.id,
      now: new Date('2026-11-28T12:00:00.000Z'),
      batchLimit: RETRY_UNLINKED_BATCH_LIMIT_SCHEDULED,
    })
    expect(retry.patientsLinked).toBe(2)

    // sub-too-old (>30d) stays unlinked
    const oldSnap = await AppDataSource.getRepository(CdrIntakeSnapshot).findOneByOrFail({
      orgId: org.id,
      sunoSubmissionId: 'sub-too-old',
    })
    const oldLink = await AppDataSource.getRepository(CdrIntakeSnapshotLink).findOneByOrFail({
      snapshotId: oldSnap.id,
    })
    expect(oldLink.patientId).toBeNull()

    // Chart read: discrepancies ONLY on snapshots[0] (v2), empty on v1 (FLO221P-3)
    const chart = await getPatientIntakeForChart(AppDataSource, {
      orgId: org.id,
      patientSlug: patient.slug,
    })
    expect(chart.kind).toBe('ok')
    if (chart.kind === 'ok') {
      expect(chart.body.snapshots).toHaveLength(2)
      expect(chart.body.snapshots[0]!.snapshotVersion).toBe(2)
      expect(chart.body.snapshots[0]!.discrepancies).toContainEqual({
        conceptKey: 'email',
        flag: 'differs_from_cdr',
      })
      expect(chart.body.snapshots[1]!.snapshotVersion).toBe(1)
      expect(chart.body.snapshots[1]!.discrepancies).toEqual([])
    }

    // Visit read: visit ended 2026-11-20T17:00Z, so v1 (14:00Z) is picked over post-visit v2 (Nov 22) (FLO221P-4)
    const visitRead = await getPatientIntakeForVisit(AppDataSource, {
      orgId: org.id,
      patientSlug: patient.slug,
      visitSlug: visit.slug,
    })
    expect(visitRead.kind).toBe('ok')
    if (visitRead.kind === 'ok') {
      expect(visitRead.body.snapshot?.snapshotVersion).toBe(1)
      expect(visitRead.body.snapshot?.discrepancies).toEqual([])
    }
  })
})
