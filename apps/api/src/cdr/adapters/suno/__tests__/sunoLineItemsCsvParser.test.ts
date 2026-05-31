import { describe, expect, it } from 'vitest'
import { SUNO_LINE_ITEMS_CSV_COLUMNS } from '../sunoLineItemsCsvParser'
import { parseSunoCsvDateToIso, parseSunoCsvMoneyToCents } from '../sunoCsvValueParsers'
import {
  SunoLineItemsCsvParseError,
  buildLineBaseKey,
  lineEhrIdForCsvLine,
  parseSunoLineItemsCsv,
} from '../sunoLineItemsCsvParser'

function csvLine(
  values: Partial<Record<(typeof SUNO_LINE_ITEMS_CSV_COLUMNS)[number], string>>,
): string {
  return SUNO_LINE_ITEMS_CSV_COLUMNS.map((col) => {
    const raw = values[col] ?? ''
    if (raw.includes(',') || raw.includes('"')) {
      return `"${raw.replace(/"/g, '""')}"`
    }
    return raw
  }).join(',')
}

const HEADER = SUNO_LINE_ITEMS_CSV_COLUMNS.join(',')

const BASE_ROW: Partial<Record<(typeof SUNO_LINE_ITEMS_CSV_COLUMNS)[number], string>> = {
  'Invoice No.': '1001',
  'Service Date': '05/11/2026',
  Status: 'Completed',
  Clinic: 'Springfield',
  'Patient ID': '42',
  'Patient First Name': 'Jane',
  'Patient Last Name': 'Doe',
  Staff: 'Provider A',
  'Payment Source': 'Private Pay',
  'Payment Source Name': 'Private Pay',
  Item: 'Diagnostic Audiogram',
  Type: 'Fee',
  'Unit Price': '$85.00',
  'Unit Discount': '$0.00',
  Quantity: '1',
  'Line Total Before Discount': '$85.00',
  'Discount Amount (Total)': '$0.00',
  'Line Total Before Tax': '$85.00',
  Taxable: 'False',
  'Tax Rate (%)': '0%',
  'Taxable Amount': '$0.00',
  'Line Tax': '$0.00',
  'Line Total': '$85.00',
  Cost: '$0.00',
  'Line Amount Paid': '0.00',
  'Line Amount Adjusted': '0.00',
  'Line Returned Amount': '$0.00',
  'Delivered At': '05/11/2026',
}

describe('parseSunoCsvMoneyToCents', () => {
  it('parses dollar amounts and plain decimals', () => {
    expect(parseSunoCsvMoneyToCents('$1,500.00')).toBe(150_000)
    expect(parseSunoCsvMoneyToCents('0.00')).toBe(0)
  })
})

describe('parseSunoLineItemsCsv', () => {
  it('requires exact 42-column header', () => {
    expect(() => parseSunoLineItemsCsv('bad,header\n1,2')).toThrow(SunoLineItemsCsvParseError)
  })

  it('rejects empty files', () => {
    expect(() => parseSunoLineItemsCsv('')).toThrow(/empty/)
  })

  it('groups rows by invoice number', () => {
    const csv = [
      HEADER,
      csvLine({ ...BASE_ROW, Item: 'Line A' }),
      csvLine({ ...BASE_ROW, Item: 'Line B', Quantity: '2', 'Line Total': '$170.00' }),
    ].join('\n')
    const parsed = parseSunoLineItemsCsv(csv)
    expect(parsed.rowCount).toBe(2)
    expect(parsed.invoices).toHaveLength(1)
    expect(parsed.invoices[0]!.lines).toHaveLength(2)
    expect(parsed.invoices[0]!.patient.id).toBe('42')
  })

  it('assigns distinct occurrence keys for bilateral duplicate lines', () => {
    const duplicate = {
      ...BASE_ROW,
      Item: 'Starkey Dome',
      Type: 'Accessory',
      'Unit Price': '$0.00',
      'Line Total': '$0.00',
      'Serial Number': '',
    }
    const csv = [HEADER, csvLine(duplicate), csvLine(duplicate)].join('\n')
    const parsed = parseSunoLineItemsCsv(csv)
    const lines = parsed.invoices[0]!.lines
    expect(lines[0]!.occurrence).toBe(1)
    expect(lines[1]!.occurrence).toBe(2)
    expect(lines[0]!.occurrence_key).not.toBe(lines[1]!.occurrence_key)
    expect(lineEhrIdForCsvLine('1001', lines[0]!)).not.toBe(lineEhrIdForCsvLine('1001', lines[1]!))
  })

  it('maps dates to ISO', () => {
    expect(parseSunoCsvDateToIso('05/11/2026')).toBe('2026-05-11')
  })

  it('buildLineBaseKey is stable for identical content', () => {
    const csv = [HEADER, csvLine(BASE_ROW), csvLine(BASE_ROW)].join('\n')
    const parsed = parseSunoLineItemsCsv(csv)
    const [a, b] = parsed.invoices[0]!.lines
    expect(buildLineBaseKey(a!)).toBe(buildLineBaseKey(b!))
  })
})
