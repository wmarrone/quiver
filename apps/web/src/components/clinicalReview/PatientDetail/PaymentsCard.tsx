import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import {
  formatBillingDate,
  formatSignedBillingCents,
  formatTransactionType,
} from '@/components/clinicalReview/billingFormatters'
import { QueryError } from '@/components/common/QueryError'
import {
  CDR_TABLE_PAGE_SIZE_OPTIONS,
  useCdrCardListPaging,
  useClampLocalPage,
} from '@/hooks/useCdrListPaging'
import { useCdrPatient } from '@/hooks/useCdrPatients'
import { liveCdrPatientDetail } from '@/lib/clinicalReview/liveCdrPatientDetail'
import { useCdrPayments } from '@/hooks/useCdrPayments'
import type { CdrPatientClinicRef, CdrPatientProviderRef, CdrPaymentListItem } from '@quiver/types'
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
import { useMemo } from 'react'
import { Link } from 'react-router-dom'

type PaymentsCardProps = {
  patientSlug: string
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
  patientSlug,
  paymentsListPath = '/clinical-review/payments',
  invoicesBasePath = '/clinical-review/invoices',
}: PaymentsCardProps) {
  const { page, setPage, pageSize, setPageSize, order, setOrder } =
    useCdrCardListPaging(patientSlug)
  const detailQuery = useCdrPatient(patientSlug)
  const listQuery = useCdrPayments({
    patientSlug,
    page,
    limit: pageSize,
    sort: 'paidAt',
    order,
  })
  useClampLocalPage(page, pageSize, listQuery.data?.total, setPage)
  const rawPayloadAccess = liveCdrPatientDetail(detailQuery.data)?.rawPayloadAccess ?? 'denied'
  const rows = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const paymentsDetailBase = paymentsListPath.replace(/\/payments\/?$/, '/payments')

  const columns = useMemo((): ColumnDef<CdrPaymentListItem>[] => {
    return [
      {
        id: 'paidAt',
        accessorKey: 'paidAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Date" />,
        cell: ({ row }) => (
          <Link
            className="text-primary hover:underline"
            to={`${paymentsDetailBase}/${encodeURIComponent(row.original.slug)}`}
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
          <ClinicLink
            clinicName={row.original.clinicName}
            location={row.original.location}
            paymentsListPath={paymentsListPath}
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
            paymentsListPath={paymentsListPath}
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
              to={`${invoicesBasePath}/${encodeURIComponent(row.original.invoice.slug)}`}
            >
              {row.original.invoice.ehrId ?? '—'}
            </Link>
          ) : (
            '—'
          ),
        meta: { label: 'Invoice' },
      },
      {
        id: 'method',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Method" />,
        cell: ({ row }) => <span className="text-sm">{row.original.paymentMethod ?? '—'}</span>,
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
        cell: ({ row }) => (
          <span className="text-right text-sm font-medium">
            {formatSignedBillingCents(row.original.amountCents)}
          </span>
        ),
        meta: { label: 'Amount' },
      },
      {
        id: 'source',
        enableSorting: false,
        header: () => <span className="sr-only">Source</span>,
        cell: ({ row }) => (
          <RawPayloadTrigger
            title="Payment raw payload"
            recordLabel={row.original.chargeId ?? row.original.ehrId ?? 'Payment'}
            recordSlug={row.original.slug}
            rawPayloadAccess={rawPayloadAccess}
            latestCapture={row.original.latestCapture}
          />
        ),
        meta: { label: 'Source' },
      },
    ]
  }, [invoicesBasePath, paymentsDetailBase, paymentsListPath, rawPayloadAccess])

  const pagination: PaginationState = { pageIndex: page - 1, pageSize }
  const sorting: SortingState = [{ id: 'paidAt', desc: order === 'DESC' }]

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Payments</CardTitle>
        {total > 0 ? (
          <Button variant="outline" size="sm" asChild>
            <Link to={`${paymentsListPath}?patient=${encodeURIComponent(patientSlug)}`}>
              View all payments
            </Link>
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {listQuery.isError ? (
          <QueryError message="Failed to load payments." onRetry={() => void listQuery.refetch()} />
        ) : (
          <DataTable
            data={rows}
            columns={columns}
            getRowId={(r) => r.slug}
            accessibleName="Payments"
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
            emptyState={
              <p className="text-muted-foreground text-sm">
                No payments imported for this patient.
              </p>
            }
          />
        )}
      </CardContent>
    </Card>
  )
}
