import { beforeEach, describe, expect, it, vi } from 'vitest'
import { queryActiveDatabaseDeclineMonthlySeries } from '../vcpPlannerActiveDatabaseDeclineActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('queryActiveDatabaseDeclineMonthlySeries', () => {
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

  it('returns three monthly snapshots for T3 with rate from prior month denominator', async () => {
    const activeCountByCall = ['1000', '990', '950']
    const fellOutByCall = ['10', '8', '5']
    let activeCountCallIndex = 0
    let fellOutCallIndex = 0
    visitQb.select.mockImplementation((_sql, alias) => {
      if (alias === 'activeCount') {
        visitQb.getRawOne.mockResolvedValueOnce({
          activeCount: activeCountByCall[activeCountCallIndex++] ?? '0',
        })
      } else if (alias === 'fellOutCount') {
        visitQb.getRawOne.mockResolvedValueOnce({
          fellOutCount: fellOutByCall[fellOutCallIndex++] ?? '0',
        })
      }
      return visitQb
    })

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => visitQb }),
    }

    const series = await queryActiveDatabaseDeclineMonthlySeries(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(series).toHaveLength(3)
    expect(series[0]?.fellOutCount).toBe(10)
    expect(series[0]?.priorActiveCount).toBe(1000)
    expect(series[0]?.declineRatePercent).toBe(1)
    expect(series[1]?.declineRatePercent).toBe(0.8)
    expect(series[2]?.declineRatePercent).toBe(0.5)
    expect(visitQb.getRawOne).toHaveBeenCalledTimes(6)
  })
})
