import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import {
  formatBillingCents,
  formatBillingDate,
  formatInvoiceStatus,
  formatPaymentSource,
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
import { ChevronDown } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Link } from 'react-router-dom'

type InvoicesCardProps = {
  data: CdrPatientDetailResponse
  invoicesListPath?: string
}

function ClinicLink({
  clinicName,
  location,
  invoicesListPath,
}: {
  clinicName: string | null
  location: CdrPatientClinicRef | null
  invoicesListPath: string
}) {
  if (location != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${invoicesListPath}?location=${encodeURIComponent(location.slug)}`}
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
  invoicesListPath,
}: {
  staffName: string | null
  staff: CdrPatientProviderRef | null
  invoicesListPath: string
}) {
  if (staff != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${invoicesListPath}?staff=${encodeURIComponent(staff.slug)}`}
      >
        {staff.fullName ?? staffName ?? '—'}
      </Link>
    )
  }
  return <>{staffName ?? '—'}</>
}

export function InvoicesCard({
  data,
  invoicesListPath = '/clinical-review/invoices',
}: InvoicesCardProps) {
  const [openSlug, setOpenSlug] = useState<string | null>(null)
  const patientFilter = `${invoicesListPath}?patient=${encodeURIComponent(data.patient.slug)}`

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Invoices</CardTitle>
        {data.invoices.length > 0 ? (
          <Link className="text-primary text-sm hover:underline" to={patientFilter}>
            View all invoices
          </Link>
        ) : null}
      </CardHeader>
      <CardContent>
        {data.invoices.length === 0 ? (
          <p className="text-muted-foreground text-sm">No invoices on file.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Service date</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Staff</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Lines</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="w-[7rem] text-right">Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.invoices.map((invoice) => {
                  const expanded = openSlug === invoice.slug
                  const detailPath = `${invoicesListPath}/${encodeURIComponent(invoice.slug)}`
                  return (
                    <Fragment key={invoice.slug}>
                      <TableRow>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7"
                            aria-expanded={expanded}
                            onClick={() => setOpenSlug(expanded ? null : invoice.slug)}
                          >
                            <ChevronDown
                              className={`size-4 transition-transform ${expanded ? 'rotate-180' : ''}`}
                            />
                          </Button>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs">
                          {formatBillingDate(invoice.issuedAt)}
                        </TableCell>
                        <TableCell className="text-sm">
                          <ClinicLink
                            clinicName={invoice.clinicName}
                            location={invoice.location}
                            invoicesListPath={invoicesListPath}
                          />
                        </TableCell>
                        <TableCell className="text-sm">
                          <StaffLink
                            staffName={invoice.staffName}
                            staff={invoice.staff}
                            invoicesListPath={invoicesListPath}
                          />
                        </TableCell>
                        <TableCell className="text-sm">
                          {formatPaymentSource(invoice.paymentSourceName, invoice.paymentSource)}
                        </TableCell>
                        <TableCell>
                          {invoice.status != null ? (
                            <Badge variant="outline">{formatInvoiceStatus(invoice.status)}</Badge>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-sm">{invoice.lineItems.length}</TableCell>
                        <TableCell className="text-right text-sm">
                          <Link className="text-primary hover:underline" to={detailPath}>
                            {formatBillingCents(invoice.totalAmountCents)}
                          </Link>
                        </TableCell>
                        <TableCell className="text-right">
                          <RawPayloadTrigger
                            title="Invoice raw payload"
                            recordLabel={invoice.ehrId ?? 'Invoice'}
                            recordSlug={invoice.slug}
                            rawPayloadAccess={data.rawPayloadAccess}
                            latestCapture={invoice.latestCapture}
                          />
                        </TableCell>
                      </TableRow>
                      {expanded ? (
                        <TableRow
                          key={`${invoice.slug}-lines`}
                          className="bg-muted/30 hover:bg-muted/30"
                        >
                          <TableCell colSpan={9} className="p-0">
                            <div className="px-4 py-3">
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>CPT</TableHead>
                                    <TableHead>Item</TableHead>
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
                                    <TableHead className="text-right">Line total</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {invoice.lineItems.map((line) => (
                                    <TableRow key={line.slug}>
                                      <TableCell className="font-mono text-xs">
                                        {line.cptCode ?? '—'}
                                      </TableCell>
                                      <TableCell className="text-sm">
                                        {line.description ?? '—'}
                                      </TableCell>
                                      <TableCell className="text-sm">
                                        {line.quantity ?? '—'}
                                      </TableCell>
                                      <TableCell className="font-mono text-xs">
                                        {line.serialNumber ?? '—'}
                                      </TableCell>
                                      <TableCell className="text-sm">{line.tier ?? '—'}</TableCell>
                                      <TableCell className="text-sm">
                                        {line.referralSource ?? '—'}
                                      </TableCell>
                                      <TableCell className="text-sm">
                                        {line.subReferralSource ?? '—'}
                                      </TableCell>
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
                                        {formatBillingCents(line.totalAmountCents)}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </div>
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </Fragment>
                  )
                })}
              </TableBody>
            </Table>
            {data.invoices.length >= 50 ? (
              <p className="text-muted-foreground mt-3 text-xs">
                Showing 50 most recent invoices.{' '}
                <Link className="text-primary hover:underline" to={patientFilter}>
                  View all
                </Link>
              </p>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
