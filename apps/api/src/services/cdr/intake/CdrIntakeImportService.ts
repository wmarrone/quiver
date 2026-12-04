import { generateSlug, resolveIntakeRenderTemplate } from '@quiver/types'
import { IsNull, type DataSource } from 'typeorm'
import type { SunoClient } from '../../../cdr/adapters/suno/SunoClient'
import {
  parseSunoIntakeSubmission,
  type ParsedSunoIntakeSubmission,
} from '../../../cdr/adapters/suno/sunoIntakeParser'
import { CdrIntakeDriftEvent } from '../../../entities/CdrIntakeDriftEvent'
import { CdrIntakeFormAssignment } from '../../../entities/CdrIntakeFormAssignment'
import { CdrIntakeMappingVersion } from '../../../entities/CdrIntakeMappingVersion'
import { CdrIntakeSyncState } from '../../../entities/CdrIntakeSyncState'
import { throwIfHarvestSignalAborted } from '../harvestAbortOutcome'
import { detectIntakeDrift } from './intakeDriftDetector'
import {
  RETRY_UNLINKED_BATCH_LIMIT_SCHEDULED,
  retryUnlinkedIntakeSnapshots,
} from './intakePatientLinker'
import { projectIntakeSubmission } from './intakeSnapshotProjector'
import { writeIntakeSubmissionSnapshot } from './intakeSnapshotWriter'

export type IntakeSyncClient = Pick<SunoClient, 'listIntakeFormSubmissions'>

export type SyncOrgIntakeSubmissionsResult = {
  readonly skipped: boolean
  readonly seen: number
  readonly created: number
  readonly unchanged: number
  readonly skippedIncomplete: number
  readonly patientsRelinked: number
  readonly visitsRelinked: number
  readonly driftDetected: boolean
}

/**
 * Monotonically advance `cdr_intake_sync_state.submissions_updated_through`
 * ONLY after a complete non-aborted sync pass (Bob item 4).
 */
export async function advanceIntakeSyncWatermark(
  dataSource: DataSource,
  input: {
    readonly orgId: number
    readonly runId: string
    readonly updatedThrough: Date | null
    readonly syncedAt: Date
  },
): Promise<void> {
  await dataSource.query(
    `
    INSERT INTO cdr_intake_sync_state (
      org_id, submissions_updated_through, last_run_id, last_synced_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      submissions_updated_through = CASE
        WHEN VALUES(submissions_updated_through) IS NULL THEN submissions_updated_through
        WHEN submissions_updated_through IS NULL THEN VALUES(submissions_updated_through)
        WHEN VALUES(submissions_updated_through) > submissions_updated_through
          THEN VALUES(submissions_updated_through)
        ELSE submissions_updated_through
      END,
      last_run_id = VALUES(last_run_id),
      last_synced_at = VALUES(last_synced_at),
      updated_at = VALUES(updated_at)
    `,
    [input.orgId, input.updatedThrough, input.runId, input.syncedAt, input.syncedAt],
  )
}

/**
 * Sync completed Suno intake form submissions for one practice.
 *
 * Shared by both scheduled/attended harvest (`CdrHarvestService`) and the
 * dedicated visit-day intake lane (`visitDayIntakePull.ts`).
 *
 * - Deactivated or missing assignment makes ZERO Suno calls (`FLO221P-1`).
 * - Completed submissions only (`Q221-F5`).
 * - Short per-submission transaction with `canonical_answers_sha256` dedup (Bob items 1 & 4).
 * - Non-PHI drift detection (`BH221P-2`).
 * - Bounded unlinked retry (Bob L2 + `FLO221P2-1`).
 */
