import { afterEach, expect, it, vi } from 'vitest'
import { ARROW_PATIENT_INTAKE_SLUG, generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { parseSunoIntakeSubmission } from '../../../apps/api/src/cdr/adapters/suno/sunoIntakeParser'
import { CdrIntakeFormAssignment } from '../../../apps/api/src/entities/CdrIntakeFormAssignment'
import { CdrIntakeMappingVersion } from '../../../apps/api/src/entities/CdrIntakeMappingVersion'
import { CdrIntakeSnapshot } from '../../../apps/api/src/entities/CdrIntakeSnapshot'
import { CdrIntakeSyncState } from '../../../apps/api/src/entities/CdrIntakeSyncState'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { syncOrgIntakeSubmissions } from '../../../apps/api/src/services/cdr/intake/CdrIntakeImportService'
import { getPatientIntakeForChart } from '../../../apps/api/src/services/cdr/intake/cdrIntakeReadService'
import { projectIntakeSubmission } from '../../../apps/api/src/services/cdr/intake/intakeSnapshotProjector'
import { writeIntakeSubmissionSnapshot } from '../../../apps/api/src/services/cdr/intake/intakeSnapshotWriter'
import { describeDb } from '../setup'
import {
  SYNTHETIC_CONCEPT_MAPPINGS,
  SYNTHETIC_CONSENT_MAPPINGS,
  SYNTHETIC_HEADER_ROLES,
  buildSyntheticFormDetails,
  makeStaticIntakeClient,
  makeSyntheticSubmissionPayload,
  seedAssignmentWithMapping,
  seedCdrPatient,
  seedIngestionRun,
  seedPracticeOrg,
  seedSourceCapture,
} from './intakeFixture'

describeDb(
  'QVR-221 MySQL integration: idempotency, monotonic revisions, raw digest, AC3 capture & PHI hygiene',
  () => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('rejects stale payloads (both orders + concurrent) while cutting v3 for genuine newer A -> B -> A (Bob B1, AC2(5))', async () => {
      const org = await seedPracticeOrg(AppDataSource)
      const run = await seedIngestionRun(AppDataSource, org.id)
      const { assignment, mapping } = await seedAssignmentWithMapping(AppDataSource, org.id)

      const payloadAT1 = makeSyntheticSubmissionPayload({
        id: 'sub-stale-order-1',
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-10T10:00:00.000Z',
        firstName: 'Jordan',
      })
      const payloadBT2 = makeSyntheticSubmissionPayload({
        id: 'sub-stale-order-1',
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-11T10:00:00.000Z',
        firstName: 'JordanB',
      })
      const payloadAT3 = makeSyntheticSubmissionPayload({
        id: 'sub-stale-order-1',
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-12T10:00:00.000Z',
        firstName: 'Jordan',
      })

      // Order 1: A@T1 -> B@T2 -> stale A@T1 (must be no-op) -> genuine revert A@T3 (cuts v3)
      const r1 = await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId: org.id,
        runId: run.id,
        client: makeStaticIntakeClient([payloadAT1, payloadBT2, payloadAT1]),
        mode: 'full',
        nowFn: () => new Date('2026-11-11T10:05:00.000Z'),
      })
      expect(r1.created).toBe(2)
      expect(r1.unchanged).toBe(1)

      const afterStale = await AppDataSource.getRepository(CdrIntakeSnapshot).find({
        where: { orgId: org.id, sunoSubmissionId: 'sub-stale-order-1' },
        order: { snapshotVersion: 'ASC' },
      })
      expect(afterStale.map((s) => s.snapshotVersion)).toEqual([1, 2])
      expect(afterStale[1]!.submittedName).toBe('JordanB Sample')

      // Genuine revert A@T3 (T3 > T2) cuts v3
      const rRevert = await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId: org.id,
        runId: run.id,
        client: makeStaticIntakeClient([payloadAT3]),
        mode: 'full',
        nowFn: () => new Date('2026-11-12T10:05:00.000Z'),
      })
      expect(rRevert.created).toBe(1)

      const afterRevert = await AppDataSource.getRepository(CdrIntakeSnapshot).find({
        where: { orgId: org.id, sunoSubmissionId: 'sub-stale-order-1' },
        order: { snapshotVersion: 'ASC' },
      })
      expect(afterRevert.map((s) => s.snapshotVersion)).toEqual([1, 2, 3])
      expect(afterRevert[2]!.submittedName).toBe('Jordan Sample')

      // Order 2: B@T2 arrives first, then older A@T1 arrives late -> A@T1 is no-op, B stays current
      const reverseBT2 = makeSyntheticSubmissionPayload({
        id: 'sub-stale-order-2',
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-11T10:00:00.000Z',
        firstName: 'LatestB',
      })
      const reverseAT1 = makeSyntheticSubmissionPayload({
        id: 'sub-stale-order-2',
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-10T10:00:00.000Z',
        firstName: 'OlderA',
      })
      const rReverse = await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId: org.id,
        runId: run.id,
        client: makeStaticIntakeClient([reverseBT2, reverseAT1]),
        mode: 'full',
        nowFn: () => new Date('2026-11-11T12:00:00.000Z'),
      })
      expect(rReverse.created).toBe(1)
      expect(rReverse.unchanged).toBe(1)

      const reverseRows = await AppDataSource.getRepository(CdrIntakeSnapshot).find({
        where: { orgId: org.id, sunoSubmissionId: 'sub-stale-order-2' },
      })
      expect(reverseRows).toHaveLength(1)
      expect(reverseRows[0]!.submittedName).toBe('LatestB Sample')

      // Concurrent writes of T1 and T2 serialize cleanly via cdr_intake_sync_state FOR UPDATE
      const conc1Raw = makeSyntheticSubmissionPayload({
        id: 'sub-concurrent-1',
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-10T10:00:00.000Z',
        firstName: 'ConcA',
      })
      const conc2Raw = makeSyntheticSubmissionPayload({
        id: 'sub-concurrent-1',
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-11T10:00:00.000Z',
        firstName: 'ConcB',
      })
      const p1 = parseSunoIntakeSubmission(conc1Raw, 'syn_form_221')
      const p2 = parseSunoIntakeSubmission(conc2Raw, 'syn_form_221')
      if (p1.kind !== 'completed' || p2.kind !== 'completed') throw new Error('expected completed')

      await Promise.all([
        writeIntakeSubmissionSnapshot(AppDataSource, {
          orgId: org.id,
          assignmentId: assignment.id,
          mappingVersionId: mapping.id,
          definitionSlug: mapping.definitionSlug,
          definitionVersion: mapping.definitionVersion,
          runId: run.id,
          rawPayload: conc1Raw,
          submission: p1.submission,
          projected: projectIntakeSubmission({ submission: p1.submission, mapping }),
          now: new Date('2026-11-11T13:00:00.000Z'),
        }),
        writeIntakeSubmissionSnapshot(AppDataSource, {
          orgId: org.id,
          assignmentId: assignment.id,
          mappingVersionId: mapping.id,
          definitionSlug: mapping.definitionSlug,
          definitionVersion: mapping.definitionVersion,
          runId: run.id,
          rawPayload: conc2Raw,
          submission: p2.submission,
          projected: projectIntakeSubmission({ submission: p2.submission, mapping }),
          now: new Date('2026-11-11T13:00:01.000Z'),
        }),
      ])

      const concRows = await AppDataSource.getRepository(CdrIntakeSnapshot).find({
        where: { orgId: org.id, sunoSubmissionId: 'sub-concurrent-1' },
        order: { snapshotVersion: 'DESC' },
      })
      expect(concRows.length).toBeGreaterThanOrEqual(1)
      expect(concRows[0]!.submittedName).toBe('ConcB Sample')
    })

    it('cuts v2 on consent-only and header-only edits, and 0 new versions across mapping bump or hash_version/null raw_payload (BH221C-1, AC2(3)-(4))', async () => {
      const org = await seedPracticeOrg(AppDataSource)
      const run = await seedIngestionRun(AppDataSource, org.id)
      const { assignment } = await seedAssignmentWithMapping(AppDataSource, org.id)

      const base = makeSyntheticSubmissionPayload({
        id: 'sub-raw-digest-1',
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-10T10:00:00.000Z',
        marketing: 'I Agree',
      })
      await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId: org.id,
        runId: run.id,
        client: makeStaticIntakeClient([base]),
        mode: 'full',
        nowFn: () => new Date('2026-11-10T10:05:00.000Z'),
      })

      // 1) Consent-only withdrawal -> cuts v2
      const consentWithdrawn = makeSyntheticSubmissionPayload({
        id: 'sub-raw-digest-1',
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-11T10:00:00.000Z',
        marketing: 'I Decline',
      })
      const rConsent = await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId: org.id,
        runId: run.id,
        client: makeStaticIntakeClient([consentWithdrawn]),
        mode: 'full',
        nowFn: () => new Date('2026-11-11T10:05:00.000Z'),
      })
      expect(rConsent.created).toBe(1)

      // 2) Header-only email correction -> cuts v3
      const headerEdited = makeSyntheticSubmissionPayload({
        id: 'sub-raw-digest-1',
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-12T10:00:00.000Z',
        marketing: 'I Decline',
        email: 'jordan.updated@example.test',
      })
      const rHeader = await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId: org.id,
        runId: run.id,
        client: makeStaticIntakeClient([headerEdited]),
        mode: 'full',
        nowFn: () => new Date('2026-11-12T10:05:00.000Z'),
      })
      expect(rHeader.created).toBe(1)

      // 3) Operator publishes mapping v2 (dropping email concept mapping); same raw answers -> 0 new versions
      const verRepo = AppDataSource.getRepository(CdrIntakeMappingVersion)
      const mappingV2 = await verRepo.save(
        verRepo.create({
          slug: generateSlug(),
          assignmentId: assignment.id,
          orgId: org.id,
          versionNumber: 2,
          definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
          definitionVersion: 1,
          sourceSchemaFingerprint: 'd'.repeat(64),
          sourceSchemaJson: buildSyntheticFormDetails('syn_form_221'),
          headerRolesJson: SYNTHETIC_HEADER_ROLES,
          conceptMappingsJson: SYNTHETIC_CONCEPT_MAPPINGS.filter((r) => r.conceptKey !== 'email'),
          consentMappingsJson: SYNTHETIC_CONSENT_MAPPINGS,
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
        activeMappingVersionId: mappingV2.id,
      })

      // Also null out raw_payload and bump hash_version on existing capture row (AC2(4))
      await AppDataSource.query(
        `UPDATE cdr_source_capture SET raw_payload = NULL, hash_version = 99 WHERE org_id = ? AND ehr_record_kind = 'intake_submission'`,
        [org.id],
      )

      const rSameRaw = await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId: org.id,
        runId: run.id,
        client: makeStaticIntakeClient([
          { ...headerEdited, updated_at: '2026-11-13T10:00:00.000Z' },
        ]),
        mode: 'full',
        nowFn: () => new Date('2026-11-13T10:05:00.000Z'),
      })
      expect(rSameRaw.created).toBe(0)
      expect(rSameRaw.unchanged).toBe(1)

      const allSnaps = await AppDataSource.getRepository(CdrIntakeSnapshot).find({
        where: { orgId: org.id, sunoSubmissionId: 'sub-raw-digest-1' },
        order: { snapshotVersion: 'ASC' },
      })
      expect(allSnaps.map((s) => s.snapshotVersion)).toEqual([1, 2, 3])
    })

    it('advances watermark monotonically only on complete passes and never overwrites raw captures or unrelated tables (AC2(6), AC3, QVR-45 AC5 zero-write); logs contain zero PHI', async () => {
      const org = await seedPracticeOrg(AppDataSource)
      const run = await seedIngestionRun(AppDataSource, org.id)
      await seedAssignmentWithMapping(AppDataSource, org.id)
      const patCap = await seedSourceCapture(AppDataSource, org.id, run.id)
      const matchedPatient = await seedCdrPatient(AppDataSource, {
        orgId: org.id,
        sourceCaptureId: patCap.id,
        ehrId: 'pat-ac5-zero-write-1',
      })

      const phiName = 'PhiSentinelFirst881'
      const phiEmail = 'phi-sentinel-881@example.test'
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      const countTable = async (table: string): Promise<number> => {
        const rows = (await AppDataSource.query(`SELECT COUNT(*) AS cnt FROM ${table}`)) as Array<{
          cnt: string | number
        }>
        return Number(rows[0]?.cnt ?? 0)
      }

      const beforeCounts = {
        cdr_patient: await countTable('cdr_patient'),
        cdr_patient_policy: await countTable('cdr_patient_policy'),
        consent_decision: await countTable('consent_decision'),
        workflow_assignment: await countTable('workflow_assignment'),
        workflow_response: await countTable('workflow_response'),
      }

      const p1 = makeSyntheticSubmissionPayload({
        id: 'sub-wm-1',
        patientId: matchedPatient.ehrId,
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-10T15:00:00.000Z',
        firstName: phiName,
        email: phiEmail,
      })
      await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId: org.id,
        runId: run.id,
        client: makeStaticIntakeClient([p1]),
        mode: 'full',
        nowFn: () => new Date('2026-11-10T15:05:00.000Z'),
      })

      const state1 = await AppDataSource.getRepository(CdrIntakeSyncState).findOneByOrFail({
        orgId: org.id,
      })
      expect(state1.submissionsUpdatedThrough?.toISOString()).toBe('2026-11-10T15:00:00.000Z')

      const cap1 = await AppDataSource.getRepository(CdrSourceCapture).find({
        where: { orgId: org.id, ehrRecordKind: 'intake_submission', ehrRecordId: 'sub-wm-1' },
      })
      expect(cap1).toHaveLength(1)
      const firstHash = cap1[0]!.payloadHash

      // Newer edit appends a second raw capture row rather than overwriting the first (AC3)
      const p2 = makeSyntheticSubmissionPayload({
        id: 'sub-wm-1',
        patientId: matchedPatient.ehrId,
        submittedAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-11T15:00:00.000Z',
        firstName: `${phiName}Updated`,
        email: phiEmail,
      })
      // Aborted pass must NOT advance watermark
      const abortCtrl = new AbortController()
      abortCtrl.abort(new Error('budget'))
      await expect(
        syncOrgIntakeSubmissions({
          dataSource: AppDataSource,
          orgId: org.id,
          runId: run.id,
          client: makeStaticIntakeClient([p2]),
          mode: 'full',
          signal: abortCtrl.signal,
        }),
      ).rejects.toThrow()

      const stateAfterAbort = await AppDataSource.getRepository(CdrIntakeSyncState).findOneByOrFail(
        {
          orgId: org.id,
        },
      )
      expect(stateAfterAbort.submissionsUpdatedThrough?.toISOString()).toBe(
        '2026-11-10T15:00:00.000Z',
      )

      // Complete pass with p2 appends raw capture (original checksum preserved) and advances watermark
      await syncOrgIntakeSubmissions({
        dataSource: AppDataSource,
        orgId: org.id,
        runId: run.id,
        client: makeStaticIntakeClient([p2]),
        mode: 'full',
        nowFn: () => new Date('2026-11-11T15:05:00.000Z'),
      })

      const caps = await AppDataSource.getRepository(CdrSourceCapture).find({
        where: { orgId: org.id, ehrRecordKind: 'intake_submission', ehrRecordId: 'sub-wm-1' },
      })
      expect(caps).toHaveLength(2)
      expect(caps.map((c) => c.payloadHash)).toContain(firstHash)

      // Execute a real chart read for the matched patient (QVR-45 AC5 zero-write rule)
      const chartRead = await getPatientIntakeForChart(AppDataSource, {
        orgId: org.id,
        patientSlug: matchedPatient.slug,
      })
      expect(chartRead.kind).toBe('ok')
      if (chartRead.kind === 'ok' && chartRead.body.status === 'connected') {
        expect(chartRead.body.snapshots).toHaveLength(2)
        expect(chartRead.body.snapshots[0]!.importedConsents.length).toBeGreaterThanOrEqual(1)
      } else {
        expect.fail('Expected connected chart intake response with snapshots')
      }

      // Unrelated clinical/consent/workflow tables were NOT mutated by import OR chart read (AC3, QVR-45 AC5)
      expect(await countTable('cdr_patient')).toBe(beforeCounts.cdr_patient)
      expect(await countTable('cdr_patient_policy')).toBe(beforeCounts.cdr_patient_policy)
      expect(await countTable('consent_decision')).toBe(beforeCounts.consent_decision)
      expect(await countTable('workflow_assignment')).toBe(beforeCounts.workflow_assignment)
      expect(await countTable('workflow_response')).toBe(beforeCounts.workflow_response)

      // PHI log spy: zero patient name/email tokens in logs
      const logs = [...logSpy.mock.calls, ...errSpy.mock.calls, ...warnSpy.mock.calls]
        .flat()
        .map(String)
        .join('\n')
      expect(logs).not.toContain(phiName)
      expect(logs).not.toContain(phiEmail)
    })
  },
)
