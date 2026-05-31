import { createHash } from 'node:crypto'
import { parseSunoCsvDateToIso, parseSunoCsvMoneyToCents } from './sunoCsvValueParsers'

/** Exact Suno Reports → Payments export header (29 columns, case-sensitive). */
export const SUNO_PAYMENTS_CSV_COLUMNS = [
  'Invoice Number',
  'Date',
  'Clinic',
  'Staff',
  'Supervising Provider',
  'Patient ID',
  'Patient First Name',
  'Patient Last Name',
  'Payer Type',
  'Insurer',
  'Managed Care Plan',
  'Payment Method',
  'Charge ID',
  'Tilled Payment Status',
  'Tilled Payout ID',
  'Payment Reference',
  'Product Type',
  'Product Subtype',
  'Description',
  'Transaction Type',
  'Amount',
  'Sale Taxable Total',
  'Sale Non-Taxable Total',
  'Sale Total Tax',
  'Sale Total',
  'Sale Returns Total',
  'Sale Unpaid Total Tax Remaining',
  'QBO ID',
  'Sync Status',
] as const

export type SunoPaymentsCsvColumn = (typeof SUNO_PAYMENTS_CSV_COLUMNS)[number]

export type SunoCsvPaymentPayload = {
  invoice_number: string
  date: string | null
  clinic: string | null
  staff: string | null
  supervising_provider: string | null
  patient: { id: string }
  payer_type: string | null
  insurer: string | null
  managed_care_plan: string | null
  payment_method: string | null
  charge_id: string | null
  tilled_payment_status: string | null
  tilled_payout_id: string | null
  payment_reference: string | null
  product_type: string | null
  product_subtype: string | null
  description: string | null
  transaction_type: string | null
  amount_cents: number | null
  sale_taxable_total_cents: number | null
  sale_non_taxable_total_cents: number | null
  sale_total_tax_cents: number | null
  sale_total_cents: number | null
  sale_returns_total_cents: number | null
  sale_unpaid_total_tax_remaining_cents: number | null
  qbo_id: string | null
  sync_status: string | null
  /** Assigned after parse — 1-based occurrence among duplicate content rows per invoice. */
  occurrence: number
  /** Short suffix used in synthetic `cdr_payment.ehr_id`. */
  occurrence_key: string
}

export type ParsedSunoPaymentsCsv = {
  rowCount: number
  payments: SunoCsvPaymentPayload[]
}

export class SunoPaymentsCsvParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SunoPaymentsCsvParseError'
  }
}

function trimOrNull(value: string): string | null {
  const t = value.trim()
  return t.length > 0 ? t : null
}

function parseCsvRows(text: string): string[][] {
  const normalized = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === ',') {
      row.push(field)
      field = ''
      continue
    }
    if (ch === '\n') {
      row.push(field)
      field = ''
      if (row.length > 1 || row[0]!.length > 0) {
        rows.push(row)
      }
      row = []
      continue
    }
    if (ch === '\r') continue
    field += ch
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows
}

function rowToRecord(headers: readonly string[], values: string[]): Record<string, string> {
  const record: Record<string, string> = {}
  for (let i = 0; i < headers.length; i++) {
    record[headers[i]!] = values[i] ?? ''
  }
  return record
}

function parsePaymentRow(
  record: Record<string, string>,
): Omit<SunoCsvPaymentPayload, 'occurrence' | 'occurrence_key'> {
  const dateRaw = trimOrNull(record['Date'] ?? '')
  return {
    invoice_number: (record['Invoice Number'] ?? '').trim(),
    date: dateRaw != null ? parseSunoCsvDateToIso(dateRaw) : null,
    clinic: trimOrNull(record['Clinic'] ?? ''),
    staff: trimOrNull(record['Staff'] ?? ''),
    supervising_provider: trimOrNull(record['Supervising Provider'] ?? ''),
    patient: { id: (record['Patient ID'] ?? '').trim() },
    payer_type: trimOrNull(record['Payer Type'] ?? ''),
    insurer: trimOrNull(record['Insurer'] ?? ''),
    managed_care_plan: trimOrNull(record['Managed Care Plan'] ?? ''),
    payment_method: trimOrNull(record['Payment Method'] ?? ''),
    charge_id: trimOrNull(record['Charge ID'] ?? ''),
    tilled_payment_status: trimOrNull(record['Tilled Payment Status'] ?? ''),
    tilled_payout_id: trimOrNull(record['Tilled Payout ID'] ?? ''),
    payment_reference: trimOrNull(record['Payment Reference'] ?? ''),
    product_type: trimOrNull(record['Product Type'] ?? ''),
    product_subtype: trimOrNull(record['Product Subtype'] ?? ''),
    description: trimOrNull(record['Description'] ?? ''),
    transaction_type: trimOrNull(record['Transaction Type'] ?? ''),
    amount_cents: parseSunoCsvMoneyToCents(record['Amount'] ?? ''),
    sale_taxable_total_cents: parseSunoCsvMoneyToCents(record['Sale Taxable Total'] ?? ''),
    sale_non_taxable_total_cents: parseSunoCsvMoneyToCents(record['Sale Non-Taxable Total'] ?? ''),
    sale_total_tax_cents: parseSunoCsvMoneyToCents(record['Sale Total Tax'] ?? ''),
    sale_total_cents: parseSunoCsvMoneyToCents(record['Sale Total'] ?? ''),
    sale_returns_total_cents: parseSunoCsvMoneyToCents(record['Sale Returns Total'] ?? ''),
    sale_unpaid_total_tax_remaining_cents: parseSunoCsvMoneyToCents(
      record['Sale Unpaid Total Tax Remaining'] ?? '',
    ),
    qbo_id: trimOrNull(record['QBO ID'] ?? ''),
    sync_status: trimOrNull(record['Sync Status'] ?? ''),
  }
}

