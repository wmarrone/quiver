import {
  formatAppointmentStatus,
  formatDuration,
  visitDurationSeconds,
} from '@/components/clinicalReview/appointmentFormatters'
import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import { QueryError } from '@/components/common/QueryError'
import {
  CDR_TABLE_PAGE_SIZE_OPTIONS,
  useCdrCardListPaging,
  useClampLocalPage,
} from '@/hooks/useCdrListPaging'
import { useCareVisitWorkspaceGate } from '@/features/careWorkspace/useCareVisitWorkspace'
import { isAdminClinicalPath, visitWorkspacePath } from '@/features/presenter/presenterSettings'
import { useCdrPatient, useCdrPatientVisits } from '@/hooks/useCdrPatients'
import { liveCdrPatientDetail } from '@/lib/clinicalReview/liveCdrPatientDetail'
import { formatDateTime } from '@/lib/format'
import type { CdrPatientVisitItem } from '@quiver/types'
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
import { Popover, PopoverContent, PopoverTrigger } from '@quiver/core-ui/components/ui/popover'
import { useMemo } from 'react'
import { Link, useLocation } from 'react-router-dom'

type VisitsCardProps = {
  patientSlug: string
  appointmentsListPath?: string
}

export function VisitsCard({
  patientSlug,
  appointmentsListPath = '/clinical-review/appointments',
}: VisitsCardProps) {
  const { pathname } = useLocation()
  const workspaceGate = useCareVisitWorkspaceGate()
  const showCareVisitEntry = !isAdminClinicalPath(pathname) && workspaceGate.enabled
  const { page, setPage, pageSize, setPageSize, order, setOrder } =
    useCdrCardListPaging(patientSlug)
  const detailQuery = useCdrPatient(patientSlug)
  const listQuery = useCdrPatientVisits(patientSlug, {
    page,
    limit: pageSize,
    sort: 'scheduledAt',
    order,
  })
  useClampLocalPage(page, pageSize, listQuery.data?.total, setPage)
  const liveDetail = liveCdrPatientDetail(detailQuery.data)
  const canPhi = liveDetail?.rawPayloadAccess === 'granted'
  const rawPayloadAccess = liveDetail?.rawPayloadAccess ?? 'denied'
  const rows = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  const columns = useMemo((): ColumnDef<CdrPatientVisitItem>[] => {
    return [
      {
        id: 'scheduledAt',
        accessorKey: 'scheduledAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Scheduled" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs">
            {formatDateTime(row.original.scheduledAt)}
          </span>
        ),
        meta: { label: 'Scheduled' },
      },
      {
        id: 'type',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            {row.original.appointmentType?.color != null ? (
              <span
                className="inline-block size-3 shrink-0 rounded-full border"
                style={{ backgroundColor: row.original.appointmentType.color }}
                aria-hidden
              />
            ) : null}
            <span className="text-sm">
              {row.original.appointmentType?.name ?? row.original.ehrAppointmentTypeId ?? '—'}
            </span>
          </div>
        ),
        meta: { label: 'Type' },
      },
      {
        id: 'status',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) =>
          row.original.status != null ? (
            <Badge variant="outline">{formatAppointmentStatus(row.original.status)}</Badge>
          ) : (
            '—'
          ),
        meta: { label: 'Status' },
      },
      {
        id: 'location',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
        cell: ({ row }) => <span className="text-sm">{row.original.location?.name ?? '—'}</span>,
        meta: { label: 'Location' },
      },
      {
        id: 'provider',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Provider" />,
        cell: ({ row }) => (
          <span className="text-sm">{row.original.provider?.fullName ?? '—'}</span>
        ),
        meta: { label: 'Provider' },
      },
      {
        id: 'duration',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Duration" />,
        cell: ({ row }) => (
          <span className="text-xs">
            {formatDuration(
              visitDurationSeconds(
                row.original.scheduledAt,
                row.original.scheduledEndAt,
                row.original.appointmentType?.defaultDurationSeconds,
              ),
            )}
          </span>
        ),
        meta: { label: 'Duration' },
      },
      {
        id: 'notes',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Notes" />,
        cell: ({ row }) => {
          if (!canPhi) {
            return <span className="text-muted-foreground text-xs">Restricted</span>
          }
          if (row.original.notes != null && row.original.notes.length > 0) {
            return (
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="link" className="h-auto p-0 text-xs">
                    View notes
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="max-w-sm whitespace-pre-wrap text-sm">
                  {row.original.notes}
                </PopoverContent>
              </Popover>
            )
          }
          return '—'
        },
        meta: { label: 'Notes' },
      },
      {
        id: 'source',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Source" />,
        cell: ({ row }) => (
          <RawPayloadTrigger
            title="Visit raw payload"
            recordLabel={
              row.original.appointmentType?.name ?? row.original.ehrAppointmentTypeId ?? 'Visit'
            }
            recordSlug={row.original.slug}
            rawPayloadAccess={rawPayloadAccess}
            latestCapture={row.original.latestCapture}
          />
        ),
        meta: { label: 'Source' },
      },
      ...(showCareVisitEntry
        ? [
            {
              id: 'careVisit',
              enableSorting: false,
              header: ({ column }) => <DataTableColumnHeader column={column} title="Arrow Care" />,
              cell: ({ row }) => (
                <Button asChild variant="outline" size="sm">
                  <Link to={visitWorkspacePath(patientSlug, row.original.slug)}>
                    Open Care Visit
                  </Link>
                </Button>
              ),
              meta: { label: 'Arrow Care' },
            } satisfies ColumnDef<CdrPatientVisitItem>,
          ]
        : []),
    ]
  }, [canPhi, patientSlug, rawPayloadAccess, showCareVisitEntry])

  const pagination: PaginationState = { pageIndex: page - 1, pageSize }
  const sorting: SortingState = [{ id: 'scheduledAt', desc: order === 'DESC' }]

  const patientFilter = `${appointmentsListPath}?patient=${encodeURIComponent(patientSlug)}`

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Appointments</CardTitle>
        {total > 0 ? (
          <Link className="text-primary text-sm hover:underline" to={patientFilter}>
            View all appointments
          </Link>
        ) : null}
      </CardHeader>
      <CardContent>
        {listQuery.isError ? (
          <QueryError
            message="Failed to load appointments."
            onRetry={() => void listQuery.refetch()}
          />
        ) : (
          <DataTable
            data={rows}
            columns={columns}
            getRowId={(r) => r.slug}
            accessibleName="Appointments"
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
            emptyState={<p className="text-muted-foreground text-sm">No appointments on file.</p>}
          />
        )}
      </CardContent>
    </Card>
  )
}
