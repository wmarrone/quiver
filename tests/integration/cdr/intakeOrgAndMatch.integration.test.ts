import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrIntakeSnapshot } from '../../../apps/api/src/entities/CdrIntakeSnapshot'
import { CdrIntakeSnapshotLink } from '../../../apps/api/src/entities/CdrIntakeSnapshotLink'
import { syncOrgIntakeSubmissions } from '../../../apps/api/src/services/cdr/intake/CdrIntakeImportService'
import {
  getPatientIntakeForChart,
  listUnmatchedIntakesForOrg,
} from '../../../apps/api/src/services/cdr/intake/cdrIntakeReadService'
import { deactivateOrgIntakeAssignment } from '../../../apps/api/src/services/cdr/intake/orgIntakeAssignmentService'
import { seedUser } from '../seed'
import { describeDb } from '../setup'
import {
  makeStaticIntakeClient,
  makeSyntheticSubmissionPayload,
  seedAssignmentWithMapping,
  seedCdrPatient,
  seedIngestionRun,
  seedPracticeOrg,
  seedSourceCapture,
} from './intakeFixture'

describeDb('QVR-221 MySQL integration: org binding, exact patient matching, and deactivation retention (AC4, AC4b)', () => {
  it('makes zero Suno calls for unassigned org and returns not_connected on chart read (AC4(1))', async () => {
    const org = await seedPracticeOrg(AppDataSource)
    const run = await seedIngestionRun(AppDataSource, org.id)
    const capture = await seedSourceCapture(AppDataSource, org.id, run.id)
    const patient = await seedCdrPatient(AppDataSource, {
      orgId: org.id,
      sourceCaptureId: capture.id,
      ehrId: 'pat-unassigned-1',
    })

    const listSpy = vi.fn()
    const syncRes = await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: org.id,
      runId: run.id,
      client: { listIntakeFormSubmissions: listSpy },
    })
    expect(syncRes.skipped).toBe(true)
    expect(listSpy).not.toHaveBeenCalled()

    const chart = await getPatientIntakeForChart(AppDataSource, {
      orgId: org.id,
      patientSlug: patient.slug,
    })
    expect(chart.kind).toBe('ok')
    if (chart.kind === 'ok') {
      expect(chart.body).toEqual({
        status: 'not_connected',
        assignmentActive: false,
        snapshots: [],
      })
    }
  })

  it('binds snapshots strictly to EHR connection orgId ignoring forged Practice payloads and matches only active exact sunoPatientId (AC4(2)-(3))', async () => {
    const orgA = await seedPracticeOrg(AppDataSource, { name: 'Synthetic Org A' })
    const orgB = await seedPracticeOrg(AppDataSource, { name: 'Synthetic Org B' })
    const runA = await seedIngestionRun(AppDataSource, orgA.id)
    const runB = await seedIngestionRun(AppDataSource, orgB.id)
    await seedAssignmentWithMapping(AppDataSource, orgA.id)

    const capA = await seedSourceCapture(AppDataSource, orgA.id, runA.id)
    const capB = await seedSourceCapture(AppDataSource, orgB.id, runB.id)

    // Org B patient with same name/email & suno_patient_id — MUST NOT match Org A submission
    await seedCdrPatient(AppDataSource, {
      orgId: orgB.id,
      sourceCaptureId: capB.id,
      ehrId: 'pat-org-b-only',
      givenName: 'Jordan',
      familyName: 'Sample',
      email: 'jordan@example.test',
    })

    // Deactivated Org A patient — MUST NOT match
    await seedCdrPatient(AppDataSource, {
      orgId: orgA.id,
      sourceCaptureId: capA.id,
      ehrId: 'pat-deactivated-a',
      givenName: 'Deactivated',
      familyName: 'Sample',
      deactivatedAt: new Date('2026-10-01T00:00:00.000Z'),
    })

    // Active Org A patient with exact matching name/email but DIFFERENT ehrId — fuzzy match forbidden
    await seedCdrPatient(AppDataSource, {
      orgId: orgA.id,
      sourceCaptureId: capA.id,
      ehrId: 'pat-other-id',
      givenName: 'Jordan',
      familyName: 'Sample',
      email: 'jordan@example.test',
    })

    await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: orgA.id,
      runId: runA.id,
      client: makeStaticIntakeClient([
        makeSyntheticSubmissionPayload({
          id: 'sub-forged-practice',
          patientId: 'pat-org-b-only',
          forgedPractice: orgB.slug,
          submittedAt: '2026-11-10T10:00:00.000Z',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-deactivated-pat',
          patientId: 'pat-deactivated-a',
          submittedAt: '2026-11-10T11:00:00.000Z',
        }),
      ]),
      mode: 'full',
      nowFn: () => new Date('2026-11-10T12:00:00.000Z'),
    })

    const orgBSnaps = await AppDataSource.getRepository(CdrIntakeSnapshot).count({
      where: { orgId: orgB.id },
    })
    expect(orgBSnaps).toBe(0)

    const orgALinks = await AppDataSource.getRepository(CdrIntakeSnapshotLink).find({
      where: { orgId: orgA.id },
    })
    expect(orgALinks).toHaveLength(2)
    expect(orgALinks.every((l) => l.patientId === null && l.unmatchedReason === 'patient_not_synced')).toBe(
      true,
    )
  })

  it('deactivating assignment stops future Suno calls while retaining existing chart snapshots and unmatched rows (AC4(4), AC4b)', async () => {
    const org = await seedPracticeOrg(AppDataSource)
    const run = await seedIngestionRun(AppDataSource, org.id)
    await seedAssignmentWithMapping(AppDataSource, org.id)
    const cap = await seedSourceCapture(AppDataSource, org.id, run.id)

    const linkedPatient = await seedCdrPatient(AppDataSource, {
      orgId: org.id,
      sourceCaptureId: cap.id,
      ehrId: 'pat-linked-ret',
    })
    const emptyPatient = await seedCdrPatient(AppDataSource, {
      orgId: org.id,
      sourceCaptureId: cap.id,
      ehrId: 'pat-empty-ret',
    })

    await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: org.id,
      runId: run.id,
      client: makeStaticIntakeClient([
        makeSyntheticSubmissionPayload({
          id: 'sub-ret-linked',
          patientId: 'pat-linked-ret',
          submittedAt: '2026-11-10T10:00:00.000Z',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-ret-unmatched',
          patientId: 'pat-not-in-cdr-ret',
          submittedAt: '2026-11-10T11:00:00.000Z',
        }),
      ]),
      mode: 'full',
      nowFn: () => new Date('2026-11-10T12:00:00.000Z'),
    })

    const actor = await seedUser(AppDataSource, {
      orgId: org.id,
      email: `deact-${generateSlug()}@example.test`,
      isAdmin: true,
    })
    const deactivated = await deactivateOrgIntakeAssignment(AppDataSource, {
      orgId: org.id,
      actorUserId: actor.id,
      now: new Date('2026-11-11T10:00:00.000Z'),
    })
    expect(deactivated.deactivated).toBe(true)

    // Subsequent sync makes ZERO Suno calls
    const listSpy = vi.fn()
    const afterSync = await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: org.id,
      runId: run.id,
      client: { listIntakeFormSubmissions: listSpy },
    })
    expect(afterSync.skipped).toBe(true)
    expect(listSpy).not.toHaveBeenCalled()

    // Existing linked patient history stays visible with assignmentActive: false
    const linkedRead = await getPatientIntakeForChart(AppDataSource, {
      orgId: org.id,
      patientSlug: linkedPatient.slug,
    })
    expect(linkedRead.kind).toBe('ok')
    if (linkedRead.kind === 'ok' && linkedRead.body.status === 'connected') {
      expect(linkedRead.body.assignmentActive).toBe(false)
      expect(linkedRead.body.snapshots).toHaveLength(1)
    } else {
      expect.fail('Expected connected chart response for linked patient')
    }

    // Patient with 0 snapshots sees not_connected
    const emptyRead = await getPatientIntakeForChart(AppDataSource, {
      orgId: org.id,
      patientSlug: emptyPatient.slug,
    })
    expect(emptyRead.kind).toBe('ok')
    if (emptyRead.kind === 'ok' && emptyRead.body.status === 'not_connected') {
      expect(emptyRead.body.assignmentActive).toBe(false)
    } else {
      expect.fail('Expected not_connected chart response for patient with 0 snapshots')
    }

    // Existing unmatched row remains visible with assignmentActive: false
    const unmatched = await listUnmatchedIntakesForOrg(AppDataSource, {
      orgId: org.id,
      query: { page: 1, limit: 25, sort: 'originalSubmittedAt', order: 'asc' },
      now: new Date('2026-11-12T10:00:00.000Z'),
    })
    expect(unmatched.status).toBe('connected')
    expect(unmatched.assignmentActive).toBe(false)
    expect(unmatched.total).toBe(1)
    expect(unmatched.items).toHaveLength(1)
  })
})
