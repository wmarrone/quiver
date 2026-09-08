import { createHash } from 'node:crypto'
import { In, IsNull, MoreThanOrEqual } from 'typeorm'
import type { DataSource } from 'typeorm'
import {
  EHR_SYSTEM_BY_KEY,
  SAGE_BILLING_KINDS,
  inboundListSince,
  isSageBillingKind,
  nightKeyFromDeliveryId,
  type SageBillingKind,
} from '@quiver/types'
import { CdrInboundDrop } from '../../../entities/CdrInboundDrop'
import { Org } from '../../../entities/Org'
import { SageExportAllowlistEntry } from '../../../entities/SageExportAllowlistEntry'
import { SageExportPublish } from '../../../entities/SageExportPublish'
import { publishableForOrg } from './sageExportAllowlistService'

const sunoEhr = EHR_SYSTEM_BY_KEY.get('suno')
if (sunoEhr == null) {
  throw new Error('EHR catalog is missing suno; cannot resolve Sage publish inclusion')
}
const SUNO_EHR_CODE = sunoEhr.code

export type IncludedSlice = {
  sunoPracticeId: string
  splitS3Key: string
  nightKey: string
  kind: SageBillingKind
}

export function sourceSetFingerprint(keys: readonly string[]): string {
  const sorted = [...keys].sort()
  return createHash('sha256').update(sorted.join('\n'), 'utf8').digest('hex')
}

/**
 * Skip-check and `sage_export_publish.source_fingerprint` share this helper.
 * Empty (0 allowlisted slices): hash header + terminator. Concat: today's key-set
 * hash so an allowlist add still Puts. Never `sha256("")` of an empty key set.
 */
export function sagePublishFingerprint(opts: {
  splitKeys: readonly string[]
  headerLine?: string | null
  headerNewline?: '\n' | '\r\n' | null
}): string | null {
  if (opts.splitKeys.length > 0) {
    return sourceSetFingerprint(opts.splitKeys)
  }
  if (opts.headerLine == null || opts.headerLine.length === 0 || opts.headerNewline == null) {
    return null
  }
  return createHash('sha256')
    .update(`${opts.headerLine}${opts.headerNewline}`, 'utf8')
    .digest('hex')
}

/** Same rolling cutoff as the split-log GET (`receivedAt >= inboundListSince`). */
export function receivedAtInListWindow(receivedAt: Date, now: Date): boolean {
  return receivedAt.getTime() >= inboundListSince(now).getTime()
}

export function nightKeyForPublishDrop(drop: {
  deliveryId: string | null
  receivedAt: Date
}): string | null {
  if (drop.deliveryId != null) {
    return nightKeyFromDeliveryId(drop.deliveryId)
  }
  return drop.receivedAt.toISOString().slice(0, 10)
}

export function publishablePracticeIdsFromListed(
  listed: ReadonlyArray<Pick<Org, 'ehrSystem' | 'ehrPracticeId'>>,
  claims: ReadonlyMap<string, number>,
): Set<string> {
  const ids = new Set<string>()
  for (const org of listed) {
    const { ehrPracticeId, publishable } = publishableForOrg(org, claims)
    if (publishable && ehrPracticeId != null) ids.add(ehrPracticeId)
  }
  return ids
}

export async function loadPublishablePracticeIds(dataSource: DataSource): Promise<Set<string>> {
  const entries = await dataSource.getRepository(SageExportAllowlistEntry).find({
    where: { deletedAt: IsNull() },
  })
  if (entries.length === 0) return new Set()

  const orgs = await dataSource.getRepository(Org).find({
    where: entries.map((e) => ({ id: e.orgId })),
  })
  const allSuno = await dataSource.getRepository(Org).find({
    where: { ehrSystem: SUNO_EHR_CODE },
    select: { id: true, ehrPracticeId: true },
  })
  const claims = new Map<string, number>()
  for (const org of allSuno) {
    if (org.ehrPracticeId == null || org.ehrPracticeId.length === 0) continue
    claims.set(org.ehrPracticeId, (claims.get(org.ehrPracticeId) ?? 0) + 1)
  }
  return publishablePracticeIdsFromListed(orgs, claims)
}

