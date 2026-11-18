import type { EntityManager, QueryResult } from 'typeorm'
import { generateSlug, type NoahParseRejection } from '@quiver/types'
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
  /** Key names only. Null means nothing was dropped. */
  omittedPaths?: readonly string[] | null
  /** Reason and byte size only. The payload hash is not stored here. */
  parseRejections?: readonly NoahParseRejection[] | null
  /**
   * NOAH ES only. A repeat of an earlier payload must become current again:
   * restore the bytes and clear superseded_at. Suno and KB leave those columns alone.
   */
  restoreCurrentPayload?: boolean
}

export type UpsertCaptureResult = {
  captureId: string
  wasNew: boolean
  /** Public capture handle. Callers that predate the slug field may omit it. */
  slug?: string
}

/**
 * Upserts a `cdr_source_capture` row on the dedup key. Returns whether a new row was created.
 */
export async function upsertCdrSourceCapture(
  manager: EntityManager,
  input: UpsertCaptureInput,
): Promise<UpsertCaptureResult> {
  const now = new Date()
  const rawJson = input.rawPayload === null ? null : JSON.stringify(input.rawPayload)
  const omitted =
    input.omittedPaths != null && input.omittedPaths.length > 0
      ? JSON.stringify(input.omittedPaths)
      : null
  const parseRejections =
    input.parseRejections != null && input.parseRejections.length > 0
      ? JSON.stringify(
          input.parseRejections.map((rejection) => ({
            status: 'parse_rejected' as const,
            reason: rejection.reason,
            byteSize: rejection.byteSize,
          })),
        )
      : null

  const result: QueryResult = await manager.query(
    `
    INSERT INTO cdr_source_capture (
      org_id, slug, first_run_id, last_run_id, ehr_system, ehr_record_kind, ehr_record_id,
      payload_hash, hash_version, raw_payload, omitted_paths_json, parse_rejections_json,
      first_seen_at, last_seen_at,
      seen_count, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), CAST(? AS JSON), CAST(? AS JSON), ?, ?, 1, ?, ?)
    ON DUPLICATE KEY UPDATE
      last_seen_at = VALUES(last_seen_at),
      last_run_id = VALUES(last_run_id),
      seen_count = seen_count + 1,
      updated_at = VALUES(updated_at)
      ${
        input.restoreCurrentPayload
          ? ', raw_payload = VALUES(raw_payload), superseded_at = NULL, omitted_paths_json = VALUES(omitted_paths_json), parse_rejections_json = VALUES(parse_rejections_json)'
          : ''
      }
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
      omitted,
      parseRejections,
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

  return { captureId, wasNew, slug: await readCaptureSlug(manager, captureId) }
}

async function readCaptureSlug(manager: EntityManager, captureId: string): Promise<string> {
  const repo = manager.getRepository(CdrSourceCapture) as {
    findOne?: (options: unknown) => Promise<{ slug?: string } | null>
  }
  if (typeof repo.findOne !== 'function') return captureId
  const row = await repo.findOne({ where: { id: captureId }, select: ['slug'] })
  return row?.slug && row.slug.length > 0 ? row.slug : captureId
}

/**
 * NOAH ES only. After the new capture and its projection commit, older copies
 * of the same record lose their raw payload. Suno and KB rows use another system.
 */
export async function supersedePriorNoahEsCaptures(
  manager: EntityManager,
  input: {
    orgId: number
    ehrSystem: number
    ehrRecordKind: string
    ehrRecordId: string
    keepCaptureId: string
  },
): Promise<void> {
  await manager.query(
    `
    UPDATE cdr_source_capture
    SET raw_payload = NULL,
        superseded_at = CURRENT_TIMESTAMP(3),
        updated_at = CURRENT_TIMESTAMP(3)
    WHERE org_id = ?
      AND ehr_system = ?
      AND ehr_record_kind = ?
      AND ehr_record_id = ?
      AND id <> ?
      AND superseded_at IS NULL
    `,
    [input.orgId, input.ehrSystem, input.ehrRecordKind, input.ehrRecordId, input.keepCaptureId],
  )
}
