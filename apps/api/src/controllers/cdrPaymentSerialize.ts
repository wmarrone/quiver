import type { CdrPatientPaymentItem } from '@quiver/types'
import type { CdrEhrUser } from '../entities/CdrEhrUser'
import type { CdrInvoice } from '../entities/CdrInvoice'
import type { CdrLineItem } from '../entities/CdrLineItem'
import type { CdrPayment } from '../entities/CdrPayment'
import type { CdrSourceCapture } from '../entities/CdrSourceCapture'
import type { Location } from '../entities/Location'
import { locationRef, staffRef, toCaptureSummary } from './cdrInvoiceSerialize'

export { patientSummaryRef } from './cdrInvoiceSerialize'

function invoiceRef(invoice: CdrInvoice | null | undefined) {
  if (invoice == null) return null
  return {
    slug: invoice.slug,
    ehrId: invoice.ehrId,
    issuedAt: invoice.issuedAt != null ? invoice.issuedAt.toISOString() : null,
    status: invoice.status,
  }
}

function lineItemRef(lineItem: CdrLineItem | null | undefined) {
  if (lineItem == null) return null
  return {
    slug: lineItem.slug,
    description: lineItem.description,
    typeCode: lineItem.typeCode,
    subtypeCode: lineItem.subtypeCode,
  }
}

export function serializePaymentItem(input: {
  payment: CdrPayment
  invoice: CdrInvoice | null
  lineItem: CdrLineItem | null
  location: Location | null
  staff: CdrEhrUser | null
  paymentCapture: CdrSourceCapture | null
  canPhi: boolean
}): CdrPatientPaymentItem {
  const { payment, invoice, lineItem, location, staff, paymentCapture, canPhi } = input
  return {
    slug: payment.slug,
    ehrId: payment.ehrId,
    paidAt: payment.paidAt != null ? payment.paidAt.toISOString() : null,
    amountCents: payment.amountCents,
    transactionType: payment.transactionType,
    paymentMethod: payment.paymentMethod,
    payerType: payment.payerType,
    insurer: payment.insurer,
    managedCarePlan: payment.managedCarePlan,
    chargeId: payment.chargeId,
    clinicName: payment.clinicName,
    staffName: payment.staffName,
    location: locationRef(location),
    staff: staffRef(staff),
    saleTaxableTotalCents: payment.saleTaxableTotalCents,
    saleNonTaxableTotalCents: payment.saleNonTaxableTotalCents,
    saleTotalTaxCents: payment.saleTotalTaxCents,
    saleTotalCents: payment.saleTotalCents,
    saleReturnsTotalCents: payment.saleReturnsTotalCents,
    saleUnpaidTotalTaxRemainingCents: payment.saleUnpaidTotalTaxRemainingCents,
    refundReason: canPhi ? payment.refundReason : null,
    refundedTo: payment.refundedTo,
    region: payment.region,
    paymentReference: payment.paymentReference,
    description: canPhi ? payment.description : null,
    invoice: invoiceRef(invoice),
    lineItem: lineItem
      ? { ...lineItemRef(lineItem)!, description: canPhi ? lineItem.description : null }
      : null,
    latestCapture: paymentCapture != null ? toCaptureSummary(paymentCapture, canPhi) : null,
  }
}
