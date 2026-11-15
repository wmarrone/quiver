import { describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '../../audit/recordAuditEvent'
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
    listKeyVersions: vi.fn().mockResolvedValue({ versions, truncated: false }),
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

  it('QVR-167-AC12 releases the claim and audits a failed pending reap so the next run retries', async () => {
    vi.mocked(recordAuditEvent).mockClear()
    const queries: Array<{ sql: string; params: unknown[] }> = []
    const dataSource = {
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params })
        if (sql.includes('SELECT') && sql.includes('created_at')) {
          return [
            {
              id: 5,
              slug: 'failing',
              org_id: 2,
              storage_key: 'org/failing',
              storage_version_id: null,
            },
          ]
        }
        if (sql.includes('SET deactivated_at = ?')) return { affectedRows: 1 }
        return []
      }),
    }
    const s3 = storage([{ versionId: 'a', isDeleteMarker: false }])
    vi.mocked(s3.deleteKeyVersion).mockRejectedValueOnce(new TypeError('boom'))
    const now = new Date('2026-06-02T00:00:00.000Z')
    await runDocumentReaper(dataSource as never, s3, true, now)
    const release = queries.find((q) => q.sql.includes('SET deactivated_at = NULL'))
    expect(release?.params).toEqual([5, now])
    expect(recordAuditEvent).toHaveBeenCalledTimes(1)
    const [, event] = vi.mocked(recordAuditEvent).mock.calls[0]!
    expect(event).toMatchObject({
      action: 'DOCUMENT_REAP_FAILED',
      resourceId: 5,
      actorOrgId: 2,
      details: { reason: 'pending_expired', error: 'TypeError' },
    })
    expect(JSON.stringify(event)).not.toContain('org/failing')
  })

  it('QVR-167-AC12 still releases the claim when the failure audit write throws', async () => {
    vi.mocked(recordAuditEvent).mockClear()
    vi.mocked(recordAuditEvent).mockRejectedValueOnce(new Error('audit down'))
    const queries: string[] = []
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql)
        if (sql.includes('SELECT') && sql.includes('created_at')) {
          return [
            {
              id: 6,
              slug: 'noaudit',
              org_id: 2,
              storage_key: 'org/noaudit',
              storage_version_id: null,
            },
          ]
        }
        if (sql.includes('SET deactivated_at = ?')) return { affectedRows: 1 }
        return []
      }),
    }
    const s3 = storage([{ versionId: 'a', isDeleteMarker: false }])
    vi.mocked(s3.deleteKeyVersion).mockRejectedValueOnce(new Error('boom'))
    await expect(
      runDocumentReaper(dataSource as never, s3, true, new Date('2026-06-02T00:00:00.000Z')),
    ).resolves.toBeUndefined()
    expect(queries.some((sql) => sql.includes('SET deactivated_at = NULL'))).toBe(true)
  })

  it('QVR-167-AC12 leaves version_swept_at null when a stray-version delete fails', async () => {
    const queries: string[] = []
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql)
        if (sql.includes('SELECT') && sql.includes('created_at') && sql.includes('status'))
          return []
        if (sql.includes('version_swept_at IS NULL')) {
          return [
            {
              id: 9,
              slug: 'strayfail',
              org_id: 2,
              storage_key: 'org/stray',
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
    vi.mocked(s3.deleteKeyVersion).mockRejectedValueOnce(new Error('boom'))
    await runDocumentReaper(dataSource as never, s3, true, new Date('2026-06-02T00:00:00.000Z'))
    expect(queries.some((sql) => sql.includes('SET version_swept_at'))).toBe(false)
  })

  it('does not reap when the setting is off', async () => {
    const dataSource = { query: vi.fn() }
    await runDocumentReaper(dataSource as never, storage([]), false)
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('QVR-167-AC12 deletes every version of an expired pending row and does not hard-delete it', async () => {
    const queries: string[] = []
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql)
        if (sql.includes('SELECT') && sql.includes('created_at')) {
          return [
            {
              id: 3,
              slug: 'oldpending',
              org_id: 2,
              storage_key: 'org/pending',
              storage_version_id: null,
            },
          ]
        }
        if (sql.includes('SET deactivated_at = ?') && sql.includes('status')) {
          return { affectedRows: 1 }
        }
        return []
      }),
    }
    const s3 = storage([
      { versionId: 'a', isDeleteMarker: false },
      { versionId: 'b', isDeleteMarker: true },
    ])
    await runDocumentReaper(dataSource as never, s3, true, new Date('2026-06-02T00:00:00.000Z'))
    expect(s3.deleteKeyVersion).toHaveBeenCalledWith('org/pending', 'a')
    expect(s3.deleteKeyVersion).toHaveBeenCalledWith('org/pending', 'b')
    expect(queries.some((sql) => sql.startsWith('DELETE'))).toBe(false)
    const claimAt = queries.findIndex((sql) => sql.includes('SET deactivated_at = ?'))
    expect(claimAt).toBeGreaterThanOrEqual(0)
    expect(s3.deleteKeyVersion).toHaveBeenCalled()
  })

  it('QVR-167-AC12 does not delete versions when confirm already stored the row', async () => {
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('SELECT') && sql.includes('created_at')) {
          return [
            {
              id: 3,
              slug: 'racing',
              org_id: 2,
              storage_key: 'org/race',
              storage_version_id: null,
            },
          ]
        }
        if (sql.includes('SET deactivated_at = ?')) return { affectedRows: 0 }
        return []
      }),
    }
    const s3 = storage([{ versionId: 'a', isDeleteMarker: false }])
    await runDocumentReaper(dataSource as never, s3, true, new Date('2026-06-02T00:00:00.000Z'))
    expect(s3.deleteKeyVersion).not.toHaveBeenCalled()
  })

  it('QVR-167-AC19 does not delete versions of a null version id', async () => {
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('version_swept_at IS NULL')) {
          expect(sql).toContain('storage_version_id IS NOT NULL')
          return [
            {
              id: 8,
              slug: 'unpinned',
              org_id: 2,
              storage_key: 'org/unpinned',
              storage_version_id: null,
            },
          ]
        }
        return []
      }),
    }
    const s3 = storage([{ versionId: 'stray', isDeleteMarker: false }])
    await runDocumentReaper(dataSource as never, s3, true, new Date('2026-06-02T00:00:00.000Z'))
    expect(s3.deleteKeyVersion).not.toHaveBeenCalled()
  })

  it('does not mark a row swept when the version list is truncated', async () => {
    const queries: string[] = []
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql)
        if (sql.includes('version_swept_at IS NULL')) {
          return [
            {
              id: 9,
              slug: 'longkey',
              org_id: 2,
              storage_key: 'org/long',
              storage_version_id: 'pinned',
            },
          ]
        }
        return []
      }),
    }
    const s3 = storage([{ versionId: 'older', isDeleteMarker: false }])
    ;(s3.listKeyVersions as ReturnType<typeof vi.fn>).mockResolvedValue({
      versions: [{ versionId: 'older', isDeleteMarker: false }],
      truncated: true,
    })
    const errors: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((line: string) => {
      errors.push(String(line))
    })
    await runDocumentReaper(dataSource as never, s3, true, new Date('2026-06-02T00:00:00.000Z'))
    spy.mockRestore()
    expect(queries.some((sql) => sql.includes('SET version_swept_at'))).toBe(false)
    expect(errors.some((line) => line.includes('version_list_truncated'))).toBe(true)
  })

  it('flags a legacy row whose size or type is missing and does not pin it', async () => {
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('UPDATE')) return { affectedRows: 1 }
        return [
          {
            id: 4,
            slug: 'nosize',
            storage_key: 'org/nosize',
            content_type: '',
            byte_size: null,
            confirmed_at: null,
          },
        ]
      }),
    }
    const result = await backfillDocumentVersions(
      dataSource as never,
      storage([]),
      new Date('2026-06-01T00:00:00.000Z'),
    )
    expect(result.pinned).toBe(0)
    expect(result.mismatches).toEqual([{ slug: 'nosize', reason: 'size' }])
  })
})
