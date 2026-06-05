import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  queryActiveDatabaseMonthlySeries,
  queryVcpPlannerActiveDatabaseActuals,
} from '../vcpPlannerActiveDatabaseActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('queryActiveDatabaseMonthlySeries', () => {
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
  })

  it('returns ordered monthly snapshots for T3', async () => {
    visitQb.getRawOne
      .mockResolvedValueOnce({ activeCount: '100' })
      .mockResolvedValueOnce({ activeCount: '150' })
      .mockResolvedValueOnce({ activeCount: '200' })

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => visitQb }),
    }

    const series = await queryActiveDatabaseMonthlySeries(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(series).toHaveLength(3)
    expect(series[0]).toEqual({
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      count: 100,
    })
    expect(series[2]).toEqual({
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
      count: 200,
    })
    expect(visitQb.getRawOne).toHaveBeenCalledTimes(3)
  })
})

describe('queryVcpPlannerActiveDatabaseActuals', () => {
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
  })

  it('uses last month snapshot as activeDatabaseCountActual', async () => {
    visitQb.getRawOne
      .mockResolvedValueOnce({ activeCount: '100' })
      .mockResolvedValueOnce({ activeCount: '150' })
      .mockResolvedValueOnce({ activeCount: '200' })

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => visitQb }),
    }

    const result = await queryVcpPlannerActiveDatabaseActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result.activeDatabaseCountActual).toBe(200)
    expect(result.activeDatabaseMonthlySeries).toHaveLength(3)
    expect(result.activeDatabaseMonthlySeries.at(-1)?.count).toBe(200)
  })
})
