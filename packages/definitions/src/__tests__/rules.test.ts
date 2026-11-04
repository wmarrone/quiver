import { PRODUCT_TYPES } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  DEVICE_TYPE_CODES,
  EXCLUDED_INVOICE_STATUSES,
  HEARING_AID_TYPE_CODE,
  NEW_PATIENT_WINDOW_DAYS,
  SERIAL_TYPE_CODES,
} from '../rules'
import {
  haidSaleWithinWindowJoinSql,
  sqlStringList,
  testingAppointmentTypeSql,
  withinNewPatientWindowSql,
} from '../sql'

function placeholderCount(sql: string): number {
  return sql.split('?').length - 1
}

describe('rule values', () => {
  it('reads the hearing-aid code from the product catalog', () => {
    expect(HEARING_AID_TYPE_CODE).toBe('HAID')
  })

  it('builds device and serial codes from named keys, not the whole catalog', () => {
    expect(DEVICE_TYPE_CODES).toEqual(['HAID', 'ACC', 'SUP', 'COIM'])
    expect(SERIAL_TYPE_CODES).toEqual(['HAID', 'COIM'])
    expect(DEVICE_TYPE_CODES.length).toBeLessThan(PRODUCT_TYPES.length)
  })

  it('excludes only draft and canceled invoices, with a 90-day sale window', () => {
    expect(EXCLUDED_INVOICE_STATUSES).toEqual(['draft', 'canceled'])
    expect(NEW_PATIENT_WINDOW_DAYS).toBe(90)
  })
})

describe('SQL fragments', () => {
  it('carry exactly one bind per placeholder, in order', () => {
    const window = withinNewPatientWindowSql('invoice.issued_at', 'fht.first_test_date')
    expect(placeholderCount(window.sql)).toBe(window.binds.length)

    const sale = haidSaleWithinWindowJoinSql({
      testAlias: 'wnp',
      testDateColumn: 'first_test_date',
      salesThroughDateExclusive: '2026-12-05',
    })
    expect(placeholderCount(sale.sql)).toBe(sale.binds.length)
    expect(sale.binds).toEqual([NEW_PATIENT_WINDOW_DAYS, '2026-12-05'])
  })

  it('defines a testing appointment as a testing or test_and_fit appointment type', () => {
    expect(testingAppointmentTypeSql('apt')).toBe(
      "apt.quiver_appointment_type_key IN ('testing', 'test_and_fit')",
    )
  })

  it('refuses a value that is not a catalog code', () => {
    expect(() => sqlStringList(["draft') OR ('1'='1"])).toThrow()
    expect(() => sqlStringList([])).toThrow()
  })
})
