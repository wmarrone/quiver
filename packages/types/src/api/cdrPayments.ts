import type {
  CdrPatientClinicRef,
  CdrPatientListItem,
  CdrPatientProviderRef,
  CdrSourceCaptureSummary,
} from './cdrPatients.js'

export type CdrPaymentLineItemRef = {
  slug: string
  description: string | null
  typeCode: string | null
  subtypeCode: string | null
}

export type CdrPaymentInvoiceRef = {
  slug: string
  ehrId: string | null
  issuedAt: string | null
  status: string | null
}

export type CdrPatientPaymentItem = {
  slug: string
  ehrId: string | null
  paidAt: string | null
  amountCents: string | null
  transactionType: string | null
  paymentMethod: string | null
  payerType: string | null
  insurer: string | null
  managedCarePlan: string | null
  chargeId: string | null
  clinicName: string | null
  staffName: string | null
  location: CdrPatientClinicRef | null
  staff: CdrPatientProviderRef | null
  saleTaxableTotalCents: string | null
  saleNonTaxableTotalCents: string | null
  saleTotalTaxCents: string | null
  saleTotalCents: string | null
  saleReturnsTotalCents: string | null
  saleUnpaidTotalTaxRemainingCents: string | null
  refundReason: string | null
  refundedTo: string | null
  region: string | null
  paymentReference: string | null
  description: string | null
  invoice: CdrPaymentInvoiceRef | null
  lineItem: CdrPaymentLineItemRef | null
  latestCapture: CdrSourceCaptureSummary | null
}

export type CdrPaymentListItem = CdrPatientPaymentItem & {
  patient: Pick<
    CdrPatientListItem,
    'slug' | 'displayFullName' | 'givenName' | 'familyName' | 'ehrId'
  >
}

export type CdrPaymentListResponse = {
  items: CdrPaymentListItem[]
  page: number
  pageSize: number
  total: number
}

export type CdrPaymentDetailResponse = CdrPatientPaymentItem & {
  patient: Pick<
    CdrPatientListItem,
    'slug' | 'displayFullName' | 'givenName' | 'familyName' | 'ehrId'
  >
  rawPayloadAccess: 'granted' | 'denied'
}
