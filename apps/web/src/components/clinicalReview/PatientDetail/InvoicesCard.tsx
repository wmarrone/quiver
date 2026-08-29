import { InvoiceLineItemsExpand } from '@/components/clinicalReview/PatientDetail/InvoiceLineItemsExpand'
import {
  formatBillingCents,
  formatBillingDate,
  formatInvoiceStatus,
  formatPaymentSource,
} from '@/components/clinicalReview/billingFormatters'
import { QueryError } from '@/components/common/QueryError'
import {
  CDR_TABLE_PAGE_SIZE_OPTIONS,
  useCdrCardListPaging,
  useClampLocalPage,
} from '@/hooks/useCdrListPaging'
import { useCdrInvoices } from '@/hooks/useCdrInvoices'
import type { CdrInvoiceListItem, CdrPatientClinicRef, CdrPatientProviderRef } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

type InvoicesCardProps = {
  patientSlug: string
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
  patientSlug,
  invoicesListPath = '/clinical-review/invoices',
}: InvoicesCardProps) {
  const { page, setPage, pageSize, setPageSize, order, setOrder } =
    useCdrCardListPaging(patientSlug)
  const [openSlug, setOpenSlug] = useState<string | null>(null)
  const listQuery = useCdrInvoices({
    patientSlug,
    page,
    limit: pageSize,
    sort: 'issuedAt',
    order,
  })
  useClampLocalPage(page, pageSize, listQuery.data?.total, setPage)
  const rows = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const patientFilter = `${invoicesListPath}?patient=${encodeURIComponent(patientSlug)}`

  const columns = useMemo((): ColumnDef<CdrInvoiceListItem>[] => {
    return [
      {
        id: 'expand',
        enableSorting: false,
        header: () => <span className="sr-only">Expand</span>,
        cell: ({ row }) => {
          const expanded = openSlug === row.original.slug
          return (
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-expanded={expanded}
              aria-label={expanded ? 'Collapse line items' : 'Expand line items'}
              onClick={() => setOpenSlug(expanded ? null : row.original.slug)}
            >
              <ChevronDown
                className={`size-4 transition-transform ${expanded ? 'rotate-180' : ''}`}
              />
            </Button>
          )
        },
        meta: { label: 'Expand' },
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
          <ClinicLink
            clinicName={row.original.clinicName}
            location={row.original.location}
            invoicesListPath={invoicesListPath}
          />
        ),
        meta: { label: 'Location' },
      },
      {
        id: 'staff',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Staff" />,
        cell: ({ row }) => (
          <StaffLink
            staffName={row.original.staffName}
            staff={row.original.staff}
            invoicesListPath={invoicesListPath}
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
        cell: ({ row }) => <span className="text-sm">{row.original.lineItemCount}</span>,
        meta: { label: 'Lines' },
      },
      {
        id: 'total',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Total" />,
        cell: ({ row }) => (
          <Link
            className="text-primary hover:underline"
            to={`${invoicesListPath}/${encodeURIComponent(row.original.slug)}`}
          >
            {formatBillingCents(row.original.totalAmountCents)}
          </Link>
        ),
        meta: { label: 'Total' },
      },
    ]
  }, [invoicesListPath, openSlug])

  const pagination: PaginationState = { pageIndex: page - 1, pageSize }
  const sorting: SortingState = [{ id: 'issuedAt', desc: order === 'DESC' }]

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Invoices</CardTitle>
        {total > 0 ? (
          <Link className="text-primary text-sm hover:underline" to={patientFilter}>
            View all invoices
          </Link>
        ) : null}
      </CardHeader>
      <CardContent>
        {listQuery.isError ? (
          <QueryError message="Failed to load invoices." onRetry={() => void listQuery.refetch()} />
        ) : (
          <DataTable
            data={rows}
            columns={columns}
            getRowId={(r) => r.slug}
            accessibleName="Invoices"
            showSearch={false}
            enableGlobalFilter={false}
            enableColumnVisibility={false}
            manualPagination
            manualSorting
            pageCount={pageCount}
            rowCount={total}
            pagination={pagination}
            onPaginationChange={(updater) => {
              const next = typeof updater === 'function' ? updater(pagination) : updater
              setPage(next.pageIndex + 1)
              setPageSize(next.pageSize)
            }}
            sorting={sorting}
            onSortingChange={(updater) => {
              const next = typeof updater === 'function' ? updater(sorting) : updater
              const first = next[0]
              setPage(1)
              setOrder(first?.desc === false ? 'ASC' : 'DESC')
            }}
            pageSizeOptions={[...CDR_TABLE_PAGE_SIZE_OPTIONS]}
            isLoading={listQuery.isLoading}
            isFetching={listQuery.isFetching && !listQuery.isLoading}
            emptyState={<p className="text-muted-foreground text-sm">No invoices on file.</p>}
            renderSubRow={(invoice) =>
              openSlug === invoice.slug ? (
                <InvoiceLineItemsExpand
                  invoiceSlug={invoice.slug}
                  lineItemsListPath={invoicesListPath.replace(/\/invoices\/?$/, '/line-items')}
                />
              ) : null
            }
          />
        )}
      </CardContent>
    </Card>
  )
}
