import { downloadTextFile } from '@/components/import/parseTsv'
import type { FinancialLedgerKind, FinancialLedgerRow } from '@quiver/types'

const CSV_BOM = '\uFEFF'

export const LEDGER_CSV_HEADERS = [
  'Patient',
  'Invoice',
  'Service date',
  'Location',
  'This card',
  'Payments (this month)',
  'Adjustments (this month)',
  'Lines',
] as const

export const BILLING_QUEUE_CSV_HEADERS = [
  'Patient',
  'Invoice',
  'Service date',
  'Location',
  'Amount',
  'Payments (this month)',
  'Adjustments (this month)',
  'Lines',
] as const

function csvCell(value: string): string {
  if (/[",\r\n\t]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function centsToDollars(cents: string | null | undefined): string {
  if (cents == null || cents === '') return ''
  const n = Number.parseInt(cents, 10)
  if (!Number.isFinite(n)) return ''
  return (n / 100).toFixed(2)
}

export function ledgerServiceDate(iso: string | null): string {
  if (iso == null || iso.trim() === '') return ''
  const day = iso.trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : ''
}

function linesCell(row: FinancialLedgerRow): string {
  return row.children
    .map((child) => {
      const label = child.description?.trim() ?? ''
      const amount = centsToDollars(child.amountCents)
      if (label.length === 0) return amount
      if (amount.length === 0) return label
      return `${label} ${amount}`
    })
    .filter((part) => part.length > 0)
    .join('; ')
}

export function ledgerCsvHeaders(kind: FinancialLedgerKind): readonly string[] {
  return kind === 'billing-queue' ? BILLING_QUEUE_CSV_HEADERS : LEDGER_CSV_HEADERS
}

export function ledgerToCsv(kind: FinancialLedgerKind, rows: readonly FinancialLedgerRow[]): string {
  const lines = [ledgerCsvHeaders(kind).join(',')]
  for (const row of rows) {
    lines.push(
      [
        row.patientDisplayName ?? '',
        row.ehrId ?? '',
        ledgerServiceDate(row.issuedAt),
        row.locationName,
        centsToDollars(row.amountCents),
        centsToDollars(row.relatedPaymentCents),
        centsToDollars(row.relatedAdjustmentCents),
        linesCell(row),
      ]
        .map(csvCell)
        .join(','),
    )
  }
  return `${CSV_BOM}${lines.join('\n')}\n`
}

export function ledgerCsvFilename(
  kind: FinancialLedgerKind,
  practiceSlug?: string,
  now = new Date(),
): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const practice = practiceSlug != null && practiceSlug.length > 0 ? `-${practiceSlug}` : ''
  return `${kind}-invoices${practice}-${y}-${m}-${d}.csv`
}

export function downloadLedgerCsv(
  kind: FinancialLedgerKind,
  rows: readonly FinancialLedgerRow[],
  practiceSlug?: string,
): void {
  downloadTextFile(ledgerCsvFilename(kind, practiceSlug), ledgerToCsv(kind, rows), 'text/csv')
}