export type OkDropForPublish = {
  id?: number
  kind: string
  deliveryId: string | null
  receivedAt: Date
  headerLine?: string | null
  headerNewline?: '\n' | '\r\n' | null
  files?: ReadonlyArray<{
    status: string
    kind: string
    sunoPracticeId: string
    splitS3Key: string
  }>
}

function dropRecency(a: OkDropForPublish, b: OkDropForPublish): number {
  const dt = a.receivedAt.getTime() - b.receivedAt.getTime()
  if (dt !== 0) return dt
  return (a.id ?? 0) - (b.id ?? 0)
}

/** Latest `ok` parent per (nightKey, kind). A same-night repair is a new drop. */
export function latestOkDropPerNightKind(
  drops: ReadonlyArray<OkDropForPublish>,
  now: Date,
): OkDropForPublish[] {
  const best = new Map<string, OkDropForPublish>()
  for (const drop of drops) {
    if (!isSageBillingKind(drop.kind)) continue
    if (!receivedAtInListWindow(drop.receivedAt, now)) continue
    const nightKey = nightKeyForPublishDrop(drop)
    if (nightKey == null) continue
    const key = `${nightKey}:${drop.kind}`
    const prev = best.get(key)
    if (prev == null || dropRecency(drop, prev) > 0) {
      best.set(key, drop)
    }
  }
  return [...best.values()]
}

export function includedSlicesFromOkDrops(
  drops: ReadonlyArray<OkDropForPublish>,
  now: Date,
  practiceIds: ReadonlySet<string>,
): IncludedSlice[] {
  const out: IncludedSlice[] = []
  for (const drop of latestOkDropPerNightKind(drops, now)) {
    const nightKey = nightKeyForPublishDrop(drop)
    if (nightKey == null) continue
    if (!isSageBillingKind(drop.kind)) continue
    for (const file of drop.files ?? []) {
      if (file.status !== 'ok') continue
      if (!isSageBillingKind(file.kind)) continue
      if (!practiceIds.has(file.sunoPracticeId)) continue
      out.push({
        sunoPracticeId: file.sunoPracticeId,
        splitS3Key: file.splitS3Key,
        nightKey,
        kind: file.kind,
      })
    }
  }
  return out
}

export async function loadOkBillingDrops(
  dataSource: DataSource,
  now: Date,
): Promise<OkDropForPublish[]> {
  return dataSource.getRepository(CdrInboundDrop).find({
    relations: { files: true },
    where: {
      status: 'ok',
      kind: In([...SAGE_BILLING_KINDS]),
      receivedAt: MoreThanOrEqual(inboundListSince(now)),
    },
  })
}

/** Nights that have a latest `ok` billing drop in the list window. */
export function nightKeysFromOkBillingDrops(
  drops: ReadonlyArray<OkDropForPublish>,
  now: Date,
): string[] {
  const nights = new Set<string>()
  for (const drop of latestOkDropPerNightKind(drops, now)) {
    const nightKey = nightKeyForPublishDrop(drop)
    if (nightKey != null) nights.add(nightKey)
  }
  return [...nights].sort()
}

export async function loadIncludedSlices(
  dataSource: DataSource,
  now: Date,
  practiceIds: ReadonlySet<string>,
): Promise<IncludedSlice[]> {
  if (practiceIds.size === 0) return []
  const drops = await loadOkBillingDrops(dataSource, now)
  return includedSlicesFromOkDrops(drops, now, practiceIds)
}

export async function lastOkFingerprint(
  dataSource: DataSource,
  nightKey: string,
  kind: SageBillingKind,
): Promise<string | null> {
  const row = await dataSource.getRepository(SageExportPublish).findOne({
    where: { nightKey, kind, status: 'ok' },
    order: { publishedAt: 'DESC', id: 'DESC' },
  })
  return row?.sourceFingerprint ?? null
}

export const SAGE_BILLING_KIND_LIST = SAGE_BILLING_KINDS
