import { expect, it } from 'vitest'
import { describeDb } from '../setup'

describeDb('scratch forced shard failure', () => {
  it('fails on purpose in whichever shard vitest assigns', () => {
    expect(true, 'scratch proof forces this shard to fail').toBe(false)
  })
})
