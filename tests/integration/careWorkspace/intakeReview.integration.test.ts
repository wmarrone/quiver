import { expect, it } from 'vitest'
import { generateSlug, intakeReviewWireSectionSchema, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CareVisitWorkspace } from '../../../apps/api/src/entities/CareVisitWorkspace'
import { User } from '../../../apps/api/src/entities/User'
import { CdrAppointmentType } from '../../../apps/api/src/entities/CdrAppointmentType'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrPatientPolicy } from '../../../apps/api/src/entities/CdrPatientPolicy'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { AuditUnavailableError } from '../../../apps/api/src/services/audit/requireAuditLog'
import { createCareVisitWorkspaceService } from '../../../apps/api/src/services/careVisitWorkspace/careVisitWorkspaceService'
import {
  createTypeormCareVisitWorkspaceStore,
  type CareVisitWorkspaceStoreTestHooks,
} from '../../../apps/api/src/services/careVisitWorkspace/typeormCareVisitWorkspaceStore'
import { syncOrgIntakeSubmissions } from '../../../apps/api/src/services/cdr/intake/CdrIntakeImportService'
import { seedOrg, seedUser } from '../seed'
import { describeDb } from '../setup'
import {
  makeStaticIntakeClient,
  makeSyntheticSubmissionPayload,
  seedAssignmentWithMapping,
} from '../cdr/intakeFixture'

const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const noopBeforeCommit = async () => {}

async function seedWorkspaceFixtures(orgId: number) {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.importMechanism = 2
  run.sourceRef = 'intake-review-int'
  run.startedAt = new Date('2026-12-01T12:00:00.000Z')
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const makeCapture = async (kind: 'patient' | 'visit' | 'appointment_type' | 'policy') => {
    const cap = new CdrSourceCapture()
    cap.orgId = orgId
    cap.firstRunId = savedRun.id
    cap.lastRunId = savedRun.id
    cap.ehrRecordKind = kind
    cap.ehrRecordId = generateSlug()
    cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
    cap.hashVersion = 1
    cap.rawPayload = {}
    cap.firstSeenAt = run.startedAt
    cap.lastSeenAt = run.startedAt
    return AppDataSource.getRepository(CdrSourceCapture).save(cap)
  }

  const makePatient = async (givenName: string, familyName: string, ehrId?: string) => {
    const cap = await makeCapture('patient')
    const p = new CdrPatient()
    p.orgId = orgId
    p.sourceCaptureId = cap.id
    p.ehrSystem = 1
    p.ehrId = ehrId ?? generateSlug()
    p.givenName = givenName
    p.familyName = familyName
    p.phone = '555-234-5678'
    p.email = `${givenName.toLowerCase()}@example.test`
    p.deactivatedAt = null
    return AppDataSource.getRepository(CdrPatient).save(p)
  }

  const makePolicy = async (patientId: number) => {
    const cap = await makeCapture('policy')
    const pol = new CdrPatientPolicy()
    pol.orgId = orgId
    pol.patientId = patientId
    pol.sourceCaptureId = cap.id
    pol.ehrSystem = 1
    pol.ehrId = generateSlug()
    pol.carrierName = 'Synthetic Health'
    pol.planName = 'Gold Plan'
    pol.memberId = 'MEM-SYNTH-001'
    return AppDataSource.getRepository(CdrPatientPolicy).save(pol)
  }

  const makeType = async (name: string, quiverKey: string) => {
    const cap = await makeCapture('appointment_type')
    const t = new CdrAppointmentType()
    t.orgId = orgId
    t.sourceCaptureId = cap.id
    t.name = name
    t.quiverAppointmentTypeKey = quiverKey
    t.deactivatedAt = null
    return AppDataSource.getRepository(CdrAppointmentType).save(t)
  }

  const makeVisit = async (opts: {
    patientId: number
    appointmentTypeId: number
    scheduledAt: Date
    status: string
  }) => {
    const cap = await makeCapture('visit')
    const v = new CdrVisit()
    v.orgId = orgId
    v.patientId = opts.patientId
    v.appointmentTypeId = opts.appointmentTypeId
    v.sourceCaptureId = cap.id
    v.scheduledAt = opts.scheduledAt
    v.visitAnchorAt = opts.scheduledAt
    v.status = opts.status
    v.deactivatedAt = null
    return AppDataSource.getRepository(CdrVisit).save(v)
  }

  return { savedRun, makePatient, makePolicy, makeType, makeVisit }
}

