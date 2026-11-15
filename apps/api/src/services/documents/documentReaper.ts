import type { DataSource } from 'typeorm'
import { DOCUMENT_STATUS_BY_KEY } from '@quiver/types'
import { recordAuditEvent } from '../audit/recordAuditEvent'
import type { DocumentStorageService } from './DocumentStorageService'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

type ReapRow = {
  id: number
  slug: string
  org_id: number
  storage_key: string
  storage_version_id: string | null
}

async function selectRows(
  dataSource: DataSource,
  sql: string,
  params: unknown[],
): Promise<ReapRow[]> {
  return (await dataSource.query(sql, params)) as ReapRow[]
}

function affectedRows(raw: unknown): number {
  if (raw != null && typeof raw === 'object' && 'affectedRows' in raw) {
    return Number((raw as { affectedRows: number }).affectedRows)
  }
  return 0
}

function logTruncated(slug: string): void {
  console.error(
    JSON.stringify({ event: 'document_reaper', slug, outcome: 'version_list_truncated' }),
  )
}

async function deleteVersions(
  storage: DocumentStorageService,
  key: string,
  keepVersionId: string | null,
): Promise<{ removed: number; truncated: boolean }> {
  const listed = await storage.listKeyVersions(key)
  let removed = 0
  for (const version of listed.versions) {
    if (keepVersionId != null && version.versionId === keepVersionId) continue
    await storage.deleteKeyVersion(key, version.versionId)
    removed += 1
  }
  return { removed, truncated: listed.truncated }
}

async function auditReaped(
  dataSource: DataSource,
  row: ReapRow,
  reason: 'pending_expired' | 'stray_version',
  versionsRemoved: number,
): Promise<void> {
  await recordAuditEvent(
    { dataSource, ipAddress: 'job' },
    {
      action: 'DOCUMENT_REAPED',
      resourceType: 'document',
      resourceId: row.id,
      actorUserId: null,
      actorOrgId: row.org_id,
      details: { reason, versionsRemoved },
    },
  )
}

function logFailure(slug: string, err: unknown): void {
  const name = err instanceof Error ? err.name : 'Error'
  console.error(JSON.stringify({ event: 'document_reaper', slug, error: name }))
}

async function reapPending(
  dataSource: DataSource,
  storage: DocumentStorageService,
  now: Date,
): Promise<void> {
  const pending = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
  const cutoff = new Date(now.getTime() - DAY_MS)
  const rows = await selectRows(
    dataSource,
    `SELECT id, slug, org_id, storage_key, storage_version_id FROM \`document\`
     WHERE status = ? AND deactivated_at IS NULL AND created_at < ?`,
    [pending, cutoff],
  )
  for (const row of rows) {
    let claimedRow = false
    try {
      const claimed = affectedRows(
        await dataSource.query(
          `UPDATE \`document\` SET deactivated_at = ?
           WHERE id = ? AND status = ? AND deactivated_at IS NULL`,
          [now, row.id, pending],
        ),
      )
      if (claimed === 0) continue
      claimedRow = true
      const { removed, truncated } = await deleteVersions(storage, row.storage_key, null)
      if (truncated) {
        logTruncated(row.slug)
        await releaseClaim(dataSource, row.id, now)
        continue
      }
      await auditReaped(dataSource, row, 'pending_expired', removed)
    } catch (err) {
      logFailure(row.slug, err)
      if (claimedRow) await retryPendingNextRun(dataSource, row, now, err)
    }
  }
}

async function releaseClaim(dataSource: DataSource, id: number, claimedAt: Date): Promise<void> {
  await dataSource.query(
    'UPDATE `document` SET deactivated_at = NULL WHERE id = ? AND deactivated_at = ?',
    [id, claimedAt],
  )
}

/**
 * A failed delete must not leave the row deactivated, or the next hourly run
 * skips it and its versions stay in the bucket. Release the claim so the run
 * retries, then record the failure. Neither step may throw out of the loop.
 */
async function retryPendingNextRun(
  dataSource: DataSource,
  row: ReapRow,
  claimedAt: Date,
  err: unknown,
): Promise<void> {
  try {
    await releaseClaim(dataSource, row.id, claimedAt)
  } catch (releaseErr) {
    logFailure(row.slug, releaseErr)
  }
  try {
    await recordAuditEvent(
      { dataSource, ipAddress: 'job' },
      {
        action: 'DOCUMENT_REAP_FAILED',
        resourceType: 'document',
        resourceId: row.id,
        actorUserId: null,
        actorOrgId: row.org_id,
        details: {
          reason: 'pending_expired',
          error: err instanceof Error ? err.name : 'Error',
        },
      },
    )
  } catch (auditErr) {
    logFailure(row.slug, auditErr)
  }
}

async function sweepStray(
  dataSource: DataSource,
  storage: DocumentStorageService,
  now: Date,
): Promise<void> {
  const cutoff = new Date(now.getTime() - HOUR_MS)
  const rows = await selectRows(
    dataSource,
    `SELECT id, slug, org_id, storage_key, storage_version_id FROM \`document\`
     WHERE storage_version_id IS NOT NULL AND version_swept_at IS NULL AND confirmed_at < ?`,
    [cutoff],
  )
  for (const row of rows) {
    if (row.storage_version_id == null) continue
    try {
      const { removed, truncated } = await deleteVersions(
        storage,
        row.storage_key,
        row.storage_version_id,
      )
      if (truncated) {
        logTruncated(row.slug)
        continue
      }
      await auditReaped(dataSource, row, 'stray_version', removed)
      await dataSource.query('UPDATE `document` SET version_swept_at = ? WHERE id = ?', [
        now,
        row.id,
      ])
    } catch (err) {
      logFailure(row.slug, err)
    }
  }
}

export async function runDocumentReaper(
  dataSource: DataSource,
  storage: DocumentStorageService,
  enabled: boolean,
  now = new Date(),
): Promise<void> {
  if (!enabled) {
    console.log(JSON.stringify({ event: 'document_reaper', outcome: 'paused' }))
    return
  }
  await reapPending(dataSource, storage, now)
  await sweepStray(dataSource, storage, now)
}
