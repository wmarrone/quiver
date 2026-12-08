import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  ARROW_PATIENT_INTAKE_SLUG,
  EHR_SYSTEM_BY_KEY,
  ORG_TYPE_BY_KEY,
  generateSlug,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrIntakeFormAssignment } from '../../entities/CdrIntakeFormAssignment'
import { CdrIntakeMappingVersion } from '../../entities/CdrIntakeMappingVersion'
import { CdrIntakeSnapshot } from '../../entities/CdrIntakeSnapshot'
import { CdrIntakeSnapshotLink } from '../../entities/CdrIntakeSnapshotLink'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { Org } from '../../entities/Org'
import { syncOrgIntakeSubmissions } from '../../services/cdr/intake/CdrIntakeImportService'
import {
  acquireIntakeVisitDayLease,
  releaseIntakeVisitDayLease,
} from '../../services/cdr/intake/intakeVisitDayLease'
import {
  RETRY_UNLINKED_BATCH_LIMIT_SCHEDULED,
  retryUnlinkedIntakeSnapshots,
} from '../../services/cdr/intake/intakePatientLinker'
import {
  assertNoRunningIngestForOrg,
  VISIT_DAY_INTAKE_SOURCE_REF,
} from '../../services/cdr/ingestRunRegistry'

const SUNO_EHR_SYSTEM = EHR_SYSTEM_BY_KEY.get('suno')!.code
const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

