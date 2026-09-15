import { describe, expect, it } from 'vitest'
import { currentMonthWindow } from '../locationMonthWindow'
import { locationBeforeInstantOr, locationInstantWindowOr } from '../financialLocationPredicates'
import type { FinancialCatalog } from '../financialCatalog'

function catalogOf(
  locations: Array<{ id: number; timeZone: string; window: ReturnType<typeof currentMonthWindow> }>,
): FinancialCatalog {
  const windowById = new Map(locations.map((l) => [l.id, { ...l.window, locationId: l.id }]))
  return {
    orgIds: [10],
    locationIds: locations.map((l) => l.id),
    locations: locations.map((l) => ({
      id: l.id,
      slug: `loc-${l.id}`,
      name: `Loc ${l.id}`,
      unattributed: l.id === 0,
      orgId: l.id === 0 ? null : 10,
      operatingUnitId: null,
      timeZone: l.timeZone,
      window: { ...l.window, locationId: l.id },
    })),
    windowById,
    union: {
      startInclusive: new Date(Math.min(...[...windowById.values()].map((w) => w.startInclusive.getTime()))),
      endExclusive: new Date(Math.max(...[...windowById.values()].map((w) => w.endExclusive.getTime()))),
    },
  }
}

describe('financial location SQL predicates', () => {
  const asOf = new Date('2026-09-15T17:00:00.000Z')

  it('emits a per-location month window, not a single union bound', () => {
    const chicago = currentMonthWindow(asOf, 'America/Chicago')
    const pacific = currentMonthWindow(asOf, 'America/Los_Angeles')
    const catalog = catalogOf([
      { id: 11, timeZone: 'America/Chicago', window: chicago },
      { id: 12, timeZone: 'America/Los_Angeles', window: pacific },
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
