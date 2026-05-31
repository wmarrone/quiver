import {
  parseSunoCsvBoolean,
  parseSunoCsvDateToIso,
  parseSunoCsvMoneyToCents,
} from './sunoCsvValueParsers'
import { createHash } from 'node:crypto'

/** Exact Suno Reports → Sales → Line Items export header (42 columns, case-sensitive). */
export const SUNO_LINE_ITEMS_CSV_COLUMNS = [
  'Invoice No.',
  'Service Date',
  'Status',
  'Clinic',
  'Patient ID',
  'Patient First Name',
  'Patient Last Name',
  'Staff',
  'Payment Source',
  'Payment Source Name',
  'Managed Care Plan',
  'Insurance Policy',
  'CPT Code',
  'Item',
  'Type',
  'Subtype',
  'Tier',
  'Unit Price',
  'Unit Discount',
  'Quantity',
  'Line Total Before Discount',
  'Discount Amount (Total)',
  'Line Total Before Tax',
  'Taxable',
  'Tax Rate (%)',
  'Taxable Amount',
  'Line Tax',
  'Line Total',
  'Repair Warranty',
  'Loss and Damage Warranty',
  'Cost',
  'Serial Number',
  'Line Amount Paid',
  'Line Amount Adjusted',
  'Line Returned Amount',
  'Returned At',
  'Exchanged At',
  'Delivered At',
  'External Account',
  'Referral Source',
  'Sub-Referral Source',
  'Tags',
] as const

export type SunoLineItemsCsvColumn = (typeof SUNO_LINE_ITEMS_CSV_COLUMNS)[number]

export type SunoCsvLinePayload = {
  cpt_code: string | null
  item: string | null
  type: string | null
  subtype: string | null
  tier: string | null
  unit_price_cents: number | null
  unit_discount_cents: number | null
  quantity: string | null
  line_total_before_discount_cents: number | null
  discount_amount_cents: number | null
  line_total_before_tax_cents: number | null
  taxable: boolean | null
  tax_rate: string | null
  taxable_amount_cents: number | null
  line_tax_cents: number | null
  line_total_cents: number | null
  repair_warranty: string | null
  loss_damage_warranty: string | null
  cost_cents: number | null
  serial_number: string | null
  line_amount_paid_cents: number | null
  line_amount_adjusted_cents: number | null
  line_returned_amount_cents: number | null
  returned_at: string | null
  exchanged_at: string | null
  delivered_at: string | null
  external_account: string | null
  referral_source: string | null
  sub_referral_source: string | null
  tags: string | null
  /** Assigned after grouping — 1-based occurrence among duplicate content rows. */
  occurrence: number
  /** Short hash suffix used in `cdr_line_item.ehr_id`. */
  occurrence_key: string
}

export type SunoCsvInvoicePayload = {
  id: string
  service_date: string
  status: string
  clinic: string | null
  patient: { id: string }
  staff: string | null
  payment_source: string | null
  payment_source_name: string | null
  managed_care_plan: string | null
  insurance_policy: string | null
  lines: SunoCsvLinePayload[]
}

export type ParsedSunoLineItemsCsv = {
  rowCount: number
  invoices: SunoCsvInvoicePayload[]
}

export class SunoLineItemsCsvParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SunoLineItemsCsvParseError'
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

