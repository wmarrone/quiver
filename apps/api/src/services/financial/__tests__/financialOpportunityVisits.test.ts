import { describe, expect, it } from 'vitest'
import { foldOpportunityVisitsByLocation } from '../financialOpportunityVisits'

describe('foldOpportunityVisitsByLocation', () => {
  it('sums visit counts and invoiced cents by location, not by day', () => {
    const folded = foldOpportunityVisitsByLocation([
      { locationId: 11, visitCount: 2, invoicedCents: 1000 },
      { locationId: 11, visitCount: 1, invoicedCents: 400 },
      { locationId: 12, visitCount: 3, invoicedCents: 0 },
    ])
    expect(folded.find((r) => r.locationId === 11)).toEqual({
      locationId: 11,
      visitCount: 3,
      invoicedCents: 1400,
    })
    expect(folded.find((r) => r.locationId === 12)).toEqual({
      locationId: 12,
      visitCount: 3,
      invoicedCents: 0,
    })
    expect(folded).toHaveLength(2)
  })
})
