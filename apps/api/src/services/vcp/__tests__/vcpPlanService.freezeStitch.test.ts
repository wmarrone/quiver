import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_INPUTS } from '../../archimedes/defaults'
import { VcpPlan } from '../../../entities/VcpPlan'
import { VcpPlanUnit } from '../../../entities/VcpPlanUnit'
import type * as completedMonthOutputs from '../completedMonthOutputs'
import { completedMonthKey } from '../completedMonthOutputs'
import {
  addPlanMonths,
  currentPlanMonth,
  lastCompletedPlanMonth,
  monthKey,
  planMonthsFromStart,
  startDateFromPlanMonth,
} from '@quiver/types'

const queryCompletedMonthOutputs = vi.hoisted(() => vi.fn())

vi.mock('../completedMonthOutputs', async (importOriginal) => {
  const actual = await importOriginal<typeof completedMonthOutputs>()
  return {
    ...actual,
    queryCompletedMonthOutputs,
  }
})

import { createVcpPlanService } from '../vcpPlanService'
import { makeMemoryDataSource, makeModel } from './vcpPlanService.createList.test'

function bindLocation(
  ds: ReturnType<typeof makeMemoryDataSource>['ds'],
  slug: string,
  unitSlug: string,
  locationId: number,
) {
  return (async () => {
    const plan = await ds.getRepository(VcpPlan).findOne({ where: { slug, orgId: 42 } })
    const unit = await ds.getRepository(VcpPlanUnit).findOne({
      where: { slug: unitSlug, planId: plan!.id },
    })
    unit!.locationId = locationId
    unit!.targetOrgId = 42
    unit!.scopeKey = `org:42:loc:${locationId}`
    await ds.getRepository(VcpPlanUnit).save(unit!)
  })()
}