export async function syncOrgIntakeSubmissions(input: {
  readonly dataSource: DataSource
  readonly orgId: number
  readonly runId: string
  readonly client: IntakeSyncClient
  readonly mode?: 'incremental' | 'full'
  readonly retryBatchLimit?: number
  readonly nowFn?: () => Date
  readonly signal?: AbortSignal
  readonly onHeartbeat?: () => Promise<void>
}): Promise<SyncOrgIntakeSubmissionsResult> {
  const nowFn = input.nowFn ?? (() => new Date())
  const assignment = await input.dataSource.getRepository(CdrIntakeFormAssignment).findOne({
    where: { orgId: input.orgId, deletedAt: IsNull() },
  })
  if (assignment == null || assignment.activeMappingVersionId == null) {
    return {
      skipped: true,
      seen: 0,
      created: 0,
      unchanged: 0,
      skippedIncomplete: 0,
      patientsRelinked: 0,
      visitsRelinked: 0,
      driftDetected: false,
    }
  }

  const mapping = await input.dataSource.getRepository(CdrIntakeMappingVersion).findOne({
    where: { id: assignment.activeMappingVersionId, orgId: input.orgId },
  })
  if (mapping == null) {
    return {
      skipped: true,
      seen: 0,
      created: 0,
      unchanged: 0,
      skippedIncomplete: 0,
      patientsRelinked: 0,
      visitsRelinked: 0,
      driftDetected: false,
    }
  }

  const syncState = await input.dataSource.getRepository(CdrIntakeSyncState).findOne({
    where: { orgId: input.orgId },
  })
  const updatedSince =
    input.mode === 'full' ? undefined : (syncState?.submissionsUpdatedThrough ?? undefined)

  const templateSchema = resolveIntakeRenderTemplate(
    mapping.definitionSlug,
    mapping.definitionVersion,
  )

  let seen = 0
  let created = 0
  let unchanged = 0
  let skippedIncomplete = 0
  let maxUpdatedAt: Date | null = null
  const completedSubmissions: ParsedSunoIntakeSubmission[] = []

  for await (const rawPayload of input.client.listIntakeFormSubmissions(assignment.sunoFormId, {
    updatedSince,
  })) {
    throwIfHarvestSignalAborted(input.signal)
    seen++

    const parsed = parseSunoIntakeSubmission(rawPayload, assignment.sunoFormId)
    if (parsed.kind !== 'completed') {
      skippedIncomplete++
      continue
    }

    const submission = parsed.submission
    completedSubmissions.push(submission)
    if (maxUpdatedAt == null || submission.updatedAt.getTime() > maxUpdatedAt.getTime()) {
      maxUpdatedAt = submission.updatedAt
    }

    const projected = projectIntakeSubmission({
      submission,
      mapping,
      templateSchema,
    })

    const writeResult = await writeIntakeSubmissionSnapshot(input.dataSource, {
      orgId: input.orgId,
      assignmentId: assignment.id,
      mappingVersionId: mapping.id,
      definitionSlug: mapping.definitionSlug,
      definitionVersion: mapping.definitionVersion,
      runId: input.runId,
      rawPayload,
      submission,
      projected,
      now: nowFn(),
    })

    if (writeResult.outcome === 'created') created++
    else unchanged++

    if (input.onHeartbeat != null && seen % 10 === 0) {
      await input.onHeartbeat()
    }
  }

  throwIfHarvestSignalAborted(input.signal)

  let driftDetected = false
  if (completedSubmissions.length > 0) {
    const drift = detectIntakeDrift({
      mapping,
      submissions: completedSubmissions,
    })
    if (drift.hasDrift) {
      driftDetected = true
      const detectedAt = nowFn()
      await input.dataSource.getRepository(CdrIntakeDriftEvent).insert({
        slug: generateSlug(),
        orgId: input.orgId,
        assignmentId: assignment.id,
        mappingVersionId: mapping.id,
        ingestionRunId: input.runId,
        submissionsCheckedCount: drift.submissionsCheckedCount,
        driftedSubmissionsCount: drift.driftedSubmissionsCount,
        unknownQuestionIdsJson: drift.unknownQuestionIds,
        missingQuestionIdsJson: drift.missingQuestionIds,
        changedOptionQuestionIdsJson: drift.changedOptionQuestionIds,
        detectedAt,
      })
      await input.dataSource.getRepository(CdrIntakeFormAssignment).update(assignment.id, {
        lastDriftDetectedAt: detectedAt,
      })
    }
  }

  const retryResult = await retryUnlinkedIntakeSnapshots(input.dataSource, {
    orgId: input.orgId,
    now: nowFn(),
    batchLimit: input.retryBatchLimit ?? RETRY_UNLINKED_BATCH_LIMIT_SCHEDULED,
  })

  // Advance watermark strictly after the full pass succeeded without abort (Bob item 4)
  await advanceIntakeSyncWatermark(input.dataSource, {
    orgId: input.orgId,
    runId: input.runId,
    updatedThrough: maxUpdatedAt,
    syncedAt: nowFn(),
  })

  return {
    skipped: false,
    seen,
    created,
    unchanged,
    skippedIncomplete,
    patientsRelinked: retryResult.patientsLinked,
    visitsRelinked: retryResult.visitsLinked,
    driftDetected,
  }
}
