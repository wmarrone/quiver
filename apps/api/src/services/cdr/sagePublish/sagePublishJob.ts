import { unlink } from 'node:fs/promises'
import { Readable } from 'node:stream'
import {
  SAGE_BILLING_KINDS,
  sageOutboundS3Key,
  type SageBillingKind,
} from '@quiver/types'
import type { DataSource } from 'typeorm'
import { SageExportPublish } from '../../../entities/SageExportPublish'
import type { SunoSplitObjectStore } from '../sunoSplit/sunoSplitPorts'
import {
  assertSageOutboundPut,
  concatPracticeSlices,
  putConcatenatedOutbound,
  SageHeaderMismatchError,
  SageSplitGoneError,
} from './sagePublishConcat'
import {
  includedSlicesFromOkDrops,
  lastOkFingerprint,
  latestOkDropPerNightKind,
  loadOkBillingDrops,
  loadPublishablePracticeIds,
  nightKeyForPublishDrop,
  nightKeysFromOkBillingDrops,
  sagePublishFingerprint,
  type IncludedSlice,
  type OkDropForPublish,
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
  headerLine?: string | null
  headerNewline?: '\n' | '\r\n' | null
}): Promise<SagePublishKindOutcome> {
  const uniqueSlices = [
    ...new Map(opts.slices.map((s) => [s.splitS3Key, s])).values(),
  ].sort((a, b) => a.splitS3Key.localeCompare(b.splitS3Key))
  const keys = uniqueSlices.map((s) => s.splitS3Key)
  const fingerprint = sagePublishFingerprint({
    splitKeys: keys,
    headerLine: opts.headerLine,
    headerNewline: opts.headerNewline,
  })
  if (fingerprint == null) {
    return { nightKey: opts.nightKey, kind: opts.kind, action: 'skipped_empty' }
  }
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
    if (keys.length === 0) {
      const body = `${opts.headerLine}${opts.headerNewline}`
      const buf = Buffer.from(body, 'utf8')
      assertSageOutboundPut(outboundKey)
      await opts.store.putObject(outboundKey, Readable.from(buf), buf.length)
      return {
        nightKey: opts.nightKey,
        kind: opts.kind,
        action: 'put',
        outboundKey,
        rowCount: 0,
      }
    }
    const concat = await concatPracticeSlices({
      store: opts.store,
      slices: uniqueSlices.map((s) => ({
        splitS3Key: s.splitS3Key,
        sunoPracticeId: s.sunoPracticeId,
      })),
    })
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

function latestByNightKind(
  drops: readonly OkDropForPublish[],
  now: Date,
): Map<string, OkDropForPublish> {
  const map = new Map<string, OkDropForPublish>()
  for (const drop of latestOkDropPerNightKind(drops, now)) {
    const nightKey = nightKeyForPublishDrop(drop)
    if (nightKey == null) continue
    map.set(`${nightKey}:${drop.kind}`, drop)
  }
  return map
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
  const drops = await loadOkBillingDrops(opts.dataSource, now)
  const slices = includedSlicesFromOkDrops(drops, now, practiceIds)
  const grouped = groupSlices(slices)
  const latest = latestByNightKind(drops, now)
  const outcomes: SagePublishKindOutcome[] = []
  const nights = nightKeysFromOkBillingDrops(drops, now)
  for (const nightKey of nights) {
    if (opts.shouldStop?.() === true) break
    for (const kind of SAGE_BILLING_KINDS) {
      if (opts.shouldStop?.() === true) break
      const drop = latest.get(`${nightKey}:${kind}`)
      if (drop == null) {
        outcomes.push({ nightKey, kind, action: 'skipped_empty' })
        continue
      }
      const kindSlices = grouped.get(nightKey)?.get(kind) ?? []
      const previous = await lastOkFingerprint(opts.dataSource, nightKey, kind)
      const outcome = await publishNightKind({
        store: opts.store,
        slices: kindSlices,
        nightKey,
        kind,
        previousFingerprint: previous,
        headerLine: drop.headerLine ?? null,
        headerNewline: drop.headerNewline ?? null,
      })
      outcomes.push(outcome)
      if (outcome.action === 'put' || outcome.action === 'failed') {
        const sourceFingerprint = sagePublishFingerprint({
          splitKeys: [...new Set(kindSlices.map((s) => s.splitS3Key))].sort(),
          headerLine: drop.headerLine,
          headerNewline: drop.headerNewline,
        })
        if (sourceFingerprint == null) continue
        await opts.dataSource.getRepository(SageExportPublish).save(
          opts.dataSource.getRepository(SageExportPublish).create({
            nightKey,
            kind,
            outboundKey: outcome.outboundKey ?? sageOutboundS3Key({ kind, nightKey }),
            sourceFingerprint,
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
