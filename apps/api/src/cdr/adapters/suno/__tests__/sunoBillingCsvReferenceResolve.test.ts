import { describe, expect, it } from 'vitest'
import {
  buildBillingCsvReferenceCache,
  resolveBillingCsvReferenceIds,
} from '../sunoBillingCsvReferenceResolve'

describe('sunoBillingCsvReferenceResolve', () => {
  it('resolves clinic and staff by case-insensitive name', () => {
    const cache = {
      locationByName: new Map([['springfield', 10]]),
      staffByName: new Map([['beth gidman', 20]]),
    }
    expect(resolveBillingCsvReferenceIds(cache, '  Springfield ', 'Beth Gidman')).toEqual({
      locationId: 10,
      staffEhrUserId: 20,
    })
  })

  it('returns null FKs when names are unknown', () => {
    const cache = {
      locationByName: new Map<string, number>(),
      staffByName: new Map<string, number>(),
    }
    expect(resolveBillingCsvReferenceIds(cache, 'Unknown Clinic', 'Unknown Staff')).toEqual({
      locationId: null,
      staffEhrUserId: null,
    })
  })

  it('builds cache from location and staff rows', async () => {
    const manager = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'Location') {
          return {
            find: async () => [{ id: 5, name: 'Main Office' }],
          }
        }
        return {
          find: async () => [
            { id: 7, fullName: 'Jane Provider', givenName: null, familyName: null },
            { id: 8, fullName: null, givenName: 'Bob', familyName: 'Smith' },
          ],
        }
      },
    }
    const cache = await buildBillingCsvReferenceCache(manager as never, 1, 1)
    expect(resolveBillingCsvReferenceIds(cache, 'Main Office', 'Jane Provider')).toEqual({
      locationId: 5,
      staffEhrUserId: 7,
    })
    expect(resolveBillingCsvReferenceIds(cache, null, 'Bob Smith')).toEqual({
      locationId: null,
      staffEhrUserId: 8,
    })
  })
})
