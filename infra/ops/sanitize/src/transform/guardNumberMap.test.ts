import { describe, expect, it } from 'vitest'
import { guardOptionWeights, guardSubscales } from './guardNumberMap.js'

describe('number maps (Appendix A.6)', () => {
  it('nulls option-weight values that are not numbers', () => {
    expect(guardOptionWeights({ yes: 1, no: 'x' })).toEqual({ yes: 1, no: null })
    expect(guardOptionWeights({ zero: 0, flag: true, bad: Number.NaN })).toEqual({
      zero: 0,
      flag: null,
      bad: null,
    })
    expect(guardOptionWeights(null)).toBeNull()
    expect(guardOptionWeights([])).toBeNull()
  })

  it('keeps subscale numbers whose keys are on the definition', () => {
    expect(guardSubscales({ anxiety: 3, jane: 4 }, ['anxiety'])).toEqual({ anxiety: 3 })
    expect(guardSubscales({ anxiety: '3' }, ['anxiety'])).toEqual({ anxiety: null })
    expect(guardSubscales({ anxiety: 3 }, null)).toEqual({})
    expect(guardSubscales({ anxiety: 3 }, [])).toEqual({})
    expect(guardSubscales('anxiety', ['anxiety'])).toEqual({})
    expect(guardSubscales(null, ['anxiety'])).toEqual({})
  })
})
