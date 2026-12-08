import { expect, it } from 'vitest'
import {
  ARROW_PATIENT_INTAKE_SLUG,
  PLATFORM_ORG_TYPE_CODE,
  generateSlug,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrIntakeDriftEvent } from '../../../apps/api/src/entities/CdrIntakeDriftEvent'
import { CdrIntakeFormAssignment } from '../../../apps/api/src/entities/CdrIntakeFormAssignment'
import { CdrIntakeMappingVersion } from '../../../apps/api/src/entities/CdrIntakeMappingVersion'
import { CdrIntakeSnapshot } from '../../../apps/api/src/entities/CdrIntakeSnapshot'
import {
  CdrOrgNotEligibleError,
  assertOrgEligibleForCdrWrite,
} from '../../../apps/api/src/services/cdrAccess'
import { syncOrgIntakeSubmissions } from '../../../apps/api/src/services/cdr/intake/CdrIntakeImportService'
import {
  getOrgIntakeAssignment,
  upsertOrgIntakeAssignment,
} from '../../../apps/api/src/services/cdr/intake/orgIntakeAssignmentService'
import { seedUser } from '../seed'
import { describeDb } from '../setup'
import {
  SYNTHETIC_CONCEPT_MAPPINGS,
  SYNTHETIC_CONSENT_MAPPINGS,
  SYNTHETIC_HEADER_ROLES,
  buildSyntheticFormDetails,
  makeSyntheticSubmissionPayload,
  seedAssignmentWithMapping,
  seedIngestionRun,
  seedPracticeOrg,
} from './intakeFixture'

