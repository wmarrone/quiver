import { describe, expect, it } from 'vitest'
import { buildFinancialLocationMeta, type FinancialCatalog } from '../financialCatalog'
import {
  locationBeforeInstantOr,
  locationInstantWindowOr,
  locationServiceDeliveredWindowOr,
} from '../financialLocationPredicates'
import { civilDateThroughAsOf, currentMonthWindow } from '../locationMonthWindow'

function catalogOf(
  asOf: Date,
  locations: Array<{ id: number; timeZone: string }>,
): FinancialCatalog {
  const metas = locations.map((l) =>
    buildFinancialLocationMeta(
      l.id,
      `loc-${l.id}`,
      `Loc ${l.id}`,
      l.id === 0,
      l.id === 0 ? null : 10,
      null,
      l.timeZone,
      asOf,
    ),
  )
  const windowById = new Map(metas.map((l) => [l.id, l.window]))
  return {
    orgIds: [10],
    locationIds: metas.map((l) => l.id),
    locations: metas,
    windowById,
    union: {
      startInclusive: new Date(
        Math.min(...[...windowById.values()].map((w) => w.startInclusive.getTime())),
      ),
      endExclusive: new Date(
        Math.max(...[...windowById.values()].map((w) => w.endExclusive.getTime())),
      ),
    },
  }
}

describe('financial location SQL predicates', () => {
  const asOf = new Date('2026-09-15T17:00:00.000Z')

  it('default window is the location-TZ instant month, not a single union bound', () => {
    const chicago = currentMonthWindow(asOf, 'America/Chicago')
    const pacific = currentMonthWindow(asOf, 'America/Los_Angeles')
    const catalog = catalogOf(asOf, [
      { id: 11, timeZone: 'America/Chicago' },
      { id: 12, timeZone: 'America/Los_Angeles' },
    ])
    const pred = locationInstantWindowOr('invoice.locationId', 'invoice.issuedAt', catalog, 'inv')
    expect(pred.sql).toContain('invoice.locationId = :invLoc0')
    expect(pred.sql).toContain('invoice.locationId = :invLoc1')
    expect(pred.sql).toContain(' OR ')
    expect(pred.params.invStart0).toEqual(chicago.startInclusive)
    expect(pred.params.invEnd0).toEqual(chicago.endExclusive)
    expect(pred.params.invStart1).toEqual(pacific.startInclusive)
    expect(pred.params.invEnd1).toEqual(pacific.endExclusive)
  })

  it('civilThroughAsOf selector emits UTC-midnight calendar-date bounds through as-of', () => {
    const chicagoCivil = civilDateThroughAsOf(asOf, 'America/Chicago')
    const catalog = catalogOf(asOf, [{ id: 11, timeZone: 'America/Chicago' }])
    const pred = locationInstantWindowOr(
      'invoice.locationId',
      'invoice.issuedAt',
      catalog,
      'inv',
      'civilThroughAsOf',
    )
    expect(pred.params.invStart0).toEqual(chicagoCivil.startInclusive)
    expect(pred.params.invEnd0).toEqual(chicagoCivil.endExclusive)
    expect((pred.params.invStart0 as Date).toISOString()).toBe('2026-09-01T00:00:00.000Z')
    expect((pred.params.invEnd0 as Date).toISOString()).toBe('2026-09-16T00:00:00.000Z')
  })

  it('service delivered window keeps Chicago September on local EOD, not UTC midnight', () => {
    const asOfMid = new Date('2026-09-16T18:30:00.000Z')
    const catalog = catalogOf(asOfMid, [{ id: 11, timeZone: 'America/Chicago' }])
    const pred = locationServiceDeliveredWindowOr('invoice.locationId', catalog, asOfMid, 'delSvc')
    const stillAugust = new Date('2026-09-01T04:30:00.000Z')
    expect((pred.params.delSvcStart0 as Date).getTime()).toBeGreaterThan(stillAugust.getTime())
    expect(pred.sql).toContain('visit.scheduledAt')
    expect(pred.sql).toContain('delSvcEod')
  })

  it('stuck-appointment bound is per-location end of local day', () => {
    const pred = locationBeforeInstantOr(
      'visit.locationId',
      'visit.scheduledAt',
      [
        { locationId: 11, before: new Date('2026-09-15T05:00:00.000Z') },
        { locationId: 12, before: new Date('2026-09-15T07:00:00.000Z') },
      ],
      'stuck',
    )
    expect(pred.sql).toContain('visit.scheduledAt < :stuckBefore0')
    expect(pred.sql).toContain('visit.scheduledAt < :stuckBefore1')
    expect(pred.params.stuckLoc0).toBe(11)
    expect(pred.params.stuckLoc1).toBe(12)
  })
})
