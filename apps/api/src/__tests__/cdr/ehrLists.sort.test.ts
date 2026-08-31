import { describe, expect, it } from 'vitest'
import { CdrReferralSource } from '../../entities/CdrReferralSource'
import { sortReferralsParentThenChild } from '../../services/cdr/cdrEhrListService'

function ref(partial: {
  slug: string
  name: string
  ehrId: string | null
  parentEhrId: string | null
  deactivatedAt?: Date | null
}): CdrReferralSource {
  const row = new CdrReferralSource()
  row.slug = partial.slug
  row.name = partial.name
  row.ehrId = partial.ehrId
  row.parentEhrId = partial.parentEhrId
  row.deactivatedAt = partial.deactivatedAt ?? null
  return row
}

describe('sortReferralsParentThenChild', () => {
  it('places a child after its parent even when the child name sorts first', () => {
    const child = ref({
      slug: 'child-aaa',
      name: 'AAA child',
      ehrId: '20',
      parentEhrId: '10',
    })
    const parent = ref({
      slug: 'parent-zzz',
      name: 'ZZZ parent',
      ehrId: '10',
      parentEhrId: null,
    })
    const ordered = sortReferralsParentThenChild([child, parent])
    expect(ordered.map((r) => r.slug)).toEqual(['parent-zzz', 'child-aaa'])
    expect(ordered[1]?.parentName).toBe('ZZZ parent')
  })

  it('sets parentName null when parent ehr id is unknown', () => {
    const orphan = ref({
      slug: 'orphan',
      name: 'Orphan',
      ehrId: '9',
      parentEhrId: 'missing',
    })
    const ordered = sortReferralsParentThenChild([orphan])
    expect(ordered).toHaveLength(1)
    expect(ordered[0]?.parentName).toBeNull()
    expect(ordered[0]?.parentEhrId).toBe('missing')
  })
})
