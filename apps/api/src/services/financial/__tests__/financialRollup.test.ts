import { describe, expect, it } from 'vitest'
import { UNATTRIBUTED_LOCATION_ID } from '../../vcp/vcpAttributedLocation'
import type { FinancialCatalog, FinancialLocationMeta } from '../financialCatalog'
import { centsString } from '../financialCents'
import { emptyFinancialTotals } from '../financialMoneyFold'
import {
  buildFinancialRollupNodes,
  FINANCIAL_ROLLUP_ROOT_ID,
  type FinancialRollupContainment,
} from '../financialRollup'
import { currentMonthWindow, FINANCIAL_FALLBACK_TIME_ZONE } from '../locationMonthWindow'

const asOf = new Date('2026-09-15T17:00:00.000Z')

function loc(
  id: number,
  slug: string,
  name: string,
  orgId: number,
  operatingUnitId: number | null,
): FinancialLocationMeta {
  const timeZone = FINANCIAL_FALLBACK_TIME_ZONE
  const window = { ...currentMonthWindow(asOf, timeZone), locationId: id }
  return {
    id,
    slug,
    name,
    unattributed: false,
    orgId,
    operatingUnitId,
    timeZone,
    window,
  }
}

function unattributed(): FinancialLocationMeta {
  const timeZone = FINANCIAL_FALLBACK_TIME_ZONE
  const window = { ...currentMonthWindow(asOf, timeZone), locationId: UNATTRIBUTED_LOCATION_ID }
  return {
    id: UNATTRIBUTED_LOCATION_ID,
    slug: null,
    name: 'Unattributed',
    unattributed: true,
    orgId: null,
    operatingUnitId: null,
    timeZone,
    window,
  }
}

function catalogOf(locations: FinancialLocationMeta[], orgIds = [10]): FinancialCatalog {
  return {
    orgIds,
    locationIds: locations.map((l) => l.id),
    locations,
    windowById: new Map(locations.map((l) => [l.id, l.window])),
    union: {
      startInclusive: locations[0]?.window.startInclusive ?? asOf,
      endExclusive: locations[0]?.window.endExclusive ?? asOf,
    },
  }
}

function money(invoiced: number) {
  return { ...emptyFinancialTotals(), invoicedCents: centsString(invoiced) }
}

const practiceOrg = { id: 10, slug: 'arrow', name: 'Arrow Audiology', isPracticeGroup: false }
const emptyContainment: FinancialRollupContainment = { networks: [], practices: [] }