function parseLineRow(
  record: Record<string, string>,
): Omit<SunoCsvLinePayload, 'occurrence' | 'occurrence_key'> {
  return {
    cpt_code: trimOrNull(record['CPT Code'] ?? ''),
    item: trimOrNull(record['Item'] ?? ''),
    type: trimOrNull(record['Type'] ?? ''),
    subtype: trimOrNull(record['Subtype'] ?? ''),
    tier: trimOrNull(record['Tier'] ?? ''),
    unit_price_cents: parseSunoCsvMoneyToCents(record['Unit Price'] ?? ''),
    unit_discount_cents: parseSunoCsvMoneyToCents(record['Unit Discount'] ?? ''),
    quantity: trimOrNull(record['Quantity'] ?? ''),
    line_total_before_discount_cents: parseSunoCsvMoneyToCents(
      record['Line Total Before Discount'] ?? '',
    ),
    discount_amount_cents: parseSunoCsvMoneyToCents(record['Discount Amount (Total)'] ?? ''),
    line_total_before_tax_cents: parseSunoCsvMoneyToCents(record['Line Total Before Tax'] ?? ''),
    taxable: parseSunoCsvBoolean(record['Taxable'] ?? ''),
    tax_rate: trimOrNull(record['Tax Rate (%)'] ?? ''),
    taxable_amount_cents: parseSunoCsvMoneyToCents(record['Taxable Amount'] ?? ''),
    line_tax_cents: parseSunoCsvMoneyToCents(record['Line Tax'] ?? ''),
    line_total_cents: parseSunoCsvMoneyToCents(record['Line Total'] ?? ''),
    repair_warranty: parseSunoCsvDateToIso(record['Repair Warranty'] ?? ''),
    loss_damage_warranty: parseSunoCsvDateToIso(record['Loss and Damage Warranty'] ?? ''),
    cost_cents: parseSunoCsvMoneyToCents(record['Cost'] ?? ''),
    serial_number: trimOrNull(record['Serial Number'] ?? ''),
    line_amount_paid_cents: parseSunoCsvMoneyToCents(record['Line Amount Paid'] ?? ''),
    line_amount_adjusted_cents: parseSunoCsvMoneyToCents(record['Line Amount Adjusted'] ?? ''),
    line_returned_amount_cents: parseSunoCsvMoneyToCents(record['Line Returned Amount'] ?? ''),
    returned_at: parseSunoCsvDateToIso(record['Returned At'] ?? ''),
    exchanged_at: parseSunoCsvDateToIso(record['Exchanged At'] ?? ''),
    delivered_at: parseSunoCsvDateToIso(record['Delivered At'] ?? ''),
    external_account: trimOrNull(record['External Account'] ?? ''),
    referral_source: trimOrNull(record['Referral Source'] ?? ''),
    sub_referral_source: trimOrNull(record['Sub-Referral Source'] ?? ''),
    tags: trimOrNull(record['Tags'] ?? ''),
  }
}

type InvoiceAccumulator = {
  invoiceNo: string
  serviceDate: string
  status: string
  clinic: string | null
  patientId: string
  staff: string | null
  paymentSource: string | null
  paymentSourceName: string | null
  managedCarePlan: string | null
  insurancePolicy: string | null
  lines: Omit<SunoCsvLinePayload, 'occurrence' | 'occurrence_key'>[]
}

function assertHeaderMatches(headers: string[]): void {
  if (headers.length !== SUNO_LINE_ITEMS_CSV_COLUMNS.length) {
    throw new SunoLineItemsCsvParseError(
      `Expected ${SUNO_LINE_ITEMS_CSV_COLUMNS.length} columns; got ${headers.length}`,
    )
  }
  for (let i = 0; i < SUNO_LINE_ITEMS_CSV_COLUMNS.length; i++) {
    if (headers[i] !== SUNO_LINE_ITEMS_CSV_COLUMNS[i]) {
      throw new SunoLineItemsCsvParseError(
        `Column ${i + 1} must be "${SUNO_LINE_ITEMS_CSV_COLUMNS[i]}"; got "${headers[i] ?? ''}"`,
      )
    }
  }
}

function assertConsistentField(
  invoiceNo: string,
  field: string,
  existing: string | null,
  next: string | null,
): void {
  const a = existing ?? ''
  const b = next ?? ''
  if (a !== b) {
    throw new SunoLineItemsCsvParseError(
      `Invoice ${invoiceNo}: inconsistent ${field} ("${existing ?? ''}" vs "${next ?? ''}")`,
    )
  }
}

