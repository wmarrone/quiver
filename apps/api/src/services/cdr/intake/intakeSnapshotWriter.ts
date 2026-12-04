import { EHR_SYSTEM_BY_KEY, generateSlug } from '@quiver/types'
import type { DataSource, EntityManager } from 'typeorm'
import type { ParsedSunoIntakeSubmission } from '../../../cdr/adapters/suno/sunoIntakeParser'
import { hashSunoIntakeSubmissionV1Payload } from '../../../cdr/adapters/suno/sunoIntakeSubmissionHashRecipe'
import { CdrIntakeSnapshot } from '../../../entities/CdrIntakeSnapshot'
import { CdrIntakeSnapshotLink } from '../../../entities/CdrIntakeSnapshotLink'
import { CdrIntakeSyncState } from '../../../entities/CdrIntakeSyncState'
import { upsertCdrSourceCapture } from '../CdrCaptureUpsert'
import { linkSubmissionVersionsToPatient, resolveInitialIntakeLink } from './intakePatientLinker'
import type { ProjectedIntakeSnapshot } from './intakeSnapshotProjector'

const SUNO_EHR_SYSTEM = EHR_SYSTEM_BY_KEY.get('suno')!.code

export type WriteIntakeSnapshotInput = {
  readonly orgId: number
  readonly assignmentId: string
  readonly mappingVersionId: string
  readonly definitionSlug: string
  readonly definitionVersion: number
  readonly runId: string
  readonly rawPayload: unknown
  readonly submission: ParsedSunoIntakeSubmission
  readonly projected: ProjectedIntakeSnapshot
  readonly now: Date
}

export type WriteIntakeSnapshotResult = {
  readonly outcome: 'created' | 'unchanged'
  readonly snapshotId: string
  readonly snapshotVersion: number
  readonly linkedPatientId: number | null
}

function isDuplicateEntryError(err: unknown): boolean {
  if (err == null || typeof err !== 'object') return false
  const record = err as {
    code?: unknown
    errno?: unknown
    driverError?: { code?: unknown; errno?: unknown }
  }
  const code = record.code ?? record.driverError?.code
  const errno = record.errno ?? record.driverError?.errno
  return code === 'ER_DUP_ENTRY' || errno === 1062
}

async function lockSyncStateRow(manager: EntityManager, orgId: number): Promise<void> {
  await manager.query(
    `INSERT IGNORE INTO cdr_intake_sync_state (org_id, updated_at) VALUES (?, CURRENT_TIMESTAMP(3))`,
    [orgId],
  )
  await manager
    .createQueryBuilder(CdrIntakeSyncState, 'st')
    .setLock('pessimistic_write')
    .where('st.org_id = :orgId', { orgId })
    .getOne()
}

