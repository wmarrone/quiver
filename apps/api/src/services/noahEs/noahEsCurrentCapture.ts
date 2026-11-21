import { IsNull, type EntityManager } from 'typeorm'
import type { NoahParseRejection } from '@quiver/types'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import {
  upsertCdrSourceCapture,
  type UpsertCaptureInput,
  type UpsertCaptureResult,
} from '../cdr/CdrCaptureUpsert'

export type NoahEsCaptureWrite = UpsertCaptureResult & { keptPriorPayload: boolean }

/** The kept row holds this many of the most recent distinct rejections. */
export const NOAH_ES_KEPT_REJECTIONS_MAX = 5

/**
 * A refused capture stores no raw payload. When a current row already holds a
 * payload, that row stays current and keeps its bytes. The refusal is recorded
 * on it, and the new hash is kept only so a repeat does not alarm again.
 */
export async function placeNoahEsCapture(
  manager: EntityManager,
  input: UpsertCaptureInput & { refused: boolean },
): Promise<NoahEsCaptureWrite> {
  const prior = input.refused ? await findCurrentCapture(manager, input) : null
  const written = await upsertCdrSourceCapture(manager, {
    orgId: input.orgId,
    ehrSystem: input.ehrSystem,
    ehrRecordKind: input.ehrRecordKind,
    ehrRecordId: input.ehrRecordId,
    payloadHash: input.payloadHash,
    hashVersion: input.hashVersion,
    rawPayload: input.refused ? null : input.rawPayload,
    omittedPaths: input.omittedPaths,
    parseRejections: input.parseRejections,
    runId: input.runId,
    restoreCurrentPayload: !input.refused,
  })
  const slug = written.slug ?? written.captureId
  if (prior != null && prior.id !== written.captureId) {
    await manager.query(
      `
      UPDATE cdr_source_capture
      SET raw_payload = NULL,
          superseded_at = CURRENT_TIMESTAMP(3),
          updated_at = CURRENT_TIMESTAMP(3)
      WHERE id = ?
      `,
      [written.captureId],
    )
    const merged = mergeRejections(prior.parseRejectionsJson, input.parseRejections ?? [])
    await manager.query(
      `
      UPDATE cdr_source_capture
      SET parse_rejections_json = CAST(? AS JSON),
          updated_at = CURRENT_TIMESTAMP(3)
      WHERE id = ?
      `,
      [JSON.stringify(merged), prior.id],
    )
    return {
      captureId: prior.id,
      wasNew: written.wasNew,
      slug: prior.slug != null && prior.slug.length > 0 ? prior.slug : slug,
      keptPriorPayload: true,
    }
  }
  return { captureId: written.captureId, wasNew: written.wasNew, slug, keptPriorPayload: false }
}

async function findCurrentCapture(
  manager: EntityManager,
  input: UpsertCaptureInput,
): Promise<CdrSourceCapture | null> {
  const repo = manager.getRepository(CdrSourceCapture) as {
    findOne?: (options: unknown) => Promise<CdrSourceCapture | null>
  }
  if (typeof repo.findOne !== 'function') return null
  return repo.findOne({
    where: {
      orgId: input.orgId,
      ehrSystem: input.ehrSystem,
      ehrRecordKind: input.ehrRecordKind,
      ehrRecordId: input.ehrRecordId ?? undefined,
      supersededAt: IsNull(),
    },
  })
}

/** Distinct rejections in arrival order, trimmed to the most recent few. */
export function mergeRejections(
  existing: readonly NoahParseRejection[] | null,
  incoming: readonly NoahParseRejection[],
): NoahParseRejection[] {
  const merged = [...(existing ?? [])]
  for (const rejection of incoming) {
    const seen = merged.some(
      (row) => row.reason === rejection.reason && row.byteSize === rejection.byteSize,
    )
    if (!seen) {
      merged.push({
        status: 'parse_rejected',
        reason: rejection.reason,
        byteSize: rejection.byteSize,
      })
    }
  }
  return merged.slice(-NOAH_ES_KEPT_REJECTIONS_MAX)
}
