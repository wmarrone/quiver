import { EHR_SYSTEM_BY_KEY, type UnmatchedIntakeReason } from '@quiver/types'
import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import { CdrIntakeSnapshot } from '../../../entities/CdrIntakeSnapshot'
import { CdrIntakeSnapshotLink } from '../../../entities/CdrIntakeSnapshotLink'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrVisit } from '../../../entities/CdrVisit'

export const RETRY_UNLINKED_LOOKBACK_DAYS = 30
export const RETRY_UNLINKED_BATCH_LIMIT_VISIT_DAY = 200
export const RETRY_UNLINKED_BATCH_LIMIT_SCHEDULED = 1000

const SUNO_EHR_SYSTEM = EHR_SYSTEM_BY_KEY.get('suno')!.code

export type InitialIntakeLinkResolution = {
  readonly patientId: number | null
  readonly visitId: string | null
  readonly unmatchedReason: UnmatchedIntakeReason | null
  readonly linkedAt: Date | null
}

/**
 * Resolve initial patient and visit link strictly by opaque Suno EHR IDs.
 * Never fuzzy-matches on name, DOB, or email (`Q221-F2`, `AC6`).
 */
export async function resolveInitialIntakeLink(
  manager: EntityManager,
  input: {
    readonly orgId: number
    readonly sunoPatientId: string | null
    readonly sunoAppointmentId: string | null
    readonly now: Date
  },
): Promise<InitialIntakeLinkResolution> {
  if (input.sunoPatientId == null || input.sunoPatientId.trim().length === 0) {
    return {
      patientId: null,
      visitId: null,
      unmatchedReason: 'missing_patient_id',
      linkedAt: null,
    }
  }

  const patient = await manager.getRepository(CdrPatient).findOne({
    where: {
      orgId: input.orgId,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: input.sunoPatientId,
      deactivatedAt: IsNull(),
    },
    select: { id: true },
  })

  if (patient == null) {
    return {
      patientId: null,
      visitId: null,
      unmatchedReason: 'patient_not_synced',
      linkedAt: null,
    }
  }

  let visitId: string | null = null
  if (input.sunoAppointmentId != null && input.sunoAppointmentId.trim().length > 0) {
    const visit = await manager.getRepository(CdrVisit).findOne({
      where: {
        orgId: input.orgId,
        patientId: patient.id,
        ehrSystem: SUNO_EHR_SYSTEM,
        ehrId: input.sunoAppointmentId,
        deactivatedAt: IsNull(),
      },
      select: { id: true },
    })
    visitId = visit?.id ?? null
  }

  return {
    patientId: patient.id,
    visitId,
    unmatchedReason: null,
    linkedAt: input.now,
  }
}

/**
 * Submission-wide linking rule (`FLO221P2-1`):
 * Whenever ANY version of `(org_id, suno_submission_id)` links to a patient,
 * attach EVERY unlinked version of that submission to that patient so all
 * versions appear in the chart picker and the submission leaves the Unmatched queue.
 */
export async function linkSubmissionVersionsToPatient(
  manager: EntityManager,
  input: {
    readonly orgId: number
    readonly sunoSubmissionId: string
    readonly patientId: number
    readonly visitId?: string | null
    readonly linkedAt: Date
  },
): Promise<number> {
  const result = await manager.query(
    `
    UPDATE cdr_intake_snapshot_link l
      JOIN cdr_intake_snapshot s ON s.id = l.snapshot_id
       SET l.patient_id = ?,
           l.visit_id = COALESCE(l.visit_id, ?),
           l.unmatched_reason = NULL,
           l.linked_at = COALESCE(l.linked_at, ?),
           l.updated_at = ?
     WHERE s.org_id = ?
       AND s.suno_submission_id = ?
       AND l.patient_id IS NULL
    `,
    [
      input.patientId,
      input.visitId ?? null,
      input.linkedAt,
      input.linkedAt,
      input.orgId,
      input.sunoSubmissionId,
    ],
  )
  return Number(result?.affectedRows ?? 0)
}

export function retryUnlinkedCutoff(now: Date): Date {
  return new Date(now.getTime() - RETRY_UNLINKED_LOOKBACK_DAYS * 24 * 60 * 60 * 1000)
}

export type RetryUnlinkedResult = {
  readonly patientsLinked: number
  readonly visitsLinked: number
}

