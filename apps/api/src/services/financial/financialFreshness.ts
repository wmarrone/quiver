import { In, type DataSource } from 'typeorm'
import type { FinancialFreshness } from '@quiver/types'
import { CdrInboundFile } from '../../entities/CdrInboundFile'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'

const BILLING_FILE_KINDS = ['sale', 'line_item'] as const

function asDate(v: Date | string | null | undefined): Date | null {
  if (v == null) return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * Shared financial data freshness query across one or more orgs.
 * Used by both `FinancialMonthToDateService` and operator Platform/Org status (R5, R6).
 */
export async function queryFinancialFreshness(
  dataSource: DataSource,
  orgIds: readonly number[],
): Promise<FinancialFreshness> {
  if (orgIds.length === 0) {
    return { lastSyncAt: null, lastBillingImportAt: null, source: 'unknown' }
  }
  const connections = await dataSource.getRepository(OrgEhrConnection).find({
    where: { orgId: In([...orgIds]) },
    select: ['orgId', 'lastSyncAt'],
  })
  let lastSyncAt: Date | null = null
  for (const c of connections) {
    if (c.lastSyncAt == null) continue
    if (lastSyncAt == null || c.lastSyncAt.getTime() > lastSyncAt.getTime()) {
      lastSyncAt = c.lastSyncAt
    }
  }

  const orgs = await dataSource.getRepository(Org).find({
    where: { id: In([...orgIds]) },
    select: ['id', 'ehrPracticeId'],
  })
  const practiceIds = orgs
    .map((o) => o.ehrPracticeId)
    .filter((id): id is string => id != null && id.length > 0)

  let lastBillingImportAt: Date | null = null
  if (practiceIds.length > 0) {
    const fileRow = await dataSource
      .getRepository(CdrInboundFile)
      .createQueryBuilder('f')
      .select('MAX(f.importedAt)', 'importedAt')
      .where('f.sunoPracticeId IN (:...practiceIds)', { practiceIds })
      .andWhere('f.kind IN (:...kinds)', { kinds: [...BILLING_FILE_KINDS] })
      .andWhere('f.importStatus = :consumed', { consumed: 'consumed' })
      .getRawOne<{ importedAt: Date | string | null }>()
    lastBillingImportAt = asDate(fileRow?.importedAt ?? null)
  }

  const syncMs = lastSyncAt?.getTime() ?? 0
  const billingMs = lastBillingImportAt?.getTime() ?? 0
  let source: FinancialFreshness['source'] = 'unknown'
  if (billingMs > 0 && billingMs >= syncMs) source = 'billing_file'
  else if (syncMs > 0) source = 'harvest'

  return {
    lastSyncAt: lastSyncAt?.toISOString() ?? null,
    lastBillingImportAt: lastBillingImportAt?.toISOString() ?? null,
    source,
  }
}

export function latestFinancialSyncDate(freshness: FinancialFreshness): Date | null {
  const syncMs = freshness.lastSyncAt != null ? new Date(freshness.lastSyncAt).getTime() : 0
  const billingMs =
    freshness.lastBillingImportAt != null ? new Date(freshness.lastBillingImportAt).getTime() : 0
  const best = Math.max(syncMs, billingMs)
  return best > 0 ? new Date(best) : null
}
