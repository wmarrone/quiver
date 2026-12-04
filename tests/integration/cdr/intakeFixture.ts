import {
  ARROW_PATIENT_INTAKE_SLUG,
  EHR_SYSTEM_BY_KEY,
  ORG_TYPE_BY_KEY,
  generateSlug,
  type IntakeConceptMappingRule,
  type IntakeConsentMappingRule,
  type IntakeHeaderRoles,
  type SunoFormDetails,
} from '@quiver/types'
import type { DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrIntakeFormAssignment } from '../../../apps/api/src/entities/CdrIntakeFormAssignment'
import { CdrIntakeMappingVersion } from '../../../apps/api/src/entities/CdrIntakeMappingVersion'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { Location } from '../../../apps/api/src/entities/Location'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgEhrConnection } from '../../../apps/api/src/entities/OrgEhrConnection'
import type { IntakeSyncClient } from '../../../apps/api/src/services/cdr/intake/CdrIntakeImportService'

export const SUNO_EHR_SYSTEM = EHR_SYSTEM_BY_KEY.get('suno')!.code
export const AUD_PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code

export function buildSyntheticFormDetails(formId = 'syn_form_221'): SunoFormDetails {
  return {
    formId,
    title: 'Synthetic Intake Form',
    questions: [
      { questionId: 'q_fn', label: 'First Name', fieldType: 'text', required: true, options: [] },
      { questionId: 'q_ln', label: 'Last Name', fieldType: 'text', required: true, options: [] },
      { questionId: 'q_email', label: 'Email', fieldType: 'email', required: false, options: [] },
      { questionId: 'q_dob', label: 'Date of Birth', fieldType: 'date', required: true, options: [] },
      {
        questionId: 'q_hipaa',
        label: 'HIPAA Privacy Notice',
        fieldType: 'select',
        required: false,
        options: ['I Agree', 'I Decline'],
      },
      {
        questionId: 'q_marketing',
        label: 'Marketing Consent',
        fieldType: 'select',
        required: false,
        options: ['I Agree', 'I Decline'],
      },
      {
        questionId: 'q_extra',
        label: 'Unmapped Note',
        fieldType: 'text',
        required: false,
        options: [],
      },
    ],
  }
}

export const SYNTHETIC_HEADER_ROLES: IntakeHeaderRoles = {
  submittedNameQuestionIds: ['q_fn', 'q_ln'],
  submittedEmailQuestionId: 'q_email',
  ignoredPracticeQuestionIds: [],
}

