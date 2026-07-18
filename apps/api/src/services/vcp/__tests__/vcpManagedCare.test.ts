import { describe, expect, it } from 'vitest'
import { managedCareInvoiceCondition } from '../vcpManagedCare'

describe('managedCareInvoiceCondition', () => {
  it('matches invoice or linked payment managed_care_plan', () => {
    const sql = managedCareInvoiceCondition('invoice')
    expect(sql).toContain('invoice.managed_care_plan IS NOT NULL')
    expect(sql).toContain('FROM cdr_payment payment')
    expect(sql).toContain('payment.invoice_id = invoice.id')
    expect(sql).toContain('payment.managed_care_plan IS NOT NULL')
  })

  it('respects a custom invoice alias', () => {
    const sql = managedCareInvoiceCondition('inv')
    expect(sql).toContain('inv.managed_care_plan IS NOT NULL')
    expect(sql).toContain('payment.invoice_id = inv.id')
    expect(sql).toContain('payment.org_id = inv.org_id')
  })
})