describeDb(
  'QVR-222 MySQL integration: intakeReview transitions, prior-visit walk, snapshot ownership & store invariants',
  () => {
    it('P-5 round-trip + AC 19 + T3 later-visit lock + X3/X4 + AC 11 zero CDR mutations', async () => {
      const org = await seedOrg(AppDataSource, { name: 'Intake Review Int Org', type: PRACTICE })
      const provider = await seedUser(AppDataSource, {
        orgId: org.id,
        email: `pat-provider-${generateSlug()}@example.test`,
      })
      await AppDataSource.getRepository(User).update(
        { id: provider.id },
        { firstName: 'Pat', lastName: 'Provider' },
      )
      const staff = await seedUser(AppDataSource, {
        orgId: org.id,
        email: `sam-staff-${generateSlug()}@example.test`,
      })
      await AppDataSource.getRepository(User).update(
        { id: staff.id },
        { firstName: 'Sam', lastName: 'Staff' },
      )

      const fx = await seedWorkspaceFixtures(org.id)
      const evalType = await fx.makeType('Hearing Eval', 'testing')
      const fitType = await fx.makeType('Hearing Fitting', 'fitting')

      const pat = await fx.makePatient('Pat', 'Example', 'pat-ehr-qvr222-1')
      const otherPat = await fx.makePatient('Sam', 'Sample', 'pat-ehr-qvr222-2')
      const policy = await fx.makePolicy(pat.id)
      const patBefore = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({
        id: pat.id,
      })
      const polBefore = await AppDataSource.getRepository(CdrPatientPolicy).findOneByOrFail({
        id: policy.id,
      })

      // Seed real intake snapshots for pat & otherPat
      await seedAssignmentWithMapping(AppDataSource, org.id)
      await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId: org.id,
        runId: fx.savedRun.id,
        client: makeStaticIntakeClient([
          makeSyntheticSubmissionPayload({
            id: 'sub-qvr222-pat1',
            patientId: 'pat-ehr-qvr222-1',
            submittedAt: '2026-12-01T10:00:00.000Z',
          }),
          makeSyntheticSubmissionPayload({
            id: 'sub-qvr222-pat2',
            patientId: 'pat-ehr-qvr222-2',
            submittedAt: '2026-12-01T10:05:00.000Z',
          }),
        ]),
      })
      const snapRows = (await AppDataSource.query(
        `SELECT s.slug, s.snapshot_version AS ver, l.patient_id AS patientId
       FROM cdr_intake_snapshot s
       INNER JOIN cdr_intake_snapshot_link l ON l.snapshot_id = s.id
       WHERE s.org_id = ?`,
        [org.id],
      )) as Array<{ slug: string; ver: number; patientId: number }>
      const patSnap = snapRows.find((r) => Number(r.patientId) === pat.id)!
      const otherSnap = snapRows.find((r) => Number(r.patientId) === otherPat.id)!

      const evalVisit = await fx.makeVisit({
        patientId: pat.id,
        appointmentTypeId: evalType.id,
        scheduledAt: new Date('2026-12-02T15:00:00.000Z'),
        status: 'completed',
      })
      const canceledLater = await fx.makeVisit({
        patientId: pat.id,
        appointmentTypeId: fitType.id,
        scheduledAt: new Date('2026-12-04T15:00:00.000Z'),
        status: 'canceled',
      })
      expect(canceledLater.id).toBeTruthy()

      let now = new Date('2026-12-02T16:00:00.000Z')
      const store = createTypeormCareVisitWorkspaceStore(AppDataSource)
      const service = createCareVisitWorkspaceService(store, { now: () => now })

      // T1: record intake hold on evalVisit (with impersonated operator to test BH222P-1 dual IDs!)
      const t1 = await service.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: staff.id,
          patientSlug: pat.slug,
          visitSlug: evalVisit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 0,
          payload: {
            schemaVersion: 1,
            hold: { kind: 'held', reasonCode: 'ear_pain_drainage_or_infection', note: 'Red ear' },
            review: null,
          },
        },
        noopBeforeCommit,
      )
      expect(t1.kind).toBe('ok')
      if (t1.kind === 'ok') {
        const wire = intakeReviewWireSectionSchema.parse(t1.result.data)
        expect(wire.hold.kind === 'held' && wire.hold.recordedByDisplayName).toBe('Pat Provider')
        expect(wire.hold.kind === 'held' && wire.hold.recordedActingAsDisplayName).toBe('Sam Staff')
        expect(JSON.stringify(t1.result)).not.toContain('UserId')
      }

      // Impersonated clearance must be refused (403)
      const impClear = await service.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: staff.id,
          patientSlug: pat.slug,
          visitSlug: evalVisit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 1,
          payload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
        },
        noopBeforeCommit,
      )
      expect(impClear).toMatchObject({ kind: 'forbidden', code: 'REFERRAL_CLEARANCE_FORBIDDEN' })

      // P-5 round-trip GET on evalVisit: stored row with numeric actor IDs parses cleanly
      const getEval = await service.getWorkspace({
        orgId: org.id,
        patientSlug: pat.slug,
        visitSlug: evalVisit.slug,
        actor: {
          homeUserId: provider.id,
          homeRoleKeys: ['practice_provider'],
          actingAsUserId: null,
        },
      })
      expect(getEval.kind).toBe('ok')
      if (getEval.kind === 'ok') {
        expect(getEval.workspace.sections.intakeReview.unreadable).toBeUndefined()
        expect(
          intakeReviewWireSectionSchema.safeParse(getEval.workspace.sections.intakeReview.data)
            .success,
        ).toBe(true)
      }

      // T3 with ONLY a canceled later visit -> allowed!
      now = new Date('2026-12-03T10:00:00.000Z')
      const t3Allowed = await service.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: null,
          patientSlug: pat.slug,
          visitSlug: evalVisit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 1,
          payload: { schemaVersion: 1, hold: { kind: 'removed_in_error' }, review: null },
        },
        noopBeforeCommit,
      )
      expect(t3Allowed.kind).toBe('ok')

      // T8 + T9: record new hold + verify snapshot ownership (rejects otherPat's snapshot, accepts pat's)
      now = new Date('2026-12-03T11:00:00.000Z')
      const wrongSnap = await service.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: null,
          patientSlug: pat.slug,
          visitSlug: evalVisit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 2,
          payload: {
            schemaVersion: 1,
            hold: { kind: 'held', reasonCode: 'dizziness_or_one_sided_tinnitus', note: '' },
            markReviewed: true,
            review: { snapshotSlug: otherSnap.slug, snapshotVersion: Number(otherSnap.ver) },
          },
        },
        noopBeforeCommit,
      )
      expect(wrongSnap).toMatchObject({ kind: 'bad_request', code: 'INVALID_INTAKE_SNAPSHOT' })

      const t8t9 = await service.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: null,
          patientSlug: pat.slug,
          visitSlug: evalVisit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 2,
          payload: {
            schemaVersion: 1,
            hold: { kind: 'held', reasonCode: 'dizziness_or_one_sided_tinnitus', note: '' },
            markReviewed: true,
            review: { snapshotSlug: patSnap.slug, snapshotVersion: Number(patSnap.ver) },
          },
        },
        noopBeforeCommit,
      )
      expect(t8t9.kind).toBe('ok')

      // Now seed a REAL completed later fitting visit (AC 19 + locks T3 on evalVisit!)
      const fitVisit = await fx.makeVisit({
        patientId: pat.id,
        appointmentTypeId: fitType.id,
        scheduledAt: new Date('2026-12-05T15:00:00.000Z'),
        status: 'completed',
      })
      now = new Date('2026-12-06T12:00:00.000Z')

      // T3 on evalVisit is now LOCKED by real SQL later-visit check!
      const t3Locked = await service.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: null,
          patientSlug: pat.slug,
          visitSlug: evalVisit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 3,
          payload: { schemaVersion: 1, hold: { kind: 'removed_in_error' }, review: null },
        },
        noopBeforeCommit,
      )
      expect(t3Locked).toMatchObject({
        kind: 'bad_request',
        code: 'REFERRAL_ERROR_CORRECTION_LOCKED',
      })

      // P-5 prior-visit walk + AC 19: fitVisit sees evalVisit's intake hold carried forward (never unknown!)
      const getFit = await service.getWorkspace({
        orgId: org.id,
        patientSlug: pat.slug,
        visitSlug: fitVisit.slug,
        actor: {
          homeUserId: provider.id,
          homeRoleKeys: ['practice_provider'],
          actingAsUserId: null,
        },
      })
      expect(getFit.kind).toBe('ok')
      if (getFit.kind === 'ok') {
        expect(getFit.workspace.priorReferralHoldUnknown).toBe(false)
        expect(getFit.workspace.activePriorReferralHold).toEqual({
          visitSlug: evalVisit.slug,
          visitDate: '2026-12-02',
          source: 'intake_hold',
        })
      }

      // X3: record intake hold on fitVisit while carried hold active, then T4 clears BOTH!
      const x3Hold = await service.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: null,
          patientSlug: pat.slug,
          visitSlug: fitVisit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 0,
          payload: {
            schemaVersion: 1,
            hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
            review: null,
          },
        },
        noopBeforeCommit,
      )
      expect(x3Hold.kind).toBe('ok')

      let capturedAuditMeta: Record<string, unknown> = {}
      const x3Clear = await service.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: null,
          patientSlug: pat.slug,
          visitSlug: fitVisit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 1,
          payload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
        },
        async (ctx) => {
          capturedAuditMeta = ctx as unknown as Record<string, unknown>
        },
      )
      expect(x3Clear.kind).toBe('ok')
      expect(capturedAuditMeta.referralTransition).toEqual([
        'cleared_medical_clearance',
        'cleared_prior_hold',
      ])
      expect(capturedAuditMeta.clearedPriorHoldVisitSlug).toBe(evalVisit.slug)

      // AC 11: zero mutations on cdr_patient and cdr_patient_policy
      const patAfter = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: pat.id })
      const polAfter = await AppDataSource.getRepository(CdrPatientPolicy).findOneByOrFail({
        id: policy.id,
      })
      expect(patAfter.updatedAt.getTime()).toBe(patBefore.updatedAt.getTime())
      expect(polAfter.updatedAt.getTime()).toBe(polBefore.updatedAt.getTime())
    })

    it('Bob #4 store integrity: first_write_race, audit rollback, T10 allows other sections, X4, missing-user fallback', async () => {
      const org = await seedOrg(AppDataSource, { name: 'Intake Integrity Org', type: PRACTICE })
      const provider = await seedUser(AppDataSource, {
        orgId: org.id,
        email: `dr-integrity-${generateSlug()}@example.test`,
      })
      await AppDataSource.getRepository(User).update(
        { id: provider.id },
        { firstName: 'Dr', lastName: 'Integrity' },
      )
      const fx = await seedWorkspaceFixtures(org.id)
      const evalType = await fx.makeType('Eval', 'testing')
      const pat = await fx.makePatient('Pat', 'Race')
      const visit1 = await fx.makeVisit({
        patientId: pat.id,
        appointmentTypeId: evalType.id,
        scheduledAt: new Date('2026-12-01T15:00:00.000Z'),
        status: 'completed',
      })
      const visit2 = await fx.makeVisit({
        patientId: pat.id,
        appointmentTypeId: evalType.id,
        scheduledAt: new Date('2026-12-02T15:00:00.000Z'),
        status: 'completed',
      })
      const visit3 = await fx.makeVisit({
        patientId: pat.id,
        appointmentTypeId: evalType.id,
        scheduledAt: new Date('2026-12-03T15:00:00.000Z'),
        status: 'completed',
      })

      // 1. Audit failure rolls back section write on visit1
      const baseStore = createTypeormCareVisitWorkspaceStore(AppDataSource)
      const baseService = createCareVisitWorkspaceService(baseStore)
      await expect(
        baseService.patchSection(
          {
            orgId: org.id,
            actorUserId: provider.id,
            actorRoleKeys: ['practice_provider'],
            actingAsUserId: null,
            patientSlug: pat.slug,
            visitSlug: visit1.slug,
            sectionKey: 'intakeReview',
            expectedVersion: 0,
            payload: {
              schemaVersion: 1,
              hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
              review: null,
            },
          },
          async () => {
            throw new AuditUnavailableError()
          },
        ),
      ).rejects.toBeInstanceOf(AuditUnavailableError)

      const afterRollback = await AppDataSource.getRepository(CareVisitWorkspace).findOne({
        where: { orgId: org.id, cdrVisitId: visit1.id },
      })
      expect(afterRollback).toBeNull()

      // 2. True concurrent first_write_race via onAfterEmptyLookup barrier on visit1
      let entered = 0
      let releaseBarrier!: () => void
      const barrier = new Promise<void>((resolve) => {
        releaseBarrier = resolve
      })
      const hooks: CareVisitWorkspaceStoreTestHooks = {
        onAfterEmptyLookup: async () => {
          entered += 1
          if (entered === 2) releaseBarrier()
          await barrier
        },
      }
      const raceService = createCareVisitWorkspaceService(
        createTypeormCareVisitWorkspaceStore(AppDataSource, hooks),
      )
      const [r1, r2] = await Promise.all([
        raceService.patchSection(
          {
            orgId: org.id,
            actorUserId: provider.id,
            actorRoleKeys: ['practice_provider'],
            actingAsUserId: null,
            patientSlug: pat.slug,
            visitSlug: visit1.slug,
            sectionKey: 'intakeReview',
            expectedVersion: 0,
            payload: {
              schemaVersion: 1,
              hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
              review: null,
            },
          },
          noopBeforeCommit,
        ),
        raceService.patchSection(
          {
            orgId: org.id,
            actorUserId: provider.id,
            actorRoleKeys: ['practice_provider'],
            actingAsUserId: null,
            patientSlug: pat.slug,
            visitSlug: visit1.slug,
            sectionKey: 'intakeReview',
            expectedVersion: 0,
            payload: {
              schemaVersion: 1,
              hold: { kind: 'held', reasonCode: 'ear_pain_drainage_or_infection', note: '' },
              review: null,
            },
          },
          noopBeforeCommit,
        ),
      ])
      const kinds = [r1.kind, r2.kind].sort()
      expect(kinds).toEqual(['ok', 'version_conflict'])

      // 3. X4: visit2 clears visit1's carried hold via resultsOutcome -> intakeReview T5 rejected!
      const resClear = await baseService.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: null,
          patientSlug: pat.slug,
          visitSlug: visit2.slug,
          sectionKey: 'resultsOutcome',
          expectedVersion: 0,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: null,
            medicalClearanceReceived: true,
            referralRemovedReason: null,
          },
        },
        noopBeforeCommit,
      )
      expect(resClear.kind).toBe('ok')
      const intakeSecondClear = await baseService.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: null,
          patientSlug: pat.slug,
          visitSlug: visit2.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 0,
          payload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
        },
        noopBeforeCommit,
      )
      expect(intakeSecondClear).toMatchObject({
        kind: 'bad_request',
        code: 'NO_ACTIVE_HOLD_TO_CLEAR',
      })

      // 4. T10: corrupt JSON in intake_review blocks intakeReview PATCH, allows resultsOutcome PATCH
      await AppDataSource.query(
        `INSERT INTO care_visit_workspace (slug, org_id, cdr_visit_id, intake_review, intake_review_version, updated_by_user_id)
       VALUES (?, ?, ?, ?, 2, ?)`,
        [
          generateSlug(),
          org.id,
          visit3.id,
          JSON.stringify({ schemaVersion: 1, bad: true }),
          provider.id,
        ],
      )
      const getCorrupt = await baseService.getWorkspace({
        orgId: org.id,
        patientSlug: pat.slug,
        visitSlug: visit3.slug,
      })
      expect(getCorrupt.kind).toBe('ok')
      if (getCorrupt.kind === 'ok') {
        expect(getCorrupt.workspace.sections.intakeReview).toEqual({
          data: null,
          version: 2,
          unreadable: true,
        })
      }
      const patchCorruptIntake = await baseService.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: null,
          patientSlug: pat.slug,
          visitSlug: visit3.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 2,
          payload: { schemaVersion: 1, hold: { kind: 'none' }, markReviewed: true, review: null },
        },
        noopBeforeCommit,
      )
      expect(patchCorruptIntake).toMatchObject({ kind: 'bad_request', code: 'SECTION_UNREADABLE' })

      const patchOtherSection = await baseService.patchSection(
        {
          orgId: org.id,
          actorUserId: provider.id,
          actorRoleKeys: ['practice_provider'],
          actingAsUserId: null,
          patientSlug: pat.slug,
          visitSlug: visit3.slug,
          sectionKey: 'resultsOutcome',
          expectedVersion: 0,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: null,
            medicalClearanceReceived: false,
            referralRemovedReason: null,
          },
        },
        noopBeforeCommit,
      )
      expect(patchOtherSection.kind).toBe('ok')

      // 5. Missing user ID hydration falls back to 'Staff member' gracefully on GET
      await AppDataSource.query(
        `UPDATE care_visit_workspace SET intake_review = ? WHERE org_id = ? AND cdr_visit_id = ?`,
        [
          JSON.stringify({
            schemaVersion: 1,
            hold: { kind: 'none' },
            review: {
              snapshotSlug: null,
              snapshotVersion: null,
              reviewedAt: '2026-12-03T12:00:00.000Z',
              reviewedByUserId: 999_999_999,
              reviewedActingAsUserId: null,
            },
            history: [
              {
                eventType: 'intake_reviewed',
                occurredAt: '2026-12-03T12:00:00.000Z',
                actorUserId: 999_999_999,
                actingAsUserId: null,
              },
            ],
          }),
          org.id,
          visit3.id,
        ],
      )
      const getFallback = await baseService.getWorkspace({
        orgId: org.id,
        patientSlug: pat.slug,
        visitSlug: visit3.slug,
      })
      expect(getFallback.kind).toBe('ok')
      if (getFallback.kind === 'ok') {
        const wire = intakeReviewWireSectionSchema.parse(
          getFallback.workspace.sections.intakeReview.data,
        )
        expect(wire.review?.reviewedByDisplayName).toBe('Staff member')
        expect(wire.history[0]?.actorDisplayName).toBe('Staff member')
      }
    })
  },
)
