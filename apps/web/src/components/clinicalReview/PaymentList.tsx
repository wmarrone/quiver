import {
  formatBillingDate,
  formatSignedBillingCents,
  formatTransactionType,
} from '@/components/clinicalReview/billingFormatters'
import { CursorListFooter } from '@/components/common/CursorListFooter'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { useCdrPayments } from '@/hooks/useCdrPayments'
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
import { CreditCard } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'

type PaymentListProps = {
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
  paymentsBase,
}: {
  clinicName: string | null
  location: CdrPatientClinicRef | null
  paymentsBase: string
}) {
  if (location != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${paymentsBase}?location=${encodeURIComponent(location.slug)}`}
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
  paymentsBase,
}: {
  staffName: string | null
  staff: CdrPatientProviderRef | null
  paymentsBase: string
}) {
  if (staff != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${paymentsBase}?staff=${encodeURIComponent(staff.slug)}`}
      >
        {staff.fullName ?? staffName ?? '—'}
      </Link>
    )
  }
  return <span>{staffName ?? '—'}</span>
}

export function PaymentList({ basePath = '/clinical-review', contextLabel }: PaymentListProps) {
  const paymentsBase = `${basePath}/payments`
  const invoicesBase = `${basePath}/invoices`
  const lineItemsBase = `${basePath}/line-items`
  const [searchParams] = useSearchParams()
  const patientFilter = searchParams.get('patient') ?? undefined
  const invoiceFilter = searchParams.get('invoice') ?? undefined
  const lineItemFilter = searchParams.get('lineItem') ?? undefined
  const locationFilter = searchParams.get('location') ?? undefined
  const staffFilter = searchParams.get('staff') ?? undefined

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  const listQuery = useCdrPayments({
    q: debouncedSearch.length > 0 ? debouncedSearch : undefined,
    patientSlug: patientFilter,
    invoiceSlug: invoiceFilter,
    lineItemSlug: lineItemFilter,
    locationSlug: locationFilter,
    staffSlug: staffFilter,
    limit: 50,
  })

  const items = useMemo(() => listQuery.data?.pages.flatMap((p) => p.items) ?? [], [listQuery.data])

  const filtersActive =
    debouncedSearch.length > 0 ||
    patientFilter != null ||
    invoiceFilter != null ||
    lineItemFilter != null ||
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
      <QueryError message="Failed to load payments." onRetry={() => void listQuery.refetch()} />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Payments</h1>
        {contextLabel != null ? (
          <p className="text-muted-foreground text-sm">{contextLabel}</p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="payment-search">Search</Label>
        <Input
          id="payment-search"
          placeholder="Patient, charge ID, location, staff, method…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          noFilterMatches={filtersActive}
          title={filtersActive ? 'No payments match' : 'No payments yet'}
          description={
            filtersActive
              ? 'Try changing search or clearing filters.'
              : 'Payments appear after billing data is imported.'
          }
        />
      ) : (
        <>
          <Table accessibleName="Payments">
            <TableHeader>
              <TableRow>
                <TableHead>Patient</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>Staff</TableHead>
                <TableHead>Invoice</TableHead>
                <TableHead>Line item</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((row) => (
                <TableRow key={row.slug}>
                  <TableCell className="text-sm">
                    <Link
                      className="text-primary hover:underline"
                      to={`${basePath}/${encodeURIComponent(row.patient.slug)}`}
                    >
                      {displayPatientName(row.patient)}
                    </Link>
                  </TableCell>
                  <TableCell className="text-sm">
                    <Link
                      className="text-primary hover:underline"
                      to={`${paymentsBase}/${encodeURIComponent(row.slug)}`}
                    >
                      {formatBillingDate(row.paidAt)}
                    </Link>
                  </TableCell>
                  <TableCell className="text-sm">
                    <ClinicCell
                      clinicName={row.clinicName}
                      location={row.location}
                      paymentsBase={paymentsBase}
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    <StaffCell
                      staffName={row.staffName}
                      staff={row.staff}
                      paymentsBase={paymentsBase}
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    {row.invoice != null ? (
                      <Link
                        className="text-primary hover:underline"
                        to={`${invoicesBase}/${encodeURIComponent(row.invoice.slug)}`}
                      >
                        {row.invoice.ehrId ?? '—'}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className="max-w-[160px] truncate text-sm">
                    {row.lineItem != null ? (
                      <Link
                        className="text-primary hover:underline"
                        to={`${lineItemsBase}?lineItem=${encodeURIComponent(row.lineItem.slug)}`}
                        title={row.lineItem.description ?? undefined}
                      >
                        {row.lineItem.description ?? '—'}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{row.paymentMethod ?? '—'}</TableCell>
                  <TableCell className="text-sm">
                    {row.transactionType != null ? (
                      <Badge variant="outline">{formatTransactionType(row.transactionType)}</Badge>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className="text-right text-sm font-medium">
                    {formatSignedBillingCents(row.amountCents)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <CursorListFooter
            shownCount={items.length}
            hasMore={listQuery.hasNextPage === true}
            isFetchingMore={listQuery.isFetchingNextPage}
            onLoadMore={() => void listQuery.fetchNextPage()}
            noun="payments"
          />
        </>
      )}
    </div>
  )
}
