import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import {
  formatBillingDate,
  formatSignedBillingCents,
  formatTransactionType,
} from '@/components/clinicalReview/billingFormatters'
import type {
  CdrPatientClinicRef,
  CdrPatientDetailResponse,
  CdrPatientProviderRef,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Link } from 'react-router-dom'

type PaymentsCardProps = {
  data: CdrPatientDetailResponse
  paymentsListPath?: string
  invoicesBasePath?: string
}

function ClinicLink({
  clinicName,
  location,
  paymentsListPath,
}: {
  clinicName: string | null
  location: CdrPatientClinicRef | null
  paymentsListPath: string
}) {
  if (location != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${paymentsListPath}?location=${encodeURIComponent(location.slug)}`}
      >
        {location.name ?? clinicName ?? '—'}
      </Link>
    )
  }
  return <>{clinicName ?? '—'}</>
}

function StaffLink({
  staffName,
  staff,
  paymentsListPath,
}: {
  staffName: string | null
  staff: CdrPatientProviderRef | null
  paymentsListPath: string
}) {
  if (staff != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${paymentsListPath}?staff=${encodeURIComponent(staff.slug)}`}
      >
        {staff.fullName ?? staffName ?? '—'}
      </Link>
    )
  }
  return <>{staffName ?? '—'}</>
}

export function PaymentsCard({
  data,
  paymentsListPath = '/clinical-review/payments',
  invoicesBasePath = '/clinical-review/invoices',
}: PaymentsCardProps) {
  const payments = data.payments ?? []
  const paymentsDetailBase = paymentsListPath.replace(/\/payments\/?$/, '/payments')

  if (payments.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Payments</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm">No payments imported for this patient.</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Payments</CardTitle>
        <Button variant="outline" size="sm" asChild>
          <Link to={`${paymentsListPath}?patient=${encodeURIComponent(data.patient.slug)}`}>
            View all payments
          </Link>
        </Button>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Staff</TableHead>
              <TableHead>Invoice</TableHead>
              <TableHead>Method</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {payments.map((payment) => (
              <TableRow key={payment.slug}>
                <TableCell className="text-sm">
                  <Link
                    className="text-primary hover:underline"
                    to={`${paymentsDetailBase}/${encodeURIComponent(payment.slug)}`}
                  >
                    {formatBillingDate(payment.paidAt)}
                  </Link>
                </TableCell>
                <TableCell className="text-sm">
                  <ClinicLink
                    clinicName={payment.clinicName}
                    location={payment.location}
                    paymentsListPath={paymentsListPath}
                  />
                </TableCell>
                <TableCell className="text-sm">
                  <StaffLink
                    staffName={payment.staffName}
                    staff={payment.staff}
                    paymentsListPath={paymentsListPath}
                  />
                </TableCell>
                <TableCell className="text-sm">
                  {payment.invoice != null ? (
                    <Link
                      className="text-primary hover:underline"
                      to={`${invoicesBasePath}/${encodeURIComponent(payment.invoice.slug)}`}
                    >
                      {payment.invoice.ehrId ?? '—'}
                    </Link>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell className="text-sm">{payment.paymentMethod ?? '—'}</TableCell>
                <TableCell className="text-sm">
                  {payment.transactionType != null ? (
                    <Badge variant="outline">
                      {formatTransactionType(payment.transactionType)}
                    </Badge>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell className="text-right text-sm font-medium">
                  {formatSignedBillingCents(payment.amountCents)}
                </TableCell>
                <TableCell className="text-right">
                  <RawPayloadTrigger
                    title="Payment raw payload"
                    recordLabel={payment.chargeId ?? payment.ehrId ?? 'Payment'}
                    recordSlug={payment.slug}
                    rawPayloadAccess={data.rawPayloadAccess}
                    latestCapture={payment.latestCapture}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
