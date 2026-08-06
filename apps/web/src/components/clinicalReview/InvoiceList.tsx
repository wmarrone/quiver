import {
  formatBillingCents,
  formatBillingDate,
  formatInvoiceStatus,
  formatPaymentSource,
} from '@/components/clinicalReview/billingFormatters'
import { CursorListFooter } from '@/components/common/CursorListFooter'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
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
import { FileText } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'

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
        {location.name ?? clinicName ?? '—'}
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
        {staff.fullName ?? staffName ?? '—'}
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

  const rows = useMemo(() => listQuery.data?.pages.flatMap((p) => p.items) ?? [], [listQuery.data])

  const filtersActive =
    debouncedSearch.length > 0 ||
    patientFilter != null ||
    locationFilter != null ||
    staffFilter != null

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
      <QueryError message="Failed to load invoices." onRetry={() => void listQuery.refetch()} />
    )
  }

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
          placeholder="Patient, invoice id, location, staff…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={FileText}
          noFilterMatches={filtersActive}
          title={filtersActive ? 'No invoices match' : 'No invoices yet'}
          description={
            filtersActive
              ? 'Try changing search or clearing filters.'
              : 'Import a Suno Line Items CSV from org admin first.'
          }
        />
      ) : (
        <>
          <Table accessibleName="Invoices">
            <TableHeader>
              <TableRow>
                <TableHead>Patient</TableHead>
                <TableHead>Service date</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>Staff</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Lines</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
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
              ))}
            </TableBody>
          </Table>
          <CursorListFooter
            shownCount={rows.length}
            hasMore={listQuery.hasNextPage === true}
            isFetchingMore={listQuery.isFetchingNextPage}
            onLoadMore={() => void listQuery.fetchNextPage()}
            noun="invoices"
          />
        </>
      )}
    </div>
  )
}
