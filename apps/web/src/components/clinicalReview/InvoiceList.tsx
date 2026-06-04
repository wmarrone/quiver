import {
  formatBillingCents,
  formatBillingDate,
  formatInvoiceStatus,
  formatPaymentSource,
} from '@/components/clinicalReview/billingFormatters'
import { useCdrInvoices } from '@/hooks/useCdrInvoices'
import type { CdrPatientClinicRef, CdrPatientProviderRef } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Link, useSearchParams } from 'react-router-dom'
import { useEffect, useState } from 'react'

type InvoiceListProps = {
  basePath?: string
  contextLabel?: string
}

function displayPatientName(row: {
  displayFullName: string | null
  givenName: string | null
  familyName: string | null
}): string {
  if (row.displayFullName) return row.displayFullName
  const parts = [row.givenName, row.familyName].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : '—'
}

function ClinicCell({
  clinicName,
  location,
  invoicesBase,
}: {
  clinicName: string | null
  location: CdrPatientClinicRef | null
  invoicesBase: string
}) {
  if (location != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${invoicesBase}?location=${encodeURIComponent(location.slug)}`}
      >
        {location.name ?? clinicName ?? location.slug}
      </Link>
    )
  }
  return <span>{clinicName ?? '—'}</span>
}

function StaffCell({
  staffName,
  staff,
  invoicesBase,
}: {
  staffName: string | null
  staff: CdrPatientProviderRef | null
  invoicesBase: string
}) {
  if (staff != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${invoicesBase}?staff=${encodeURIComponent(staff.slug)}`}
      >
        {staff.fullName ?? staffName ?? staff.slug}
      </Link>
    )
  }
  return <span>{staffName ?? '—'}</span>
}

export function InvoiceList({ basePath = '/clinical-review', contextLabel }: InvoiceListProps) {
  const invoicesBase = `${basePath}/invoices`
  const [searchParams] = useSearchParams()
  const patientFilter = searchParams.get('patient') ?? undefined
  const locationFilter = searchParams.get('location') ?? undefined
  const staffFilter = searchParams.get('staff') ?? undefined

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  const listQuery = useCdrInvoices({
    q: debouncedSearch.length > 0 ? debouncedSearch : undefined,
    patientSlug: patientFilter,
    locationSlug: locationFilter,
    staffSlug: staffFilter,
    limit: 50,
  })

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (listQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load invoices.
      </p>
    )
  }

  const rows = listQuery.data?.items ?? []

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
        {contextLabel != null && contextLabel.length > 0 ? (
          <p className="text-muted-foreground font-mono text-sm">{contextLabel}</p>
        ) : null}
        {patientFilter != null || locationFilter != null || staffFilter != null ? (
          <p className="text-muted-foreground text-sm">
            Filtered
            {patientFilter != null ? ` · patient ${patientFilter}` : ''}
            {locationFilter != null ? ` · location ${locationFilter}` : ''}
            {staffFilter != null ? ` · staff ${staffFilter}` : ''}
            {' · '}
            <Link className="text-primary hover:underline" to={invoicesBase}>
              Clear filters
            </Link>
          </p>
        ) : null}
      </div>

      <div className="space-y-2 sm:max-w-md">
        <Label htmlFor="invoice-search">Search</Label>
        <Input
          id="invoice-search"
          placeholder="Patient, invoice id, clinic, staff…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Patient</TableHead>
            <TableHead>Service date</TableHead>
            <TableHead>Clinic</TableHead>
            <TableHead>Staff</TableHead>
            <TableHead>Payment</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Lines</TableHead>
            <TableHead className="text-right">Total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={8} className="text-muted-foreground text-center">
                No invoices found. Import a Suno Line Items CSV from org admin first.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.slug}>
                <TableCell>
                  <Link
                    className="text-primary font-medium hover:underline"
                    to={`${basePath}/${encodeURIComponent(row.patient.slug)}`}
                  >
                    {displayPatientName(row.patient)}
                  </Link>
                </TableCell>
                <TableCell className="whitespace-nowrap text-xs">
                  {formatBillingDate(row.issuedAt)}
                </TableCell>
                <TableCell>
                  <ClinicCell
                    clinicName={row.clinicName}
                    location={row.location}
                    invoicesBase={invoicesBase}
                  />
                </TableCell>
                <TableCell>
                  <StaffCell
                    staffName={row.staffName}
                    staff={row.staff}
                    invoicesBase={invoicesBase}
                  />
                </TableCell>
                <TableCell className="text-sm">
                  {formatPaymentSource(row.paymentSourceName, row.paymentSource)}
                </TableCell>
                <TableCell>
                  {row.status != null ? (
                    <Badge variant="outline">{formatInvoiceStatus(row.status)}</Badge>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell>{row.lineItemCount}</TableCell>
                <TableCell className="text-right text-sm">
                  <Link
                    className="text-primary hover:underline"
                    to={`${invoicesBase}/${encodeURIComponent(row.slug)}`}
                  >
                    {formatBillingCents(row.totalAmountCents)}
                  </Link>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}
