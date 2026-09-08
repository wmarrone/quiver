import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { createCdrInboundDropService } from '../cdrInboundDropService'

describe('createCdrInboundDropService', () => {
  it('returns inbound files nested under each drop, not a flat practice list', async () => {
    const drop = {
      slug: 'dropslugxxxxxxxxxxxx',
      sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      sourceVersionId: 'v1',
      kind: 'patient',
      deliveryId: '2026_09_02_02_00_00',
      objectBytes: '120',
      rowCount: 2,
      rowsUnassigned: 0,
      rowsMalformed: 0,
      practiceCount: 2,
      status: 'ok',
      failureReason: null,
      headerLine: 'practice_id,patient_id',
      headerNewline: '\n',
      receivedAt: new Date('2026-09-02T02:10:00Z'),
      splitFinishedAt: new Date('2026-09-02T02:11:00Z'),
      files: [
        {
          slug: 'fileslugxxxxxxxxxxxx',
          sunoPracticeId: '1333',
          kind: 'patient',
          splitS3Key: 'cdr/suno/split/1333/patient/2026_09_02_02_00_00_v1.csv',
          rowCount: 1,
          minSourceUpdatedAt: null,
          maxSourceUpdatedAt: null,
          status: 'ok',
        },
        {
          slug: 'fileslugyyyyyyyyyyyy',
          sunoPracticeId: '2001',
          kind: 'patient',
          splitS3Key: 'cdr/suno/split/2001/patient/2026_09_02_02_00_00_v1.csv',
          rowCount: 1,
          minSourceUpdatedAt: null,
          maxSourceUpdatedAt: null,
          status: 'ok',
        },
      ],
    }
    const repoByCall = [
      { find: async () => [drop] },
      { find: async () => [] },
    ]
    let i = 0
    const ds2 = {
      getRepository: () => repoByCall[Math.min(i++, repoByCall.length - 1)]!,
    } as unknown as DataSource

    const svc = createCdrInboundDropService(ds2, {
      getFileFeedMissingTypeGraceHours: vi.fn().mockResolvedValue(6),
    } as never)
    const res = await svc.listDrops(new Date('2026-09-02T03:00:00Z'))
    expect(res.drops).toHaveLength(1)
    expect(res.drops[0]!.files).toHaveLength(2)
    expect(res.drops[0]!.files.map((f) => f.sunoPracticeId)).toEqual(['1333', '2001'])
    expect((res as unknown as { files?: unknown }).files).toBeUndefined()
    expect(res.drops[0]!.countMismatch).toBe(false)
    expect(
      (res.drops[0] as unknown as { headerLine?: unknown }).headerLine,
    ).toBeUndefined()
  })
})