describe('financial location rollup tree', () => {
  it('nests locations under the operating unit they belong to and sums parent cents from those leaves', () => {
    const riverton = loc(11, 'riverton', 'Riverton', 10, 21)
    const lakeside = loc(12, 'lakeside', 'Lakeside', 10, 21)
    const nodes = buildFinancialRollupNodes({
      catalog: catalogOf([riverton, lakeside]),
      moneyByLocationId: new Map([
        [11, money(1000)],
        [12, money(2500)],
      ]),
      practiceOrgs: [practiceOrg],
      leafUnits: [{ id: 21, slug: 'north', name: 'North', orgId: 10 }],
      containment: emptyContainment,
    })

    const practice = nodes.find((n) => n.kind === 'practice')
    const unit = nodes.find((n) => n.kind === 'operating_unit')
    const rivertonNode = nodes.find((n) => n.slug === 'riverton')
    const lakesideNode = nodes.find((n) => n.slug === 'lakeside')
    expect(practice?.parentId).toBeNull()
    expect(unit?.parentId).toBe(practice?.id)
    expect(rivertonNode?.parentId).toBe(unit?.id)
    expect(lakesideNode?.parentId).toBe(unit?.id)
    expect(unit?.invoicedCents).toBe(centsString(3500))
    expect(practice?.invoicedCents).toBe(centsString(3500))
    expect(nodes.some((n) => n.id === FINANCIAL_ROLLUP_ROOT_ID)).toBe(false)
  })

  it('unit-scoped catalog omits Unattributed and locations that were pruned before the fold', () => {
    const riverton = loc(11, 'riverton', 'Riverton', 10, 21)
    const nodes = buildFinancialRollupNodes({
      catalog: catalogOf([riverton]),
      moneyByLocationId: new Map([[11, money(1000)]]),
      practiceOrgs: [practiceOrg],
      leafUnits: [{ id: 21, slug: 'north', name: 'North', orgId: 10 }],
      containment: emptyContainment,
    })

    expect(nodes.some((n) => n.kind === 'unattributed')).toBe(false)
    expect(nodes.map((n) => n.slug).filter((s) => s != null)).toEqual(
      expect.arrayContaining(['arrow', 'north', 'riverton']),
    )
    expect(nodes.some((n) => n.slug === 'downtown' || n.slug === 'lakeside')).toBe(false)
    const practice = nodes.find((n) => n.kind === 'practice')
    expect(practice?.invoicedCents).toBe(centsString(1000))
  })

  it('places a location with no operating unit directly under the practice', () => {
    const downtown = loc(13, 'downtown', 'Downtown', 10, null)
    const nodes = buildFinancialRollupNodes({
      catalog: catalogOf([downtown]),
      moneyByLocationId: new Map([[13, money(400)]]),
      practiceOrgs: [practiceOrg],
      leafUnits: [{ id: 21, slug: 'north', name: 'North', orgId: 10 }],
      containment: emptyContainment,
    })

    const practice = nodes.find((n) => n.kind === 'practice')
    const downtownNode = nodes.find((n) => n.slug === 'downtown')
    expect(downtownNode?.parentId).toBe(practice?.id)
    expect(nodes.some((n) => n.kind === 'operating_unit')).toBe(false)
  })

  it('hangs Unattributed under the sole practice so practice dashboards stay one tree', () => {
    const riverton = loc(11, 'riverton', 'Riverton', 10, 21)
    const nodes = buildFinancialRollupNodes({
      catalog: catalogOf([riverton, unattributed()]),
      moneyByLocationId: new Map([
        [11, money(1000)],
        [UNATTRIBUTED_LOCATION_ID, money(200)],
      ]),
      practiceOrgs: [practiceOrg],
      leafUnits: [{ id: 21, slug: 'north', name: 'North', orgId: 10 }],
      containment: emptyContainment,
    })

    const practice = nodes.find((n) => n.kind === 'practice')
    const un = nodes.find((n) => n.kind === 'unattributed')
    expect(un?.parentId).toBe(practice?.id)
    expect(practice?.invoicedCents).toBe(centsString(1200))
  })

  it('keeps a Total root when two practices are in the rollup and does not put one practice’s dollars on the other', () => {
    const locA = loc(11, 'riverton', 'Riverton', 10, null)
    const locB = loc(21, 'oak', 'Oak Street', 20, null)
    const nodes = buildFinancialRollupNodes({
      catalog: catalogOf([locA, locB], [10, 20]),
      moneyByLocationId: new Map([
        [11, money(1000)],
        [21, money(4000)],
      ]),
      practiceOrgs: [
        practiceOrg,
        { id: 20, slug: 'lakeside-ent', name: 'Lakeside ENT', isPracticeGroup: false },
      ],
      leafUnits: [],
      containment: emptyContainment,
    })

    const root = nodes.find((n) => n.id === FINANCIAL_ROLLUP_ROOT_ID)
    const arrow = nodes.find((n) => n.slug === 'arrow')
    const lakeside = nodes.find((n) => n.slug === 'lakeside-ent')
    expect(root?.kind).toBe('root')
    expect(arrow?.parentId).toBe(root?.id)
    expect(lakeside?.parentId).toBe(root?.id)
    expect(arrow?.invoicedCents).toBe(centsString(1000))
    expect(lakeside?.invoicedCents).toBe(centsString(4000))
    expect(root?.invoicedCents).toBe(centsString(5000))
  })
})
