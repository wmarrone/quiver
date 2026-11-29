import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CdrFeeMappingService } from '../cdrFeeMappingService.js'

describe('CdrFeeMappingService', () => {
  let lineQb: {
    leftJoin: ReturnType<typeof vi.fn>
    select: ReturnType<typeof vi.fn>
    addSelect: ReturnType<typeof vi.fn>
    where: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    groupBy: ReturnType<typeof vi.fn>
    addGroupBy: ReturnType<typeof vi.fn>
    orderBy: ReturnType<typeof vi.fn>
    addOrderBy: ReturnType<typeof vi.fn>
    getRawMany: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
  }
  let feeRepo: {
    findOne: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
    save: ReturnType<typeof vi.fn>
    remove: ReturnType<typeof vi.fn>
  }
  let service: CdrFeeMappingService

  beforeEach(() => {
    lineQb = {
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn(),
      getRawOne: vi.fn(),
    }
    feeRepo = {
      findOne: vi.fn(),
      create: vi.fn((row: unknown) => row),
      save: vi.fn(async (row: unknown) => row),
      remove: vi.fn(async () => undefined),
    }
    const dataSource = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrLineItem') {
          return { createQueryBuilder: () => lineQb }
        }
        if (entity.name === 'CdrFeeMapping') {
          return feeRepo
        }
        throw new Error(`Unexpected entity ${entity.name}`)
      },
      query: vi.fn(async () => []),
      transaction: async <T>(fn: (em: unknown) => Promise<T>): Promise<T> => fn(dataSource),
    }
    service = new CdrFeeMappingService(dataSource as never)
  })

  it('lists FEE descriptions with aggregates and mapped roles', async () => {
    lineQb.getRawMany.mockResolvedValue([
      {
        description: 'TH Premium Select Fitting Fee',
        lineCount: '22',
        totalAmountCents: '1760000',
        avgAmountCents: '80000',
        feeRole: 'tpa_fitting_fee',
      },
      {
        description: 'Hear.com Diagnostic Audiogram',
        lineCount: '84',
        totalAmountCents: '713900',
        avgAmountCents: '8500',
        feeRole: null,
      },
    ])

    const result = await service.listForOrg(8)

    expect(result.totalCount).toBe(2)
    expect(result.mappedCount).toBe(1)
    expect(result.rows[0]).toEqual({
      description: 'TH Premium Select Fitting Fee',
      feeRole: 'tpa_fitting_fee',
      lineCount: 22,
      totalAmountCents: 1760000,
      avgAmountCents: 80000,
    })
    expect(lineQb.andWhere).toHaveBeenCalledWith('li.type_code = :feeType', { feeType: 'FEE' })
  })

  it('creates a mapping when none exists', async () => {
    feeRepo.findOne.mockResolvedValue(null)
    lineQb.getRawOne.mockResolvedValue({
      description: 'TH Premium Select Fitting Fee',
      lineCount: '22',
      totalAmountCents: '1760000',
      avgAmountCents: '80000',
      feeRole: 'tpa_fitting_fee',
    })

    const result = await service.upsertMapping(8, {
      description: 'TH Premium Select Fitting Fee',
      feeRole: 'tpa_fitting_fee',
    })

    expect(feeRepo.create).toHaveBeenCalledWith({
      orgId: 8,
      description: 'TH Premium Select Fitting Fee',
      feeRole: 'tpa_fitting_fee',
    })
    expect(feeRepo.save).toHaveBeenCalled()
    expect(result?.feeRole).toBe('tpa_fitting_fee')
  })

  it('deletes the mapping when feeRole is null', async () => {
    feeRepo.findOne.mockResolvedValue({
      id: '1',
      orgId: 8,
      description: 'TH Premium Select Fitting Fee',
      feeRole: 'tpa_fitting_fee',
    })
    lineQb.getRawOne.mockResolvedValue({
      description: 'TH Premium Select Fitting Fee',
      lineCount: '22',
      totalAmountCents: '1760000',
      avgAmountCents: '80000',
      feeRole: null,
    })

    const result = await service.upsertMapping(8, {
      description: 'TH Premium Select Fitting Fee',
      feeRole: null,
    })

    expect(feeRepo.remove).toHaveBeenCalled()
    expect(result?.feeRole).toBeNull()
  })
})
