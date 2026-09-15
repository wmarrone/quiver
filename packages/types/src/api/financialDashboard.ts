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

export type FinancialMonthToDateTotals = {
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
  freshness: FinancialFreshness
}

export type FinancialForecastVisitBucket = {
  locationSlug: string | null
  locationName: string
  unattributed: boolean
  scheduledDate: string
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

export type FinancialForecastResponse = {
  view: FinancialDashboardView
  asOf: string
  opportunityVisits: readonly FinancialForecastVisitBucket[]
  billingQueue: readonly FinancialForecastBillingQueueRow[]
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
  serialNumber: string | null
  deviceSerialNumber: string | null
}

export type FinancialWorklistResponse = OffsetPageResponse<FinancialWorklistRow> & {
  view: FinancialDashboardView
  kind: FinancialWorklistKind
}
