import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VcpPlannerActualsService } from '../vcpPlannerActualsService'
import type { VcpOrgRollupService } from '../vcpOrgRollupService'

describe('VcpPlannerActualsService', () => {
  let rollupService: { resolvePracticeOrgs: ReturnType<typeof vi.fn> }
  let qb: {
    select: ReturnType<typeof vi.fn>
    where: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
  }
  let service: VcpPlannerActualsService

  beforeEach(() => {
    rollupService = { resolvePracticeOrgs: vi.fn() }
    qb = {
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
    }
    const dataSource = {
      getRepository: () => ({
        createQueryBuilder: () => qb,
      }),
    }
    service = new VcpPlannerActualsService(
      dataSource as never,
      rollupService as unknown as VcpOrgRollupService,
    )
  })

  it('returns null revenue actual when no practice orgs are in rollup', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({ orgIds: [], orgSlugs: [] })
    const result = await service.getActuals(1, 'T12', new Date('2026-06-04T00:00:00.000Z'))
    expect(result.revenueActual).toBeNull()
    expect(result.practiceOrgCount).toBe(0)
    expect(qb.getRawOne).not.toHaveBeenCalled()
  })

  it('sums invoice totals and converts to whole USD', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [10, 11],
      orgSlugs: ['practice-a', 'practice-b'],
    })
    qb.getRawOne.mockResolvedValue({ totalCents: '123450' })

    const result = await service.getActuals(1, 'T3', new Date('2026-06-04T00:00:00.000Z'))
    expect(result.revenueCents).toBe(123450)
    expect(result.revenueActual).toBe(1235)
    expect(result.practiceOrgCount).toBe(2)
    expect(result.periodStart).toBe('2026-03-01')
    expect(result.periodEnd).toBe('2026-05-31')
    expect(qb.andWhere).toHaveBeenCalled()
  })
})
