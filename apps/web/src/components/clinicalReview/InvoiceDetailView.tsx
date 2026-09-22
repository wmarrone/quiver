import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import {
  formatBillingCents,
  formatBillingDate,
  formatInvoiceStatus,
  formatPaymentSource,
} from '@/components/clinicalReview/billingFormatters'
import { useCdrInvoice } from '@/hooks/useCdrInvoices'
import type { CdrPatientClinicRef, CdrPatientProviderRef } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Link } from 'react-router-dom'

type InvoiceDetailViewProps = {
  invoiceSlug: string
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

function RefLink({
  label,
  location,
  staff,
  invoicesBase,
}: {
  label: string
  location: CdrPatientClinicRef | null
  staff: CdrPatientProviderRef | null
  invoicesBase: string
}) {
  if (label === 'Clinic' && location != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${invoicesBase}?location=${encodeURIComponent(location.slug)}`}
      >
        {location.name ?? '—'}
      </Link>
    )
  }
  if (label === 'Staff' && staff != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${invoicesBase}?staff=${encodeURIComponent(staff.slug)}`}
      >
        {staff.fullName ?? '—'}
      </Link>
    )
  }
  return null
}

export function InvoiceDetailView({
  invoiceSlug,
  basePath = '/clinical-review',
  backPath,
}: InvoiceDetailViewProps) {
  const invoicesBase = `${basePath}/invoices`
  const paymentsBase = `${basePath}/payments`
  const listBack = backPath ?? invoicesBase
  const detailQuery = useCdrInvoice(invoiceSlug)

  if (detailQuery.isLoading) {
    return <Skeleton className="h-96 w-full" />
  }

  if (detailQuery.isError || detailQuery.data == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Invoice not found.
      </p>
    )
  }

  const data = detailQuery.data
  const patientName = displayPatientName(data.patient)

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link className="text-primary text-sm hover:underline" to={listBack}>
          ← Back to invoices
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Invoice {data.ehrId ?? '—'}</h1>
        <p className="text-muted-foreground text-sm">
          <Link
            className="text-primary hover:underline"
            to={`${basePath}/${encodeURIComponent(data.patient.slug)}`}
          >
            {patientName}
          </Link>
          {' · '}
          <Link
            className="text-primary hover:underline"
            to={`${paymentsBase}?invoice=${encodeURIComponent(data.slug)}`}
          >
            View payments
          </Link>
        </p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Summary</CardTitle>
          <RawPayloadTrigger
            title="Invoice raw payload"
            recordLabel={data.ehrId ?? 'Invoice'}
            recordSlug={data.slug}
            rawPayloadAccess={data.rawPayloadAccess}
            latestCapture={data.latestCapture}
          />
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="text-muted-foreground text-xs">Service date</p>
            <p className="text-sm">{formatBillingDate(data.issuedAt)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Status</p>
            <p className="text-sm">
              {data.status != null ? (
                <Badge variant="outline">{formatInvoiceStatus(data.status)}</Badge>
              ) : (
                '—'
              )}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Total</p>
            <p className="text-sm font-medium">{formatBillingCents(data.totalAmountCents)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Settlement</p>
            <p className="text-sm font-medium">{formatBillingCents(data.settlementCents)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Clinic</p>
            <p className="text-sm">
              {data.location != null ? (
                <RefLink
                  label="Clinic"
                  location={data.location}
                  staff={null}
                  invoicesBase={invoicesBase}
                />
              ) : (
                (data.clinicName ?? '—')
              )}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Staff</p>
            <p className="text-sm">
              {data.staff != null ? (
                <RefLink
                  label="Staff"
                  location={null}
                  staff={data.staff}
                  invoicesBase={invoicesBase}
                />
              ) : (
                (data.staffName ?? '—')
              )}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Payment source</p>
            <p className="text-sm">
              {formatPaymentSource(data.paymentSourceName, data.paymentSource)}
            </p>
          </div>
          {data.insurancePolicy != null ? (
            <div>
              <p className="text-muted-foreground text-xs">Insurance policy</p>
              <p className="text-sm">{data.insurancePolicy}</p>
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
          <CardTitle>Line items</CardTitle>
        </CardHeader>
        <CardContent>
          {data.lineItems.length === 0 ? (
            <p className="text-muted-foreground text-sm">No line items.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>EHR ID</TableHead>
                  <TableHead>CPT</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Qty</TableHead>
                  <TableHead>Serial</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead>Referral</TableHead>
                  <TableHead>Sub-referral</TableHead>
                  <TableHead>Delivered</TableHead>
                  <TableHead>Returned</TableHead>
                  <TableHead>Exchanged</TableHead>
                  <TableHead className="text-right">Unit</TableHead>
                  <TableHead className="text-right">Tax</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Patient resp.</TableHead>
                  <TableHead className="text-right">Insurer resp.</TableHead>
                  <TableHead>Billable</TableHead>
                  <TableHead className="text-right">Line total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.lineItems.map((line) => (
                  <TableRow key={line.slug}>
                    <TableCell className="font-mono text-xs">{line.ehrId ?? '—'}</TableCell>
                    <TableCell className="font-mono text-xs">{line.cptCode ?? '—'}</TableCell>
                    <TableCell className="text-sm">{line.description ?? '—'}</TableCell>
                    <TableCell className="text-sm">{line.quantity ?? '—'}</TableCell>
                    <TableCell className="font-mono text-xs">{line.serialNumber ?? '—'}</TableCell>
                    <TableCell className="text-sm">{line.tier ?? '—'}</TableCell>
                    <TableCell className="text-sm">{line.referralSource ?? '—'}</TableCell>
                    <TableCell className="text-sm">{line.subReferralSource ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatBillingDate(line.deliveredAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatBillingDate(line.returnedAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatBillingDate(line.exchangedAt)}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      {formatBillingCents(line.unitAmountCents)}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      {formatBillingCents(line.lineTaxCents)}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      {formatBillingCents(line.costCents)}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      {formatBillingCents(line.lineAmountPaidCents)}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      {formatBillingCents(line.patientResponsibilityCents)}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      {formatBillingCents(line.insurerResponsibilityCents)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {line.billable == null ? '—' : line.billable ? 'Yes' : 'No'}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      {formatBillingCents(line.totalAmountCents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Adjustments</CardTitle>
        </CardHeader>
        <CardContent>
          {data.adjustments.length === 0 ? (
            <p className="text-muted-foreground text-sm">No adjustments.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>EHR ID</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.adjustments.map((adj) => (
                  <TableRow key={adj.slug}>
                    <TableCell className="font-mono text-xs">{adj.ehrId ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatBillingDate(adj.adjustedAt)}
                    </TableCell>
                    <TableCell className="text-sm">{adj.adjustmentType ?? '—'}</TableCell>
                    <TableCell className="text-sm">{adj.description ?? '—'}</TableCell>
                    <TableCell className="text-right text-sm">
                      {formatBillingCents(adj.amountCents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
