import {
  accumulateGroupDbTotals,
  dbGrowthKind,
  dbNowFromSim,
  isDbGrowing,
  isDbShrinking,
  sumUnitDbTotals,
  unitDbGrowthKind,
} from '@/components/vcp/vcpDbGrowth'
import type { ArchimedesSimResult } from '@quiver/types'
import { describe, expect, it } from 'vitest'

function sim(partial: Partial<ArchimedesSimResult>): ArchimedesSimResult {
  return {
    series: [],
    cumRev: 0,
    monthlyNow: 0,
    annualNow: 0,
    finalMonthly: 0,
    finalAnnual: 0,
    finalDB: 0,
    utilNow: 0.8,
    finalUtil: 0.8,
    wastedNow: 0,
    totalWasted: 0,
    wastedPrivNow: 0,
    wastedTpaNow: 0,
    haidPrivNow: 0,
    haidTpaNow: 0,
    haidPrivFinal: 0,
    haidTpaFinal: 0,
    revPerHourNow: 200,
    tpaRevShareNow: 0,
    availNewResolved: 0,
    tpaNewResolved: 0,
    usedHoursResolved: 0,
    ...partial,
  }
}

function monthDb(DB: number) {
  return {
    month: 0,
    DB,
    revenue: 0,
    cumRev: 0,
    revPriv: 0,
    revTpa: 0,
    newBuyers: 0,
    fitsTpa: 0,
    buyersPriv: 0,
    repurchasers: 0,
    haidPriv: 0,
    haidTpa: 0,
    wasted: 0,
    wastedPriv: 0,
    wastedTpa: 0,
    util: 0.8,
  }
}

describe('dbGrowthKind', () => {
  it('classifies growing / shrinking / flat at the ±0.5 boundary', () => {
    expect(dbGrowthKind(1000, 1000.5)).toBe('flat')
    expect(dbGrowthKind(1000, 999.5)).toBe('flat')
    expect(dbGrowthKind(1000, 1000.51)).toBe('growing')
    expect(dbGrowthKind(1000, 999.49)).toBe('shrinking')
  })
})

describe('unit helpers', () => {
  it('reads DB from series[0] and classifies the unit', () => {
    const growing = sim({ series: [monthDb(1000)], finalDB: 1100 })
    expect(dbNowFromSim(growing)).toBe(1000)
    expect(unitDbGrowthKind(growing)).toBe('growing')
    expect(isDbGrowing(growing)).toBe(true)
    expect(isDbShrinking(growing)).toBe(false)

    const shrinking = sim({ series: [monthDb(1000)], finalDB: 900 })
    expect(isDbShrinking(shrinking)).toBe(true)
    expect(isDbGrowing(shrinking)).toBe(false)

    const emptySeries = sim({ finalDB: 50 })
    expect(dbNowFromSim(emptySeries)).toBe(0)
    expect(unitDbGrowthKind(emptySeries)).toBe('growing')
  })
})

describe('rollups', () => {
  it('sums plan DB totals across units', () => {
    expect(
      sumUnitDbTotals([
        { sim: sim({ series: [monthDb(100)], finalDB: 120 }) },
        { sim: sim({ series: [monthDb(200)], finalDB: 180 }) },
      ]),
    ).toEqual({ dbNow: 300, finalDB: 300 })
  })

  it('rolls DB into ancestor groups', () => {
    const map = accumulateGroupDbTotals(
      [
        { groupSlug: 'child', sim: sim({ series: [monthDb(100)], finalDB: 110 }) },
        { groupSlug: 'parent', sim: sim({ series: [monthDb(50)], finalDB: 40 }) },
      ],
      [
        { slug: 'parent', parentGroupSlug: null },
        { slug: 'child', parentGroupSlug: 'parent' },
      ],
    )
    expect(map.get('child')).toEqual({ dbNow: 100, finalDB: 110 })
    expect(map.get('parent')).toEqual({ dbNow: 150, finalDB: 150 })
  })
})
