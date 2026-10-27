import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assignmentOverlapDaysInMonth,
  computeMonthlyHoursFromWeekly,
  inclusiveDaySpan,
  roundHours,
  RptProviderHoursService,
  sumHours,
  type CalendarMonth,
} from '../rptProviderHoursService'

describe('computeMonthlyHoursFromWeekly', () => {
  it('prorates weekly hours by overlap days', () => {
    expect(computeMonthlyHoursFromWeekly(40, 7)).toBe(40)
    expect(computeMonthlyHoursFromWeekly(40, 14)).toBe(80)
    expect(computeMonthlyHoursFromWeekly(40, 31)).toBeCloseTo(177.142857, 5)
  })
})

describe('assignmentOverlapDaysInMonth', () => {
  it('counts partial month when assignment starts mid-month', () => {
    const days = assignmentOverlapDaysInMonth('2026-02-15', null, 2026, 1)
    expect(days).toBe(14)
  })

  it('returns zero when assignment ends before month starts', () => {
    const days = assignmentOverlapDaysInMonth('2026-01-01', '2026-01-31', 2026, 2)
    expect(days).toBe(0)
  })
})

describe('inclusiveDaySpan', () => {
  it('counts inclusive days', () => {
    const start = new Date('2026-01-01T00:00:00.000Z')
    const end = new Date('2026-01-07T00:00:00.000Z')
    expect(inclusiveDaySpan(start, end)).toBe(7)
  })
})

describe('sumHours', () => {
  it('sums monthly totals for planner card', () => {
    expect(sumHours([160, 320, 320])).toBe(800)
  })

  it('rounds to the nearest whole hour', () => {
    expect(roundHours(177.142857)).toBe(177)
    expect(roundHours(177.5)).toBe(178)
    expect(roundHours(10.4)).toBe(10)
  })
})

describe('rollup hours fills', () => {
  const ORG_ID = 10
  const LOC_A = 1
  const LOC_B = 2
  const MONTHS: CalendarMonth[] = [{ year: 2026, month: 5 }]

  /** Unwrap a TypeORM `In([...])` operator to its list; null for anything else. */
  function inValues(value: unknown): unknown[] | null {
    if (value == null || typeof value !== 'object') return null
    const op = value as { _type?: string; type?: string; _value?: unknown; value?: unknown }
    if ((op._type ?? op.type) !== 'in') return null
    const list = op._value ?? op.value
    return Array.isArray(list) ? list : [list]
  }

  function matchesField(actual: unknown, expected: unknown): boolean {
    if (expected == null) return true
    const list = inValues(expected)
    if (list != null) return list.includes(actual)
    return actual === expected
  }

  /**
   * `LOC_A` already has a persisted cell for the month; `LOC_B` does not, so it
   * is the one missing cell each path has to decide whether to fill.
   */
  function makeService(): {
    service: RptProviderHoursService
    savedRows: Array<Record<string, unknown>>
  } {
    const persisted = [
      {
        orgId: ORG_ID,
        locationId: LOC_A,
        year: 2026,
        month: 5,
        hours: '10.00',
        source: 'computed',
      },
    ]
    const savedRows: Array<Record<string, unknown>> = []

    const dataSource = {
      getRepository: (entity: { name?: string }) => {
        switch (entity.name) {
          case 'Location':
            return {
              find: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) => {
                return [
                  { id: LOC_A, orgId: ORG_ID },
                  { id: LOC_B, orgId: ORG_ID },
                ].filter((row) => matchesField(row.id, where?.id))
              }),
            }
          case 'RptLocationMonthlyHours':
            return {
              find: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) => {
                return persisted.filter((row) => matchesField(row.locationId, where?.locationId))
              }),
              findOne: vi.fn(async () => null),
              create: vi.fn((row: Record<string, unknown>) => row),
              save: vi.fn(async (row: Record<string, unknown>) => {
                savedRows.push(row)
                return row
              }),
            }
          case 'RptProviderLocationAssignment':
            return { find: vi.fn(async () => []) }
          default:
            throw new Error(`Unexpected entity ${entity.name}`)
        }
      },
    }

    return { service: new RptProviderHoursService(dataSource as never), savedRows }
  }

  const priorLazy = process.env.VCP_PLANNER_LAZY_MATERIALIZE
  afterEach(() => {
    if (priorLazy == null) {
      delete process.env.VCP_PLANNER_LAZY_MATERIALIZE
    } else {
      process.env.VCP_PLANNER_LAZY_MATERIALIZE = priorLazy
    }
  })

  it('materializes missing cells even when lazy materialize is off', async () => {
    // The precompute job runs with the flag off in prod — gating its fills on
    // the flag would make the backfill a silent no-op.
    process.env.VCP_PLANNER_LAZY_MATERIALIZE = 'false'
    const { service, savedRows } = makeService()

    const written = await service.materializeRollupLocationHoursForMonths([ORG_ID], MONTHS)

    expect(written).toBe(1)
    expect(savedRows).toHaveLength(1)
    expect(savedRows[0]).toMatchObject({ orgId: ORG_ID, locationId: LOC_B, year: 2026, month: 5 })
  })

  it('stops before the next hours cell when the lease is lost', async () => {
    const { service, savedRows } = makeService()
    const stop = vi.fn(() => {
      if (stop.mock.calls.length > 2) throw new Error('lost')
    })

    await expect(
      service.materializeRollupLocationHoursForMonths(
        [ORG_ID],
        [
          { year: 2026, month: 5 },
          { year: 2026, month: 6 },
        ],
        { throwIfLostLease: stop },
      ),
    ).rejects.toThrow('lost')

    expect(savedRows).toHaveLength(1)
  })

  it('leaves missing cells unwritten on the read path when lazy materialize is off', async () => {
    process.env.VCP_PLANNER_LAZY_MATERIALIZE = 'false'
    const { service, savedRows } = makeService()

    const totals = await service.sumRollupLocationHoursForMonths([ORG_ID], MONTHS)

    expect(savedRows).toHaveLength(0)
    expect(totals.get('2026-5')).toBe(10)
  })

  it('writes a missing hours cell on the read path when lazy materialize is on', async () => {
    process.env.VCP_PLANNER_LAZY_MATERIALIZE = 'true'
    const { service, savedRows } = makeService()

    await service.sumRollupLocationHoursForMonths([ORG_ID], MONTHS)

    expect(savedRows).toHaveLength(1)
    expect(savedRows[0]).toMatchObject({ orgId: ORG_ID, locationId: LOC_B, year: 2026, month: 5 })
  })

  it('scopes the read path to one location', async () => {
    process.env.VCP_PLANNER_LAZY_MATERIALIZE = 'false'
    const { service } = makeService()

    const locA = await service.sumRollupLocationHoursForMonths([ORG_ID], MONTHS, {
      locationIds: [LOC_A],
    })
    const locB = await service.sumRollupLocationHoursForMonths([ORG_ID], MONTHS, {
      locationIds: [LOC_B],
    })

    expect(locA.get('2026-5')).toBe(10)
    expect(locB.get('2026-5')).toBe(0)
  })
})