describe('VcpPlanService freeze stitch', () => {
  beforeEach(() => {
    queryCompletedMonthOutputs.mockReset()
  })

  it('activate freezes completed-month actuals, not a flat model.base', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const start = { year: 2026, month: 1 }
    const last = lastCompletedPlanMonth()
    const completed = planMonthsFromStart(start, 12).filter(
      (m) => m.year < last.year || (m.year === last.year && m.month <= last.month),
    )
    const detail = await service.create(42, {
      name: 'Backdated',
      kind: 'planner',
      startDate: '2026-01-01',
      projectionMonths: 12,
      initialUnit: { label: 'North', model: makeModel(3000) },
    })
    await bindLocation(ds, detail.slug, detail.units[0]!.slug, 11)
    const outputs = new Map()
    const dbByUnitMonth = new Map()
    for (const m of completed) {
      const key = completedMonthKey(detail.units[0]!.slug, m)
      outputs.set(key, {
        revenuePriv: 500 + m.month,
        revenueTpa: 0,
        unitsPriv: 2,
        unitsTpa: 0,
        newBuyersPriv: 1,
        newBuyersTpa: 0,
        hoursAvailable: 80,
      })
      dbByUnitMonth.set(key, 400 + m.month)
    }
    queryCompletedMonthOutputs.mockResolvedValue({
      outputs,
      dbSeedByUnit: new Map([[detail.units[0]!.slug, 410]]),
      dbByUnitMonth,
    })
    const before = await service.project(42, detail.slug, 12)
    const beforeJan = before.units[0]!.sim.series.find(
      (p) => p.year === 2026 && p.monthOfYear === 1,
    )
    expect(beforeJan?.committed?.revenuePriv).toBe(501)
    expect(beforeJan?.committed?.revenuePriv).not.toBe(beforeJan?.engine?.revPriv)

    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    const frozen = await service.getRevision(42, detail.slug, 1)
    const frozenJan = frozen.units[0]!.sim.series.find(
      (p) => p.year === 2026 && p.monthOfYear === 1,
    )
    expect(frozenJan?.committed?.revenuePriv).toBe(501)
    expect(frozenJan?.DB).toBe(401)
    const afterProject = await service.project(42, detail.slug, 12)
    expect(afterProject.units[0]!.sim.series[0]!.committed?.revenuePriv).not.toBe(501)
  })

  it('keeps holiday-month authored drivers and committed revenue through activate', async () => {
    const now = currentPlanMonth()
    const holiday = addPlanMonths(now, 2)
    const start = addPlanMonths(now, -6)
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Holiday',
      kind: 'planner',
      startDate: startDateFromPlanMonth(start),
      projectionMonths: 12,
      initialUnit: {
        label: 'North',
        model: {
          base: { ...DEFAULT_INPUTS, availNew: 20, atp: 3000 },
          activeScenarioId: 'goal',
          scenarios: [
            {
              id: 'goal',
              name: 'Goal',
              color: '#047857',
              vals: { availNew: 20 },
              monthly: {
                [monthKey(holiday)]: {
                  drivers: { availNew: 4 },
                  outputs: { revenuePriv: 100 },
                },
              },
            },
          ],
        },
      },
    })
    await bindLocation(ds, detail.slug, detail.units[0]!.slug, 11)
    queryCompletedMonthOutputs.mockResolvedValue({
      outputs: new Map(),
      dbSeedByUnit: new Map(),
      dbByUnitMonth: new Map(),
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    const frozen = await service.getRevision(42, detail.slug, 1)
    const holidayPoint = frozen.units[0]!.sim.series.find(
      (p) => p.year === holiday.year && p.monthOfYear === holiday.month,
    )
    expect(holidayPoint?.committed?.revenuePriv).toBe(100)
    expect(holidayPoint?.engine?.revenue).toBeGreaterThan(100)
  })

  it('assigns per-location hours, not the org sum, and keeps Unattributed hours null', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const a = await service.create(42, {
      name: 'Two sites',
      kind: 'planner',
      startDate: '2026-01-01',
      projectionMonths: 12,
      initialUnit: { label: 'North', model: makeModel(3000) },
    })
    const principal = { effectiveOrgId: 42, isAdmin: false } as Parameters<
      typeof service.createUnit
    >[0]
    const withSouth = await service.createUnit(principal, a.slug, { label: 'South' })
    const north = withSouth.units.find((u) => u.label === 'North')!
    const south = withSouth.units.find((u) => u.label === 'South')!
    await bindLocation(ds, a.slug, north.slug, 11)
    const plan = await ds.getRepository(VcpPlan).findOne({ where: { slug: a.slug, orgId: 42 } })
    const southRow = await ds.getRepository(VcpPlanUnit).findOne({
      where: { slug: south.slug, planId: plan!.id },
    })
    southRow!.locationId = 12
    southRow!.targetOrgId = 42
    southRow!.scopeKey = 'org:42:loc:12'
    await ds.getRepository(VcpPlanUnit).save(southRow!)
    const jan = { year: 2026, month: 1 }
    queryCompletedMonthOutputs.mockResolvedValue({
      outputs: new Map([
        [
          completedMonthKey(north.slug, jan),
          {
            revenuePriv: 10,
            revenueTpa: 0,
            unitsPriv: 1,
            unitsTpa: 0,
            newBuyersPriv: 0,
            newBuyersTpa: 0,
            hoursAvailable: 40,
          },
        ],
        [
          completedMonthKey(south.slug, jan),
          {
            revenuePriv: 10,
            revenueTpa: 0,
            unitsPriv: 3,
            unitsTpa: 0,
            newBuyersPriv: 0,
            newBuyersTpa: 0,
            hoursAvailable: 90,
          },
        ],
      ]),
      dbSeedByUnit: new Map(),
      dbByUnitMonth: new Map(),
    })
    const proj = await service.project(42, a.slug, 12)
    const nJan = proj.units.find((u) => u.unitSlug === north.slug)!.sim.series[0]!
    const sJan = proj.units.find((u) => u.unitSlug === south.slug)!.sim.series[0]!
    expect(nJan.committed?.hoursAvailable).toBe(40)
    expect(sJan.committed?.hoursAvailable).toBe(90)
    expect(nJan.committed?.newBuyersPriv).toBe(0)
    expect(sJan.committed?.unitsPriv).toBe(3)
  })

  it('fails activate when completed-month actuals throw', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Fail actuals',
      kind: 'planner',
      startDate: '2026-01-01',
      initialUnit: { label: 'North', model: makeModel(3000) },
    })
    await bindLocation(ds, detail.slug, detail.units[0]!.slug, 11)
    queryCompletedMonthOutputs.mockRejectedValue(new Error('cdr unavailable'))
    await service.setStatus(42, detail.slug, 'approved')
    await expect(service.setStatus(42, detail.slug, 'active')).rejects.toThrow('cdr unavailable')
  })

  it('does not append an extra month when the window is fully elapsed', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Elapsed',
      kind: 'planner',
      startDate: '2020-01-01',
      projectionMonths: 12,
      initialUnit: { label: 'North', model: makeModel(3000) },
    })
    await bindLocation(ds, detail.slug, detail.units[0]!.slug, 11)
    queryCompletedMonthOutputs.mockResolvedValue({
      outputs: new Map(),
      dbSeedByUnit: new Map(),
      dbByUnitMonth: new Map(),
    })
    const proj = await service.project(42, detail.slug, 12)
    expect(proj.units[0]!.sim.series).toHaveLength(12)
  })
})
