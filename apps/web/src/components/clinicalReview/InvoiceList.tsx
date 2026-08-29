import {
  formatBillingCents,
  formatBillingDate,
  formatInvoiceStatus,
  formatPaymentSource,
} from '@/components/clinicalReview/billingFormatters'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import {
  CDR_TABLE_PAGE_SIZE_OPTIONS,
  useCdrListPaging,
  useClampCdrPageToTotal,
  useResetCdrPageWhenFiltersChange,
} from '@/hooks/useCdrListPaging'
import { useCdrInvoices } from '@/hooks/useCdrInvoices'
import type {
  CdrInvoiceListItem,
  CdrInvoiceListSortKey,
  CdrPatientClinicRef,
  CdrPatientProviderRef,
  ListSortOrder,
} from '@quiver/types'
import { CDR_INVOICE_LIST_SORT_KEYS, CDR_LIST_MIN_SEARCH_LENGTH } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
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

function isInvoiceSort(value: string): value is CdrInvoiceListSortKey {
  return (CDR_INVOICE_LIST_SORT_KEYS as readonly string[]).includes(value)
}

export function InvoiceList({ basePath = '/clinical-review', contextLabel }: InvoiceListProps) {
  const invoicesBase = `${basePath}/invoices`
  const [searchParams] = useSearchParams()
  const patientFilter = searchParams.get('patient') ?? undefined
  const locationFilter = searchParams.get('location') ?? undefined
  const staffFilter = searchParams.get('staff') ?? undefined
  const { paging, setPaging } = useCdrListPaging({ sort: 'issuedAt', order: 'DESC' })

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  useResetCdrPageWhenFiltersChange(setPaging, {
    debouncedSearch,
    patientFilter,
    locationFilter,
    staffFilter,
  })

  const q = debouncedSearch.length >= CDR_LIST_MIN_SEARCH_LENGTH ? debouncedSearch : undefined
  const sort = isInvoiceSort(paging.sort) ? paging.sort : 'issuedAt'

  const listQuery = useCdrInvoices({
    q,
    patientSlug: patientFilter,
    locationSlug: locationFilter,
    staffSlug: staffFilter,
    page: paging.page,
    limit: paging.pageSize,
    sort,
    order: paging.order,
  })

  const rows = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / paging.pageSize))
  useClampCdrPageToTotal(paging, setPaging, listQuery.data?.total)
  const filtersActive =
    (q != null && q.length > 0) ||
    patientFilter != null ||
    locationFilter != null ||
    staffFilter != null

  const columns = useMemo((): ColumnDef<CdrInvoiceListItem>[] => {
    return [
      {
        id: 'patient',
        enableSorting: false,
        accessorFn: (row) => displayPatientName(row.patient),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Patient" />,
        cell: ({ row }) => (
          <Link
            className="text-primary font-medium hover:underline"
            to={`${basePath}/${encodeURIComponent(row.original.patient.slug)}`}
          >
            {displayPatientName(row.original.patient)}
          </Link>
        ),
        meta: { label: 'Patient' },
      },
      {
        id: 'issuedAt',
        accessorKey: 'issuedAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Service date" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs">
            {formatBillingDate(row.original.issuedAt)}
          </span>
        ),
        meta: { label: 'Service date' },
      },
      {
        id: 'location',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
        cell: ({ row }) => (
          <ClinicCell
            clinicName={row.original.clinicName}
            location={row.original.location}
            invoicesBase={invoicesBase}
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
            invoicesBase={invoicesBase}
          />
        ),
        meta: { label: 'Staff' },
      },
      {
        id: 'payment',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Payment" />,
        cell: ({ row }) =>
          formatPaymentSource(row.original.paymentSourceName, row.original.paymentSource),
        meta: { label: 'Payment' },
      },
      {
        id: 'status',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) =>
          row.original.status != null ? (
            <Badge variant="outline">{formatInvoiceStatus(row.original.status)}</Badge>
          ) : (
            '—'
          ),
        meta: { label: 'Status' },
      },
      {
        id: 'lines',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Lines" />,
        cell: ({ row }) => row.original.lineItemCount,
        meta: { label: 'Lines' },
      },
      {
        id: 'total',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Total" />,
        cell: ({ row }) => (
          <Link
            className="text-primary hover:underline"
            to={`${invoicesBase}/${encodeURIComponent(row.original.slug)}`}
          >
            {formatBillingCents(row.original.totalAmountCents)}
          </Link>
        ),
        meta: { label: 'Total' },
      },
    ]
  }, [basePath, invoicesBase])

  const pagination: PaginationState = { pageIndex: paging.page - 1, pageSize: paging.pageSize }
  const sorting: SortingState = [{ id: sort, desc: paging.order === 'DESC' }]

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

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.slug}
        accessibleName="Invoices"
        searchPlaceholder="Patient, invoice id, location, staff…"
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
          if (first == null || !isInvoiceSort(first.id)) {
            setPaging({ page: 1, sort: 'issuedAt', order: 'DESC' })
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
            icon={FileText}
            noFilterMatches={filtersActive}
            title={filtersActive ? 'No invoices match' : 'No invoices yet'}
            description={
              filtersActive
                ? 'Try changing search or clearing filters.'
                : 'Import a Suno Line Items CSV from org admin first.'
            }
          />
        }
      />
    </div>
  )
}
