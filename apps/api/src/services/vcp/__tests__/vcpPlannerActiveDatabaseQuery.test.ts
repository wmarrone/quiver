import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACTIVE_DATABASE_VISIT_STATUSES,
  queryActiveDatabaseCountForSnapshot,
} from '../vcpPlannerActiveDatabaseActuals'

describe('queryActiveDatabaseCountForSnapshot', () => {
  let visitQb: {
    select: ReturnType<typeof vi.fn>
    where: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    visitQb = {
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
    }
    visitQb.getRawOne.mockResolvedValue({ activeCount: '42' })
  })

  it('filters by org, status, and visit anchor date range', async () => {
    const lookbackStart = new Date('2024-12-01T00:00:00.000Z')
    const lookbackEndExclusive = new Date('2026-06-01T00:00:00.000Z')
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => visitQb }),
    }

    const count = await queryActiveDatabaseCountForSnapshot(dataSource as never, {
      orgIds: [10, 11],
      lookbackStart,
      lookbackEndExclusive,
    })

    expect(count).toBe(42)
    expect(visitQb.select).toHaveBeenCalledWith('COUNT(DISTINCT visit.patientId)', 'activeCount')
    expect(visitQb.where).toHaveBeenCalledWith('visit.orgId IN (:...orgIds)', {
      orgIds: [10, 11],
    })
    expect(visitQb.andWhere).toHaveBeenCalledWith('visit.deactivatedAt IS NULL')
    expect(visitQb.andWhere).toHaveBeenCalledWith('visit.status IN (:...statuses)', {
      statuses: [...ACTIVE_DATABASE_VISIT_STATUSES],
    })
    expect(visitQb.andWhere).toHaveBeenCalledWith(
      '(visit.scheduledAt IS NOT NULL OR visit.startedAt IS NOT NULL)',
    )
    expect(visitQb.andWhere).toHaveBeenCalledWith(
      '((visit.scheduledAt >= :lookbackStart AND visit.scheduledAt < :lookbackEndExclusive) OR (visit.scheduledAt IS NULL AND visit.startedAt >= :lookbackStart AND visit.startedAt < :lookbackEndExclusive))',
      {
        lookbackStart,
        lookbackEndExclusive,
      },
    )
  })
})
