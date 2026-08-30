import {
  formatBillingCents,
  formatBillingDate,
} from '@/components/clinicalReview/billingFormatters'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import {
  CDR_TABLE_PAGE_SIZE_OPTIONS,
  useCdrListPaging,
  useClampCdrPageToTotal,
  useResetCdrPageWhenFiltersChange,
} from '@/hooks/useCdrListPaging'
import { useCdrLineItems } from '@/hooks/useCdrInvoices'
import type { CdrLineItemListItem, CdrLineItemListSortKey, ListSortOrder } from '@quiver/types'
import { CDR_LINE_ITEM_LIST_SORT_KEYS, CDR_LIST_MIN_SEARCH_LENGTH } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@quiver/core-ui/components/data-table'
import { ListOrdered } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'

type LineItemListProps = {
  basePath?: string
  contextLabel?: string
}

function isLineItemSort(value: string): value is CdrLineItemListSortKey {
  return (CDR_LINE_ITEM_LIST_SORT_KEYS as readonly string[]).includes(value)
}

export function LineItemList({ basePath = '/clinical-review', contextLabel }: LineItemListProps) {
  const invoicesBase = `${basePath}/invoices`
  const paymentsBase = `${basePath}/payments`
  const [searchParams] = useSearchParams()
  const lineItemFilter = searchParams.get('lineItem') ?? undefined
  const invoiceFilter = searchParams.get('invoice') ?? undefined
  const { paging, setPaging } = useCdrListPaging({ sort: 'slug', order: 'ASC' })

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  useResetCdrPageWhenFiltersChange(setPaging, {
    debouncedSearch,
    lineItemFilter,
    invoiceFilter,
  })

  const q = debouncedSearch.length >= CDR_LIST_MIN_SEARCH_LENGTH ? debouncedSearch : undefined
  const sort = isLineItemSort(paging.sort) ? paging.sort : 'slug'

  const listQuery = useCdrLineItems({
    q,
    lineItemSlug: lineItemFilter,
    invoiceSlug: invoiceFilter,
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
    (q != null && q.length > 0) || lineItemFilter != null || invoiceFilter != null

  const columns = useMemo((): ColumnDef<CdrLineItemListItem>[] => {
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
            {row.original.patient.displayFullName ?? row.original.patient.ehrId ?? '—'}
          </Link>
        ),
        meta: { label: 'Patient' },
      },
      {
        id: 'invoiceDate',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Invoice date" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs">
            {formatBillingDate(row.original.invoice.issuedAt)}
          </span>
        ),
        meta: { label: 'Invoice date' },
      },
      {
        id: 'location',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
        cell: ({ row }) =>
          row.original.invoice.location?.name ?? row.original.invoice.clinicName ?? '—',
        meta: { label: 'Location' },
      },
      {
        id: 'cpt',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="CPT" />,
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.cptCode ?? '—'}</span>,
        meta: { label: 'CPT' },
      },
      {
        id: 'description',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Description" />,
        cell: ({ row }) => (
          <div className="max-w-[220px] text-sm">
            <div className="truncate" title={row.original.description ?? undefined}>
              {row.original.description ?? '—'}
            </div>
            {row.original.tier != null ||
            row.original.referralSource != null ||
            row.original.subReferralSource != null ? (
              <div className="text-muted-foreground mt-0.5 truncate text-xs">
                {[
                  row.original.tier != null ? `Tier ${row.original.tier}` : null,
                  row.original.referralSource,
                  row.original.subReferralSource,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            ) : null}
          </div>
        ),
        meta: { label: 'Description' },
      },
      {
        id: 'serial',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Serial" />,
        cell: ({ row }) => (
          <span className="font-mono text-xs">{row.original.serialNumber ?? '—'}</span>
        ),
        meta: { label: 'Serial' },
      },
      {
        id: 'delivered',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Delivered" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs">
            {formatBillingDate(row.original.deliveredAt)}
          </span>
        ),
        meta: { label: 'Delivered' },
      },
      {
        id: 'returned',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Returned" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs">
            {formatBillingDate(row.original.returnedAt)}
          </span>
        ),
        meta: { label: 'Returned' },
      },
      {
        id: 'exchanged',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Exchanged" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs">
            {formatBillingDate(row.original.exchangedAt)}
          </span>
        ),
        meta: { label: 'Exchanged' },
      },
      {
        id: 'tax',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tax" />,
        cell: ({ row }) => formatBillingCents(row.original.lineTaxCents),
        meta: { label: 'Tax' },
      },
      {
        id: 'cost',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Cost" />,
        cell: ({ row }) => formatBillingCents(row.original.costCents),
        meta: { label: 'Cost' },
      },
      {
        id: 'paid',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Paid" />,
        cell: ({ row }) => (
          <Link
            className="text-primary hover:underline"
            to={`${paymentsBase}?lineItem=${encodeURIComponent(row.original.slug)}`}
          >
            {formatBillingCents(row.original.lineAmountPaidCents)}
          </Link>
        ),
        meta: { label: 'Paid' },
      },
      {
        id: 'lineTotal',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Line total" />,
        cell: ({ row }) => (
          <Link
            className="text-primary hover:underline"
            to={`${invoicesBase}/${encodeURIComponent(row.original.invoice.slug)}`}
          >
            {formatBillingCents(row.original.totalAmountCents)}
          </Link>
        ),
        meta: { label: 'Line total' },
      },
    ]
  }, [basePath, invoicesBase, paymentsBase])

  const pagination: PaginationState = { pageIndex: paging.page - 1, pageSize: paging.pageSize }
  const sorting: SortingState = [{ id: sort, desc: paging.order === 'DESC' }]

  if (listQuery.isError) {
    return (
      <QueryError message="Failed to load line items." onRetry={() => void listQuery.refetch()} />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Line items</h1>
        {contextLabel != null && contextLabel.length > 0 ? (
          <p className="text-muted-foreground font-mono text-sm">{contextLabel}</p>
        ) : null}
        {lineItemFilter != null || invoiceFilter != null ? (
          <p className="text-muted-foreground text-sm">
            Filtered
            {invoiceFilter != null ? ` · invoice ${invoiceFilter}` : ''}
            {lineItemFilter != null ? ` · line item ${lineItemFilter}` : ''}
            {' · '}
            <Link className="text-primary hover:underline" to={`${basePath}/line-items`}>
              Clear filters
            </Link>
          </p>
        ) : null}
      </div>

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.slug}
        accessibleName="Line items"
        searchPlaceholder="Description, CPT, serial, patient…"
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
          if (first == null || !isLineItemSort(first.id)) {
            setPaging({ page: 1, sort: 'slug', order: 'ASC' })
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
            icon={ListOrdered}
            noFilterMatches={filtersActive}
            title={filtersActive ? 'No line items match' : 'No line items yet'}
            description={
              filtersActive
                ? 'Try changing search or clearing filters.'
                : 'Import billing data from org admin first.'
            }
          />
        }
      />
    </div>
  )
}
