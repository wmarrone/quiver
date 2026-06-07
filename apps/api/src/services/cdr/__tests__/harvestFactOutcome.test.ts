import { describe, expect, it } from 'vitest'
import { classifyFactOutcome } from '../CdrHarvestService'

describe('classifyFactOutcome', () => {
  it('classifies new capture + new fact as created', () => {
    expect(classifyFactOutcome(true, true)).toBe('created')
  })

  it('classifies new capture + existing fact as updated', () => {
    expect(classifyFactOutcome(true, false)).toBe('updated')
  })

  it('classifies deduped capture as unchanged', () => {
    expect(classifyFactOutcome(false, true)).toBe('unchanged')
    expect(classifyFactOutcome(false, false)).toBe('unchanged')
  })
})
