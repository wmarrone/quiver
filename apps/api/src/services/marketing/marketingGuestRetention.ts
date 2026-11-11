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
    const deleted = await dataSource.transaction((manager) =>
      deleteGrantChildren(manager, due.slice(0, PURGE_BATCH)),
    )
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

async function dueGrantIds(dataSource: DataSource, now: Date): Promise<number[]> {
  const grants = await dataSource.getRepository(MarketingSupportListDownloadGrant).find()
  const downloads = await dataSource.getRepository(MarketingSupportListGuestDownload).find()
  const attempts = await dataSource.getRepository(MarketingGuestOtpAttempt).find()
  const withChildren = new Set<number>()
  for (const row of downloads) withChildren.add(row.grantId)
  for (const row of attempts) withChildren.add(row.grantId)
  const due: number[] = []
  for (const grant of grants) {
    if (!withChildren.has(grant.id)) continue
    if (!isPastMarketingGuestRetention(marketingGuestRetentionAnchor(grant), now)) continue
    due.push(grant.id)
  }
  return due
}

async function deleteGrantChildren(
  manager: EntityManager,
  grantIds: number[],
): Promise<MarketingGuestPurgeCounts> {
  const downloads = await manager.getRepository(MarketingSupportListGuestDownload).find({
    where: { grantId: In(grantIds) },
  })
  const perRunRows = await deletePerRunRows(
    manager,
    downloads.map((row) => row.id),
  )
  const downloadRows = await deleteDownloadRows(manager, grantIds, downloads.length)
  const codeAttempts = await deleteCodeAttempts(manager, grantIds)
  return { perRunRows, downloadRows, codeAttempts }
}

async function deletePerRunRows(manager: EntityManager, downloadIds: number[]): Promise<number> {
  if (downloadIds.length === 0) return 0
  const rows = await manager.getRepository(MarketingSupportListGuestDownloadRun).find({
    where: { downloadId: In(downloadIds) },
  })
  if (rows.length === 0) return 0
  await manager.getRepository(MarketingSupportListGuestDownloadRun).delete({
    downloadId: In(downloadIds),
  })
  return rows.length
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
    where: { grantId: In(grantIds) },
  })
  if (rows.length === 0) return 0
  await manager.getRepository(MarketingGuestOtpAttempt).delete({ grantId: In(grantIds) })
  return rows.length
}
