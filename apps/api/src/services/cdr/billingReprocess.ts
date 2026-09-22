import { In, type DataSource, type EntityManager } from 'typeorm'
import type { SunoFeedKind } from '@quiver/types'
import { CdrAdjustment } from '../../entities/CdrAdjustment'
import { CdrInboundFile } from '../../entities/CdrInboundFile'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPayment } from '../../entities/CdrPayment'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { Org } from '../../entities/Org'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import { parseOrgSelector } from '../vcp/precomputeVcpPlanner'

/**
 * Capture kinds that can hash-skip a billing rebuild — including
 * `hearing_aid_feed`. Device rows stay; the overlay hash-skips unless that
 * capture is gone, so resetting HA files alone cannot relink invoice/line FKs.
 */
export const BILLING_REPROCESS_CAPTURE_KINDS = [
  'invoice_feed',
  'line_item_feed',
  'payment_feed',
  'refund_feed',
  'adjustment_feed',
  'hearing_aid_feed',
  'line_item',
  'invoice',
  'payment',
] as const

export const BILLING_REPROCESS_FILE_KINDS = [
  'sale',
  'line_item',
  'payment',
  'refund',
  'adjustment',
  'hearing_aid',
] as const satisfies readonly SunoFeedKind[]

export type BillingReprocessCounts = {
  payments: number
  adjustments: number
  lineItems: number
  invoices: number
  captures: number
  inboundFiles: number
}

export type BillingReprocessResult = {
  orgId: number
  slug: string
  sunoPracticeId: string
  dryRun: boolean
  counts: BillingReprocessCounts
}

export async function resolveOrgForBillingReprocess(
  dataSource: DataSource,
  orgRaw: string,
): Promise<Org> {
  const selector = parseOrgSelector(orgRaw)
  const repo = dataSource.getRepository(Org)
  const org =
    selector.orgIds != null
      ? await repo.findOne({ where: { id: selector.orgIds[0] } })
      : selector.orgSlug != null
        ? await repo.findOne({ where: { slug: selector.orgSlug } })
        : null
  if (org == null) {
    throw new Error(`cdr-billing-reprocess: org not found (${orgRaw})`)
  }
  if (org.ehrPracticeId == null || org.ehrPracticeId.length === 0) {
    throw new Error(`cdr-billing-reprocess: org ${org.slug} has no ehrPracticeId`)
  }
  return org
}

export async function countBillingReprocessTargets(
  dataSource: DataSource,
  org: Org,
): Promise<BillingReprocessCounts> {
  const practiceId = org.ehrPracticeId!
  const [payments, adjustments, lineItems, invoices, captures, inboundFiles] = await Promise.all([
    dataSource.getRepository(CdrPayment).count({ where: { orgId: org.id } }),
    dataSource.getRepository(CdrAdjustment).count({ where: { orgId: org.id } }),
    dataSource.getRepository(CdrLineItem).count({ where: { orgId: org.id } }),
    dataSource.getRepository(CdrInvoice).count({ where: { orgId: org.id } }),
    dataSource.getRepository(CdrSourceCapture).count({
      where: { orgId: org.id, ehrRecordKind: In([...BILLING_REPROCESS_CAPTURE_KINDS]) },
    }),
    dataSource.getRepository(CdrInboundFile).count({
      where: { sunoPracticeId: practiceId, kind: In([...BILLING_REPROCESS_FILE_KINDS]) },
    }),
  ])
  return { payments, adjustments, lineItems, invoices, captures, inboundFiles }
}

export async function resetInboundFilesForPractice(
  manager: EntityManager,
  sunoPracticeId: string,
  requestedAt: Date,
): Promise<number> {
  const result = await manager.getRepository(CdrInboundFile).update(
    { sunoPracticeId, kind: In([...BILLING_REPROCESS_FILE_KINDS]) },
    {
      importStatus: null,
      importCursorRow: null,
      appliedRowCount: null,
      deferredRowCount: null,
      rowErrorCount: null,
      unattachedRowCount: null,
      importedAt: null,
      reprocessRequestedAt: requestedAt,
    },
  )
  return result.affected ?? 0
}

export async function purgeBillingFactsAndCaptures(
  manager: EntityManager,
  orgId: number,
): Promise<void> {
  await manager.getRepository(CdrPayment).delete({ orgId })
  await manager.getRepository(CdrAdjustment).delete({ orgId })
  await manager.getRepository(CdrLineItem).delete({ orgId })
  await manager.getRepository(CdrInvoice).delete({ orgId })
  await manager.getRepository(CdrSourceCapture).delete({
    orgId,
    ehrRecordKind: In([...BILLING_REPROCESS_CAPTURE_KINDS]),
  })
}

export async function runCdrBillingReprocess(
  dataSource: DataSource,
  opts: { orgRaw: string; dryRun: boolean },
): Promise<BillingReprocessResult> {
  const org = await resolveOrgForBillingReprocess(dataSource, opts.orgRaw)
  const counts = await countBillingReprocessTargets(dataSource, org)
  const sunoPracticeId = org.ehrPracticeId!

  if (!opts.dryRun) {
    await dataSource.transaction(async (manager) => {
      await purgeBillingFactsAndCaptures(manager, org.id)
      await resetInboundFilesForPractice(manager, sunoPracticeId, new Date())
    })
    await appendAuditEvent(dataSource, {
      action: 'cdr.billing_reprocess',
      actorUserId: null,
      actorOrgId: org.id,
      effectiveOrgId: org.id,
      resourceType: 'org',
      resourceId: org.id,
      details: { ...counts, sunoPracticeId },
      ipAddress: '0.0.0.0',
    })
  }

  return {
    orgId: org.id,
    slug: org.slug,
    sunoPracticeId,
    dryRun: opts.dryRun,
    counts,
  }
}
