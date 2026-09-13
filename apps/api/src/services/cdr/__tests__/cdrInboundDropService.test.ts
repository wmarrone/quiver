import { describe, expect, it, vi } from 'vitest'
import { cdrInboundDropsResponseSchema, SUNO_INBOUND_DROP_LIST_CAP } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { createCdrInboundDropService } from '../cdrInboundDropService'

const sampleDrop = {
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

function dataSourceFor(opts: { listedCount: number; drops: unknown[]; warningDrops?: unknown[] }) {
  const dropRepo = {
    count: async () => opts.listedCount,
    find: async (findOpts?: { take?: number; select?: unknown }) => {
      if (findOpts?.select != null) return opts.warningDrops ?? []
      const rows = opts.drops
      return typeof findOpts?.take === 'number' ? rows.slice(0, findOpts.take) : rows
    },
  }
  const orgRepo = { find: async () => [] }
  return {
    getRepository: (entity: { name?: string }) => {
      const name = typeof entity === 'function' ? (entity as { name: string }).name : ''
      return name === 'Org' ? orgRepo : dropRepo
    },
  } as unknown as DataSource
}

describe('createCdrInboundDropService', () => {
  it('returns inbound files nested under each drop, not a flat practice list', async () => {
    const svc = createCdrInboundDropService(dataSourceFor({ listedCount: 1, drops: [sampleDrop] }), {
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
    expect(typeof res.drops[0]!.objectBytes).toBe('number')
    expect(res.truncated).toBe(false)
    expect(res.listedCount).toBe(1)
    expect(cdrInboundDropsResponseSchema.safeParse(res).success).toBe(true)
  })

  it('truncates loud when more than SUNO_INBOUND_DROP_LIST_CAP drops exist in the window', async () => {
    const listedCount = SUNO_INBOUND_DROP_LIST_CAP + 5
    const drops = Array.from({ length: listedCount }, (_, i) => ({
      ...sampleDrop,
      slug: `drop${String(i).padStart(16, 'x')}`,
      files: [],
    }))
    const svc = createCdrInboundDropService(
      dataSourceFor({ listedCount, drops }),
      { getFileFeedMissingTypeGraceHours: vi.fn().mockResolvedValue(6) } as never,
    )
    const res = await svc.listDrops(new Date('2026-09-02T03:00:00Z'))
    expect(res.truncated).toBe(true)
    expect(res.drops).toHaveLength(SUNO_INBOUND_DROP_LIST_CAP)
    expect(res.listedCount).toBe(listedCount)
  })
})
