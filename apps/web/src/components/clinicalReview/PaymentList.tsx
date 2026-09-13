import {
  formatBillingDate,
  formatSignedBillingCents,
  formatTransactionType,
} from '@/components/clinicalReview/billingFormatters'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import {
  CDR_TABLE_PAGE_SIZE_OPTIONS,
  useCdrListPaging,
  useClampCdrPageToTotal,
  useResetCdrPageWhenFiltersChange,
} from '@/hooks/useCdrListPaging'
import { useCdrPayments } from '@/hooks/useCdrPayments'
import type {
  CdrPatientClinicRef,
  CdrPatientProviderRef,
  CdrPaymentListItem,
  CdrPaymentListSortKey,
  ListSortOrder,
} from '@quiver/types'
import { CDR_LIST_MIN_SEARCH_LENGTH, CDR_PAYMENT_LIST_SORT_KEYS } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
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

function isPaymentSort(value: string): value is CdrPaymentListSortKey {
  return (CDR_PAYMENT_LIST_SORT_KEYS as readonly string[]).includes(value)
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
  const { paging, setPaging } = useCdrListPaging({ sort: 'paidAt', order: 'DESC' })

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  useResetCdrPageWhenFiltersChange(setPaging, {
    debouncedSearch,
    patientFilter,
    invoiceFilter,
    lineItemFilter,
    locationFilter,
    staffFilter,
  })

  const q = debouncedSearch.length >= CDR_LIST_MIN_SEARCH_LENGTH ? debouncedSearch : undefined
  const sort = isPaymentSort(paging.sort) ? paging.sort : 'paidAt'

  const listQuery = useCdrPayments({
    q,
    patientSlug: patientFilter,
    invoiceSlug: invoiceFilter,
    lineItemSlug: lineItemFilter,
    locationSlug: locationFilter,
    staffSlug: staffFilter,
    page: paging.page,
    limit: paging.pageSize,
    sort,
    order: paging.order,
  })

  const items = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / paging.pageSize))
  useClampCdrPageToTotal(paging, setPaging, listQuery.data?.total)
  const filtersActive =
    (q != null && q.length > 0) ||
    patientFilter != null ||
    invoiceFilter != null ||
    lineItemFilter != null ||
    locationFilter != null ||
    staffFilter != null

  const columns = useMemo((): ColumnDef<CdrPaymentListItem>[] => {
    return [
      {
        id: 'patient',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Patient" />,
        cell: ({ row }) => (
          <Link
            className="text-primary hover:underline"
            to={`${basePath}/${encodeURIComponent(row.original.patient.slug)}`}
          >
            {displayPatientName(row.original.patient)}
          </Link>
        ),
        meta: { label: 'Patient' },
      },
      {
        id: 'paidAt',
        accessorKey: 'paidAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Date" />,
        cell: ({ row }) => (
          <Link
            className="text-primary hover:underline"
            to={`${paymentsBase}/${encodeURIComponent(row.original.slug)}`}
          >
            {formatBillingDate(row.original.paidAt)}
          </Link>
        ),
        meta: { label: 'Date' },
      },
      {
        id: 'location',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
        cell: ({ row }) => (
          <ClinicCell
            clinicName={row.original.clinicName}
            location={row.original.location}
            paymentsBase={paymentsBase}
          />
        ),
        meta: { label: 'Location' },
      },
      {
        id: 'staff',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Staff" />,
        cell: ({ row }) => (
          <StaffCell
            staffName={row.original.staffName}
            staff={row.original.staff}
            paymentsBase={paymentsBase}
          />
        ),
        meta: { label: 'Staff' },
      },
      {
        id: 'invoice',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Invoice" />,
        cell: ({ row }) =>
          row.original.invoice != null ? (
            <Link
              className="text-primary hover:underline"
              to={`${invoicesBase}/${encodeURIComponent(row.original.invoice.slug)}`}
            >
              {row.original.invoice.ehrId ?? '—'}
            </Link>
          ) : (
            '—'
          ),
        meta: { label: 'Invoice' },
      },
      {
        id: 'lineItem',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Line item" />,
        cell: ({ row }) =>
          row.original.lineItem != null ? (
            <Link
              className="text-primary hover:underline"
              to={`${lineItemsBase}?lineItem=${encodeURIComponent(row.original.lineItem.slug)}`}
              title={row.original.lineItem.description ?? undefined}
            >
              {row.original.lineItem.description ?? '—'}
            </Link>
          ) : (
            '—'
          ),
        meta: { label: 'Line item' },
      },
      {
        id: 'method',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Method" />,
        cell: ({ row }) => row.original.paymentMethod ?? '—',
        meta: { label: 'Method' },
      },
      {
        id: 'type',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
        cell: ({ row }) =>
          row.original.transactionType != null ? (
            <Badge variant="outline">{formatTransactionType(row.original.transactionType)}</Badge>
          ) : (
            '—'
          ),
        meta: { label: 'Type' },
      },
      {
        id: 'amount',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" />,
        cell: ({ row }) => formatSignedBillingCents(row.original.amountCents),
        meta: { label: 'Amount' },
      },
    ]
  }, [basePath, invoicesBase, lineItemsBase, paymentsBase])

  const pagination: PaginationState = { pageIndex: paging.page - 1, pageSize: paging.pageSize }
  const sorting: SortingState = [{ id: sort, desc: paging.order === 'DESC' }]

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
        {patientFilter != null ||
        invoiceFilter != null ||
        lineItemFilter != null ||
        locationFilter != null ||
        staffFilter != null ? (
          <p className="text-muted-foreground text-sm">
            Filtered
            {patientFilter != null ? ` · patient ${patientFilter}` : ''}
            {invoiceFilter != null ? ` · invoice ${invoiceFilter}` : ''}
            {lineItemFilter != null ? ` · line item ${lineItemFilter}` : ''}
            {locationFilter != null ? ` · location ${locationFilter}` : ''}
            {staffFilter != null ? ` · staff ${staffFilter}` : ''}
            {' · '}
            <Link className="text-primary hover:underline" to={paymentsBase}>
              Clear filters
            </Link>
          </p>
        ) : null}
      </div>

      <DataTable
        data={items}
        columns={columns}
        getRowId={(r) => r.slug}
        accessibleName="Payments"
        searchPlaceholder="Patient, charge ID, location, staff, method…"
        globalFilter={search}
        onGlobalFilterChange={setSearch}
        manualFiltering
        manualPagination
        manualSorting
        pageCount={pageCount}
        rowCount={total}
        pagination={pagination}
        onPaginationChange={(updater) => {
          const next = typeof updater === 'function' ? updater(pagination) : updater
          setPaging({ page: next.pageIndex + 1, pageSize: next.pageSize })
        }}
        sorting={sorting}
        onSortingChange={(updater) => {
          const next = typeof updater === 'function' ? updater(sorting) : updater
          const first = next[0]
          if (first == null || !isPaymentSort(first.id)) {
            setPaging({ page: 1, sort: 'paidAt', order: 'DESC' })
            return
          }
          setPaging({
            page: 1,
            sort: first.id,
            order: (first.desc ? 'DESC' : 'ASC') as ListSortOrder,
          })
        }}
        pageSizeOptions={[...CDR_TABLE_PAGE_SIZE_OPTIONS]}
        isLoading={listQuery.isLoading}
        isFetching={listQuery.isFetching && !listQuery.isLoading}
        emptyState={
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
        }
      />
    </div>
  )
}
