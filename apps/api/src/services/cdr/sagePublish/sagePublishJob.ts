import { unlink } from 'node:fs/promises'
import {
  SAGE_BILLING_KINDS,
  sageOutboundS3Key,
  type SageBillingKind,
} from '@quiver/types'
import type { DataSource } from 'typeorm'
import { SageExportPublish } from '../../../entities/SageExportPublish'
import type { SunoSplitObjectStore } from '../sunoSplit/sunoSplitPorts'
import {
  concatPracticeSlices,
  putConcatenatedOutbound,
  SageHeaderMismatchError,
  SageSplitGoneError,
} from './sagePublishConcat'
import {
  lastOkFingerprint,
  loadIncludedSlices,
  loadPublishablePracticeIds,
  sourceSetFingerprint,
  type IncludedSlice,
} from './sagePublishInclusion'

export type SagePublishKindOutcome = {
  nightKey: string
  kind: SageBillingKind
  action: 'skipped_empty' | 'skipped_fingerprint' | 'put' | 'failed'
  outboundKey?: string
  rowCount?: number
  reason?: string
}

export function groupSlices(
  slices: readonly IncludedSlice[],
): Map<string, Map<SageBillingKind, IncludedSlice[]>> {
  const byNight = new Map<string, Map<SageBillingKind, IncludedSlice[]>>()
  for (const slice of slices) {
    let kinds = byNight.get(slice.nightKey)
    if (kinds == null) {
      kinds = new Map()
      byNight.set(slice.nightKey, kinds)
    }
    const list = kinds.get(slice.kind) ?? []
    list.push(slice)
    kinds.set(slice.kind, list)
  }
  return byNight
}

export async function publishNightKind(opts: {
  store: SunoSplitObjectStore
  slices: readonly IncludedSlice[]
  nightKey: string
  kind: SageBillingKind
  previousFingerprint: string | null
}): Promise<SagePublishKindOutcome> {
  if (opts.slices.length === 0) {
    return { nightKey: opts.nightKey, kind: opts.kind, action: 'skipped_empty' }
  }
  const keys = [...new Set(opts.slices.map((s) => s.splitS3Key))].sort()
  const fingerprint = sourceSetFingerprint(keys)
  const outboundKey = sageOutboundS3Key({ kind: opts.kind, nightKey: opts.nightKey })
  if (opts.previousFingerprint === fingerprint) {
    return {
      nightKey: opts.nightKey,
      kind: opts.kind,
      action: 'skipped_fingerprint',
      outboundKey,
    }
  }
  try {
    const concat = await concatPracticeSlices({ store: opts.store, splitKeys: keys })
    try {
      await putConcatenatedOutbound({
        store: opts.store,
        outboundKey,
        tempPath: concat.tempPath,
        bytes: concat.bytes,
      })
    } finally {
      await unlink(concat.tempPath).catch(() => undefined)
    }
    return {
      nightKey: opts.nightKey,
      kind: opts.kind,
      action: 'put',
      outboundKey,
      rowCount: concat.rowCount,
    }
  } catch (err) {
    const reason =
      err instanceof SageHeaderMismatchError || err instanceof SageSplitGoneError
        ? err.message
        : err instanceof Error
          ? err.message
          : 'unknown'
    console.error(`[sage-publish] failed night=${opts.nightKey} kind=${opts.kind} ${reason}`)
    return {
      nightKey: opts.nightKey,
      kind: opts.kind,
      action: 'failed',
      outboundKey,
      reason,
    }
  }
}

export async function runSagePublishJob(opts: {
  dataSource: DataSource
  store: SunoSplitObjectStore
  now?: Date
  shouldStop?: () => boolean
}): Promise<{ outcomes: SagePublishKindOutcome[] }> {
  const now = opts.now ?? new Date()
  const practiceIds = await loadPublishablePracticeIds(opts.dataSource)
  if (practiceIds.size === 0) {
    return { outcomes: [] }
  }
  const slices = await loadIncludedSlices(opts.dataSource, now, practiceIds)
  const grouped = groupSlices(slices)
  const outcomes: SagePublishKindOutcome[] = []
  const nights = [...grouped.keys()].sort()
  for (const nightKey of nights) {
    if (opts.shouldStop?.() === true) break
    const kinds = grouped.get(nightKey)!
    for (const kind of SAGE_BILLING_KINDS) {
      if (opts.shouldStop?.() === true) break
      const kindSlices = kinds.get(kind) ?? []
      if (kindSlices.length === 0) {
        outcomes.push({ nightKey, kind, action: 'skipped_empty' })
        continue
      }
      const previous = await lastOkFingerprint(opts.dataSource, nightKey, kind)
      const outcome = await publishNightKind({
        store: opts.store,
        slices: kindSlices,
        nightKey,
        kind,
        previousFingerprint: previous,
      })
      outcomes.push(outcome)
      if (outcome.action === 'put' || outcome.action === 'failed') {
        await opts.dataSource.getRepository(SageExportPublish).save(
          opts.dataSource.getRepository(SageExportPublish).create({
            nightKey,
            kind,
            outboundKey: outcome.outboundKey ?? sageOutboundS3Key({ kind, nightKey }),
            sourceFingerprint: sourceSetFingerprint(
              [...new Set(kindSlices.map((s) => s.splitS3Key))].sort(),
            ),
            rowCount: outcome.rowCount ?? 0,
            publishedAt: now,
            status: outcome.action === 'put' ? 'ok' : 'failed',
          }),
        )
      }
    }
  }
  return { outcomes }
}
