import { describe, expect, it } from 'vitest'
import { hashSunoSaleItemV1Payload } from '../sunoSaleItemHashRecipe'

describe('hashSunoSaleItemV1Payload', () => {
  it('ignores created_at and updated_at', () => {
    const base = {
      id: 1,
      sale: 99,
      description: 'Test item',
      quantity: '1.00',
      price: '100.00',
      total: '100.00',
    }
    const withTimestamps = {
      ...base,
      created_at: '2020-01-01T00:00:00.000Z',
      updated_at: '2026-06-06T00:00:00.000Z',
    }
    expect(hashSunoSaleItemV1Payload(base).hex).toBe(hashSunoSaleItemV1Payload(withTimestamps).hex)
  })

  it('changes when a hashed field changes', () => {
    const a = { id: 1, sale: 99, description: 'A', total: '100.00' }
    const b = { id: 1, sale: 99, description: 'B', total: '100.00' }
    expect(hashSunoSaleItemV1Payload(a).hex).not.toBe(hashSunoSaleItemV1Payload(b).hex)
  })
})
