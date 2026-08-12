import {
  contractMatchesOpsContext,
  equipmentMatchesOpsContext,
  locationMatchesOpsContext,
  mergeOpsListContext,
} from '@/components/operational/opsListContext'
import { describe, expect, it } from 'vitest'

const locations = [
  { slug: 'a', operatingUnitSlug: 'midwest', tagSlugs: ['ohio'] },
  { slug: 'b', operatingUnitSlug: 'ent-clinics', tagSlugs: ['ohio', 'tpa'] },
  { slug: 'c', operatingUnitSlug: null, tagSlugs: [] as string[] },
]

describe('opsListContext', () => {
  it('matches locations by operating unit and tag', () => {
    expect(
      locationMatchesOpsContext(
        { ownerOrgSlug: 'hub', slug: 'a', operatingUnitSlug: 'midwest', tagSlugs: ['ohio'] },
        { operatingUnitSlug: 'midwest' },
      ),
    ).toBe(true)
    expect(
      locationMatchesOpsContext(
        { ownerOrgSlug: 'hub', slug: 'b', operatingUnitSlug: 'ent-clinics', tagSlugs: ['ohio'] },
        { operatingUnitSlug: 'midwest' },
      ),
    ).toBe(false)
    expect(
      locationMatchesOpsContext(
        { ownerOrgSlug: 'hub', slug: 'b', operatingUnitSlug: 'ent-clinics', tagSlugs: ['ohio', 'tpa'] },
        { tagSlug: 'tpa' },
      ),
    ).toBe(true)
  })

  it('matches contracts when any associated location matches OU/tag', () => {
    expect(
      contractMatchesOpsContext(
        {
          ownerOrgSlug: 'hub',
          scope: 'location',
          locationSlug: 'a',
          appliesToLocationSlugs: [],
          appliesToPracticeSlugs: [],
        },
        { operatingUnitSlug: 'midwest' },
        locations,
      ),
    ).toBe(true)
    expect(
      contractMatchesOpsContext(
        {
          ownerOrgSlug: 'hub',
          scope: 'location',
          locationSlug: null,
          appliesToLocationSlugs: ['b', 'c'],
          appliesToPracticeSlugs: [],
        },
        { tagSlug: 'tpa' },
        locations,
      ),
    ).toBe(true)
    expect(
      contractMatchesOpsContext(
        {
          ownerOrgSlug: 'hub',
          scope: 'practice',
          locationSlug: null,
          appliesToLocationSlugs: [],
          appliesToPracticeSlugs: [],
        },
        { operatingUnitSlug: 'midwest' },
        locations,
      ),
    ).toBe(false)
  })

  it('matches equipment when any location slug matches', () => {
    expect(
      equipmentMatchesOpsContext(
        { ownerOrgSlug: 'hub', locationSlugs: ['b', 'c'] },
        { operatingUnitSlug: 'ent-clinics' },
        locations,
      ),
    ).toBe(true)
    expect(
      equipmentMatchesOpsContext(
        { ownerOrgSlug: 'hub', locationSlugs: ['c'] },
        { operatingUnitSlug: 'midwest' },
        locations,
      ),
    ).toBe(false)
  })

  it('merges toolbar OU/tag filters onto page context', () => {
    expect(
      mergeOpsListContext({ practiceSlug: 'hub' }, { operatingUnitSlug: 'midwest', tagSlug: 'ohio' }),
    ).toEqual({
      practiceSlug: 'hub',
      operatingUnitSlug: 'midwest',
      tagSlug: 'ohio',
    })
  })
})
