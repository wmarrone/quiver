import { expect, it } from 'vitest'
import { describeDb } from '../setup'

describeDb('scratch shard placement', () => {
  it('passes in whichever shard vitest assigns', () => {
    expect(true).toBe(true)
  })
})
