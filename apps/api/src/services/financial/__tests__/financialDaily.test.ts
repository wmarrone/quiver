import { describe, expect, it } from 'vitest'
import { UNATTRIBUTED_LOCATION_ID } from '../../vcp/vcpAttributedLocation'
import type { FinancialCatalog, FinancialLocationMeta } from '../financialCatalog'
import { centsString } from '../financialCents'
import {
  assembleFinancialDailySeries,
  foldLocationInstantCents,
  headingTimeZone,
} from '../financialDaily'
import { currentMonthWindow, FINANCIAL_FALLBACK_TIME_ZONE } from '../locationMonthWindow'
import { parseCents } from '../financialCents'
import { sumFinancialLocationTotals } from '../financialMoneyFold'

const asOf = new Date('2026-09-15T17:00:00.000Z')

function loc(
  id: number,
  slug: string,
  timeZone: string,
): FinancialLocationMeta {
  const window = { ...currentMonthWindow(asOf, timeZone), locationId: id }
  return {
    id,
    slug,
    name: slug,
    unattributed: false,
    orgId: 10,
    operatingUnitId: null,
    timeZone,
    window,
  }
}

function catalogOf(locations: FinancialLocationMeta[]): FinancialCatalog {
  return {
    orgIds: [10],
    locationIds: locations.map((l) => l.id),
    locations,
    windowById: new Map(locations.map((l) => [l.id, l.window])),
    union: {
      startInclusive: locations[0]!.window.startInclusive,
      endExclusive: locations[0]!.window.endExclusive,
    },
  }
}

describe('financial daily series fold', () => {
  it('sums location-TZ days to the same cents as location totals (two zones)', () => {
    const chicago = loc(11, 'riverton', 'America/Chicago')
    const pacific = loc(12, 'lakeside', 'America/Los_Angeles')
    const catalog = catalogOf([chicago, pacific])
    const fold = foldLocationInstantCents(
      [
        { locationId: 11, instant: new Date('2026-09-02T17:00:00.000Z'), cents: 1000 },
        { locationId: 11, instant: new Date('2026-09-03T17:00:00.000Z'), cents: 400 },
        { locationId: 12, instant: new Date('2026-09-02T20:00:00.000Z'), cents: 2500 },
      ],
      catalog,
    )
    const daily = assembleFinancialDailySeries({
      year: 2026,
      month: 9,
      asOf,
      headingTimeZone: headingTimeZone(catalog),
      invoiced: fold.byDay,
      delivered: new Map(),
      unverified: new Map(),
      collected: new Map(),
      adjustment: new Map(),
    })
    const daySum = daily.reduce((acc, row) => acc + parseCents(row.invoicedCents), 0)
    const locSum =
      (fold.byLocation.get(11) ?? 0) + (fold.byLocation.get(12) ?? 0)
    expect(daySum).toBe(locSum)
    expect(daySum).toBe(3900)
    expect(daily.some((d) => d.date === '2026-09-01' && d.invoicedCents === '0')).toBe(true)
    expect(daily[daily.length - 1]?.date <= '2026-09-15').toBe(true)
  })

  it('keeps a mixed-TZ date outside the heading month so the sum still ties out', () => {
    const daily = assembleFinancialDailySeries({
      year: 2026,
      month: 9,
      asOf,
      headingTimeZone: FINANCIAL_FALLBACK_TIME_ZONE,
      invoiced: new Map([
        ['2026-08-31', 800],
        ['2026-09-01', 200],
      ]),
      delivered: new Map(),
      unverified: new Map(),
      collected: new Map(),
      adjustment: new Map(),
    })
    expect(daily.reduce((acc, row) => acc + parseCents(row.invoicedCents), 0)).toBe(1000)
    expect(daily.some((d) => d.date === '2026-08-31' && d.invoicedCents === centsString(800))).toBe(
      true,
    )
  })

  it('preserves a negative collected day in the series', () => {
    const chicago = loc(11, 'riverton', 'America/Chicago')
    const catalog = catalogOf([chicago])
    const fold = foldLocationInstantCents(
      [
        { locationId: 11, instant: new Date('2026-09-04T17:00:00.000Z'), cents: 5000 },
        { locationId: 11, instant: new Date('2026-09-05T17:00:00.000Z'), cents: -1200 },
      ],
      catalog,
    )
    const daily = assembleFinancialDailySeries({
      year: 2026,
      month: 9,
      asOf,
      headingTimeZone: chicago.timeZone,
      invoiced: new Map(),
      delivered: new Map(),
      unverified: new Map(),
      collected: fold.byDay,
      adjustment: new Map(),
    })
    const refund = daily.find((d) => d.date === '2026-09-05')
    expect(refund?.collectedCents).toBe(centsString(-1200))
    expect(daily.reduce((acc, row) => acc + parseCents(row.collectedCents), 0)).toBe(3800)
  })

  it('location money rows still sum to the daily invoiced series', () => {
    const chicago = loc(11, 'riverton', 'America/Chicago')
    const catalog = catalogOf([
      chicago,
      {
        id: UNATTRIBUTED_LOCATION_ID,
        slug: null,
        name: 'Unattributed',
        unattributed: true,
        orgId: null,
        operatingUnitId: null,
        timeZone: FINANCIAL_FALLBACK_TIME_ZONE,
        window: {
          ...currentMonthWindow(asOf, FINANCIAL_FALLBACK_TIME_ZONE),
          locationId: UNATTRIBUTED_LOCATION_ID,
        },
      },
    ])
    const fold = foldLocationInstantCents(
      [
        { locationId: 11, instant: new Date('2026-09-08T17:00:00.000Z'), cents: 1000 },
        {
          locationId: UNATTRIBUTED_LOCATION_ID,
          instant: new Date('2026-09-08T17:00:00.000Z'),
          cents: 200,
        },
      ],
      catalog,
    )
    const locations = catalog.locations.map((l) => ({
      locationSlug: l.slug,
      locationName: l.name,
      unattributed: l.unattributed,
      timeZone: l.timeZone,
      invoicedCents: centsString(fold.byLocation.get(l.id) ?? 0),
      deliveredCents: '0',
      deliveredUnverifiedCents: '0',
      collectedCents: '0',
      adjustmentCents: '0',
    }))
    const daily = assembleFinancialDailySeries({
      year: 2026,
      month: 9,
      asOf,
      headingTimeZone: headingTimeZone(catalog),
      invoiced: fold.byDay,
      delivered: new Map(),
      unverified: new Map(),
      collected: new Map(),
      adjustment: new Map(),
    })
    expect(sumFinancialLocationTotals(locations).invoicedCents).toBe(
      centsString(daily.reduce((acc, row) => acc + parseCents(row.invoicedCents), 0)),
    )
  })
})
