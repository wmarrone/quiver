import { afterAll, expect, it } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY, type AudgDataV1 } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAppointmentType } from '../../../apps/api/src/entities/CdrAppointmentType'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrPatientMeasure } from '../../../apps/api/src/entities/CdrPatientMeasure'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { createCareVisitWorkspaceService } from '../../../apps/api/src/services/careVisitWorkspace/careVisitWorkspaceService'
import { createTypeormCareVisitWorkspaceStore } from '../../../apps/api/src/services/careVisitWorkspace/typeormCareVisitWorkspaceStore'
import { createTypeormUnaidedResultsStore } from '../../../apps/api/src/services/unaidedResults/typeormUnaidedResultsStore'
import { createUnaidedResultsService } from '../../../apps/api/src/services/unaidedResults/unaidedResultsService'
import { seedOrg, seedUser } from '../seed'
import { describeDb } from '../setup'

const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code

const VALID_UNAIDED_AUDG: AudgDataV1 = {
  noahStandardVersion: '502',
  ears: [
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      hearingInstrumentCondition: 'unaided',
      tonePoints: [
        { frequencyHz: 500, levelDb: 30, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 1000, levelDb: 35, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 2000, levelDb: 45, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 4000, levelDb: 50, levelUnit: 'hl', status: 'Normal', masked: false },
      ],
    },
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      hearingInstrumentCondition: 'unaided',
      tonePoints: [
        { frequencyHz: 500, levelDb: 20, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 1000, levelDb: 25, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 2000, levelDb: 30, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 4000, levelDb: 35, levelUnit: 'hl', status: 'Normal', masked: false },
      ],
    },
  ],
}

