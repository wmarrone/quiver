import type { DataSource } from 'typeorm'
import { DOCUMENT_STATUS_BY_KEY } from '@quiver/types'
import type { DocumentStorageService } from './DocumentStorageService'

type LegacyRow = {
  id: number
  slug: string
  storage_key: string
  content_type: string
  byte_size: string | null
  confirmed_at: Date | null
}

function normalizeType(value: string): string {
  return value.trim().toLowerCase().split(';')[0]!.trim()
}

function mismatchReason(
  row: LegacyRow,
  head: { exists: boolean; contentLength: number | null; contentType: string | null },
): 'missing' | 'size' | 'type' | null {
  if (!head.exists) return 'missing'
  const expected = row.byte_size != null ? Number(row.byte_size) : null
  if (expected != null && head.contentLength != null && head.contentLength !== expected)
    return 'size'
  if (
    row.content_type.length > 0 &&
    head.contentType != null &&
    normalizeType(head.contentType) !== normalizeType(row.content_type)
  ) {
    return 'type'
  }
  return null
}

/** Pins the current version and leaves version_swept_at null so the sweep can run. */
export async function backfillDocumentVersions(
  dataSource: DataSource,
  storage: DocumentStorageService,
  now = new Date(),
): Promise<{ pinned: number; mismatches: Array<{ slug: string; reason: string }> }> {
  const stored = DOCUMENT_STATUS_BY_KEY.get('stored')!.code
  const rows = (await dataSource.query(
    `SELECT id, slug, storage_key, content_type, byte_size, confirmed_at FROM \`document\`
     WHERE status = ? AND storage_version_id IS NULL`,
    [stored],
  )) as LegacyRow[]
  const mismatches: Array<{ slug: string; reason: string }> = []
  let pinned = 0
  for (const row of rows) {
    const head = await storage.headObject(row.storage_key)
    const reason = mismatchReason(row, head)
    if (reason != null || head.versionId == null) {
      const logged = reason ?? 'missing'
      mismatches.push({ slug: row.slug, reason: logged })
      console.log(
        JSON.stringify({ event: 'document_version_backfill', slug: row.slug, reason: logged }),
      )
      continue
    }
    await dataSource.query(
      `UPDATE \`document\`
       SET storage_version_id = ?, etag = ?, confirmed_at = COALESCE(confirmed_at, ?)
       WHERE id = ? AND storage_version_id IS NULL`,
      [head.versionId, head.etag, now, row.id],
    )
    pinned += 1
  }
  return { pinned, mismatches }
}
