import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import {
  formatBillingCents,
  formatBillingDate,
  formatSignedBillingCents,
  formatTransactionType,
} from '@/components/clinicalReview/billingFormatters'
import { useCdrPayment } from '@/hooks/useCdrPayments'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Link } from 'react-router-dom'

type PaymentDetailViewProps = {
  paymentSlug: string
  basePath?: string
  backPath?: string
}

function displayPatientName(row: {
  displayFullName: string | null
  givenName: string | null
  familyName: string | null
  slug: string
}): string {
  if (row.displayFullName) return row.displayFullName
  const parts = [row.givenName, row.familyName].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : '—'
}

export function PaymentDetailView({
  paymentSlug,
  basePath = '/clinical-review',
  backPath,
}: PaymentDetailViewProps) {
  const paymentsBase = `${basePath}/payments`
  const invoicesBase = `${basePath}/invoices`
  const lineItemsBase = `${basePath}/line-items`
  const listBack = backPath ?? paymentsBase
  const detailQuery = useCdrPayment(paymentSlug)

  if (detailQuery.isLoading) {
    return <Skeleton className="h-96 w-full" />
  }

  if (detailQuery.isError || detailQuery.data == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Payment not found.
      </p>
    )
  }

  const data = detailQuery.data
  const patientName = displayPatientName(data.patient)

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link className="text-primary text-sm hover:underline" to={listBack}>
          ← Back to payments
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          Payment {data.chargeId ?? data.ehrId ?? '—'}
        </h1>
        <p className="text-muted-foreground text-sm">
          <Link
            className="text-primary hover:underline"
            to={`${basePath}/${encodeURIComponent(data.patient.slug)}`}
          >
            {patientName}
          </Link>
        </p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Summary</CardTitle>
          <RawPayloadTrigger
            title="Payment raw payload"
            recordLabel={data.chargeId ?? data.ehrId ?? 'Payment'}
            recordSlug={data.slug}
            rawPayloadAccess={data.rawPayloadAccess}
            latestCapture={data.latestCapture}
          />
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="text-muted-foreground text-xs">Date</p>
            <p className="text-sm">{formatBillingDate(data.paidAt)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Amount</p>
            <p className="text-sm font-medium">{formatSignedBillingCents(data.amountCents)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Type</p>
            <p className="text-sm">
              {data.transactionType != null ? (
                <Badge variant="outline">{formatTransactionType(data.transactionType)}</Badge>
              ) : (
                '—'
              )}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Method</p>
            <p className="text-sm">{data.paymentMethod ?? '—'}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Payer type</p>
            <p className="text-sm">{data.payerType ?? '—'}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Charge ID</p>
            <p className="font-mono text-sm">{data.chargeId ?? '—'}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">EHR ID</p>
            <p className="font-mono text-sm">{data.ehrId ?? '—'}</p>
          </div>
          {data.paymentReference != null ? (
            <div>
              <p className="text-muted-foreground text-xs">Payment reference</p>
              <p className="font-mono text-sm">{data.paymentReference}</p>
            </div>
          ) : null}
          {data.description != null ? (
            <div>
              <p className="text-muted-foreground text-xs">Description</p>
              <p className="text-sm">{data.description}</p>
            </div>
          ) : null}
          {data.transactionType === 'refund' ||
          data.refundReason != null ||
          data.refundedTo != null ||
          data.region != null ? (
            <>
              {data.refundReason != null ? (
                <div>
                  <p className="text-muted-foreground text-xs">Refund reason</p>
                  <p className="text-sm">{data.refundReason}</p>
                </div>
              ) : null}
              {data.refundedTo != null ? (
                <div>
                  <p className="text-muted-foreground text-xs">Refunded to</p>
                  <p className="text-sm">{data.refundedTo}</p>
                </div>
              ) : null}
              {data.region != null ? (
                <div>
                  <p className="text-muted-foreground text-xs">Region</p>
                  <p className="text-sm">{data.region}</p>
                </div>
              ) : null}
            </>
          ) : null}
          <div>
            <p className="text-muted-foreground text-xs">Clinic</p>
            <p className="text-sm">{data.clinicName ?? data.location?.name ?? '—'}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Staff</p>
            <p className="text-sm">{data.staffName ?? data.staff?.fullName ?? '—'}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Invoice</p>
            <p className="text-sm">
              {data.invoice != null ? (
                <Link
                  className="text-primary hover:underline"
                  to={`${invoicesBase}/${encodeURIComponent(data.invoice.slug)}`}
                >
                  {data.invoice.ehrId ?? '—'}
                </Link>
              ) : (
                '—'
              )}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Line item</p>
            <p className="text-sm">
              {data.lineItem != null ? (
                <Link
                  className="text-primary hover:underline"
                  to={`${lineItemsBase}?lineItem=${encodeURIComponent(data.lineItem.slug)}`}
                >
                  {data.lineItem.description ?? '—'}
                </Link>
              ) : (
                '—'
              )}
            </p>
          </div>
          {data.insurer != null ? (
            <div>
              <p className="text-muted-foreground text-xs">Insurer</p>
              <p className="text-sm">{data.insurer}</p>
            </div>
          ) : null}
          {data.managedCarePlan != null ? (
            <div>
              <p className="text-muted-foreground text-xs">Managed care plan</p>
              <p className="text-sm">{data.managedCarePlan}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sale totals</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="text-muted-foreground text-xs">Taxable</p>
            <p className="text-sm">{formatBillingCents(data.saleTaxableTotalCents)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Non-taxable</p>
            <p className="text-sm">{formatBillingCents(data.saleNonTaxableTotalCents)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Tax</p>
            <p className="text-sm">{formatBillingCents(data.saleTotalTaxCents)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Sale total</p>
            <p className="text-sm">{formatBillingCents(data.saleTotalCents)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Returns</p>
            <p className="text-sm">{formatBillingCents(data.saleReturnsTotalCents)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Unpaid tax remaining</p>
            <p className="text-sm">{formatBillingCents(data.saleUnpaidTotalTaxRemainingCents)}</p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
