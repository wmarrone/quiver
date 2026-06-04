import type { EntityManager, QueryResult } from 'typeorm'
import { generateSlug } from '@quiver/types'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'

export type UpsertCaptureInput = {
  orgId: number
  ehrSystem: number
  ehrRecordKind: string
  ehrRecordId: string | null
  payloadHash: string
  hashVersion: number
  rawPayload: unknown
  runId: string
}

export type UpsertCaptureResult = {
  captureId: string
  wasNew: boolean
}

/**
 * Upserts a `cdr_source_capture` row on the dedup key. Returns whether a new row was created.
 */
export async function upsertCdrSourceCapture(
  manager: EntityManager,
  input: UpsertCaptureInput,
): Promise<UpsertCaptureResult> {
  const now = new Date()
  const rawJson = JSON.stringify(input.rawPayload)

  const result: QueryResult = await manager.query(
    `
    INSERT INTO cdr_source_capture (
      org_id, slug, first_run_id, last_run_id, ehr_system, ehr_record_kind, ehr_record_id,
      payload_hash, hash_version, raw_payload, first_seen_at, last_seen_at, seen_count,
      created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), ?, ?, 1, ?, ?)
    ON DUPLICATE KEY UPDATE
      last_seen_at = VALUES(last_seen_at),
      last_run_id = VALUES(last_run_id),
      seen_count = seen_count + 1,
      updated_at = VALUES(updated_at)
    `,
    [
      input.orgId,
      generateSlug(),
      input.runId,
      input.runId,
      input.ehrSystem,
      input.ehrRecordKind,
      input.ehrRecordId,
      input.payloadHash,
      input.hashVersion,
      rawJson,
      now,
      now,
      now,
      now,
    ],
  )

  const affectedRows =
    typeof result.affected === 'number'
      ? result.affected
      : ((result as { affectedRows?: number }).affectedRows ?? 0)
  const wasNew = affectedRows === 1

  let captureId: string
  if (wasNew) {
    const insertId =
      (result as { insertId?: number }).insertId ??
      (result.raw as { insertId?: number } | undefined)?.insertId
    if (insertId == null) {
      throw new Error('Capture insert did not return insertId')
    }
    captureId = String(insertId)
  } else {
    const row = await manager.getRepository(CdrSourceCapture).findOne({
      where: {
        orgId: input.orgId,
        ehrSystem: input.ehrSystem,
        ehrRecordKind: input.ehrRecordKind,
        ehrRecordId: input.ehrRecordId ?? undefined,
        hashVersion: input.hashVersion,
        payloadHash: input.payloadHash,
      },
      select: ['id'],
    })
    if (row == null) {
      throw new Error('Capture upsert succeeded but row not found')
    }
    captureId = row.id
  }

  return { captureId, wasNew }
}
