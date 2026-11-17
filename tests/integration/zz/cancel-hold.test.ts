import { expect, it } from 'vitest'
import { describeDb } from '../setup'

describeDb('scratch cancel-leg hold', () => {
  it('passes so both shards start', () => {
    expect(true).toBe(true)
  })
})
