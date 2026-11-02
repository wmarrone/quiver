import { describe, expect, it, vi } from 'vitest'

vi.mock('./hmac.js', () => ({ hmacHex: () => 'aa' }))

import { permuteIds } from './remap/permutation.js'

describe('permutation ties', () => {
  it('keeps the original order when the keyed hashes match', () => {
    expect(permuteIds('widget', [2, 1], 'pepper')).toEqual([
      { oldId: 2, newId: 1 },
      { oldId: 1, newId: 2 },
    ])
  })
})
