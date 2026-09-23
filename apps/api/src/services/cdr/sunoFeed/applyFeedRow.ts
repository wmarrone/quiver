import type { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm'
import { SUNO_FEED_CAPTURE_KINDS, type SunoFeedCaptureKind } from '@quiver/types'
import { upsertCdrSourceCapture } from '../CdrCaptureUpsert'
import { applyDualWrittenFact } from '../ingestGraph/applyDualWrittenFact'
import type { DualWrittenEntity } from '../ingestGraph/ownershipMap'

export async function applyFeedRow<T extends ObjectLiteral>(opts: {
  manager: EntityManager
  entity: EntityTarget<T>
  dual: DualWrittenEntity
  captureKind: SunoFeedCaptureKind
  orgId: number
  ehrSystem: number
  runId: string
  ehrId: string
  hash: { hex: string; hashVersion: number }
  rawPayload: Record<string, string>
  incoming: Partial<T> & { ehrId?: string | null }
  derive?: (row: T) => Partial<T> | Promise<Partial<T>>
}): Promise<{ wasNewCapture: boolean; applied: boolean }> {
  if (!(SUNO_FEED_CAPTURE_KINDS as readonly string[]).includes(opts.captureKind)) {
    throw new Error(`suno-feed: unknown capture kind=${opts.captureKind}`)
  }
  const capture = await upsertCdrSourceCapture(opts.manager, {
    orgId: opts.orgId,
    ehrSystem: opts.ehrSystem,
    ehrRecordKind: opts.captureKind,
    ehrRecordId: opts.ehrId,
    payloadHash: opts.hash.hex,
    hashVersion: opts.hash.hashVersion,
    rawPayload: opts.rawPayload,
    runId: opts.runId,
  })
  if (!capture.wasNew) {
    return { wasNewCapture: false, applied: false }
  }
  const repo = opts.manager.getRepository(opts.entity)
  const existing = await repo.findOne({
    where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId: opts.ehrId } as object,
  })
  await applyDualWrittenFact({
    manager: opts.manager,
    entity: opts.entity,
    dual: opts.dual,
    orgId: opts.orgId,
    ehrSystem: opts.ehrSystem,
    existing,
    incoming: opts.incoming,
    captureId: capture.captureId,
    channel: 'csv',
    derive: opts.derive,
  })
  return { wasNewCapture: true, applied: true }
}