/**
 * Retry linking unmatched intake snapshots (`patient_not_synced`) and visit-less
 * snapshots (`suno_appointment_id IS NOT NULL`), strictly bounded to the last
 * 30 days and `batchLimit` (Bob L2).
 *
 * - Never touches `missing_patient_id` rows (they cannot link without a Suno
 *   revision adding `suno_patient_id`).
 * - Never touches rows with null `suno_appointment_id` for visit backfill.
 * - When a submission links, links ALL versions of `(org_id, suno_submission_id)`
 *   (`FLO221P2-1`).
 */
export async function retryUnlinkedIntakeSnapshots(
  dataSource: DataSource,
  input: {
    readonly orgId: number
    readonly now: Date
    readonly batchLimit: number
  },
): Promise<RetryUnlinkedResult> {
  const cutoff = retryUnlinkedCutoff(input.now)
  let patientsLinked = 0
  let visitsLinked = 0

  const pendingPatientRows = (await dataSource
    .createQueryBuilder(CdrIntakeSnapshotLink, 'l')
    .innerJoin(CdrIntakeSnapshot, 's', 's.id = l.snapshot_id')
    .select('s.suno_submission_id', 'sunoSubmissionId')
    .addSelect('s.suno_patient_id', 'sunoPatientId')
    .addSelect('s.suno_appointment_id', 'sunoAppointmentId')
    .where('l.org_id = :orgId', { orgId: input.orgId })
    .andWhere('l.unmatched_reason = :reason', { reason: 'patient_not_synced' })
    .andWhere('s.suno_patient_id IS NOT NULL')
    .andWhere('s.original_submitted_at >= :cutoff', { cutoff })
    .orderBy('s.original_submitted_at', 'DESC')
    .addOrderBy('s.snapshot_version', 'DESC')
    .limit(input.batchLimit)
    .getRawMany()) as Array<{
    sunoSubmissionId: string
    sunoPatientId: string
    sunoAppointmentId: string | null
  }>

  const seenSubmissions = new Set<string>()
  for (const row of pendingPatientRows) {
    if (seenSubmissions.has(row.sunoSubmissionId)) continue
    seenSubmissions.add(row.sunoSubmissionId)

    const resolved = await resolveInitialIntakeLink(dataSource.manager, {
      orgId: input.orgId,
      sunoPatientId: row.sunoPatientId,
      sunoAppointmentId: row.sunoAppointmentId,
      now: input.now,
    })
    if (resolved.patientId != null) {
      const updated = await linkSubmissionVersionsToPatient(dataSource.manager, {
        orgId: input.orgId,
        sunoSubmissionId: row.sunoSubmissionId,
        patientId: resolved.patientId,
        visitId: resolved.visitId,
        linkedAt: input.now,
      })
      if (updated > 0) patientsLinked += updated
    }
  }

  const pendingVisitRows = (await dataSource
    .createQueryBuilder(CdrIntakeSnapshotLink, 'l')
    .innerJoin(CdrIntakeSnapshot, 's', 's.id = l.snapshot_id')
    .select('l.snapshot_id', 'snapshotId')
    .addSelect('l.patient_id', 'patientId')
    .addSelect('s.suno_appointment_id', 'sunoAppointmentId')
    .where('l.org_id = :orgId', { orgId: input.orgId })
    .andWhere('l.patient_id IS NOT NULL')
    .andWhere('l.visit_id IS NULL')
    .andWhere('s.suno_appointment_id IS NOT NULL')
    .andWhere('s.original_submitted_at >= :cutoff', { cutoff })
    .orderBy('s.original_submitted_at', 'DESC')
    .limit(input.batchLimit)
    .getRawMany()) as Array<{
    snapshotId: string
    patientId: number
    sunoAppointmentId: string
  }>

  for (const row of pendingVisitRows) {
    const visit = await dataSource.getRepository(CdrVisit).findOne({
      where: {
        orgId: input.orgId,
        patientId: Number(row.patientId),
        ehrSystem: SUNO_EHR_SYSTEM,
        ehrId: row.sunoAppointmentId,
        deactivatedAt: IsNull(),
      },
      select: { id: true },
    })
    if (visit == null) continue
    const res = await dataSource
      .getRepository(CdrIntakeSnapshotLink)
      .update(
        { snapshotId: String(row.snapshotId), visitId: IsNull() },
        { visitId: visit.id, updatedAt: input.now },
      )
    if ((res.affected ?? 0) > 0) visitsLinked += 1
  }

  return { patientsLinked, visitsLinked }
}
