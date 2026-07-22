import { beforeEach, describe, expect, it, vi } from 'vitest'
import { queryVcpPlannerHoursAvailableActuals } from '../vcpPlannerHoursAvailableActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('queryVcpPlannerHoursAvailableActuals', () => {
  let locationRepo: {
    find: ReturnType<typeof vi.fn>
  }
  let monthlyRepo: {
    find: ReturnType<typeof vi.fn>
    findOne: ReturnType<typeof vi.fn>
    save: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
  }
  let assignmentRepo: {
    find: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    locationRepo = { find: vi.fn() }
    monthlyRepo = {
      find: vi.fn(),
      findOne: vi.fn(),
      save: vi.fn(async (row: unknown) => row),
      create: vi.fn((row: unknown) => row),
    }
    assignmentRepo = { find: vi.fn().mockResolvedValue([]) }
  })

  it('returns null actual when no orgs are in rollup', async () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const result = await queryVcpPlannerHoursAvailableActuals({} as never, {
      orgIds: [],
      window,
    })
    expect(result.hoursAvailableActual).toBeNull()
    expect(result.hoursAvailableMonthlySeries).toEqual([])
  })

  it('sums monthly rollup hours across the window from a batched load', async () => {
    locationRepo.find.mockResolvedValue([{ id: 1, orgId: 10 }])
    // No existing snapshots — materialize path will run per missing cell.
    monthlyRepo.find.mockResolvedValue([])
    monthlyRepo.findOne.mockResolvedValue(null)
    assignmentRepo.find.mockResolvedValue([
      {
        weeklyHours: '40.00',
        effectiveStart: '2026-01-01',
        effectiveEnd: null,
        deactivatedAt: null,
      },
    ])

    const dataSource = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'Location') {
          return locationRepo
        }
        if (entity.name === 'RptLocationMonthlyHours') {
          return monthlyRepo
        }
        if (entity.name === 'RptProviderLocationAssignment') {
          return assignmentRepo
        }
        throw new Error(`Unexpected entity ${entity.name}`)
      },
    }

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const result = await queryVcpPlannerHoursAvailableActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result.hoursAvailableMonthlySeries).toHaveLength(3)
    expect(result.hoursAvailableActual).toBeGreaterThan(0)
    // One batch find for existing snapshots (not one findOne per month).
    expect(monthlyRepo.find).toHaveBeenCalledTimes(1)
  })
})
