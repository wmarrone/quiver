import { describe, expect, it } from 'vitest'
import { holdingCycleWouldExistWithEdges } from '../holdingCycle.js'

describe('holdingCycleWouldExistWithEdges', () => {
  const edges = [
    { sourceOrgId: 1, targetOrgId: 2 },
    { sourceOrgId: 2, targetOrgId: 3 },
  ]

  it('detects self-loop', () => {
    expect(holdingCycleWouldExistWithEdges([], 1, 1)).toBe(true)
  })

  it('detects cycle when new edge closes the loop', () => {
    expect(holdingCycleWouldExistWithEdges(edges, 3, 1)).toBe(true)
  })

  it('allows acyclic extension', () => {
    expect(holdingCycleWouldExistWithEdges(edges, 3, 4)).toBe(false)
  })
})