/** Parses and groups Suno line-items CSV into invoice payloads (CSV row order preserved). */
export function parseSunoLineItemsCsv(csvText: string): ParsedSunoLineItemsCsv {
  const rows = parseCsvRows(csvText)
  if (rows.length === 0) {
    throw new SunoLineItemsCsvParseError('CSV file is empty')
  }

  const headers = rows[0]!
  assertHeaderMatches(headers)

  const dataRows = rows.slice(1).filter((row) => row.some((cell) => cell.trim().length > 0))
  const groups = new Map<string, InvoiceAccumulator>()

  for (const values of dataRows) {
    const record = rowToRecord(headers, values)
    const invoiceNo = trimOrNull(record['Invoice No.'] ?? '')
    if (invoiceNo == null) {
      throw new SunoLineItemsCsvParseError('Row missing Invoice No.')
    }

    const serviceDateRaw = trimOrNull(record['Service Date'] ?? '')
    if (serviceDateRaw == null) {
      throw new SunoLineItemsCsvParseError(`Invoice ${invoiceNo}: missing Service Date`)
    }
    const serviceDate = parseSunoCsvDateToIso(serviceDateRaw)
    if (serviceDate == null) {
      throw new SunoLineItemsCsvParseError(`Invoice ${invoiceNo}: invalid Service Date`)
    }

    const status = trimOrNull(record['Status'] ?? '')
    if (status == null) {
      throw new SunoLineItemsCsvParseError(`Invoice ${invoiceNo}: missing Status`)
    }

    const patientId = trimOrNull(record['Patient ID'] ?? '')
    if (patientId == null) {
      throw new SunoLineItemsCsvParseError(`Invoice ${invoiceNo}: missing Patient ID`)
    }

    const clinic = trimOrNull(record['Clinic'] ?? '')
    const staff = trimOrNull(record['Staff'] ?? '')
    const paymentSource = trimOrNull(record['Payment Source'] ?? '')
    const paymentSourceName = trimOrNull(record['Payment Source Name'] ?? '')
    const managedCarePlan = trimOrNull(record['Managed Care Plan'] ?? '')
    const insurancePolicy = trimOrNull(record['Insurance Policy'] ?? '')

    const existing = groups.get(invoiceNo)
    if (existing == null) {
      groups.set(invoiceNo, {
        invoiceNo,
        serviceDate,
        status,
        clinic,
        patientId,
        staff,
        paymentSource,
        paymentSourceName,
        managedCarePlan,
        insurancePolicy,
        lines: [parseLineRow(record)],
      })
      continue
    }

    assertConsistentField(invoiceNo, 'Service Date', existing.serviceDate, serviceDate)
    assertConsistentField(invoiceNo, 'Status', existing.status, status)
    assertConsistentField(invoiceNo, 'Patient ID', existing.patientId, patientId)
    assertConsistentField(invoiceNo, 'Clinic', existing.clinic, clinic)
    existing.lines.push(parseLineRow(record))
  }

  const invoices: SunoCsvInvoicePayload[] = []
  for (const group of groups.values()) {
    const linesWithOccurrence = assignLineOccurrenceKeys(group.lines)
    invoices.push({
      id: group.invoiceNo,
      service_date: group.serviceDate,
      status: group.status,
      clinic: group.clinic,
      patient: { id: group.patientId },
      staff: group.staff,
      payment_source: group.paymentSource,
      payment_source_name: group.paymentSourceName,
      managed_care_plan: group.managedCarePlan,
      insurance_policy: group.insurancePolicy,
      lines: linesWithOccurrence,
    })
  }

  return {
    rowCount: dataRows.length,
    invoices,
  }
}

export function buildLineBaseKey(
  line: Omit<SunoCsvLinePayload, 'occurrence' | 'occurrence_key'>,
): string {
  const body = JSON.stringify({
    item: line.item,
    type: line.type,
    subtype: line.subtype,
    tier: line.tier,
    cpt_code: line.cpt_code,
    serial_number: line.serial_number,
    unit_price_cents: line.unit_price_cents,
    quantity: line.quantity,
    line_total_cents: line.line_total_cents,
    delivered_at: line.delivered_at,
    repair_warranty: line.repair_warranty,
    loss_damage_warranty: line.loss_damage_warranty,
  })
  return createHash('sha256').update(body).digest('hex').slice(0, 16)
}

function assignLineOccurrenceKeys(
  lines: Omit<SunoCsvLinePayload, 'occurrence' | 'occurrence_key'>[],
): SunoCsvLinePayload[] {
  const seen = new Map<string, number>()
  return lines.map((line) => {
    const baseKey = buildLineBaseKey(line)
    const nextOccurrence = (seen.get(baseKey) ?? 0) + 1
    seen.set(baseKey, nextOccurrence)
    return {
      ...line,
      occurrence: nextOccurrence,
      occurrence_key: `${baseKey}:${nextOccurrence}`,
    }
  })
}

export function lineEhrIdForCsvLine(invoiceNo: string, line: SunoCsvLinePayload): string {
  return `${invoiceNo}:${line.occurrence_key}`
}