async function seedCdrFixtures(orgId: number) {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.importMechanism = 2
  run.sourceRef = 'unaided-results-int'
  run.startedAt = new Date('2026-11-01T12:00:00.000Z')
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const makeCapture = async (kind: 'patient' | 'visit' | 'appointment_type') => {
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

  const makePatient = async (givenName: string) => {
    const cap = await makeCapture('patient')
    const p = new CdrPatient()
    p.orgId = orgId
    p.sourceCaptureId = cap.id
    p.givenName = givenName
    p.familyName = 'Unaided'
    p.deactivatedAt = null
    return AppDataSource.getRepository(CdrPatient).save(p)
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
    v.status = opts.status
    v.deactivatedAt = null
    return AppDataSource.getRepository(CdrVisit).save(v)
  }

  const makeAudgMeasure = async (opts: {
    patientId: number
    observedAt: Date
    noahSource?: string
    data?: AudgDataV1
  }) => {
    const m = new CdrPatientMeasure()
    m.orgId = orgId
    m.patientId = opts.patientId
    m.classCode = 'AUDI'
    m.typeCode = 'AUDG'
    m.noahSource = opts.noahSource ?? 'noah_es_api'
    m.observedAt = opts.observedAt
    m.data = (opts.data ?? VALID_UNAIDED_AUDG) as unknown as Record<string, unknown>
    m.dataSchemaVersion = 1
    m.deactivatedAt = null
    return AppDataSource.getRepository(CdrPatientMeasure).save(m)
  }

  return { makePatient, makeType, makeVisit, makeAudgMeasure }
}

describeDb(
  'Arrow Care unaided results & resultsOutcome transitions against MySQL (QVR-224)',
  () => {
    const orgIds: number[] = []

    afterAll(async () => {
      if (!AppDataSource.isInitialized || orgIds.length === 0) return
      for (const table of [
        'care_visit_workspace',
        'cdr_patient_measure',
        'cdr_visit',
        'cdr_appointment_type',
        'cdr_patient',
        'cdr_source_capture',
        'cdr_ingestion_run',
      ]) {
        await AppDataSource.query(`DELETE FROM \`${table}\` WHERE org_id IN (?)`, [orgIds])
      }
      await AppDataSource.query(
        `DELETE m FROM user_org_membership m INNER JOIN user u ON u.id = m.user_id WHERE u.org_id IN (?)`,
        [orgIds],
      )
      await AppDataSource.query(
        `DELETE p FROM user_feature_assignment_practice p
           INNER JOIN user_feature_assignment a ON a.id = p.assignment_id
           INNER JOIN user u ON u.id = a.user_id
           WHERE u.org_id IN (?)`,
        [orgIds],
      )
      await AppDataSource.query(
        `DELETE a FROM user_feature_assignment a INNER JOIN user u ON u.id = a.user_id WHERE u.org_id IN (?)`,
        [orgIds],
      )
      await AppDataSource.query(`DELETE FROM user WHERE org_id IN (?)`, [orgIds])
      await AppDataSource.query(`DELETE FROM org_feature_grant WHERE org_id IN (?)`, [orgIds])
      await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [orgIds])
    })

    it('loads visit-scoped unaided audiogram analysis and enforces org isolation (AC1a, AC7a)', async () => {
      const orgA = await seedOrg(AppDataSource, { name: 'Unaided Org A', type: PRACTICE })
      const orgB = await seedOrg(AppDataSource, { name: 'Unaided Org B', type: PRACTICE })
      orgIds.push(orgA.id, orgB.id)

      const { makePatient, makeType, makeVisit, makeAudgMeasure } = await seedCdrFixtures(orgA.id)
      const patient = await makePatient('Clara')
      const evalType = await makeType('Hearing Evaluation', 'testing')
      const visit = await makeVisit({
        patientId: patient.id,
        appointmentTypeId: evalType.id,
        scheduledAt: new Date('2026-11-20T15:00:00.000Z'),
        status: 'arrived',
      })
      const measure = await makeAudgMeasure({
        patientId: patient.id,
        observedAt: new Date('2026-11-20T15:30:00.000Z'),
      })
      // Future audiogram dated after the visit must never be selected for a historical visit.
      await makeAudgMeasure({
        patientId: patient.id,
        observedAt: new Date('2026-11-28T15:30:00.000Z'),
      })

      const svc = createUnaidedResultsService(createTypeormUnaidedResultsStore(AppDataSource))
      const ok = await svc.getUnaidedResults({
        orgId: orgA.id,
        patientSlug: patient.slug,
        visitSlug: visit.slug,
      })
      expect(ok.kind).toBe('ok')
      if (ok.kind === 'ok') {
        expect(ok.measureSlug).toBe(measure.slug)
        expect(ok.dto.measuredOnVisitDate).toBe(true)
        expect(ok.dto.audiogramAvailable).toBe(true)
        expect(ok.dto.score?.kind).toBe('asi')
        expect(ok.dto.perEarImpact).toEqual([
          { ear: 'left', severityLabel: 'Mild' },
          { ear: 'right', severityLabel: 'Mild' },
        ])
      }

      const crossOrg = await svc.getUnaidedResults({
        orgId: orgB.id,
        patientSlug: patient.slug,
        visitSlug: visit.slug,
      })
      expect(crossOrg.kind).toBe('not_found')
    })

    it('enforces FLO224P-7a same-day lock and Bob d8047d9a #1 marker persistence + cleared earlier hold in MySQL (AC6b, AC6c)', async () => {
      const org = await seedOrg(AppDataSource, { name: 'Outcome Transitions', type: PRACTICE })
      orgIds.push(org.id)
      const user = await seedUser(AppDataSource, {
        orgId: org.id,
        email: `outcome-${generateSlug()}@example.test`,
      })
      const { makePatient, makeType, makeVisit } = await seedCdrFixtures(org.id)
      const patient = await makePatient('Hannah')
      const evalType = await makeType('Hearing Evaluation', 'testing')

      const visit1 = await makeVisit({
        patientId: patient.id,
        appointmentTypeId: evalType.id,
        scheduledAt: new Date('2026-11-10T15:00:00.000Z'),
        status: 'completed',
      })
      const visit2 = await makeVisit({
        patientId: patient.id,
        appointmentTypeId: evalType.id,
        scheduledAt: new Date('2026-11-30T15:00:00.000Z'), // 09:00 clinic time
        status: 'arrived',
      })
      const visit2SameDayLater = await makeVisit({
        patientId: patient.id,
        appointmentTypeId: evalType.id,
        scheduledAt: new Date('2026-11-30T17:00:00.000Z'), // 11:00 clinic time
        status: 'confirmed',
      })

      const clock = new Date('2026-11-30T18:00:00.000Z')
      const wsSvc = createCareVisitWorkspaceService(
        createTypeormCareVisitWorkspaceStore(AppDataSource),
        { now: () => clock },
      )

      // Visit 1 saves medicalReferral hold.
      const v1Save = await wsSvc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient.slug,
          visitSlug: visit1.slug,
          sectionKey: 'resultsOutcome',
          expectedVersion: 0,
          payload: {
            schemaVersion: 1,
            outcome: 'medicalReferral',
            reasonCode: 'asymmetric_or_one_sided_hearing_loss',
            summaryNote: null,
            medicalClearanceReceived: false,
            referralRemovedReason: null,
          },
        },
        async () => {},
      )
      expect(v1Save.kind).toBe('ok')

      // Visit 2 sees visit1 hold and hasLaterVisitTakenPlace=false while same-day later visit is confirmed.
      const v2GetConfirmed = await wsSvc.getWorkspace({
        orgId: org.id,
        patientSlug: patient.slug,
        visitSlug: visit2.slug,
      })
      expect(v2GetConfirmed.kind).toBe('ok')
      if (v2GetConfirmed.kind === 'ok') {
        expect(v2GetConfirmed.workspace.activePriorReferralHold?.visitSlug).toBe(visit1.slug)
        expect(v2GetConfirmed.workspace.hasLaterVisitTakenPlace).toBe(false)
      }

      // Visit 2 saves medicalReferral, then same-day later visit transitions to arrived -> locks entered_in_error.
      await wsSvc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient.slug,
          visitSlug: visit2.slug,
          sectionKey: 'resultsOutcome',
          expectedVersion: 0,
          payload: {
            schemaVersion: 1,
            outcome: 'medicalReferral',
            reasonCode: 'asymmetric_or_one_sided_hearing_loss',
            summaryNote: null,
            medicalClearanceReceived: false,
            referralRemovedReason: null,
          },
        },
        async () => {},
      )

      await AppDataSource.getRepository(CdrVisit).update(
        { id: visit2SameDayLater.id },
        { status: 'arrived' },
      )
      const v2GetArrived = await wsSvc.getWorkspace({
        orgId: org.id,
        patientSlug: patient.slug,
        visitSlug: visit2.slug,
      })
      expect(v2GetArrived.kind === 'ok' && v2GetArrived.workspace.hasLaterVisitTakenPlace).toBe(
        true,
      )

      const lockedAttempt = await wsSvc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient.slug,
          visitSlug: visit2.slug,
          sectionKey: 'resultsOutcome',
          expectedVersion: 1,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: null,
            medicalClearanceReceived: false,
            referralRemovedReason: 'entered_in_error',
          },
        },
        async () => {},
      )
      expect(lockedAttempt).toMatchObject({
        kind: 'bad_request',
        code: 'REFERRAL_ERROR_CORRECTION_LOCKED',
      })

      // Clearing via clearance_received succeeds even while later visit arrived, and records BH224P-4 transition.
      const capturedMeta: Array<{
        referralTransition?: string
        clearedPriorHoldVisitSlug?: string
      }> = []
      const cleared = await wsSvc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient.slug,
          visitSlug: visit2.slug,
          sectionKey: 'resultsOutcome',
          expectedVersion: 1,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: 'ENT clearance letter received',
            medicalClearanceReceived: false,
            referralRemovedReason: 'clearance_received',
          },
        },
        async (ctx) => {
          capturedMeta.push({
            referralTransition: ctx.referralTransition,
            clearedPriorHoldVisitSlug: ctx.clearedPriorHoldVisitSlug,
          })
        },
      )
      expect(cleared.kind).toBe('ok')
      expect(capturedMeta).toEqual([
        {
          referralTransition: 'cleared_medical_clearance',
          clearedPriorHoldVisitSlug: visit1.slug,
        },
      ])

      // Bob d8047d9a #1: note edit preserves clearance_received, dropping it is rejected, and visit 3 sees visit 1 hold cleared.
      const noteEdit = await wsSvc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient.slug,
          visitSlug: visit2.slug,
          sectionKey: 'resultsOutcome',
          expectedVersion: 2,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: 'ENT clearance letter scanned to chart',
            medicalClearanceReceived: false,
            referralRemovedReason: 'clearance_received',
          },
        },
        async () => {},
      )
      expect(noteEdit.kind).toBe('ok')

      const dropMarker = await wsSvc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient.slug,
          visitSlug: visit2.slug,
          sectionKey: 'resultsOutcome',
          expectedVersion: 3,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: 'Trying to clear marker',
            medicalClearanceReceived: false,
            referralRemovedReason: null,
          },
        },
        async () => {},
      )
      expect(dropMarker).toMatchObject({ kind: 'bad_request', code: 'INVALID_SECTION_PAYLOAD' })

      const v3Get = await wsSvc.getWorkspace({
        orgId: org.id,
        patientSlug: patient.slug,
        visitSlug: visit2SameDayLater.slug,
      })
      expect(v3Get.kind).toBe('ok')
      if (v3Get.kind === 'ok') {
        expect(v3Get.workspace.activePriorReferralHold).toBeNull()
      }
    })
  },
)
