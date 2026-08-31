import { describe, expect, it } from 'vitest'
import {
  findContentDedupCandidate,
  findContentDedupCandidateByHash,
  hashMeasureDataForDedup,
} from '../noahClinicalUpsert'
import type { CdrPatientMeasure } from '../../../entities/CdrPatientMeasure'
import type { EntityManager } from 'typeorm'

function mockManager(rows: CdrPatientMeasure[]): EntityManager {
  let windowStart: Date | undefined
  let windowEnd: Date | undefined
  const qb = {
    where: () => qb,
    andWhere: (_clause: string, params?: Record<string, unknown>) => {
      if (params?.windowStart instanceof Date) windowStart = params.windowStart
      if (params?.windowEnd instanceof Date) windowEnd = params.windowEnd
      return qb
    },
    getMany: async () =>
      rows.filter((row) => {
        if (windowStart != null && windowEnd != null && row.observedAt != null) {
          return row.observedAt >= windowStart && row.observedAt <= windowEnd
        }
        return true
      }),
  }
  return {
    getRepository: () => ({
      createQueryBuilder: () => qb,
    }),
  } as unknown as EntityManager
}

const sampleData = {
  noahStandardVersion: '500',
  projectionSource: 'himsa',
  ears: [
    {
      earSide: 'left',
      tonePoints: [{ frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false }],
    },
  ],
}

function measureRow(
  partial: Pick<CdrPatientMeasure, 'id' | 'data' | 'observedAt'>,
): CdrPatientMeasure {
  return partial as unknown as CdrPatientMeasure
}

describe('hashMeasureDataForDedup', () => {
  it('returns stable hash for identical payloads', () => {
    const a = hashMeasureDataForDedup(sampleData)
    const b = hashMeasureDataForDedup({ ...sampleData })
    expect(a).toBe(b)
  })
})

describe('findContentDedupCandidate', () => {
  it('matches same hash within 60s window', async () => {
    const observedAt = new Date('2024-12-20T21:16:01.000Z')
    const row = measureRow({
      id: '1',
      data: sampleData,
      observedAt: new Date('2024-12-20T21:16:30.000Z'),
    })

    const match = await findContentDedupCandidate(
      mockManager([row]),
      8,
      1,
      486,
      'AUDG',
      'unknown',
      observedAt,
      sampleData,
    )
    expect(match?.id).toBe('1')
  })

  it('misses when observed_at is outside 60s window', async () => {
    const observedAt = new Date('2024-12-20T21:16:01.000Z')
    const row = measureRow({
      id: '1',
      data: sampleData,
      observedAt: new Date('2024-12-20T15:16:01.000Z'),
    })

    const match = await findContentDedupCandidate(
      mockManager([row]),
      8,
      1,
      486,
      'AUDG',
      'unknown',
      observedAt,
      sampleData,
    )
    expect(match).toBeNull()
  })

  it('a unique window row is identity even when projected data differs', async () => {
    const observedAt = new Date('2024-12-20T21:16:01.000Z')
    const row = measureRow({
      id: '1',
      data: sampleData,
      observedAt: new Date('2024-12-20T21:16:30.000Z'),
    })

    const match = await findContentDedupCandidate(
      mockManager([row]),
      8,
      1,
      486,
      'AUDG',
      'unknown',
      observedAt,
      { ...sampleData, noahStandardVersion: '501' },
    )
    expect(match?.id).toBe('1')
  })

  it('does not guess when two window rows differ from the projection', async () => {
    const observedAt = new Date('2024-12-20T21:16:01.000Z')
    const rows = [
      measureRow({
        id: '1',
        data: { ...sampleData, noahStandardVersion: '500' },
        observedAt: new Date('2024-12-20T21:16:10.000Z'),
      }),
      measureRow({
        id: '2',
        data: { ...sampleData, noahStandardVersion: '502' },
        observedAt: new Date('2024-12-20T21:16:20.000Z'),
      }),
    ]

    const match = await findContentDedupCandidate(
      mockManager(rows),
      8,
      1,
      486,
      'AUDG',
      'unknown',
      observedAt,
      { ...sampleData, noahStandardVersion: '501' },
    )
    expect(match).toBeNull()
  })

  it('prefers a hash match when the window also has a different-content row', async () => {
    const observedAt = new Date('2024-12-20T21:16:01.000Z')
    const hashRow = measureRow({
      id: 'hash',
      data: sampleData,
      observedAt: new Date('2024-12-20T21:16:10.000Z'),
    })
    const other = measureRow({
      id: 'other',
      data: { ...sampleData, noahStandardVersion: '502' },
      observedAt: new Date('2024-12-20T21:16:20.000Z'),
    })

    const match = await findContentDedupCandidate(
      mockManager([other, hashRow]),
      8,
      1,
      486,
      'AUDG',
      'unknown',
      observedAt,
      sampleData,
    )
    expect(match?.id).toBe('hash')
  })
})

describe('findContentDedupCandidateByHash', () => {
  it('matches same hash regardless of observed_at offset', async () => {
    const row = measureRow({
      id: '1',
      data: sampleData,
      observedAt: new Date('2024-12-20T15:16:01.000Z'),
    })

    const match = await findContentDedupCandidateByHash(
      mockManager([row]),
      8,
      486,
      'AUDG',
      sampleData,
    )
    expect(match?.id).toBe('1')
  })

  it('returns null when projected data differs', async () => {
    const row = measureRow({
      id: '1',
      data: sampleData,
      observedAt: new Date('2024-12-20T15:16:01.000Z'),
    })

    const match = await findContentDedupCandidateByHash(mockManager([row]), 8, 486, 'AUDG', {
      ...sampleData,
      noahStandardVersion: '501',
    })
    expect(match).toBeNull()
  })
})
