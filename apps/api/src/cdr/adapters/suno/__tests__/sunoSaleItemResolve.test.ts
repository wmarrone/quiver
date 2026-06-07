import { describe, expect, it } from 'vitest'
import { sunoSaleIdToInvoiceEhrId } from '../sunoSaleItemResolve'

describe('sunoSaleIdToInvoiceEhrId', () => {
  it('maps numeric sale to string invoice ehr_id', () => {
    expect(sunoSaleIdToInvoiceEhrId(6789)).toBe('6789')
  })

  it('preserves trimmed string numeric sale (leading zeros)', () => {
    expect(sunoSaleIdToInvoiceEhrId('006789')).toBe('006789')
  })

  it('preserves non-numeric string invoice numbers', () => {
    expect(sunoSaleIdToInvoiceEhrId('INV-100')).toBe('INV-100')
  })

  it('returns null for invalid values', () => {
    expect(sunoSaleIdToInvoiceEhrId(null)).toBeNull()
    expect(sunoSaleIdToInvoiceEhrId('')).toBeNull()
    expect(sunoSaleIdToInvoiceEhrId('   ')).toBeNull()
  })
})
