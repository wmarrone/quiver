import type { CdrPatientPaymentItem } from './cdrPayments.js'

export type { CdrPatientPaymentItem }

export type CdrPatientListItem = {
  slug: string
  givenName: string | null
  familyName: string | null
  displayFullName: string | null
  dateOfBirth: string | null
  ehrId: string | null
  ehrUpdatedAt: string | null
  deactivatedAt: string | null
}

export type CdrPatientListResponse = {
  items: CdrPatientListItem[]
  page: number
  pageSize: number
  total: number
}

export type CdrPatientClinicRef = {
  slug: string
  name: string | null
}

export type CdrPatientProviderRef = {
  slug: string
  fullName: string | null
}

export type CdrAppointmentTypeRef = {
  slug: string
  name: string
  color: string | null
  defaultDurationSeconds: number | null
}

export type CdrSourceCaptureSummary = {
  slug: string
  ehrRecordKind: string
  payloadHash: string
  lastSeenAt: string
  /** Present when `rawPayloadAccess` is `granted`. */
  rawPayload?: unknown
}

export type CdrPatientPolicyItem = {
  slug: string
  carrierName: string | null
  planName: string | null
  memberId: string | null
  policyRank: number | null
  policyType: number | null
  payerType: number | null
  effectiveDate: string | null
  expirationDate: string | null
  deactivatedAt: string | null
  latestCapture: CdrSourceCaptureSummary | null
}

export type CdrPatientVisitItem = {
  slug: string
  scheduledAt: string | null
  scheduledEndAt: string | null
  startedAt: string | null
  endedAt: string | null
  status: string | null
  ehrStatusCode: number | null
  ehrOutcomeCode: number | null
  location: CdrPatientClinicRef | null
  provider: CdrPatientProviderRef | null
  appointmentType: CdrAppointmentTypeRef | null
  ehrAppointmentTypeId: string | null
  /** PHI — present only when `rawPayloadAccess` is `granted`. */
  notes: string | null
  latestCapture: CdrSourceCaptureSummary | null
}

export type CdrPatientMeasureItem = {
  slug: string
  classCode: string
  typeCode: string
  observedAt: string | null
  visitSlug: string | null
  deviceSlug: string | null
  dataSchemaVersion: number
  /** Structured measure payload — PHI */
  data?: Record<string, unknown>
  latestCapture: CdrSourceCaptureSummary | null
}

export type CdrPatientDeviceItem = {
  slug: string
  /** Omitted when `canAccessPhi` is false. */
  model?: string | null
  /** Omitted when `canAccessPhi` is false. */
  serialNumber?: string | null
  ear: number | null
  typeCode: string | null
  subtypeCode: string | null
  observedAt: string | null
  /** Omitted when `canAccessPhi` is false. */
  hasSale?: boolean | null
  /** Omitted when `canAccessPhi` is false. */
  isInUse?: boolean | null
  /** Omitted when `canAccessPhi` is false. */
  isActive?: boolean | null
  /** Omitted when `canAccessPhi` is false. */
  discardedAt?: string | null
  /** Omitted when `canAccessPhi` is false. */
  invoiceSlug?: string | null
  /** Omitted when `canAccessPhi` is false. */
  lineItemSlug?: string | null
  latestCapture: CdrSourceCaptureSummary | null
}

export type CdrPatientInvoiceLineItem = {
  slug: string
  ehrId: string | null
  description: string | null
  cptCode: string | null
  quantity: string | null
  unitAmountCents: string | null
  totalAmountCents: string | null
  lineTaxCents: string | null
  costCents: string | null
  lineAmountPaidCents: string | null
  lineAmountAdjustedCents: string | null
  lineAmountReturnedCents: string | null
  patientResponsibilityCents: string | null
  insurerResponsibilityCents: string | null
  billable: boolean | null
  typeCode: string | null
  subtypeCode: string | null
  returnedAt: string | null
  exchangedAt: string | null
  deliveredAt: string | null
  serialNumber: string | null
  tier: string | null
  referralSource: string | null
  subReferralSource: string | null
}

export type CdrPatientInvoiceItem = {
  slug: string
  ehrId: string | null
  issuedAt: string | null
  status: string | null
  totalAmountCents: string | null
  currency: string
  clinicName: string | null
  staffName: string | null
  location: CdrPatientClinicRef | null
  staff: CdrPatientProviderRef | null
  paymentSource: string | null
  paymentSourceName: string | null
  managedCarePlan: string | null
  insurancePolicy: string | null
  lineItems: CdrPatientInvoiceLineItem[]
  latestCapture: CdrSourceCaptureSummary | null
}

export type CdrPatientLiveDetailResponse = {
  kind: 'patient'
  noahPatientNotice: 'deleted_in_noah' | null
  patient: CdrPatientListItem & {
    middleName: string | null
    preferredName: string | null
    sex: string | null
    gender: string | null
    email: string | null
    phone: string | null
    addressLine1: string | null
    addressLine2: string | null
    city: string | null
    state: string | null
    postalCode: string | null
    country: string | null
    preferredClinicEhrId: string | null
    preferredProviderEhrId: string | null
    createdAt: string
    updatedAt: string
  }
  policies: CdrPatientPolicyItem[]
  preferredClinic: CdrPatientClinicRef | null
  preferredProvider: CdrPatientProviderRef | null
  measures: CdrPatientMeasureItem[]
  latestCapture: CdrSourceCaptureSummary | null
  rawPayloadAccess: 'granted' | 'denied'
  /** Global DB-only kill switch (`platform.patient_intake_view_enabled`). Absent on older APIs. */
  patientIntakeViewEnabled?: boolean
}

export type CdrPatientMergedDetailResponse = {
  kind: 'merged'
  mergedIntoPatientSlug: string
}

export type CdrPatientDetailResponse = CdrPatientLiveDetailResponse | CdrPatientMergedDetailResponse

export type CdrPatientVisitListResponse = {
  items: CdrPatientVisitItem[]
  page: number
  pageSize: number
  total: number
}

export type CdrPatientDeviceListResponse = {
  items: CdrPatientDeviceItem[]
  page: number
  pageSize: number
  total: number
}

/** Max measures on patient detail (Clinical Review, Bullseye). Pagination deferred. */
export const CDR_PATIENT_DETAIL_MEASURES_LIMIT = 500

export const CDR_PATIENT_DETAIL_MEASURES_LIMIT_MESSAGE =
  'Currently, only the first 500 most recent measures are loaded.'
