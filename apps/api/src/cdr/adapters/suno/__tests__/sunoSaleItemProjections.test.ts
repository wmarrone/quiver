import { describe, expect, it } from 'vitest'
import { projectCdrLineItemFromSunoSaleItemV1 } from '../sunoSaleItemProjections'

describe('projectCdrLineItemFromSunoSaleItemV1', () => {
  it('maps core sale-item fields and money to cents', () => {
    const row = {
      id: 12345,
      sale: 6789,
      service_date: '2025-02-14',
      product: 42,
      description: 'Hearing Aid - Premium',
      cpt_code: 'V5260',
      quantity: '1.00',
      price: '2500.00',
      discount: '0.00',
      taxable: false,
      tax_rate: '0.00',
      tax_amount: '0.00',
      total: '2500.00',
      created_at: '2025-02-14T10:31:00-05:00',
      updated_at: '2025-02-20T08:00:00-05:00',
    }
    const line = projectCdrLineItemFromSunoSaleItemV1(row)
    expect(line.ehrId).toBe('12345')
    expect(line.description).toBe('Hearing Aid - Premium')
    expect(line.cptCode).toBe('V5260')
    expect(line.quantity).toBe('1.00')
    expect(line.unitAmountCents).toBe('250000')
    expect(line.totalAmountCents).toBe('250000')
    expect(line.taxable).toBe(false)
    expect(line.typeCode).toBeUndefined()
    expect(line.subtypeCode).toBeUndefined()
    expect(line.ehrCreatedAt?.toISOString()).toBe('2025-02-14T15:31:00.000Z')
  })

  it('maps numeric price and total to cents', () => {
    const row = {
      id: 99,
      price: 100.5,
      total: 200.25,
      tax_amount: 0,
    }
    const line = projectCdrLineItemFromSunoSaleItemV1(row)
    expect(line.unitAmountCents).toBe('10050')
    expect(line.totalAmountCents).toBe('20025')
  })
})