export const SYNTHETIC_CONCEPT_MAPPINGS: IntakeConceptMappingRule[] = [
  {
    kind: 'composite',
    conceptKey: 'full_name',
    sourceQuestionIds: ['q_fn', 'q_ln'],
    combiner: 'join_space',
    verificationState: 'verified',
  },
  {
    kind: 'single',
    conceptKey: 'email',
    sourceQuestionId: 'q_email',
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
]

export const SYNTHETIC_CONSENT_MAPPINGS: IntakeConsentMappingRule[] = [
  {
    consentKey: 'npp_receipt',
    sourceQuestionId: 'q_hipaa',
    signerQuestionId: null,
    proxyRelationshipQuestionId: null,
    signedDateQuestionId: null,
    wordingText: 'Synthetic HIPAA acknowledgement',
    agreedValues: ['i agree'],
    declinedValues: ['i decline'],
  },
  {
    consentKey: 'marketing_communication',
    sourceQuestionId: 'q_marketing',
    signerQuestionId: null,
    proxyRelationshipQuestionId: null,
    signedDateQuestionId: null,
    wordingText: 'Synthetic marketing consent',
    agreedValues: ['i agree'],
    declinedValues: ['i decline'],
  },
]

export async function seedPracticeOrg(
  dataSource: DataSource,
  opts: {
    name?: string
    type?: number
    deactivatedAt?: Date | null
  } = {},
): Promise<Org> {
  const repo = dataSource.getRepository(Org)
  return repo.save(
    repo.create({
      slug: generateSlug(),
      name: opts.name ?? `Synthetic Practice ${generateSlug().slice(0, 6)}`,
      type: opts.type ?? AUD_PRACTICE_TYPE,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrPracticeId: `syn-prac-${generateSlug().slice(0, 8)}`,
      deactivatedAt: opts.deactivatedAt ?? null,
    }),
  )
}

export async function seedIngestionRun(
  dataSource: DataSource,
  orgId: number,
  sourceRef = 'integration-test',
): Promise<CdrIngestionRun> {
  const repo = dataSource.getRepository(CdrIngestionRun)
  return repo.save(
    repo.create({
      slug: generateSlug(),
      orgId,
      ehrSystem: SUNO_EHR_SYSTEM,
      importMechanism: 1,
      sourceRef,
      status: 'succeeded',
      startedAt: new Date('2026-11-10T10:00:00.000Z'),
    }),
  )
}

export async function seedAssignmentWithMapping(
  dataSource: DataSource,
  orgId: number,
  opts: {
    sunoFormId?: string
    versionNumber?: number
    headerRolesJson?: IntakeHeaderRoles
    conceptMappingsJson?: IntakeConceptMappingRule[]
    consentMappingsJson?: IntakeConsentMappingRule[]
  } = {},
): Promise<{ assignment: CdrIntakeFormAssignment; mapping: CdrIntakeMappingVersion }> {
  const formId = opts.sunoFormId ?? 'syn_form_221'
  const assignRepo = dataSource.getRepository(CdrIntakeFormAssignment)
  const verRepo = dataSource.getRepository(CdrIntakeMappingVersion)

  const assignment = await assignRepo.save(
    assignRepo.create({
      slug: generateSlug(),
      orgId,
      sunoFormId: formId,
      sunoFormTitle: 'Synthetic Intake Form',
    }),
  )

  const mapping = await verRepo.save(
    verRepo.create({
      slug: generateSlug(),
      assignmentId: assignment.id,
      orgId,
      versionNumber: opts.versionNumber ?? 1,
      definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
      definitionVersion: 1,
      sourceSchemaFingerprint: 'a'.repeat(64),
      sourceSchemaJson: buildSyntheticFormDetails(formId),
      headerRolesJson: opts.headerRolesJson ?? SYNTHETIC_HEADER_ROLES,
      conceptMappingsJson: opts.conceptMappingsJson ?? SYNTHETIC_CONCEPT_MAPPINGS,
      consentMappingsJson: opts.consentMappingsJson ?? SYNTHETIC_CONSENT_MAPPINGS,
      sectionVerificationJson: {
        '1': 'verified',
        '2': 'unverified',
        '3': 'unverified',
        '4': 'unverified',
      },
      dssi11MappingJson: null,
    }),
  )

  await assignRepo.update(assignment.id, { activeMappingVersionId: mapping.id })
  assignment.activeMappingVersionId = mapping.id
  return { assignment, mapping }
}

export async function seedSourceCapture(
  dataSource: DataSource,
  orgId: number,
  runId: string,
  ehrRecordKind = 'patient',
): Promise<CdrSourceCapture> {
  const repo = dataSource.getRepository(CdrSourceCapture)
  return repo.save(
    repo.create({
      slug: generateSlug(),
      orgId,
      firstRunId: runId,
      lastRunId: runId,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrRecordKind,
      ehrRecordId: `syn-cap-${generateSlug().slice(0, 8)}`,
      payloadHash: 'c'.repeat(64),
      hashVersion: 1,
      rawPayload: { synthetic: true },
      firstSeenAt: new Date('2026-11-10T10:00:00.000Z'),
      lastSeenAt: new Date('2026-11-10T10:00:00.000Z'),
    }),
  )
}

export async function seedCdrPatient(
  dataSource: DataSource,
  opts: {
    orgId: number
    sourceCaptureId: string
    ehrId: string
    givenName?: string
    familyName?: string
    email?: string | null
    dateOfBirth?: string | null
    deactivatedAt?: Date | null
  },
): Promise<CdrPatient> {
  const repo = dataSource.getRepository(CdrPatient)
  return repo.save(
    repo.create({
      slug: generateSlug(),
      orgId: opts.orgId,
      sourceCaptureId: opts.sourceCaptureId,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: opts.ehrId,
      givenName: opts.givenName ?? 'Jordan',
      familyName: opts.familyName ?? 'Sample',
      email: opts.email ?? 'jordan@example.test',
      dateOfBirth: opts.dateOfBirth ?? '1980-05-10',
      deactivatedAt: opts.deactivatedAt ?? null,
    }),
  )
}

export async function seedLocation(
  dataSource: DataSource,
  orgId: number,
  timeZone = 'America/Chicago',
): Promise<Location> {
  const repo = dataSource.getRepository(Location)
  return repo.save(
    repo.create({
      orgId,
      name: `Synthetic Clinic ${generateSlug().slice(0, 6)}`,
      type: 'clinic',
      timeZone,
      internalCode: generateSlug(),
      deactivatedAt: null,
    }),
  )
}

export async function seedCdrVisit(
  dataSource: DataSource,
  opts: {
    orgId: number
    patientId: number
    sourceCaptureId: string
    ehrId: string
    locationId?: number | null
    scheduledAt?: Date | null
    endedAt?: Date | null
  },
): Promise<CdrVisit> {
  const repo = dataSource.getRepository(CdrVisit)
  return repo.save(
    repo.create({
      slug: generateSlug(),
      orgId: opts.orgId,
      patientId: opts.patientId,
      locationId: opts.locationId ?? null,
      sourceCaptureId: opts.sourceCaptureId,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: opts.ehrId,
      scheduledAt: opts.scheduledAt ?? new Date('2026-11-11T15:00:00.000Z'),
      endedAt: opts.endedAt ?? null,
      deactivatedAt: null,
    }),
  )
}

export async function seedOrgEhrConnection(
  dataSource: DataSource,
  orgId: number,
  opts: {
    bearerTokenCiphertext?: string
    autoSyncEnabled?: boolean
  } = {},
): Promise<OrgEhrConnection> {
  const repo = dataSource.getRepository(OrgEhrConnection)
  return repo.save(
    repo.create({
      slug: generateSlug(),
      orgId,
      bearerTokenCiphertext: opts.bearerTokenCiphertext ?? 'v1:synthetic-ciphertext',
      bearerTokenPreview: 'syn1...9999',
      autoSyncEnabled: opts.autoSyncEnabled ?? true,
      scheduledFailureStreak: 0,
    }),
  )
}

export function makeStaticIntakeClient(payloads: readonly unknown[]): IntakeSyncClient {
  return {
    async *listIntakeFormSubmissions() {
      for (const payload of payloads) {
        yield payload
      }
    },
  }
}

export function makeSyntheticSubmissionPayload(opts: {
  id: string
  formId?: string
  patientId?: string | null
  appointmentId?: string | null
  submittedAt: string
  updatedAt?: string
  firstName?: string
  lastName?: string
  email?: string
  dob?: string
  hipaa?: string
  marketing?: string
  extra?: string
  extraAnswers?: Array<{ question_id: string; label?: string; value: unknown }>
  forgedPractice?: string
}): Record<string, unknown> {
  const answers: Array<{ question_id: string; label: string; value: unknown }> = [
    { question_id: 'q_fn', label: 'First Name', value: opts.firstName ?? 'Jordan' },
    { question_id: 'q_ln', label: 'Last Name', value: opts.lastName ?? 'Sample' },
    { question_id: 'q_email', label: 'Email', value: opts.email ?? 'jordan@example.test' },
    { question_id: 'q_dob', label: 'Date of Birth', value: opts.dob ?? '1980-05-10' },
    { question_id: 'q_hipaa', label: 'HIPAA Privacy Notice', value: opts.hipaa ?? 'I Agree' },
    { question_id: 'q_marketing', label: 'Marketing Consent', value: opts.marketing ?? 'I Agree' },
  ]
  if (opts.extra !== undefined) {
    answers.push({ question_id: 'q_extra', label: 'Unmapped Note', value: opts.extra })
  }
  if (opts.extraAnswers != null) {
    for (const a of opts.extraAnswers) {
      answers.push({ question_id: a.question_id, label: a.label ?? a.question_id, value: a.value })
    }
  }
  return {
    id: opts.id,
    form_id: opts.formId ?? 'syn_form_221',
    ...(opts.patientId !== undefined ? { patient_id: opts.patientId } : {}),
    ...(opts.appointmentId !== undefined ? { appointment_id: opts.appointmentId } : {}),
    ...(opts.forgedPractice != null ? { practice: opts.forgedPractice } : {}),
    status: 'completed',
    submitted_at: opts.submittedAt,
    updated_at: opts.updatedAt ?? opts.submittedAt,
    answers,
  }
}
