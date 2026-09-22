import type { OffsetPageResponse } from './offsetPage.js'

export const FINANCIAL_DASHBOARD_VIEWS = ['practice', 'portfolio'] as const
export type FinancialDashboardView = (typeof FINANCIAL_DASHBOARD_VIEWS)[number]

export const FINANCIAL_WORKLIST_KINDS = [
  'undelivered-devices',
  'stuck-appointments',
  'missing-serial',
] as const
export type FinancialWorklistKind = (typeof FINANCIAL_WORKLIST_KINDS)[number]

export function isFinancialWorklistKind(value: string): value is FinancialWorklistKind {
  return (FINANCIAL_WORKLIST_KINDS as readonly string[]).includes(value)
}

/** Physical-goods `cdr_line_item.type_code` values that use `delivered_at`. */
export const FINANCIAL_DEVICE_TYPE_CODES = ['HAID', 'ACC', 'SUP', 'COIM'] as const
export type FinancialDeviceTypeCode = (typeof FINANCIAL_DEVICE_TYPE_CODES)[number]

/** Hearing-aid / cochlear lines that should carry a serial. */
export const FINANCIAL_SERIAL_TYPE_CODES = ['HAID', 'COIM'] as const

export const FINANCIAL_BILLING_QUEUE_STATUSES = ['ready_to_bill', 'in_billing'] as const
export const FINANCIAL_STUCK_VISIT_STATUSES = [
  'confirmed',
  'unconfirmed',
  'arrived',
  'ready',
] as const

export type FinancialDashboardScopeQuery = {
  locationId?: number
  operatingUnitSlug?: string
  tagSlug?: string
  /** Portfolio hat only. Opaque practice org slug in that rollup. */
  practiceSlug?: string
}

export type FinancialLocationMoneyRow = {
  /** Null when this is the Unattributed bucket. */
  locationSlug: string | null
  locationName: string
  unattributed: boolean
  timeZone: string
  invoicedCents: string
  deliveredCents: string
  deliveredUnverifiedCents: string
  collectedCents: string
  adjustmentCents: string
}

/** Same adjacency kinds as the VCP planner breakout (money tree, not Archimedes). */
export const FINANCIAL_ROLLUP_NODE_KINDS = [
  'root',
  'network',
  'practice',
  'operating_unit',
  'location',
  'unattributed',
] as const
export type FinancialRollupNodeKind = (typeof FINANCIAL_ROLLUP_NODE_KINDS)[number]

/**
 * Flat adjacency list for the location table. `id` / `parentId` are opaque
 * (`practice:<slug>`, `ou:<slug>`, `loc:<slug>`, `unattributed`, `root`).
 * Parent cents are the sum of descendant location leaves.
 */
export type FinancialRollupNode = {
  id: string
  parentId: string | null
  kind: FinancialRollupNodeKind
  slug: string | null
  name: string
  unattributed: boolean
  /** IANA zone on location / unattributed leaves; null on group rows. */
  timeZone: string | null
  invoicedCents: string
  deliveredCents: string
  deliveredUnverifiedCents: string
  collectedCents: string
  adjustmentCents: string
}

export type FinancialMonthToDateTotals = {
  invoicedCents: string
  deliveredCents: string
  deliveredUnverifiedCents: string
  collectedCents: string
  adjustmentCents: string
  /** Inbound cash on invoices whose current status is draft. Totals only. */
  draftPaymentsCents: string
  /** Refund outflow already subtracted from collectedCents. Totals only. */
  refundsCents: string
}

/** One calendar day of the month-to-date series. Cents are location-TZ buckets folded together. */
export type FinancialDailyMoneyRow = {
  date: string
  invoicedCents: string
  deliveredCents: string
  deliveredUnverifiedCents: string
  collectedCents: string
  adjustmentCents: string
}

export type FinancialFreshness = {
  lastSyncAt: string | null
  lastBillingImportAt: string | null
  source: 'billing_file' | 'harvest' | 'unknown'
}

export type FinancialMonthToDateResponse = {
  view: FinancialDashboardView
  asOf: string
  /** Calendar year/month for the page heading. Same wall month when every attributed location agrees; otherwise America/Chicago. */
  year: number
  month: number
  totals: FinancialMonthToDateTotals
  locations: readonly FinancialLocationMoneyRow[]
  /** Practice → operating unit → location tree. Empty when the catalog has no locations. */
  nodes: readonly FinancialRollupNode[]
  /** Day-by-day series; sum of each cents field equals the matching total. */
  daily: readonly FinancialDailyMoneyRow[]
  freshness: FinancialFreshness
}

