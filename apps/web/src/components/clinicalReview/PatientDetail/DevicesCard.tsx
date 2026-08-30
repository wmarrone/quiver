import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import { QueryError } from '@/components/common/QueryError'
import {
  CDR_TABLE_PAGE_SIZE_OPTIONS,
  useCdrCardListPaging,
  useClampLocalPage,
} from '@/hooks/useCdrListPaging'
import { useCdrPatient, useCdrPatientDevices } from '@/hooks/useCdrPatients'
import { formatDateTime } from '@/lib/format'
import type { CdrPatientDeviceItem } from '@quiver/types'
import { EAR_SIDE_BY_CODE, PRODUCT_SUBTYPE_BY_CODE, PRODUCT_TYPE_BY_CODE } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@quiver/core-ui/components/data-table'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { useMemo } from 'react'

function formatEar(code: number | null): string {
  if (code == null) return '—'
  return EAR_SIDE_BY_CODE.get(code)?.name ?? String(code)
}

function formatProductType(code: string | null): string {
  if (code == null) return '—'
  return PRODUCT_TYPE_BY_CODE.get(code)?.name ?? code
}

function formatProductSubtype(code: string | null): string {
  if (code == null) return '—'
  return PRODUCT_SUBTYPE_BY_CODE.get(code)?.name ?? code
}

export function DevicesCard({ patientSlug }: { patientSlug: string }) {
  const { page, setPage, pageSize, setPageSize, order, setOrder } =
    useCdrCardListPaging(patientSlug)
  const detailQuery = useCdrPatient(patientSlug)
  const listQuery = useCdrPatientDevices(patientSlug, {
    page,
    limit: pageSize,
    sort: 'observedAt',
    order,
  })
  useClampLocalPage(page, pageSize, listQuery.data?.total, setPage)
  const canPhi = detailQuery.data?.rawPayloadAccess === 'granted'
  const rawPayloadAccess = detailQuery.data?.rawPayloadAccess ?? 'denied'
  const rows = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  const columns = useMemo((): ColumnDef<CdrPatientDeviceItem>[] => {
    return [
      {
        id: 'observedAt',
        accessorKey: 'observedAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Observed" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs">
            {formatDateTime(row.original.observedAt)}
          </span>
        ),
        meta: { label: 'Observed' },
      },
      {
        id: 'model',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Model" />,
        cell: ({ row }) =>
          canPhi ? (
            <span className="text-sm">{row.original.model ?? '—'}</span>
          ) : (
            <span className="text-muted-foreground text-xs">Restricted</span>
          ),
        meta: { label: 'Model' },
      },
      {
        id: 'serial',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Serial" />,
        cell: ({ row }) =>
          canPhi ? (
            <span className="text-sm">{row.original.serialNumber ?? '—'}</span>
          ) : (
            <span className="text-muted-foreground text-xs">Restricted</span>
          ),
        meta: { label: 'Serial' },
      },
      {
        id: 'type',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
        cell: ({ row }) => (
          <span className="text-sm">{formatProductType(row.original.typeCode)}</span>
        ),
        meta: { label: 'Type' },
      },
      {
        id: 'subtype',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Subtype" />,
        cell: ({ row }) => (
          <span className="text-sm">{formatProductSubtype(row.original.subtypeCode)}</span>
        ),
        meta: { label: 'Subtype' },
      },
      {
        id: 'ear',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Ear" />,
        cell: ({ row }) => <span className="text-sm">{formatEar(row.original.ear)}</span>,
        meta: { label: 'Ear' },
      },
      {
        id: 'source',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Source" />,
        cell: ({ row }) => (
          <RawPayloadTrigger
            title="Device raw payload"
            recordLabel={row.original.serialNumber ?? 'Device'}
            recordSlug={row.original.slug}
            rawPayloadAccess={rawPayloadAccess}
            latestCapture={row.original.latestCapture}
          />
        ),
        meta: { label: 'Source' },
      },
    ]
  }, [canPhi, rawPayloadAccess])

  const pagination: PaginationState = { pageIndex: page - 1, pageSize }
  const sorting: SortingState = [{ id: 'observedAt', desc: order === 'DESC' }]

  return (
    <Card>
      <CardHeader>
        <CardTitle>Devices</CardTitle>
      </CardHeader>
      <CardContent>
        {listQuery.isError ? (
          <QueryError message="Failed to load devices." onRetry={() => void listQuery.refetch()} />
        ) : (
          <DataTable
            data={rows}
            columns={columns}
            getRowId={(r) => r.slug}
            accessibleName="Devices"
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
              <p className="text-muted-foreground text-sm">No hearing devices on file.</p>
            }
          />
        )}
      </CardContent>
    </Card>
  )
}
