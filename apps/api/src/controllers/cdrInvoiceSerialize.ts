import type {
  CdrPatientInvoiceItem,
  CdrPatientInvoiceLineItem,
  CdrSourceCaptureSummary,
} from '@quiver/types'
import type { CdrEhrUser } from '../entities/CdrEhrUser'
import type { CdrInvoice } from '../entities/CdrInvoice'
import type { CdrLineItem } from '../entities/CdrLineItem'
import type { CdrPatient } from '../entities/CdrPatient'
import type { CdrSourceCapture } from '../entities/CdrSourceCapture'
import type { Location } from '../entities/Location'

export function toCaptureSummary(
  capture: CdrSourceCapture,
  includeRawPayload: boolean,
): CdrSourceCaptureSummary {
  return {
    slug: capture.slug,
    ehrRecordKind: capture.ehrRecordKind,
    payloadHash: capture.payloadHash,
    lastSeenAt: capture.lastSeenAt.toISOString(),
    ...(includeRawPayload ? { rawPayload: capture.rawPayload } : {}),
  }
}

/** UTC calendar date (`YYYY-MM-DD`) for date-only billing fields. */
function toUtcDateOnly(d: Date | null | undefined): string | null {
  if (d == null) return null
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function serializeInvoiceLineItem(
  line: CdrLineItem,
  canPhi: boolean = true,
): CdrPatientInvoiceLineItem {
  return {
    slug: line.slug,
    ehrId: line.ehrId,
    description: canPhi ? line.description : null,
    cptCode: line.cptCode,
    quantity: line.quantity,
    unitAmountCents: line.unitAmountCents,
    totalAmountCents: line.totalAmountCents,
    lineTaxCents: line.lineTaxCents,
    costCents: line.costCents,
    lineAmountPaidCents: line.lineAmountPaidCents,
    lineAmountAdjustedCents: line.lineAmountAdjustedCents,
    lineAmountReturnedCents: line.lineAmountReturnedCents,
    patientResponsibilityCents: line.patientResponsibilityCents,
    insurerResponsibilityCents: line.insurerResponsibilityCents,
    billable: line.billable,
    typeCode: line.typeCode,
    subtypeCode: line.subtypeCode,
    returnedAt: toUtcDateOnly(line.returnedAt),
    exchangedAt: toUtcDateOnly(line.exchangedAt),
    deliveredAt: toUtcDateOnly(line.deliveredAt),
    serialNumber: line.serialNumber,
    tier: line.tier,
    referralSource: line.referralSource,
    subReferralSource: line.subReferralSource,
  }
}

export function locationRef(location: Location | null | undefined) {
  if (location == null) return null
  return { slug: location.slug, name: location.name }
}

export function staffRef(staff: CdrEhrUser | null | undefined) {
  if (staff == null) return null
  return { slug: staff.slug, fullName: staff.fullName }
}

/**
 * Patient identity summary for invoice/payment list/detail.
 * When `canPhi` is false (stakeholder / non-PHI cross-org context), return only the
 * public slug so financial rollups remain usable without exposing demographics.
 */
export function patientSummaryRef(patient: CdrPatient, canPhi: boolean = true) {
  if (!canPhi) {
    return {
      slug: patient.slug,
      displayFullName: null,
      givenName: null,
      familyName: null,
      ehrId: null,
    }
  }
  return {
    slug: patient.slug,
    displayFullName: patient.displayFullName,
    givenName: patient.givenName,
    familyName: patient.familyName,
    ehrId: patient.ehrId,
  }
}

export function serializeInvoiceItem(input: {
  invoice: CdrInvoice
  lineItems: CdrLineItem[]
  location: Location | null
  staff: CdrEhrUser | null
  invoiceCapture: CdrSourceCapture | null
  canPhi: boolean
}): CdrPatientInvoiceItem {
  const { invoice, lineItems, location, staff, invoiceCapture, canPhi } = input
  return {
    slug: invoice.slug,
    ehrId: invoice.ehrId,
    issuedAt: invoice.issuedAt != null ? invoice.issuedAt.toISOString() : null,
    status: invoice.status,
    totalAmountCents: invoice.totalAmountCents,
    currency: invoice.currency,
    clinicName: invoice.clinicName,
    staffName: invoice.staffName,
    location: locationRef(location),
    staff: staffRef(staff),
    paymentSource: invoice.paymentSource,
    paymentSourceName: invoice.paymentSourceName,
    managedCarePlan: invoice.managedCarePlan,
    insurancePolicy: invoice.insurancePolicy,
    lineItems: lineItems.map((line) => serializeInvoiceLineItem(line, canPhi)),
    latestCapture: invoiceCapture != null ? toCaptureSummary(invoiceCapture, canPhi) : null,
  }
}