export type FinancialForecastVisitBucket = {
  locationSlug: string | null
  locationName: string
  unattributed: boolean
  visitCount: number
  invoicedCents: string
}

export type FinancialForecastBillingQueueRow = {
  locationSlug: string | null
  locationName: string
  unattributed: boolean
  invoiceCount: number
  invoicedCents: string
}

export type FinancialForecastUpcomingInvoicedRow = {
  locationSlug: string | null
  locationName: string
  unattributed: boolean
  invoiceCount: number
  invoicedCents: string
}

export type FinancialForecastResponse = {
  view: FinancialDashboardView
  asOf: string
  opportunityVisits: readonly FinancialForecastVisitBucket[]
  billingQueue: readonly FinancialForecastBillingQueueRow[]
  upcomingInvoiced: readonly FinancialForecastUpcomingInvoicedRow[]
}

export type FinancialWorklistQuery = FinancialDashboardScopeQuery & {
  kind: FinancialWorklistKind
  page?: number
  limit?: number
}

export type FinancialWorklistRow = {
  slug: string
  patientSlug: string
  patientDisplayName: string | null
  locationSlug: string | null
  locationName: string
  unattributed: boolean
  amountCents: string
  sunoUrl: string | null
  invoiceSlug: string | null
  visitSlug: string | null
  visitStatus: string | null
  scheduledAt: string | null
  /** Catalog name, or EHR type id when the visit has no linked type. */
  appointmentTypeName: string | null
  serialNumber: string | null
  deviceSerialNumber: string | null
}

export type FinancialWorklistResponse = OffsetPageResponse<FinancialWorklistRow> & {
  view: FinancialDashboardView
  kind: FinancialWorklistKind
}

/** Month-to-date KPI cards. Billing queue is a ledger kind, not a KPI. */
export const FINANCIAL_KPI_LEDGER_KINDS = ['invoiced', 'delivered', 'collected'] as const
export type FinancialKpiLedgerKind = (typeof FINANCIAL_KPI_LEDGER_KINDS)[number]

export const FINANCIAL_LEDGER_KINDS = [
  ...FINANCIAL_KPI_LEDGER_KINDS,
  'draft-payments',
  'refunds',
  'billing-queue',
  'upcoming-invoiced',
] as const
export type FinancialLedgerKind = (typeof FINANCIAL_LEDGER_KINDS)[number]

export function isFinancialLedgerKind(value: string): value is FinancialLedgerKind {
  return (FINANCIAL_LEDGER_KINDS as readonly string[]).includes(value)
}

export const FINANCIAL_LEDGER_CHILD_KINDS = ['line', 'payment', 'adjustment'] as const
export type FinancialLedgerChildKind = (typeof FINANCIAL_LEDGER_CHILD_KINDS)[number]

export type FinancialLedgerQuery = FinancialDashboardScopeQuery & {
  kind: FinancialLedgerKind
  page?: number
  /** Page size, or `all` for the full month set in one page. */
  limit?: number | 'all'
}

export type FinancialLedgerChild = {
  slug: string
  kind: FinancialLedgerChildKind
  /** Line-item or payment description. Display this — not the kind label. */
  description: string | null
  amountCents: string
  metricAt: string | null
}

export type FinancialLedgerRow = {
  slug: string
  invoiceSlug: string | null
  /** Suno invoice (or payment) number. Display this — never the slug. */
  ehrId: string | null
  patientSlug: string
  patientDisplayName: string | null
  locationSlug: string | null
  locationName: string
  unattributed: boolean
  /** Dollars that fed this KPI this month. */
  amountCents: string
  relatedPaymentCents: string
  relatedAdjustmentCents: string
  /** Invoice `issued_at` — Suno service date. Null on unattributed payments. */
  issuedAt: string | null
  metricAt: string | null
  sunoUrl: string | null
  children: readonly FinancialLedgerChild[]
}

export type FinancialLedgerResponse = OffsetPageResponse<FinancialLedgerRow> & {
  view: FinancialDashboardView
  kind: FinancialLedgerKind
}

export type FinancialOpportunityVisitQuery = FinancialDashboardScopeQuery & {
  page?: number
  limit?: number
}

export type FinancialOpportunityVisitRow = {
  slug: string
  /** Suno appointment number. Display this — never the slug. */
  ehrId: string | null
  patientSlug: string
  patientDisplayName: string | null
  locationSlug: string | null
  locationName: string
  unattributed: boolean
  scheduledAt: string | null
  visitStatus: string | null
  appointmentTypeName: string | null
  amountCents: string
  sunoUrl: string | null
}

export type FinancialOpportunityVisitResponse = OffsetPageResponse<FinancialOpportunityVisitRow> & {
  view: FinancialDashboardView
}
