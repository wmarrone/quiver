import type { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm'
import { coerceRecordStamp, mergeEqualTrust } from './mergeEqualTrust'
import type { MergeChannel, MissingTPolicy } from './mergeEqualTrust'
import { PATIENT_OWNERSHIP, type DualWrittenEntity } from './ownershipMap'

/**
 * Columns a Suno patient upsert must not write. EXCLUDE entries in
 * `PATIENT_OWNERSHIP` are the source of truth. `noahPatientGuid` is API-class
 * there and is still denied, because only the lifecycle writer stamps it.
 */
const PATIENT_LIFECYCLE_KEYS = new Set(
  Object.entries(PATIENT_OWNERSHIP)
    .filter(
      ([key, entry]) =>
        (entry.klass === 'exclude' && key.startsWith('noah')) || key === 'noahPatientGuid',
    )
    .map(([key]) => key),
)

export async function applyDualWrittenFact<T extends ObjectLiteral>(opts: {
  manager: EntityManager
  entity: EntityTarget<T>
  dual: DualWrittenEntity
  orgId: number
  ehrSystem: number
  existing: T | null
  incoming: Partial<T> & { ehrId?: string | null }
  captureId: string
  channel: MergeChannel
  onMissingT?: MissingTPolicy
  /**
   * App-derived columns applied after the channel merge, on both insert and
   * update. Not called when the merge skips the row.
   */
  derive?: (row: T) => Partial<T> | Promise<Partial<T>>
}): Promise<{ isNew: boolean; id: string | number | null }> {
  const incomingT = coerceRecordStamp(
    (opts.incoming as { ehrUpdatedAt?: Date | null }).ehrUpdatedAt,
  )
  const merged = mergeEqualTrust({
    entity: opts.dual,
    existing: opts.existing as Record<string, unknown> | null,
    incoming: opts.incoming as Record<string, unknown>,
    channel: opts.channel,
    incomingT,
    onMissingT: opts.onMissingT,
  })
  const repo = opts.manager.getRepository(opts.entity)
  if (merged.outcome === 'skipped') {
    const skippedId =
      opts.existing != null ? (opts.existing as unknown as { id: string | number }).id : null
    return { isNew: false, id: skippedId }
  }
  if (opts.existing != null) {
    if (opts.dual === 'patient') {
      const patch: Record<string, unknown> = {
        ...merged.patch,
        sourceCaptureId: opts.captureId,
      }
      if (opts.derive != null) {
        Object.assign(patch, await opts.derive(opts.existing))
      }
      for (const key of PATIENT_LIFECYCLE_KEYS) delete patch[key]
      const id = (opts.existing as unknown as { id: string | number }).id
      await repo.update({ id } as never, patch as never)
      return { isNew: false, id }
    }
    Object.assign(opts.existing, merged.patch, {
      orgId: opts.orgId,
      ehrSystem: opts.ehrSystem,
      sourceCaptureId: opts.captureId,
    })
    if (opts.derive != null) {
      Object.assign(opts.existing, await opts.derive(opts.existing))
    }
    const saved = await repo.save(opts.existing)
    const row = (Array.isArray(saved) ? saved[0]! : saved) as unknown as { id: string | number }
    return { isNew: false, id: row.id }
  }
  const createPatch = { ...merged.patch }
  if (opts.dual === 'patient') {
    for (const key of PATIENT_LIFECYCLE_KEYS) delete createPatch[key]
  }
  const created = repo.create({
    ...createPatch,
    orgId: opts.orgId,
    ehrSystem: opts.ehrSystem,
    ehrId: opts.incoming.ehrId,
    sourceCaptureId: opts.captureId,
  } as never) as unknown as T
  if (opts.derive != null) {
    Object.assign(created, await opts.derive(created))
  }
  const saved = await repo.save(created)
  const row = (Array.isArray(saved) ? saved[0]! : saved) as unknown as { id: string | number }
  return { isNew: true, id: row.id }
}