async function writeOnceInTransaction(
  manager: EntityManager,
  input: WriteIntakeSnapshotInput,
): Promise<WriteIntakeSnapshotResult> {
  await lockSyncStateRow(manager, input.orgId)

  const hashed = hashSunoIntakeSubmissionV1Payload(input.rawPayload)
  const capture = await upsertCdrSourceCapture(manager, {
    orgId: input.orgId,
    ehrSystem: SUNO_EHR_SYSTEM,
    ehrRecordKind: 'intake_submission',
    ehrRecordId: input.submission.sunoSubmissionId,
    payloadHash: hashed.hex,
    hashVersion: hashed.hashVersion,
    rawPayload: input.rawPayload,
    runId: input.runId,
  })

  const latest = await manager.getRepository(CdrIntakeSnapshot).findOne({
    where: {
      orgId: input.orgId,
      sunoSubmissionId: input.submission.sunoSubmissionId,
    },
    order: { snapshotVersion: 'DESC' },
  })

  const linkResolution = await resolveInitialIntakeLink(manager, {
    orgId: input.orgId,
    sunoPatientId: input.submission.sunoPatientId,
    sunoAppointmentId: input.submission.sunoAppointmentId,
    now: input.now,
  })

  // BH221C-1 / Bob B1:
  // 1) A payload whose Suno revision time (`updatedAt`) is not newer than the latest
  //    stored version (`sunoUpdatedAt`) is stale and treated as unchanged (never cuts v+1).
  // 2) An identical raw-answer digest (`canonicalAnswersSha256`) is idempotent and unchanged.
  // A genuine A -> B -> A revert with T3 > T2 has both a newer `updatedAt` and a differing
  // digest against v2 (B), so it still cuts v3.
  const isStaleRevision =
    latest != null && input.submission.updatedAt.getTime() <= latest.sunoUpdatedAt.getTime()
  const isIdenticalDigest =
    latest != null && latest.canonicalAnswersSha256 === input.projected.canonicalAnswersSha256

  if (latest != null && (isStaleRevision || isIdenticalDigest)) {
    if (linkResolution.patientId != null) {
      await linkSubmissionVersionsToPatient(manager, {
        orgId: input.orgId,
        sunoSubmissionId: input.submission.sunoSubmissionId,
        patientId: linkResolution.patientId,
        visitId: linkResolution.visitId,
        linkedAt: input.now,
      })
    }
    return {
      outcome: 'unchanged',
      snapshotId: latest.id,
      snapshotVersion: latest.snapshotVersion,
      linkedPatientId: linkResolution.patientId,
    }
  }

  const nextVersion = latest == null ? 1 : latest.snapshotVersion + 1
  // FLO221P-2: preserve v1 originalSubmittedAt across revisions; v2+ submittedAt = Suno revision time
  const originalSubmittedAt =
    latest == null ? input.submission.originalSubmittedAt : latest.originalSubmittedAt
  const submittedAt = nextVersion === 1 ? originalSubmittedAt : input.submission.updatedAt

  const snapshotRepo = manager.getRepository(CdrIntakeSnapshot)
  const snapshot = snapshotRepo.create({
    slug: generateSlug(),
    orgId: input.orgId,
    assignmentId: input.assignmentId,
    mappingVersionId: input.mappingVersionId,
    sourceCaptureId: capture.captureId,
    sunoFormId: input.submission.sunoFormId,
    sunoSubmissionId: input.submission.sunoSubmissionId,
    sunoPatientId: input.submission.sunoPatientId,
    sunoAppointmentId: input.submission.sunoAppointmentId,
    snapshotVersion: nextVersion,
    canonicalAnswersSha256: input.projected.canonicalAnswersSha256,
    definitionSlug: input.definitionSlug,
    definitionVersion: input.definitionVersion,
    submittedName: input.projected.submittedName,
    submittedEmail: input.projected.submittedEmail,
    originalSubmittedAt,
    submittedAt,
    sunoUpdatedAt: input.submission.updatedAt,
    importedAt: input.now,
    answersJson: input.projected.answersJson,
    sectionVerificationJson: input.projected.sectionVerificationJson,
    conceptVerificationJson: input.projected.conceptVerificationJson,
    completenessJson: input.projected.completenessJson,
    dssi11Json: input.projected.dssi11Json,
    importedConsentsJson: input.projected.importedConsentsJson,
    unmappedAnswersJson: input.projected.unmappedAnswersJson,
  })
  const saved = await snapshotRepo.save(snapshot)

  const linkRepo = manager.getRepository(CdrIntakeSnapshotLink)
  await linkRepo.insert({
    snapshotId: saved.id,
    orgId: input.orgId,
    patientId: linkResolution.patientId,
    visitId: linkResolution.visitId,
    unmatchedReason: linkResolution.unmatchedReason,
    linkedAt: linkResolution.linkedAt,
  })

  // FLO221P2-1: when ANY version links to a patient, link every prior unlinked version too
  if (linkResolution.patientId != null) {
    await linkSubmissionVersionsToPatient(manager, {
      orgId: input.orgId,
      sunoSubmissionId: input.submission.sunoSubmissionId,
      patientId: linkResolution.patientId,
      visitId: linkResolution.visitId,
      linkedAt: input.now,
    })
  }

  return {
    outcome: 'created',
    snapshotId: saved.id,
    snapshotVersion: nextVersion,
    linkedPatientId: linkResolution.patientId,
  }
}

/**
 * Write a projected intake submission in a short per-submission transaction
 * locking `cdr_intake_sync_state` (`FOR UPDATE`), with one defensive retry on
 * `ER_DUP_ENTRY` (Bob items 1 & 4).
 */
export async function writeIntakeSubmissionSnapshot(
  dataSource: DataSource,
  input: WriteIntakeSnapshotInput,
): Promise<WriteIntakeSnapshotResult> {
  try {
    return await dataSource.transaction((manager) => writeOnceInTransaction(manager, input))
  } catch (err) {
    if (!isDuplicateEntryError(err)) throw err
    return await dataSource.transaction((manager) => writeOnceInTransaction(manager, input))
  }
}
