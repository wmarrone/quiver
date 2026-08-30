import {
  patchesForOperatingUnitAssignment,
  patchesForTagAssignment,
} from '@/components/operational/locationAssignmentPatches'
import type { LocationResponse } from '@quiver/types'
import { describe, expect, it } from 'vitest'

function loc(
  partial: Partial<LocationResponse> & Pick<LocationResponse, 'slug'>,
): LocationResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    ownerEhrSystem: null,
    ownerEhrPracticeId: null,
    name: partial.slug,
    type: 'physical',
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    postalCode: null,
    country: 'US',
    phone: null,
    phoneExt: null,
    phoneType: null,
    email: null,
    clinicType: null,
    fax: null,
    website: null,
    taxId: null,
    squareFootage: null,
    treatmentRoomCount: null,
    internalCode: null,
    timeZone: null,
    tenure: null,
    hasMortgage: null,
    occupiedSince: null,
    operatingSchedule: null,
    operationalStatus: null,
    acquiredDate: null,
    hours: [],
    openedOn: null,
    operatingUnitSlug: null,
    tagSlugs: [],
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

describe('patchesForOperatingUnitAssignment', () => {
  it('assigns newly selected locations and clears unselected members', () => {
    const locations = [
      loc({ slug: 'a', operatingUnitSlug: 'core' }),
      loc({ slug: 'b', operatingUnitSlug: null }),
      loc({ slug: 'c', operatingUnitSlug: 'other' }),
    ]
    expect(
      patchesForOperatingUnitAssignment({
        unitSlug: 'core',
        locations,
        selectedSlugs: ['a', 'c'],
      }),
    ).toEqual([{ slug: 'c', body: { operatingUnitSlug: 'core' } }])
    expect(
      patchesForOperatingUnitAssignment({
        unitSlug: 'core',
        locations,
        selectedSlugs: [],
      }),
    ).toEqual([{ slug: 'a', body: { operatingUnitSlug: null } }])
  })

  it('returns no patches when membership is unchanged', () => {
    const locations = [loc({ slug: 'a', operatingUnitSlug: 'core' })]
    expect(
      patchesForOperatingUnitAssignment({
        unitSlug: 'core',
        locations,
        selectedSlugs: ['a'],
      }),
    ).toEqual([])
  })
})

describe('patchesForTagAssignment', () => {
  it('adds and removes only the target tag', () => {
    const locations = [
      loc({ slug: 'a', tagSlugs: ['ohio', 'tpa'] }),
      loc({ slug: 'b', tagSlugs: [] }),
      loc({ slug: 'c', tagSlugs: ['ohio'] }),
    ]
    expect(
      patchesForTagAssignment({
        tagSlug: 'ohio',
        locations,
        selectedSlugs: ['b', 'c'],
      }),
    ).toEqual([
      { slug: 'a', body: { tagSlugs: ['tpa'] } },
      { slug: 'b', body: { tagSlugs: ['ohio'] } },
    ])
  })
})
