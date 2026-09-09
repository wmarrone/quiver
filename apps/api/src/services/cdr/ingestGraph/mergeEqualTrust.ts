import {
  channelOwnedClass,
  columnsOfClass,
  type DualWrittenEntity,
} from './ownershipMap'

export type MergeChannel = 'api' | 'csv' | 'ui_report'

export type MissingTPolicy = 'fail-loud' | 'skip'

export type TripletStamps = {
  csvSourceUpdatedAt: Date | null
  apiSourceUpdatedAt: Date | null
  sharedFieldsSourceUpdatedAt: Date | null
}

export type MergeEqualTrustParams = {
  entity: DualWrittenEntity
  existing: Record<string, unknown> | null
  incoming: Record<string, unknown>
  channel: MergeChannel
  incomingT: Date | null
  /** API list/detail default is fail-loud. Only visit/policy nested hydrate passes skip. */
  onMissingT?: MissingTPolicy
}

export type MergeEqualTrustResult =
  | { outcome: 'applied'; patch: Record<string, unknown> }
  | { outcome: 'skipped' }

/** TypeORM usually hydrates Date; a string datetime must not look like a null stamp. */
export function coerceRecordStamp(v: unknown): Date | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v
  if (typeof v === 'string' && v.length > 0) {
    const d = new Date(v)
    return Number.isNaN(d.getTime()) ? null : d
  }
  return null
}

function readStamp(existing: Record<string, unknown> | null, key: keyof TripletStamps): Date | null {
  return coerceRecordStamp(existing?.[key])
}

function compareInstants(a: Date, b: Date | null): boolean {
  if (b == null) return true
  return a.getTime() >= b.getTime()
}

function copyKeys(
  dest: Record<string, unknown>,
  incoming: Record<string, unknown>,
  keys: readonly string[],
  mode: 'always' | 'fill-null' | 'if-present',
): void {
  for (const key of keys) {
    if (mode === 'if-present' && !(key in incoming)) continue
    const value = incoming[key]
    if (mode === 'fill-null') {
      if (value != null) dest[key] = value
      continue
    }
    if (mode === 'if-present' && value === undefined) continue
    if (key in incoming) dest[key] = value
  }
}

function applyChannelOwned(
  dest: Record<string, unknown>,
  incoming: Record<string, unknown>,
  entity: DualWrittenEntity,
  channel: MergeChannel,
): void {
  const owned = columnsOfClass(entity, channelOwnedClass(channel))
  copyKeys(dest, incoming, owned, 'if-present')
}

function applyIdentityAndProvenance(
  dest: Record<string, unknown>,
  incoming: Record<string, unknown>,
  entity: DualWrittenEntity,
): void {
  copyKeys(dest, incoming, columnsOfClass(entity, 'identityRequired'), 'if-present')
  copyKeys(dest, incoming, columnsOfClass(entity, 'identityFillNull'), 'fill-null')
  copyKeys(dest, incoming, columnsOfClass(entity, 'provenance'), 'if-present')
}

function applyShared(
  dest: Record<string, unknown>,
  incoming: Record<string, unknown>,
  entity: DualWrittenEntity,
): void {
  copyKeys(dest, incoming, columnsOfClass(entity, 'shared'), 'if-present')
}

function applyUiReportUndelete(dest: Record<string, unknown>, incoming: Record<string, unknown>): void {
  if ('deactivatedAt' in incoming) {
    dest.deactivatedAt = incoming.deactivatedAt
  }
}

/**
 * Equal-trust timestamp merge for patient / visit / line_item.
 * The helper always merges when invoked; callers decide skip-on-replay.
 */
export function mergeEqualTrust(params: MergeEqualTrustParams): MergeEqualTrustResult {
  const { entity, existing, incoming, channel } = params
  const incomingT = coerceRecordStamp(params.incomingT)
  const onMissingT = params.onMissingT ?? 'fail-loud'

  if (channel === 'ui_report') {
    const patch: Record<string, unknown> = {}
    applyChannelOwned(patch, incoming, entity, channel)
    applyShared(patch, incoming, entity)
    applyIdentityAndProvenance(patch, incoming, entity)
    applyUiReportUndelete(patch, incoming)
    return { outcome: 'applied', patch }
  }

  if (incomingT == null) {
    if (channel === 'api' && onMissingT === 'skip') {
      return { outcome: 'skipped' }
    }
    throw new Error(`mergeEqualTrust: missing record stamp T for channel=${channel} entity=${entity}`)
  }

  const patch: Record<string, unknown> = {}
  applyChannelOwned(patch, incoming, entity, channel)
  applyIdentityAndProvenance(patch, incoming, entity)

  const existingSharedStamp = readStamp(existing, 'sharedFieldsSourceUpdatedAt')
  const applySharedFields = compareInstants(incomingT, existingSharedStamp)
  const sharedKeysPresent = columnsOfClass(entity, 'shared').some(
    (key) => key in incoming && incoming[key] !== undefined,
  )
  if (applySharedFields && sharedKeysPresent) {
    applyShared(patch, incoming, entity)
    patch.sharedFieldsSourceUpdatedAt = incomingT
  }

  if (channel === 'api') {
    patch.apiSourceUpdatedAt = incomingT
  } else if (channel === 'csv') {
    patch.csvSourceUpdatedAt = incomingT
  }

  return { outcome: 'applied', patch }
}
