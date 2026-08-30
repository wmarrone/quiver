import type {
  CdrPatientClinicRef,
  CdrPatientInvoiceItem,
  CdrPatientInvoiceLineItem,
  CdrPatientListItem,
  CdrPatientProviderRef,
  CdrSourceCaptureSummary,
} from './cdrPatients.js'

export type CdrInvoiceListItem = {
  slug: string
  ehrId: string | null
  issuedAt: string | null
  status: string | null
  totalAmountCents: string | null
  currency: string
  lineItemCount: number
  clinicName: string | null
  staffName: string | null
  location: CdrPatientClinicRef | null
  staff: CdrPatientProviderRef | null
  paymentSource: string | null
  paymentSourceName: string | null
  managedCarePlan: string | null
  insurancePolicy: string | null
  patient: Pick<
    CdrPatientListItem,
    'slug' | 'displayFullName' | 'givenName' | 'familyName' | 'ehrId'
  >
}

export type CdrInvoiceListResponse = {
  items: CdrInvoiceListItem[]
  page: number
  pageSize: number
  total: number
}

export type CdrInvoiceDetailResponse = CdrPatientInvoiceItem & {
  patient: Pick<
    CdrPatientListItem,
    'slug' | 'displayFullName' | 'givenName' | 'familyName' | 'ehrId'
  >
  rawPayloadAccess: 'granted' | 'denied'
}

export type CdrLineItemListItem = {
  slug: string
  description: string | null
  cptCode: string | null
  quantity: string | null
  unitAmountCents: string | null
  totalAmountCents: string | null
  lineTaxCents: string | null
  costCents: string | null
  lineAmountPaidCents: string | null
  returnedAt: string | null
  exchangedAt: string | null
  deliveredAt: string | null
  serialNumber: string | null
  tier: string | null
  referralSource: string | null
  subReferralSource: string | null
  invoice: {
    slug: string
    ehrId: string | null
    issuedAt: string | null
    status: string | null
    clinicName: string | null
    staffName: string | null
    location: CdrPatientClinicRef | null
    staff: CdrPatientProviderRef | null
  }
  patient: Pick<CdrPatientListItem, 'slug' | 'displayFullName' | 'ehrId'>
}

export type CdrLineItemListResponse = {
  items: CdrLineItemListItem[]
  page: number
  pageSize: number
  total: number
}

export type { CdrPatientInvoiceLineItem, CdrSourceCaptureSummary }
