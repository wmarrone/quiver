import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { DEFAULT_INPUTS } from '../../archimedes/defaults'
import { hydrateArchimedesFromPlannerActuals } from '../../archimedes/hydrateFromPlannerActuals'
import { Location } from '../../../entities/Location'
import { OperatingUnit } from '../../../entities/OperatingUnit'
import { Org } from '../../../entities/Org'
import { VcpPlannerBreakoutService } from '../vcpPlannerBreakoutService'
import type { VcpOrgRollupService } from '../vcpOrgRollupService'
import {
  assemblePlannerActuals,
  emptyPrimitives,
  mergePrimitives,
  monthKeysForWindow,
  type PlannerPrimitives,
} from '../vcpPlannerPrimitives'
import { trailingMonthWindow } from '../vcpTrailingWindow'

const getLocationPrimitiveSlicesFromSnapshot = vi.fn()
const resolveOpsContainmentGraph = vi.fn()
const isGroupOperatingUnit = vi.fn()

vi.mock('../vcpPlannerMetricSnapshot', () => ({
  getLocationPrimitiveSlicesFromSnapshot: (...args: unknown[]) =>
    getLocationPrimitiveSlicesFromSnapshot(...args),
  locationSliceKey: (orgId: number, locationId: number) => `${orgId}:${locationId}`,
}))

vi.mock('../../operational/resolveOpsScope', () => ({
  resolveOpsContainmentGraph: (...args: unknown[]) => resolveOpsContainmentGraph(...args),
}))

vi.mock('../../operational/expandOperatingUnit', () => ({
  isGroupOperatingUnit: (...args: unknown[]) => isGroupOperatingUnit(...args),
}))

function slice(
  revenueCents: number,
  monthKeys: string[],
  overrides: Partial<PlannerPrimitives> = {},
): PlannerPrimitives {
  return {
    ...emptyPrimitives(monthKeys),
    revenueCents,
    revenueCentsSeries: monthKeys.map(() => revenueCents / monthKeys.length),
    totalUnits: revenueCents,
    hoursSeries: monthKeys.map(() => 10),
    usedMinutes: revenueCents * 10,
    ...overrides,
  }
}

