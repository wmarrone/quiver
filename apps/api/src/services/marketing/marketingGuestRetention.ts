import { In, type DataSource, type EntityManager } from 'typeorm'
import { MarketingGuestOtpAttempt } from '../../entities/MarketingGuestOtpAttempt'
import { MarketingSupportListDownloadGrant } from '../../entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListGuestDownload } from '../../entities/MarketingSupportListGuestDownload'
import { MarketingSupportListGuestDownloadRun } from '../../entities/MarketingSupportListGuestDownloadRun'

/** Elapsed time, not a Chicago calendar date. */
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000
const PURGE_BATCH = 50

export type MarketingGuestPurgeCounts = {
  perRunRows: number
  downloadRows: number
  codeAttempts: number
}

export function formatMarketingGrantPurgeCounts(counts: MarketingGuestPurgeCounts): string {
  return (
    `[marketing-grant-purge] perRunRows=${counts.perRunRows}` +
    ` downloadRows=${counts.downloadRows} codeAttempts=${counts.codeAttempts}`
  )
}

export function marketingGuestRetentionAnchor(grant: {
  revokedAt: Date | null
  expiresAt: Date
}): Date {
  if (grant.revokedAt != null && grant.revokedAt.getTime() < grant.expiresAt.getTime()) {
    return grant.revokedAt
  }
  return grant.expiresAt
}

export function isPastMarketingGuestRetention(anchor: Date, now: Date): boolean {
  return anchor.getTime() < now.getTime() - RETENTION_MS
}

export async function purgeMarketingGuestRetention(
  dataSource: DataSource,
  now: Date,
): Promise<MarketingGuestPurgeCounts> {
  const totals: MarketingGuestPurgeCounts = { perRunRows: 0, downloadRows: 0, codeAttempts: 0 }
  for (;;) {
    const due = await dueGrantIds(dataSource, now)
    if (due.length === 0) break
    const deleted = await dataSource.transaction((manager) => deleteGrantChildren(manager, due))
    addCounts(totals, deleted)
    if (deleted.perRunRows + deleted.downloadRows + deleted.codeAttempts === 0) break
  }
  return totals
}

function addCounts(totals: MarketingGuestPurgeCounts, batch: MarketingGuestPurgeCounts): void {
  totals.perRunRows += batch.perRunRows
  totals.downloadRows += batch.downloadRows
  totals.codeAttempts += batch.codeAttempts
}

/**
 * One batch of due grant ids. The anchor comparison, the child exists check,
 * and the batch size are in this query. The select list is `g.id`, so
 * member_slugs_json and recipient_email are not read.
 */
async function dueGrantIds(dataSource: DataSource, now: Date): Promise<number[]> {
  const cutoff = new Date(now.getTime() - RETENTION_MS)
  const rows = await dataSource
    .getRepository(MarketingSupportListDownloadGrant)
    .createQueryBuilder('g')
    .select('g.id', 'id')
    .where(
      'IF(g.revoked_at IS NOT NULL AND g.revoked_at < g.expires_at, g.revoked_at, g.expires_at) < :cutoff',
      { cutoff },
    )
    .andWhere(
      `(EXISTS (SELECT 1 FROM marketing_support_list_guest_download d WHERE d.grant_id = g.id)
        OR EXISTS (SELECT 1 FROM marketing_guest_otp_attempt a WHERE a.grant_id = g.id))`,
    )
    .orderBy('g.id', 'ASC')
    .limit(PURGE_BATCH)
    .getRawMany<{ id: number | string }>()
  return rows.map((row) => Number(row.id))
}

async function deleteGrantChildren(
  manager: EntityManager,
  grantIds: number[],
): Promise<MarketingGuestPurgeCounts> {
  const downloadIds = await idsWhere(manager, MarketingSupportListGuestDownload, {
    grantId: In(grantIds),
  })
  const perRunRows = await deletePerRunRows(manager, downloadIds)
  const downloadRows = await deleteDownloadRows(manager, grantIds, downloadIds.length)
  const codeAttempts = await deleteCodeAttempts(manager, grantIds)
  return { perRunRows, downloadRows, codeAttempts }
}

async function idsWhere(
  manager: EntityManager,
  entity: typeof MarketingSupportListGuestDownload | typeof MarketingSupportListGuestDownloadRun,
  where: { grantId?: ReturnType<typeof In>; downloadId?: ReturnType<typeof In> },
): Promise<number[]> {
  const rows = await manager.getRepository(entity).find({
    select: { id: true },
    where,
  })
  return rows.map((row) => row.id)
}

async function deletePerRunRows(manager: EntityManager, downloadIds: number[]): Promise<number> {
  if (downloadIds.length === 0) return 0
  const ids = await idsWhere(manager, MarketingSupportListGuestDownloadRun, {
    downloadId: In(downloadIds),
  })
  if (ids.length === 0) return 0
  await manager.getRepository(MarketingSupportListGuestDownloadRun).delete({
    downloadId: In(downloadIds),
  })
  return ids.length
}

async function deleteDownloadRows(
  manager: EntityManager,
  grantIds: number[],
  knownCount: number,
): Promise<number> {
  if (knownCount === 0) return 0
  await manager.getRepository(MarketingSupportListGuestDownload).delete({ grantId: In(grantIds) })
  return knownCount
}

async function deleteCodeAttempts(manager: EntityManager, grantIds: number[]): Promise<number> {
  const rows = await manager.getRepository(MarketingGuestOtpAttempt).find({
    select: { id: true },
    where: { grantId: In(grantIds) },
  })
  if (rows.length === 0) return 0
  await manager.getRepository(MarketingGuestOtpAttempt).delete({ grantId: In(grantIds) })
  return rows.length
}
