import { describe, expect, it } from 'vitest'
import { estimateNoahResponseBytes, flattenNoahActions } from '../noahClinicalHarvest'

describe('flattenNoahActions', () => {
  it('reads noah_actions', () => {
    const flat = flattenNoahActions([
      { id: 1, noah_actions: [{ id: 10, data_type: 1, action_date: '2026-01-01T00:00:00Z' }] },
    ])
    expect(flat).toHaveLength(1)
    expect(flat[0]?.action).toMatchObject({ id: 10 })
  })

  it('reads noahActions camelCase', () => {
    const flat = flattenNoahActions([
      { id: 1, noahActions: [{ id: 11, data_type: 3, action_date: '2026-01-02T00:00:00Z' }] },
    ])
    expect(flat).toHaveLength(1)
    expect(flat[0]?.action).toMatchObject({ id: 11 })
  })
})

describe('estimateNoahResponseBytes', () => {
  it('scales with action count', () => {
    const small = estimateNoahResponseBytes([{ noah_actions: [{ id: 1 }] }])
    const large = estimateNoahResponseBytes([
      { noah_actions: Array.from({ length: 100 }, (_, i) => ({ id: i })) },
    ])
    expect(large).toBeGreaterThan(small)
  })
})
