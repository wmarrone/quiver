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
      patient_responsibility: '500.00',
      insurer_responsibility: '2000.00',
      billable: true,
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
    expect(line.patientResponsibilityCents).toBe('50000')
    expect(line.insurerResponsibilityCents).toBe('200000')
    expect(line.billable).toBe(true)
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

  it('projects returned, exchanged, and delivered dates', () => {
    const row = {
      id: 55,
      returned_at: '2025-06-01',
      exchanged_at: '2025-06-15T12:00:00-05:00',
      delivered_at: '2025-05-01T00:00:00.000Z',
    }
    const line = projectCdrLineItemFromSunoSaleItemV1(row)
    expect(line.returnedAt?.toISOString()).toBe('2025-06-01T00:00:00.000Z')
    expect(line.exchangedAt?.toISOString()).toBe('2025-06-15T17:00:00.000Z')
    expect(line.deliveredAt?.toISOString()).toBe('2025-05-01T00:00:00.000Z')
  })

  it('omits CSV-only keys from the API partial', () => {
    const line = projectCdrLineItemFromSunoSaleItemV1({
      id: 1,
      description: 'Item',
      returned_at: null,
    })
    expect(line).not.toHaveProperty('serialNumber')
    expect(line).not.toHaveProperty('tier')
    expect(line).not.toHaveProperty('referralSource')
    expect(line).not.toHaveProperty('subReferralSource')
  })

  it('omits delivered/returned/exchanged when Partner v1 does not send the field', () => {
    const line = projectCdrLineItemFromSunoSaleItemV1({
      id: 1,
      description: 'Item',
    })
    expect(line).not.toHaveProperty('deliveredAt')
    expect(line).not.toHaveProperty('returnedAt')
    expect(line).not.toHaveProperty('exchangedAt')
  })

  it('writes null only when the API explicitly reports the date cleared', () => {
    const line = projectCdrLineItemFromSunoSaleItemV1({
      id: 1,
      delivered_at: null,
      returned_at: null,
      exchanged_at: null,
    })
    expect(line.deliveredAt).toBeNull()
    expect(line.returnedAt).toBeNull()
    expect(line.exchangedAt).toBeNull()
  })
})
