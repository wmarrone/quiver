import { describe, expect, it } from 'vitest'
import { UNATTRIBUTED_LOCATION_ID } from '../../vcp/vcpAttributedLocation'
import {
  buildFinancialLocationMeta,
  type FinancialCatalog,
  type FinancialLocationMeta,
} from '../financialCatalog'
import { centsString } from '../financialCents'
import {
  assembleFinancialDailySeries,
  foldLocationInstantCents,
  headingTimeZone,
} from '../financialDaily'
import { FINANCIAL_FALLBACK_TIME_ZONE } from '../locationMonthWindow'
import { parseCents } from '../financialCents'
import { sumFinancialLocationTotals } from '../financialMoneyFold'

const asOf = new Date('2026-09-15T17:00:00.000Z')

function loc(id: number, slug: string, timeZone: string): FinancialLocationMeta {
  return buildFinancialLocationMeta(id, slug, slug, false, 10, null, timeZone, asOf)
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
      buildFinancialLocationMeta(
        UNATTRIBUTED_LOCATION_ID,
        null,
        'Unattributed',
        true,
        null,
        null,
        FINANCIAL_FALLBACK_TIME_ZONE,
        asOf,
      ),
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

  it('civil dayMode buckets UTC midnight Sep 1 as 2026-09-01, not Chicago Aug 31', () => {
    const chicago = loc(11, 'riverton', 'America/Chicago')
    const catalog = catalogOf([chicago])
    const fold = foldLocationInstantCents(
      [
        {
          locationId: 11,
          instant: new Date('2026-09-01T00:00:00.000Z'),
          cents: 33315,
          dayMode: 'civil',
        },
      ],
      catalog,
    )
    expect(fold.byDay.get('2026-09-01')).toBe(33315)
    expect(fold.byDay.has('2026-08-31')).toBe(false)
  })

  it('visit instants still fold on the location wall date', () => {
    const chicago = loc(11, 'riverton', 'America/Chicago')
    const catalog = catalogOf([chicago])
    const fold = foldLocationInstantCents(
      [
        {
          locationId: 11,
          instant: new Date('2026-09-16T04:30:00.000Z'),
          cents: 4000,
          dayMode: 'instant',
        },
      ],
      catalog,
    )
    expect(fold.byDay.get('2026-09-15')).toBe(4000)
    expect(fold.byDay.has('2026-09-16')).toBe(false)
  })

  it('keeps an Eastern-ahead civil date after the Chicago heading as-of so the series still ties out', () => {
    // 11:30pm Chicago Sep 15; New York is already Sep 16. Heading stays Chicago.
    const lateChicago = new Date('2026-09-16T04:30:00.000Z')
    const daily = assembleFinancialDailySeries({
      year: 2026,
      month: 9,
      asOf: lateChicago,
      headingTimeZone: FINANCIAL_FALLBACK_TIME_ZONE,
      invoiced: new Map([
        ['2026-08-31', 800],
        ['2026-09-16', 500],
      ]),
      delivered: new Map(),
      unverified: new Map(),
      collected: new Map(),
      adjustment: new Map(),
    })
    expect(daily.some((d) => d.date === '2026-08-31' && d.invoicedCents === centsString(800))).toBe(
      true,
    )
    expect(daily.some((d) => d.date === '2026-09-16' && d.invoicedCents === centsString(500))).toBe(
      true,
    )
    expect(daily.reduce((acc, row) => acc + parseCents(row.invoicedCents), 0)).toBe(1300)
  })
})
