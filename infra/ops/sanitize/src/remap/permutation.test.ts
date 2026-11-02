import { describe, expect, it } from 'vitest'
import { offsetOverflows, permuteIds } from './permutation.js'

describe('surrogate permutation (QVR-19-AC30)', () => {
  it('maps org ids 10, 20, 30 to 2, 3, 1 with the appendix pepper', () => {
    const pairs = permuteIds('org', [10, 20, 30], 'appendix-test-pepper')
    const byOld = new Map(pairs.map((pair) => [pair.oldId, pair.newId]))
    expect(byOld.get(10)).toBe(2)
    expect(byOld.get(20)).toBe(3)
    expect(byOld.get(30)).toBe(1)
    expect(permuteIds('org', [10, 20, 30], 'other-pepper').map((pair) => pair.newId)).not.toEqual([
      2, 3, 1,
    ])
  })

  it('rejects an offset that would pass the int maximum', () => {
    expect(offsetOverflows(2_000_000_000, 2_147_483_647)).toBe(true)
    expect(offsetOverflows(10, 2_147_483_647)).toBe(false)
  })
})