describeOrSkip(
  'QVR-221 MySQL integration: idempotency, versioning, submission-wide relink, Lane B lease (set QUIVER_INTEGRATION_DB=1)',
  () => {
    let orgId: number
    let runId: string

    beforeAll(async () => {
      if (!AppDataSource.isInitialized) {
        await AppDataSource.initialize()
      }
      const org = await AppDataSource.getRepository(Org).save(
        AppDataSource.getRepository(Org).create({
          slug: generateSlug(),
          name: 'Synthetic Intake Integration Org',
          type: ORG_TYPE_BY_KEY.get('aud_practice')!.code,
          ehrSystem: SUNO_EHR_SYSTEM,
          ehrPracticeId: 'syn-prac-221',
        }),
      )
      orgId = org.id

      const run = await AppDataSource.getRepository(CdrIngestionRun).save(
        AppDataSource.getRepository(CdrIngestionRun).create({
          slug: generateSlug(),
          orgId,
          ehrSystem: SUNO_EHR_SYSTEM,
          importMechanism: 1,
          sourceRef: 'integration-test',
          status: 'succeeded',
          startedAt: new Date('2026-11-10T10:00:00.000Z'),
        }),
      )
      runId = run.id

      const assignment = await AppDataSource.getRepository(CdrIntakeFormAssignment).save(
        AppDataSource.getRepository(CdrIntakeFormAssignment).create({
          slug: generateSlug(),
          orgId,
          sunoFormId: 'syn_form_221',
          sunoFormTitle: 'Synthetic Intake Form',
        }),
      )

      const mapping = await AppDataSource.getRepository(CdrIntakeMappingVersion).save(
        AppDataSource.getRepository(CdrIntakeMappingVersion).create({
          slug: generateSlug(),
          assignmentId: assignment.id,
          orgId,
          versionNumber: 1,
          definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
          definitionVersion: 1,
          sourceSchemaFingerprint: 'b'.repeat(64),
          sourceSchemaJson: {
            formId: 'syn_form_221',
            title: 'Synthetic Intake Form',
            questions: [
              {
                questionId: 'q_name',
                label: 'Full Name',
                fieldType: 'text',
                required: true,
                options: [],
              },
              { questionId: 'q_dob', label: 'DOB', fieldType: 'date', required: true, options: [] },
            ],
          },
          headerRolesJson: {
            submittedNameQuestionIds: ['q_name'],
            submittedEmailQuestionId: null,
            ignoredPracticeQuestionIds: [],
          },
          conceptMappingsJson: [
            {
              kind: 'single',
              conceptKey: 'full_name',
              sourceQuestionId: 'q_name',
              verificationState: 'verified',
              valueTransform: 'text',
            },
            {
              kind: 'single',
              conceptKey: 'dob',
              sourceQuestionId: 'q_dob',
              verificationState: 'verified',
              valueTransform: 'date',
            },
          ],
          consentMappingsJson: [],
          sectionVerificationJson: {
            '1': 'verified',
            '2': 'unverified',
            '3': 'unverified',
            '4': 'unverified',
          },
          dssi11MappingJson: null,
        }),
      )

      await AppDataSource.getRepository(CdrIntakeFormAssignment).update(assignment.id, {
        activeMappingVersionId: mapping.id,
      })
    })

    afterAll(async () => {
      if (AppDataSource.isInitialized) {
        await AppDataSource.destroy()
      }
    })

    it('handles A -> A (idempotent), A -> B -> A (3 versions), and submission-wide relink (AC2, AC6, FLO221P2-1)', async () => {
      const makeClient = (payloads: unknown[]) => ({
        async *listIntakeFormSubmissions() {
          for (const p of payloads) yield p
        },
      })

      const subV1 = {
        id: 'sub-221-1',
        form_id: 'syn_form_221',
        patient_id: 'pat-unlinked-1',
        status: 'completed',
        submitted_at: '2026-11-10T10:00:00.000Z',
        updated_at: '2026-11-10T10:00:00.000Z',
        answers: [
          { question_id: 'q_name', value: 'Jordan Sample' },
          { question_id: 'q_dob', value: '1982-03-04' },
        ],
      }

      // First import: creates v1 (patient_not_synced)
      const r1 = await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId,
        runId,
        client: makeClient([subV1]),
        mode: 'full',
        nowFn: () => new Date('2026-11-10T10:05:00.000Z'),
      })
      expect(r1.created).toBe(1)

      // Repeat identical A -> idempotent no-op
      const r2 = await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId,
        runId,
        client: makeClient([subV1]),
        mode: 'full',
        nowFn: () => new Date('2026-11-10T10:10:00.000Z'),
      })
      expect(r2.created).toBe(0)
      expect(r2.unchanged).toBe(1)

      // Edit A -> B: creates v2 preserving v1 originalSubmittedAt
      const subV2 = {
        ...subV1,
        updated_at: '2026-11-11T10:00:00.000Z',
        answers: [
          { question_id: 'q_name', value: 'Jordan Edited' },
          { question_id: 'q_dob', value: '1982-03-04' },
        ],
      }
      const r3 = await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId,
        runId,
        client: makeClient([subV2]),
        mode: 'full',
        nowFn: () => new Date('2026-11-11T10:05:00.000Z'),
      })
      expect(r3.created).toBe(1)

      // Revert B -> A: creates v3 (Bob item 1)
      const r4 = await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId,
        runId,
        client: makeClient([{ ...subV1, updated_at: '2026-11-12T10:00:00.000Z' }]),
        mode: 'full',
        nowFn: () => new Date('2026-11-12T10:05:00.000Z'),
      })
      expect(r4.created).toBe(1)

      const snapshots = await AppDataSource.getRepository(CdrIntakeSnapshot).find({
        where: { orgId, sunoSubmissionId: 'sub-221-1' },
        order: { snapshotVersion: 'ASC' },
      })
      expect(snapshots.map((s) => s.snapshotVersion)).toEqual([1, 2, 3])
      expect(snapshots[1]!.originalSubmittedAt.toISOString()).toBe('2026-11-10T10:00:00.000Z')
      expect(snapshots[1]!.submittedAt.toISOString()).toBe('2026-11-11T10:00:00.000Z')

      // Patient arrives in CDR -> retryUnlinked links ALL 3 versions (FLO221P2-1)
      const capture = await AppDataSource.getRepository(CdrSourceCapture).findOneByOrFail({ orgId })
      const patient = await AppDataSource.getRepository(CdrPatient).save(
        AppDataSource.getRepository(CdrPatient).create({
          slug: generateSlug(),
          orgId,
          sourceCaptureId: capture.id,
          ehrSystem: SUNO_EHR_SYSTEM,
          ehrId: 'pat-unlinked-1',
          givenName: 'Jordan',
          familyName: 'Sample',
        }),
      )

      const retry = await retryUnlinkedIntakeSnapshots(AppDataSource, {
        orgId,
        now: new Date('2026-11-12T11:00:00.000Z'),
        batchLimit: RETRY_UNLINKED_BATCH_LIMIT_SCHEDULED,
      })
      expect(retry.patientsLinked).toBe(3)

      const links = await AppDataSource.getRepository(CdrIntakeSnapshotLink).find({
        where: { orgId },
      })
      expect(links.every((l) => l.patientId === patient.id && l.unmatchedReason === null)).toBe(
        true,
      )
    })

    it('acquires/releases dedicated cdr_intake_visit_day_lease and never blocks regular org ingest (AC7, Bob item 2)', async () => {
      const acquired = await acquireIntakeVisitDayLease(AppDataSource, {
        orgId,
        holder: 'holder-a',
        now: new Date('2026-11-12T12:00:00.000Z'),
      })
      expect(acquired).toBe(true)

      const blocked = await acquireIntakeVisitDayLease(AppDataSource, {
        orgId,
        holder: 'holder-b',
        now: new Date('2026-11-12T12:00:30.000Z'),
      })
      expect(blocked).toBe(false)

      // Running Lane B ingestion run does NOT block regular org ingest
      const laneRun = await AppDataSource.getRepository(CdrIngestionRun).save(
        AppDataSource.getRepository(CdrIngestionRun).create({
          slug: generateSlug(),
          orgId,
          ehrSystem: SUNO_EHR_SYSTEM,
          importMechanism: 1,
          sourceRef: VISIT_DAY_INTAKE_SOURCE_REF,
          status: 'running',
          startedAt: new Date('2026-11-12T12:00:00.000Z'),
        }),
      )
      await expect(assertNoRunningIngestForOrg(AppDataSource, orgId)).resolves.toBeUndefined()

      await AppDataSource.getRepository(CdrIngestionRun).update(laneRun.id, { status: 'succeeded' })
      await releaseIntakeVisitDayLease(AppDataSource, { orgId, holder: 'holder-a' })
    })
  },
)
