import type { FinancialLedgerRow } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  LEDGER_CSV_HEADERS,
  ledgerCsvFilename,
  ledgerToCsv,
} from '../ledgerCsv'

function row(partial: Partial<FinancialLedgerRow> = {}): FinancialLedgerRow {
  return {
    slug: 'inv-secret',
    invoiceSlug: 'inv-secret',
    ehrId: 'SALE-1001',
    patientSlug: 'pat-secret',
    patientDisplayName: 'Ada Lovelace',
    locationSlug: 'main',
    locationName: 'Main Clinic',
    unattributed: false,
    amountCents: '1000',
    relatedPaymentCents: '250',
    relatedAdjustmentCents: '-100',
    issuedAt: '2026-09-02T12:00:00.000Z',
    metricAt: '2026-09-02T12:00:00.000Z',
    sunoUrl: null,
    children: [
      {
        slug: 'line-secret',
        kind: 'line',
        description: 'Phonak Audeo, Sphere',
        amountCents: '600',
        metricAt: '2026-09-02T12:00:00.000Z',
      },
    ],
    ...partial,
  }
}

function csvBody(csv: string): string {
  expect(csv.startsWith('\uFEFF')).toBe(true)
  return csv.slice(1)
}

describe('ledgerToCsv', () => {
  it('writes display columns and dollar amounts, never slugs', () => {
    const csv = ledgerToCsv('invoiced', [row()])
    const body = csvBody(csv)
    const [header, data] = body.trim().split('\n')
    expect(header).toBe(LEDGER_CSV_HEADERS.join(','))
    expect(data).toContain('Ada Lovelace')
    expect(data).toContain('SALE-1001')
    expect(data).toContain('2026-09-02')
    expect(data).toContain('Main Clinic')
    expect(data).toContain('10.00')
    expect(data).toContain('2.50')
    expect(data).toContain('-1.00')
    expect(data).toContain('"Phonak Audeo, Sphere 6.00"')
    expect(csv).not.toContain('inv-secret')
    expect(csv).not.toContain('pat-secret')
    expect(csv).not.toContain('line-secret')
  })

  it('labels the amount column Amount on the billing queue', () => {
    const csv = ledgerToCsv('billing-queue', [row({ children: [] })])
    expect(csvBody(csv).split('\n')[0]).toContain('Amount')
    expect(csvBody(csv).split('\n')[0]).not.toContain('This card')
  })
})

describe('ledgerCsvFilename', () => {
  it('includes kind, optional practice, and a calendar date', () => {
    expect(ledgerCsvFilename('delivered', undefined, new Date(2026, 8, 16))).toBe(
      'delivered-invoices-2026-09-16.csv',
    )
    expect(ledgerCsvFilename('invoiced', 'arrow', new Date(2026, 8, 16))).toBe(
      'invoiced-invoices-arrow-2026-09-16.csv',
    )
  })
})