describe('VcpPlannerBreakoutService', () => {
  const asOf = new Date('2026-06-04T00:00:00.000Z')
  const window = trailingMonthWindow('T3', asOf)
  const monthKeys = monthKeysForWindow(window)

  let rollupService: { resolvePracticeOrgs: ReturnType<typeof vi.fn> }
  let orgRepo: { find: ReturnType<typeof vi.fn> }
  let locationRepo: { find: ReturnType<typeof vi.fn> }
  let operatingUnitRepo: { find: ReturnType<typeof vi.fn> }
  let service: VcpPlannerBreakoutService

  beforeEach(() => {
    vi.clearAllMocks()
    rollupService = { resolvePracticeOrgs: vi.fn() }
    orgRepo = { find: vi.fn() }
    locationRepo = { find: vi.fn() }
    operatingUnitRepo = { find: vi.fn() }

    const dataSource = {
      getRepository: (entity: unknown) => {
        if (entity === Org) return orgRepo
        if (entity === Location) return locationRepo
        if (entity === OperatingUnit) return operatingUnitRepo
        throw new Error(`unexpected repository ${String(entity)}`)
      },
    } as unknown as DataSource

    service = new VcpPlannerBreakoutService(
      dataSource,
      rollupService as unknown as VcpOrgRollupService,
    )

    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [10],
      orgSlugs: ['practice-a'],
    })

    orgRepo.find.mockResolvedValue([
      {
        id: 10,
        slug: 'practice-a',
        name: 'Practice A',
        type: 'practice',
        isPracticeGroup: false,
      },
    ])

    locationRepo.find.mockResolvedValue([
      {
        id: 101,
        slug: 'loc-a',
        name: 'Location A',
        orgId: 10,
        operatingUnitId: 7,
      },
      {
        id: 102,
        slug: 'loc-b',
        name: 'Location B',
        orgId: 10,
        operatingUnitId: 7,
      },
    ])

    operatingUnitRepo.find.mockResolvedValue([
      { id: 7, slug: 'ou-main', name: 'Main OU', orgId: 10 },
    ])

    isGroupOperatingUnit.mockResolvedValue(false)

    resolveOpsContainmentGraph.mockResolvedValue({
      networks: [],
      practices: [{ id: 10, slug: 'practice-a', name: 'Practice A', parentOrgId: null }],
    })

    getLocationPrimitiveSlicesFromSnapshot.mockResolvedValue({
      ok: true,
      slices: new Map([
        ['10:101', slice(100_00, monthKeys)],
        ['10:102', slice(200_00, monthKeys)],
        [
          '10:0',
          slice(50_00, monthKeys, {
            usedMinutes: 0,
            hoursSeries: monthKeys.map(() => 0),
          }),
        ],
      ]),
    })
  })

  it('reconciles the root with merge+hydrate of all location and unattributed slices', async () => {
    const locA = slice(100_00, monthKeys)
    const locB = slice(200_00, monthKeys)
    const unattributed = slice(50_00, monthKeys, {
      usedMinutes: 0,
      hoursSeries: monthKeys.map(() => 0),
    })
    const merged = mergePrimitives(mergePrimitives(locA, locB), unattributed)
    const expectedActuals = assemblePlannerActuals(merged, {
      horizon: 'T3',
      computedAt: asOf.toISOString(),
      window,
      practiceOrgCount: 1,
      practiceOrgSlugs: ['practice-a'],
    })
    const expectedHydrated = hydrateArchimedesFromPlannerActuals(
      expectedActuals,
      DEFAULT_INPUTS,
    ).inputs

    const result = await service.getBreakout(10, 'T3', null, asOf)

    const root = result.nodes.find((n) => n.parentId == null)
    expect(root).toBeDefined()
    expect(root!.hydratedBase).toEqual(expectedHydrated)
    expect(result.nodes.some((n) => n.kind === 'unattributed')).toBe(true)

    expect(getLocationPrimitiveSlicesFromSnapshot).toHaveBeenCalledTimes(1)
    expect(getLocationPrimitiveSlicesFromSnapshot).toHaveBeenCalledWith(
      expect.anything(),
      [10],
      'T3',
      {
        neededKeys: expect.arrayContaining(['10:101', '10:102']),
        optionalKeys: ['10:0'],
      },
      asOf,
    )
  })

  it('does not hang operating units under a practice-group network node', async () => {
    resolveOpsContainmentGraph.mockResolvedValue({
      networks: [
        {
          id: 20,
          slug: 'network-pg',
          name: 'PG Network',
          parentOrgId: null,
          isPracticeGroup: true,
        },
      ],
      practices: [{ id: 10, slug: 'practice-a', name: 'Practice A', parentOrgId: 20 }],
    })

    orgRepo.find.mockResolvedValue([
      {
        id: 20,
        slug: 'network-pg',
        name: 'PG Network',
        type: 'network',
        isPracticeGroup: true,
      },
      {
        id: 10,
        slug: 'practice-a',
        name: 'Practice A',
        type: 'practice',
        isPracticeGroup: false,
      },
    ])

    const result = await service.getBreakout(20, 'T3', null, asOf)
    const network = result.nodes.find((n) => n.kind === 'network')
    const ou = result.nodes.find((n) => n.kind === 'operating_unit')
    expect(network).toBeDefined()
    expect(ou).toBeDefined()
    expect(ou!.parentId).toBe('practice:practice-a')
    expect(ou!.parentId).not.toBe(network!.id)
  })

  it('does not create operating-unit nodes for group units', async () => {
    operatingUnitRepo.find.mockImplementation(async () => {
      return [
        { id: 7, slug: 'ou-main', name: 'Main OU', orgId: 10 },
        { id: 8, slug: 'ou-group', name: 'Group OU', orgId: 20 },
      ]
    })

    isGroupOperatingUnit.mockImplementation(async (_ds: unknown, unit: { orgId: number }) => {
      return unit.orgId === 20
    })

    const result = await service.getBreakout(10, 'T3', null, asOf)

    const findArgs = operatingUnitRepo.find.mock.calls[0]?.[0] as {
      where?: { orgId?: { _value?: number[] } }
    }
    expect(findArgs?.where?.orgId?._value).toEqual([10])

    expect(result.nodes.some((n) => n.id === 'ou:ou-group')).toBe(false)
    expect(result.nodes.some((n) => n.id === 'ou:ou-main')).toBe(true)
  })

  it('hangs locations with unknown operatingUnitId directly under the practice', async () => {
    locationRepo.find.mockResolvedValue([
      {
        id: 101,
        slug: 'loc-a',
        name: 'Location A',
        orgId: 10,
        operatingUnitId: 7,
      },
      {
        id: 103,
        slug: 'loc-orphan',
        name: 'Orphan Location',
        orgId: 10,
        operatingUnitId: 999,
      },
    ])

    getLocationPrimitiveSlicesFromSnapshot.mockResolvedValue({
      ok: true,
      slices: new Map([
        ['10:101', slice(100_00, monthKeys)],
        ['10:103', slice(150_00, monthKeys)],
        ['10:0', slice(0, monthKeys)],
      ]),
    })

    const result = await service.getBreakout(10, 'T3', null, asOf)
    const orphan = result.nodes.find((n) => n.slug === 'loc-orphan')
    expect(orphan).toBeDefined()
    expect(orphan!.kind).toBe('location')
    expect(orphan!.parentId).toBe('practice:practice-a')
  })

  it('excludes ungranted location slices from ancestor totals', async () => {
    const granted = await service.getBreakout(10, 'T3', [101], asOf)
    const full = await service.getBreakout(10, 'T3', null, asOf)

    const grantedRoot = granted.nodes.find((n) => n.parentId == null)!
    const fullRoot = full.nodes.find((n) => n.parentId == null)!

    expect(granted.nodes.filter((n) => n.kind === 'location')).toHaveLength(1)
    expect(grantedRoot.hydratedBase.usedHours).toBeLessThan(fullRoot.hydratedBase.usedHours)
  })

  it('returns empty nodes when the rollup set is empty', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({ orgIds: [], orgSlugs: [] })
    const result = await service.getBreakout(10, 'T3', null, asOf)
    expect(result.nodes).toEqual([])
    expect(result.source).toBe('live')
  })
})
