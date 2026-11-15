import { describe, expect, it, vi } from 'vitest'
import { backfillDocumentVersions } from '../documentVersionBackfill'
import { runDocumentReaper } from '../documentReaper'
import type { DocumentStorageService } from '../DocumentStorageService'

vi.mock('../../audit/recordAuditEvent', () => ({
  recordAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

function storage(
  versions: Array<{ versionId: string; isDeleteMarker: boolean }>,
): DocumentStorageService {
  return {
    listKeyVersions: vi.fn().mockResolvedValue(versions),
    deleteKeyVersion: vi.fn().mockResolvedValue(undefined),
    headObject: vi.fn().mockResolvedValue({
      exists: true,
      contentLength: 4,
      contentType: 'application/pdf',
      versionId: 'pinned',
      etag: '"e"',
    }),
  } as unknown as DocumentStorageService
}

describe('document reaper and backfill', () => {
  it('QVR-167-AC12 sweeps a backfilled row the same way as a new confirm', async () => {
    const queries: string[] = []
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql)
        if (sql.includes('deactivated_at IS NULL') && sql.includes('created_at')) return []
        if (sql.includes('version_swept_at IS NULL')) {
          return [
            {
              id: 7,
              slug: 'legacyrow',
              org_id: 3,
              storage_key: 'org/key',
              storage_version_id: 'pinned',
            },
          ]
        }
        return []
      }),
    }
    const s3 = storage([
      { versionId: 'pinned', isDeleteMarker: false },
      { versionId: 'older', isDeleteMarker: false },
    ])
    await runDocumentReaper(dataSource as never, s3, true, new Date('2026-06-01T00:00:00.000Z'))
    expect(s3.deleteKeyVersion).toHaveBeenCalledWith('org/key', 'older')
    expect(s3.deleteKeyVersion).not.toHaveBeenCalledWith('org/key', 'pinned')
    expect(queries.some((sql) => sql.includes('SET version_swept_at'))).toBe(true)
  })

  it('QVR-167-AC12-backfill leaves a pinned legacy row eligible for the sweep', async () => {
    const updates: string[] = []
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('UPDATE')) {
          updates.push(sql)
          return { affectedRows: 1 }
        }
        return [
          {
            id: 4,
            slug: 'olddoc',
            storage_key: 'org/old',
            content_type: 'application/pdf',
            byte_size: '4',
            confirmed_at: null,
          },
        ]
      }),
    }
    const s3 = storage([])
    const result = await backfillDocumentVersions(
      dataSource as never,
      s3,
      new Date('2026-06-01T00:00:00.000Z'),
    )
    expect(result.pinned).toBe(1)
    expect(updates).toHaveLength(1)
    expect(updates[0]).toContain('storage_version_id')
    expect(updates[0]).toContain('confirmed_at')
    expect(updates[0]).not.toContain('version_swept_at')
  })

  it('does not reap when the setting is off', async () => {
    const dataSource = { query: vi.fn() }
    await runDocumentReaper(dataSource as never, storage([]), false)
    expect(dataSource.query).not.toHaveBeenCalled()
  })
})
