import { describe, expect, it } from 'vitest'
import { SUNO_PAYMENTS_CSV_COLUMNS } from '../sunoPaymentsCsvParser'
import {
  SunoPaymentsCsvParseError,
  parseSunoPaymentsCsv,
  paymentEhrIdForCsvRow,
} from '../sunoPaymentsCsvParser'

function csvLine(
  values: Partial<Record<(typeof SUNO_PAYMENTS_CSV_COLUMNS)[number], string>>,
): string {
  return SUNO_PAYMENTS_CSV_COLUMNS.map((col) => {
    const raw = values[col] ?? ''
    if (raw.includes(',') || raw.includes('"')) {
      return `"${raw.replace(/"/g, '""')}"`
    }
    return raw
  }).join(',')
}

const HEADER = SUNO_PAYMENTS_CSV_COLUMNS.join(',')

const BASE_ROW: Partial<Record<(typeof SUNO_PAYMENTS_CSV_COLUMNS)[number], string>> = {
  'Invoice Number': '708827',
  Date: '09/17/2024',
  Clinic: 'Springfield',
  Staff: 'Beth Gidman',
  'Patient ID': '440212',
  'Patient First Name': 'CheriLea',
  'Patient Last Name': 'Sechtem',
  'Payer Type': 'Patient',
  'Payment Method': 'Credit/Debit Card',
  'Charge ID': 'ch_test123',
  'Product Type': 'Service',
  'Product Subtype': 'Other',
  'Transaction Type': 'Payment',
  Amount: '$49.00',
  'Sale Taxable Total': '$0.00',
  'Sale Non-Taxable Total': '$49.00',
  'Sale Total Tax': '$0.00',
  'Sale Total': '$49.00',
  'Sale Returns Total': '$0.00',
  'Sale Unpaid Total Tax Remaining': '$0.00',
}

describe('parseSunoPaymentsCsv', () => {
  it('requires exact 29-column header', () => {
    expect(() => parseSunoPaymentsCsv('bad,header\n1,2')).toThrow(SunoPaymentsCsvParseError)
  })

  it('parses payment rows with charge id as ehr_id', () => {
    const csv = [HEADER, csvLine(BASE_ROW)].join('\n')
    const parsed = parseSunoPaymentsCsv(csv)
    expect(parsed.rowCount).toBe(1)
    expect(parsed.payments[0]!.amount_cents).toBe(4900)
    expect(parsed.payments[0]!.date).toBe('2024-09-17')
    expect(paymentEhrIdForCsvRow(parsed.payments[0]!)).toBe('ch_test123')
  })

  it('parses negative refund amounts', () => {
    const csv = [
      HEADER,
      csvLine({
        ...BASE_ROW,
        'Charge ID': '',
        'Transaction Type': 'Refund',
        Amount: '-$49.00',
        Description: 'Refund note',
      }),
    ].join('\n')
    const parsed = parseSunoPaymentsCsv(csv)
    expect(parsed.payments[0]!.amount_cents).toBe(-4900)
    expect(parsed.payments[0]!.transaction_type).toBe('Refund')
    expect(paymentEhrIdForCsvRow(parsed.payments[0]!)).toMatch(/^708827:/)
  })

  it('parses Credit Payment transaction type', () => {
    const csv = [
      HEADER,
      csvLine({
        ...BASE_ROW,
        'Transaction Type': 'Credit Payment',
        'Charge ID': '',
      }),
    ].join('\n')
    const parsed = parseSunoPaymentsCsv(csv)
    expect(parsed.payments[0]!.transaction_type).toBe('Credit Payment')
  })

  it('assigns synthetic ehr_id when charge id empty', () => {
    const csv = [
      HEADER,
      csvLine({ ...BASE_ROW, 'Charge ID': '', 'Payment Method': 'Cash' }),
      csvLine({ ...BASE_ROW, 'Charge ID': '', 'Payment Method': 'Check' }),
    ].join('\n')
    const parsed = parseSunoPaymentsCsv(csv)
    const ids = parsed.payments.map((p) => paymentEhrIdForCsvRow(p))
    expect(ids[0]).not.toBe(ids[1])
    expect(ids[0]).toMatch(/^708827:/)
  })

  it('skips Suno totals footer row with no invoice or patient', () => {
    const csv = [
      HEADER,
      csvLine(BASE_ROW),
      csvLine({
        Amount: '$343,475.71',
        'Sale Taxable Total': '$0.00',
        'Sale Non-Taxable Total': '$386,640.71',
        'Sale Total Tax': '$0.00',
        'Sale Total': '$386,640.71',
        'Sale Returns Total': '$98.00',
        'Sale Unpaid Total Tax Remaining': '$0.00',
      }),
    ].join('\n')
    const parsed = parseSunoPaymentsCsv(csv)
    expect(parsed.rowCount).toBe(1)
    expect(parsed.payments).toHaveLength(1)
  })
})
