import { describe, expect, it } from 'vitest'
import {
  assignableMasterDataQuerySchema,
  assignableProfileContactsQuerySchema,
} from '../schemas/opsScope.js'

describe('QVR-178-UNIT-04 picker query schemas', () => {
  it('accepts no parameter, a trimmed owner slug, or networkWide=true', () => {
    expect(assignableMasterDataQuerySchema.parse({})).toEqual({})
    expect(assignableMasterDataQuerySchema.parse({ ownerPracticeSlug: ' hub ' })).toEqual({
      ownerPracticeSlug: 'hub',
    })
    expect(assignableMasterDataQuerySchema.parse({ networkWide: 'true' })).toEqual({
      networkWide: 'true',
    })
  })

  it('never coerces networkWide', () => {
    for (const networkWide of ['false', '1', '', 'TRUE']) {
      expect(assignableMasterDataQuerySchema.safeParse({ networkWide }).success).toBe(false)
    }
  })

  it('rejects both parameters, an unknown key, an array, and a blank slug', () => {
    for (const q of [
      { ownerPracticeSlug: 'hub', networkWide: 'true' },
      { ownerSlug: 'hub' },
      { ownerPracticeSlug: ['hub', 'other'] },
      { ownerPracticeSlug: '   ' },
    ]) {
      expect(assignableMasterDataQuerySchema.safeParse(q).success).toBe(false)
    }
  })

  it('applies the same owner rules to the profile picker and rejects networkWide there', () => {
    expect(assignableProfileContactsQuerySchema.parse({ ownerPracticeSlug: 'hub' })).toEqual({
      ownerPracticeSlug: 'hub',
    })
    expect(assignableProfileContactsQuerySchema.safeParse({ networkWide: 'true' }).success).toBe(
      false,
    )
    expect(assignableProfileContactsQuerySchema.safeParse({ ownerPracticeSlug: '' }).success).toBe(
      false,
    )
  })
})
