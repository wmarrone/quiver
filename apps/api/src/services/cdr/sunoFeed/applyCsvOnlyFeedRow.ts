import type { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm'
import { SUNO_CSV_ONLY_FEED_CAPTURE_KINDS, type SunoCsvOnlyFeedCaptureKind } from '@quiver/types'
import { upsertCdrSourceCapture } from '../CdrCaptureUpsert'

/** Assign only keys present on the incoming partial. CSV-only billing facts. */
export async function applyCsvOnlyFeedRow<T extends ObjectLiteral>(opts: {
  manager: EntityManager
  entity: EntityTarget<T>
  captureKind: SunoCsvOnlyFeedCaptureKind
  orgId: number
  ehrSystem: number
  runId: string
  ehrId: string
  hash: { hex: string; hashVersion: number }
  rawPayload: Record<string, string>
  incoming: Partial<T> & { ehrId?: string | null }
}): Promise<{ wasNewCapture: boolean; applied: boolean }> {
  if (!(SUNO_CSV_ONLY_FEED_CAPTURE_KINDS as readonly string[]).includes(opts.captureKind)) {
    throw new Error(`suno-feed: unknown csv-only capture kind=${opts.captureKind}`)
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
  const present = Object.fromEntries(
    Object.entries(opts.incoming as Record<string, unknown>).filter(([, v]) => v !== undefined),
  )
  if (existing != null) {
    Object.assign(existing, present, {
      orgId: opts.orgId,
      ehrSystem: opts.ehrSystem,
      sourceCaptureId: capture.captureId,
    })
    await repo.save(existing)
    return { wasNewCapture: true, applied: true }
  }
  const created = repo.create({
    ...present,
    orgId: opts.orgId,
    ehrSystem: opts.ehrSystem,
    ehrId: opts.ehrId,
    sourceCaptureId: capture.captureId,
  } as never)
  await repo.save(created)
  return { wasNewCapture: true, applied: true }
}
