import type { DataSource } from 'typeorm'
import { SAGE_BILLING_KINDS } from '@quiver/types'
import { CdrInboundDrop } from '../../entities/CdrInboundDrop'
import { CdrInboundFile } from '../../entities/CdrInboundFile'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPayment } from '../../entities/CdrPayment'
import { FEED_DISPATCH_KINDS } from './sunoFeed/feedImportConstants'

/** Billing kinds held for 6a must not count toward the in-progress feed lease. */
export const FEED_LEASE_BILLING_KINDS = SAGE_BILLING_KINDS

/** Catalog kinds 6a streams (identity only). */
export const BILLING_REMAP_CATALOG_KINDS = ['line_item', 'payment', 'refund'] as const

export async function orgHasBillingFacts(dataSource: DataSource, orgId: number): Promise<boolean> {
  const invoiceN = await dataSource.getRepository(CdrInvoice).count({ where: { orgId } })
  if (invoiceN > 0) return true
  const lineN = await dataSource.getRepository(CdrLineItem).count({ where: { orgId } })
  if (lineN > 0) return true
  const payN = await dataSource.getRepository(CdrPayment).count({ where: { orgId } })
  return payN > 0
}

/** ok file + ok parent drop for line_item / payment / refund. */
export async function hasRemapCatalogFiles(
  dataSource: DataSource,
  sunoPracticeId: string,
): Promise<boolean> {
  const n = await dataSource
    .getRepository(CdrInboundFile)
    .createQueryBuilder('f')
    .innerJoin(CdrInboundDrop, 'd', 'd.id = f.drop_id')
    .where('f.suno_practice_id = :practiceId', { practiceId: sunoPracticeId })
    .andWhere('f.kind IN (:...kinds)', { kinds: [...BILLING_REMAP_CATALOG_KINDS] })
    .andWhere('f.status = :ok', { ok: 'ok' })
    .andWhere('d.status = :ok')
    .getCount()
  return n >= 1
}

/**
 * `hasInProgressFeedImport` must not count billing kinds or `hearing_aid`
 * while the remap stamp is null (HA overlay must not take the `full` lease
 * during remaining 6a). After stamp, those candidates with row_count >= 1 count.
 */
export function kindsCountedTowardInProgressFeed(
  billingIdsRemappedAt: Date | null | undefined,
): string[] {
  const dispatch = [...FEED_DISPATCH_KINDS]
  if (billingIdsRemappedAt != null) return dispatch
  return dispatch.filter(
    (k) => k !== 'hearing_aid' && !(FEED_LEASE_BILLING_KINDS as readonly string[]).includes(k),
  )
}

/** Remap itself is heavy: stamp null and (facts exist or catalog objects to read). */
export async function orgNeedsBillingRemapFullLease(
  dataSource: DataSource,
  opts: {
    orgId: number
    sunoPracticeId: string | null
    billingIdsRemappedAt: Date | null | undefined
  },
): Promise<boolean> {
  if (opts.billingIdsRemappedAt != null) return false
  if (await orgHasBillingFacts(dataSource, opts.orgId)) return true
  if (opts.sunoPracticeId == null) return false
  return hasRemapCatalogFiles(dataSource, opts.sunoPracticeId)
}

export function shouldSkipSaleItemHarvest(opts: {
  billingIdsRemappedAt: Date | null | undefined
  hasBillingFacts: boolean
}): boolean {
  return opts.billingIdsRemappedAt == null && opts.hasBillingFacts
}