export function buildPaymentBaseKey(
  payment: Omit<SunoCsvPaymentPayload, 'occurrence' | 'occurrence_key'>,
): string {
  const body = JSON.stringify({
    invoice_number: payment.invoice_number,
    date: payment.date,
    product_type: payment.product_type,
    product_subtype: payment.product_subtype,
    description: payment.description,
    transaction_type: payment.transaction_type,
    amount_cents: payment.amount_cents,
    payment_method: payment.payment_method,
    charge_id: payment.charge_id,
  })
  return createHash('sha256').update(body).digest('hex').slice(0, 16)
}

function assignPaymentOccurrenceKeys(
  payments: Omit<SunoCsvPaymentPayload, 'occurrence' | 'occurrence_key'>[],
): SunoCsvPaymentPayload[] {
  const seen = new Map<string, number>()
  return payments.map((payment) => {
    const baseKey = buildPaymentBaseKey(payment)
    const nextOccurrence = (seen.get(baseKey) ?? 0) + 1
    seen.set(baseKey, nextOccurrence)
    return {
      ...payment,
      occurrence: nextOccurrence,
      occurrence_key: `${baseKey}:${nextOccurrence}`,
    }
  })
}

export function paymentEhrIdForCsvRow(payment: SunoCsvPaymentPayload): string {
  if (payment.charge_id != null && payment.charge_id.length > 0) {
    return payment.charge_id
  }
  return `${payment.invoice_number}:${payment.occurrence_key}`
}

export function parseSunoPaymentsCsv(csvText: string): ParsedSunoPaymentsCsv {
  const rows = parseCsvRows(csvText)
  if (rows.length === 0) {
    throw new SunoPaymentsCsvParseError('CSV is empty')
  }

  const headerRow = rows[0]!
  if (headerRow.length !== SUNO_PAYMENTS_CSV_COLUMNS.length) {
    throw new SunoPaymentsCsvParseError(
      `Expected ${SUNO_PAYMENTS_CSV_COLUMNS.length} columns, got ${headerRow.length}`,
    )
  }
  for (let i = 0; i < SUNO_PAYMENTS_CSV_COLUMNS.length; i++) {
    const expected = SUNO_PAYMENTS_CSV_COLUMNS[i]!
    const actual = headerRow[i]!.trim()
    if (actual !== expected) {
      throw new SunoPaymentsCsvParseError(`Column ${i + 1} must be "${expected}", got "${actual}"`)
    }
  }

  const dataRows = rows.slice(1).filter((row) => row.some((cell) => cell.trim().length > 0))
  const parsedRows: Omit<SunoCsvPaymentPayload, 'occurrence' | 'occurrence_key'>[] = []

  for (let rowIndex = 0; rowIndex < dataRows.length; rowIndex++) {
    const values = dataRows[rowIndex]!
    if (values.length !== SUNO_PAYMENTS_CSV_COLUMNS.length) {
      throw new SunoPaymentsCsvParseError(
        `Row ${rowIndex + 2} has ${values.length} columns, expected ${SUNO_PAYMENTS_CSV_COLUMNS.length}`,
      )
    }
    const record = rowToRecord(SUNO_PAYMENTS_CSV_COLUMNS, values)
    const invoiceNumber = (record['Invoice Number'] ?? '').trim()
    const patientId = (record['Patient ID'] ?? '').trim()
    // Suno appends a totals footer row (sale aggregates, no invoice/patient).
    if (invoiceNumber.length === 0 && patientId.length === 0) {
      continue
    }
    if (invoiceNumber.length === 0) {
      throw new SunoPaymentsCsvParseError(`Row ${rowIndex + 2} missing Invoice Number`)
    }
    if (patientId.length === 0) {
      throw new SunoPaymentsCsvParseError(`Row ${rowIndex + 2} missing Patient ID`)
    }
    parsedRows.push(parsePaymentRow(record))
  }

  return {
    rowCount: parsedRows.length,
    payments: assignPaymentOccurrenceKeys(parsedRows),
  }
}
