import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VcpPlannerActualsService } from '../vcpPlannerActualsService'
import type { VcpOrgRollupService } from '../vcpOrgRollupService'

describe('VcpPlannerActualsService', () => {
  let rollupService: { resolvePracticeOrgs: ReturnType<typeof vi.fn> }
  let invoiceQb: {
    select: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
  }
  let lineQb: {
    innerJoin: ReturnType<typeof vi.fn>
    select: ReturnType<typeof vi.fn>
    addSelect: ReturnType<typeof vi.fn>
    where: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
  }
  let visitQb: {
    select: ReturnType<typeof vi.fn>
    where: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
  }
  let service: VcpPlannerActualsService

  beforeEach(() => {
    rollupService = { resolvePracticeOrgs: vi.fn() }
    invoiceQb = {
      select: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
    }
    lineQb = {
      innerJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
    }
    visitQb = {
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
    }
    const dataSource = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrInvoice') {
          return { createQueryBuilder: () => invoiceQb }
        }
        if (entity.name === 'CdrLineItem') {
          return { createQueryBuilder: () => lineQb }
        }
        if (entity.name === 'CdrVisit') {
          return { createQueryBuilder: () => visitQb }
        }
        throw new Error(`Unexpected entity ${entity.name}`)
      },
    }
    service = new VcpPlannerActualsService(
      dataSource as never,
      rollupService as unknown as VcpOrgRollupService,
    )
  })

  it('returns null actuals when no practice orgs are in rollup', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({ orgIds: [], orgSlugs: [] })
    const result = await service.getActuals(1, 'T12', new Date('2026-06-04T00:00:00.000Z'))
    expect(result.revenueActual).toBeNull()
    expect(result.totalUnitCountActual).toBeNull()
    expect(result.tpaUnitCountActual).toBeNull()
    expect(result.tpaUnitPercentActual).toBeNull()
    expect(result.activeDatabaseCountActual).toBeNull()
    expect(result.activeDatabaseMonthlySeries).toBeNull()
    expect(result.practiceOrgCount).toBe(0)
    expect(invoiceQb.getRawOne).not.toHaveBeenCalled()
    expect(lineQb.getRawOne).not.toHaveBeenCalled()
    expect(visitQb.getRawOne).not.toHaveBeenCalled()
  })

  it('sums revenue and unit metrics for qualifying invoices', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [10, 11],
      orgSlugs: ['practice-a', 'practice-b'],
    })
    invoiceQb.getRawOne.mockResolvedValue({ totalCents: '123450' })
    lineQb.getRawOne.mockResolvedValue({ totalUnits: '100.0', tpaUnits: '25.0' })
    visitQb.getRawOne
      .mockResolvedValueOnce({ activeCount: '100' })
      .mockResolvedValueOnce({ activeCount: '150' })
      .mockResolvedValueOnce({ activeCount: '200' })

    const result = await service.getActuals(1, 'T3', new Date('2026-06-04T00:00:00.000Z'))
    expect(result.revenueCents).toBe(123450)
    expect(result.revenueActual).toBe(1235)
    expect(result.totalUnitCountActual).toBe(100)
    expect(result.tpaUnitCountActual).toBe(25)
    expect(result.tpaUnitPercentActual).toBe(25)
    expect(result.activeDatabaseCountActual).toBe(200)
    expect(result.activeDatabaseMonthlySeries).toHaveLength(3)
    expect(result.activeDatabaseMonthlySeries?.at(-1)?.count).toBe(200)
    expect(result.practiceOrgCount).toBe(2)
    expect(visitQb.getRawOne).toHaveBeenCalledTimes(3)
    expect(result.periodStart).toBe('2026-03-01')
    expect(result.periodEnd).toBe('2026-05-31')
  })

  it('applies excluded invoice statuses to revenue and unit queries', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [10],
      orgSlugs: ['practice-a'],
    })
    invoiceQb.getRawOne.mockResolvedValue({ totalCents: '0' })
    lineQb.getRawOne.mockResolvedValue({ totalUnits: '0', tpaUnits: '0' })
    visitQb.getRawOne.mockResolvedValue({ activeCount: '0' })

    await service.getActuals(1, 'T12', new Date('2026-06-04T00:00:00.000Z'))

    expect(invoiceQb.andWhere).toHaveBeenCalledWith(
      '(invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))',
      { excludedStatuses: ['draft', 'canceled'] },
    )
    expect(lineQb.andWhere).toHaveBeenCalledWith(
      '(invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))',
      { excludedStatuses: ['draft', 'canceled'] },
    )
    expect(lineQb.andWhere).toHaveBeenCalledWith('line.typeCode = :haidTypeCode', {
      haidTypeCode: 'HAID',
    })
  })

  it('returns null tpa percent when total units are zero', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [10],
      orgSlugs: ['practice-a'],
    })
    invoiceQb.getRawOne.mockResolvedValue({ totalCents: '0' })
    lineQb.getRawOne.mockResolvedValue({ totalUnits: '0', tpaUnits: '0' })
    visitQb.getRawOne.mockResolvedValue({ activeCount: '0' })

    const result = await service.getActuals(1, 'T12', new Date('2026-06-04T00:00:00.000Z'))
    expect(result.totalUnitCountActual).toBe(0)
    expect(result.tpaUnitCountActual).toBe(0)
    expect(result.tpaUnitPercentActual).toBeNull()
  })
})
