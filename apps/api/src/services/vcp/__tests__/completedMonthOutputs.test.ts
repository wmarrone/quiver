import { describe, expect, it } from 'vitest'
import { UNATTRIBUTED_LOCATION_ID } from '../vcpAttributedLocation'
import { activeDatabaseLocationMonthKey, resolveUnitLocationIds } from '../completedMonthOutputs'

describe('activeDatabaseLocationMonthKey', () => {
  it('maps a 0-based January series row onto plan month 1', () => {
    expect(activeDatabaseLocationMonthKey(11, { year: 2026, month: 0 })).toBe('11:2026-1')
  })
})

describe('resolveUnitLocationIds', () => {
  it('uses the unattributed sentinel, not location 0 invented from a null bind', async () => {
    const ids = await resolveUnitLocationIds({} as never, {
      unitSlug: 'u',
      targetOrgId: 9,
      locationId: null,
      operatingUnitId: null,
      unattributed: true,
      scopeKey: 'org:9:unattributed',
    })
    expect(ids).toEqual([UNATTRIBUTED_LOCATION_ID])
  })

  it('sums operating-unit member locations', async () => {
    const ds = {
      getRepository: () => ({
        find: async () => [{ locationId: 11 }, { locationId: 12 }],
      }),
    }
    const ids = await resolveUnitLocationIds(ds as never, {
      unitSlug: 'ou',
      targetOrgId: 9,
      locationId: null,
      operatingUnitId: 4,
      unattributed: false,
      scopeKey: 'org:9:ou:4',
    })
    expect(ids).toEqual([11, 12])
  })
})