describeDb('QVR-221 MySQL integration: drift ownership, v1-vs-v2 race, operator guards (AC5, Bob B2, BH221C-3)', () => {
  it('v1 import finishing with drift AFTER operator saves v2 leaves v2 active and never touches assignment row (AC5(2), Bob B2)', async () => {
    const org = await seedPracticeOrg(AppDataSource)
    const run = await seedIngestionRun(AppDataSource, org.id)
    const { assignment, mapping: mappingV1 } = await seedAssignmentWithMapping(
      AppDataSource,
      org.id,
    )

    // Simulate a v1 sync pass that starts on v1, yields a drifted submission,
    // and while the generator is paused mid-stream, the operator saves mapping v2.
    let v2Saved = false
    const driftedClient = {
      async *listIntakeFormSubmissions() {
        yield makeSyntheticSubmissionPayload({
          id: 'sub-drift-v1-race',
          submittedAt: '2026-11-10T10:00:00.000Z',
          extraAnswers: [{ question_id: 'q_new_unmapped_1', value: 'SecretPatientText' }],
        })

        // Operator publishes mapping v2 while v1 sync is still in flight
        const verRepo = AppDataSource.getRepository(CdrIntakeMappingVersion)
        const v2 = await verRepo.save(
          verRepo.create({
            slug: generateSlug(),
            assignmentId: assignment.id,
            orgId: org.id,
            versionNumber: 2,
            definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
            definitionVersion: 1,
            sourceSchemaFingerprint: 'e'.repeat(64),
            sourceSchemaJson: buildSyntheticFormDetails('syn_form_221'),
            headerRolesJson: SYNTHETIC_HEADER_ROLES,
            conceptMappingsJson: SYNTHETIC_CONCEPT_MAPPINGS,
            consentMappingsJson: SYNTHETIC_CONSENT_MAPPINGS,
            sectionVerificationJson: {
              '1': 'verified',
              '2': 'verified',
              '3': 'unverified',
              '4': 'unverified',
            },
            dssi11MappingJson: null,
          }),
        )
        await AppDataSource.getRepository(CdrIntakeFormAssignment).update(assignment.id, {
          activeMappingVersionId: v2.id,
        })
        v2Saved = true
      },
    }

    const syncRes = await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: org.id,
      runId: run.id,
      client: driftedClient,
      mode: 'full',
      nowFn: () => new Date('2026-11-10T11:00:00.000Z'),
    })
    expect(v2Saved).toBe(true)
    expect(syncRes.created).toBe(1)
    expect(syncRes.driftDetected).toBe(true)

    // Snapshot was still saved despite drift (AC5(1))
    const savedSnaps = await AppDataSource.getRepository(CdrIntakeSnapshot).count({
      where: { orgId: org.id, sunoSubmissionId: 'sub-drift-v1-race' },
    })
    expect(savedSnaps).toBe(1)

    // Drift event is bound strictly to v1 and contains ZERO PHI
    const driftEvents = await AppDataSource.getRepository(CdrIntakeDriftEvent).find({
      where: { orgId: org.id },
    })
    expect(driftEvents).toHaveLength(1)
    expect(driftEvents[0]!.mappingVersionId).toBe(mappingV1.id)
    expect(driftEvents[0]!.unknownQuestionIdsJson).toEqual(['q_new_unmapped_1'])
    expect(JSON.stringify(driftEvents[0])).not.toContain('SecretPatientText')

    // Bob B2: active mapping v2 MUST report 'active' (NOT 'drifted') with lastDriftDetectedAt null
    const assignmentDto = await getOrgIntakeAssignment(AppDataSource, org.id)
    expect(assignmentDto.status).toBe('active')
    expect(assignmentDto.assignment?.activeMappingVersionNumber).toBe(2)
    expect(assignmentDto.assignment?.lastDriftDetectedAt).toBeNull()
    expect(assignmentDto.recentDriftEvents).toHaveLength(1)
    expect(assignmentDto.recentDriftEvents[0]!.mappingVersionNumber).toBe(1)
    // AC5(4): operator GET carries zero patient answers
    expect(JSON.stringify(assignmentDto)).not.toContain('SecretPatientText')

    // Now a v2 sync encountering drift DOES mark v2 as 'drifted'
    const v2SyncRes = await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: org.id,
      runId: run.id,
      client: {
        async *listIntakeFormSubmissions() {
          yield makeSyntheticSubmissionPayload({
            id: 'sub-drift-v2',
            submittedAt: '2026-11-11T10:00:00.000Z',
            extraAnswers: [{ question_id: 'q_new_v2_drift', value: 'AnotherSecret' }],
          })
        },
      },
      mode: 'full',
      nowFn: () => new Date('2026-11-11T11:00:00.000Z'),
    })
    expect(v2SyncRes.driftDetected).toBe(true)

    const afterV2Drift = await getOrgIntakeAssignment(AppDataSource, org.id)
    expect(afterV2Drift.status).toBe('drifted')
    expect(afterV2Drift.assignment?.lastDriftDetectedAt).toBe('2026-11-11T11:00:00.000Z')
  })

  it('rejects stub-patient-intake definitionSlug and enforces CDR org eligibility on non-practice/deactivated orgs (AC5(3), BH221C-3)', async () => {
    const practiceOrg = await seedPracticeOrg(AppDataSource)
    const platformOrg = await seedPracticeOrg(AppDataSource, {
      name: 'Synthetic Non-Practice Org',
      type: PLATFORM_ORG_TYPE_CODE,
    })
    const deactivatedOrg = await seedPracticeOrg(AppDataSource, {
      name: 'Synthetic Deactivated Org',
      deactivatedAt: new Date('2026-10-01T00:00:00.000Z'),
    })

    const operatorUser = await seedUser(AppDataSource, {
      orgId: platformOrg.id,
      email: `op-${generateSlug()}@example.test`,
      isAdmin: true,
    })

    const badDef = await upsertOrgIntakeAssignment(
      { dataSource: AppDataSource, encryptedFields: {} as never },
      {
        orgId: practiceOrg.id,
        actorUserId: operatorUser.id,
        payload: {
          sunoFormId: 'syn_form_221',
          definitionSlug: 'stub-patient-intake' as never,
          definitionVersion: 1,
          sourceSchemaFingerprint: 'a'.repeat(64),
          sourceSchema: buildSyntheticFormDetails('syn_form_221'),
          headerRoles: SYNTHETIC_HEADER_ROLES,
          conceptMappings: SYNTHETIC_CONCEPT_MAPPINGS,
          consentMappings: SYNTHETIC_CONSENT_MAPPINGS,
          sectionVerification: {
            '1': 'verified',
            '2': 'unverified',
            '3': 'unverified',
            '4': 'unverified',
          },
          dssi11Mapping: null,
        },
      },
    )
    expect(badDef.kind).toBe('invalid_definition')

    await expect(assertOrgEligibleForCdrWrite(AppDataSource, practiceOrg.id)).resolves.toBeUndefined()
    await expect(assertOrgEligibleForCdrWrite(AppDataSource, platformOrg.id)).rejects.toBeInstanceOf(
      CdrOrgNotEligibleError,
    )
    await expect(
      assertOrgEligibleForCdrWrite(AppDataSource, deactivatedOrg.id),
    ).rejects.toBeInstanceOf(CdrOrgNotEligibleError)
  })
})
