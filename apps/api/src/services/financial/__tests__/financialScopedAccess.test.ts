import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { UNATTRIBUTED_LOCATION_ID } from '../../vcp/vcpAttributedLocation'
import { catalogHeadingYearMonth, loadFinancialCatalog } from '../financialCatalog'
import { currentMonthWindow, FINANCIAL_FALLBACK_TIME_ZONE } from '../locationMonthWindow'
import { centsString } from '../financialCents'
import { sumFinancialLocationTotals } from '../financialMoneyFold'

const asOf = new Date('2026-09-15T17:00:00.000Z')

const ALL_LOCS = [
  {
    id: 11,
    slug: 'riverton',
    name: 'Riverton',
    timeZone: 'America/Chicago',
    orgId: 10,
    operatingUnitId: 21,
  },
  {
    id: 12,
    slug: 'lakeside',
    name: 'Lakeside',
    timeZone: 'America/Chicago',
    orgId: 10,
    operatingUnitId: 21,
  },
  {
    id: 13,
    slug: 'downtown',
    name: 'Downtown',
    timeZone: 'America/Chicago',
    orgId: 10,
    operatingUnitId: null,
  },
]

function mockDs(locations = ALL_LOCS): DataSource {
  return {
    getRepository: () => ({
      find: async () => locations,
    }),
  } as unknown as DataSource
}

function rollupOf(orgIds: number[]) {
  return {
    resolvePracticeOrgs: vi.fn(async (focusOrgId: number) => ({
      orgIds: focusOrgId === orgIds[0] ? orgIds : [],
      orgSlugs: orgIds.map(String),
    })),
  }
}

describe('financial catalog scoped access', () => {
  it('unit-scoped requested ids prune Unattributed and ungranted locations; totals equal the granted sum', async () => {
    const rollup = rollupOf([10])
    const catalog = await loadFinancialCatalog(mockDs(), rollup as never, 10, asOf, [11, 12])
    expect(catalog.locationIds).toEqual([11, 12])
    expect(catalog.locationIds).not.toContain(13)
    expect(catalog.locationIds).not.toContain(UNATTRIBUTED_LOCATION_ID)
    expect(catalog.locations.some((l) => l.unattributed)).toBe(false)

    const money = catalog.locations.map((loc) => ({
      locationSlug: loc.slug,
      locationName: loc.name,
      unattributed: loc.unattributed,
      timeZone: loc.timeZone,
      invoicedCents: loc.id === 11 ? '1000' : '2500',
      deliveredCents: '0',
      deliveredUnverifiedCents: '0',
      collectedCents: '0',
      adjustmentCents: '0',
    }))
    const totals = sumFinancialLocationTotals(money)
    expect(totals.invoicedCents).toBe(centsString(3500))
    expect(parseInt(totals.invoicedCents, 10)).not.toBe(1000 + 2500 + 8000 + 400)
  })

  it('unrestricted catalog includes Unattributed', async () => {
    const catalog = await loadFinancialCatalog(mockDs(), rollupOf([10]) as never, 10, asOf)
    expect(catalog.locationIds).toContain(UNATTRIBUTED_LOCATION_ID)
    expect(catalog.locations.some((l) => l.unattributed)).toBe(true)
    expect(catalog.locationIds).toEqual([11, 12, 13, UNATTRIBUTED_LOCATION_ID])
  })

  it('loads only the focus org rollup, not a client-chosen org', async () => {
    const rollup = rollupOf([10])
    const catalog = await loadFinancialCatalog(mockDs(), rollup as never, 10, asOf)
    expect(rollup.resolvePracticeOrgs).toHaveBeenCalledWith(10)
    expect(catalog.orgIds).toEqual([10])
    expect(catalog.locationIds).not.toContain(99)
  })

  it('Pacific-only catalog heading is that location’s month, not Chicago’s', () => {
    const pacificAsOf = new Date('2026-09-01T06:00:00.000Z')
    const chicago = currentMonthWindow(pacificAsOf, FINANCIAL_FALLBACK_TIME_ZONE)
    const pacific = currentMonthWindow(pacificAsOf, 'America/Los_Angeles')
    expect(chicago.month).toBe(9)
    expect(pacific.month).toBe(8)
    const heading = catalogHeadingYearMonth(
      {
        orgIds: [10],
        locationIds: [11],
        locations: [
          {
            id: 11,
            slug: 'honolulu-adjacent',
            name: 'Pacific',
            unattributed: false,
            orgId: 10,
            operatingUnitId: null,
            timeZone: 'America/Los_Angeles',
            window: { ...pacific, locationId: 11 },
          },
        ],
        windowById: new Map([[11, { ...pacific, locationId: 11 }]]),
        union: { startInclusive: pacific.startInclusive, endExclusive: pacific.endExclusive },
      },
      chicago,
    )
    expect(heading).toEqual({ year: pacific.year, month: pacific.month })
  })
})
