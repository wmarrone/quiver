import {
  formatAppointmentStatus,
  formatDuration,
  startOfLocalTodayIso,
  visitDurationSeconds,
} from '@/components/clinicalReview/appointmentFormatters'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import {
  CDR_TABLE_PAGE_SIZE_OPTIONS,
  useCdrListPaging,
  useClampCdrPageToTotal,
  useResetCdrPageWhenFiltersChange,
} from '@/hooks/useCdrListPaging'
import { useCdrVisits } from '@/hooks/useCdrVisits'
import { formatDateTime } from '@/lib/format'
import type {
  CdrPatientClinicRef,
  CdrPatientProviderRef,
  CdrVisitListItem,
  CdrVisitListSortKey,
  ListSortOrder,
} from '@quiver/types'
import { CDR_LIST_MIN_SEARCH_LENGTH, CDR_VISIT_LIST_SORT_KEYS } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Calendar } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'

type AppointmentListProps = {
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
  location,
  appointmentsBase,
}: {
  location: CdrPatientClinicRef | null
  appointmentsBase: string
}) {
  if (location != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${appointmentsBase}?location=${encodeURIComponent(location.slug)}`}
      >
        {location.name ?? '—'}
      </Link>
    )
  }
  return <span>—</span>
}

function StaffCell({
  staff,
  appointmentsBase,
}: {
  staff: CdrPatientProviderRef | null
  appointmentsBase: string
}) {
  if (staff != null) {
    return (
      <Link
        className="text-primary hover:underline"
        to={`${appointmentsBase}?staff=${encodeURIComponent(staff.slug)}`}
      >
        {staff.fullName ?? '—'}
      </Link>
    )
  }
  return <span>—</span>
}

function isVisitSort(value: string): value is CdrVisitListSortKey {
  return (CDR_VISIT_LIST_SORT_KEYS as readonly string[]).includes(value)
}

function hrefWithParams(
  base: string,
  current: URLSearchParams,
  patch: Record<string, string | null>,
): string {
  const next = new URLSearchParams(current)
  for (const [key, value] of Object.entries(patch)) {
    if (value == null || value.length === 0) next.delete(key)
    else next.set(key, value)
  }
  next.delete('page')
  const qs = next.toString()
  return qs.length > 0 ? `${base}?${qs}` : base
}

export function AppointmentList({
  basePath = '/clinical-review',
  contextLabel,
}: AppointmentListProps) {
  const appointmentsBase = `${basePath}/appointments`
  const [searchParams] = useSearchParams()
  const patientFilter = searchParams.get('patient') ?? undefined
  const locationFilter = searchParams.get('location') ?? undefined
  const staffFilter = searchParams.get('staff') ?? undefined
  const statusFilter = searchParams.get('status') ?? undefined
  const fromParam = searchParams.get('from') ?? undefined
  const toParam = searchParams.get('to') ?? undefined
  const implicitUpcoming = patientFilter == null && fromParam == null && toParam == null
  const scheduledFrom = fromParam ?? (implicitUpcoming ? startOfLocalTodayIso() : undefined)
  const scheduledTo = toParam
  const defaultOrder: ListSortOrder = scheduledFrom != null && scheduledTo == null ? 'ASC' : 'DESC'
  const { paging, setPaging } = useCdrListPaging({ sort: 'scheduledAt', order: defaultOrder })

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
    statusFilter,
    fromParam,
    toParam,
  })

  const q = debouncedSearch.length >= CDR_LIST_MIN_SEARCH_LENGTH ? debouncedSearch : undefined
  const sort = isVisitSort(paging.sort) ? paging.sort : 'scheduledAt'

  const listQuery = useCdrVisits({
    q,
    patientSlug: patientFilter,
    locationSlug: locationFilter,
    staffSlug: staffFilter,
    status: statusFilter,
    scheduledFrom,
    scheduledTo,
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
    staffFilter != null ||
    statusFilter != null ||
    fromParam != null ||
    toParam != null

  const columns = useMemo((): ColumnDef<CdrVisitListItem>[] => {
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
            <Link
              to={`${appointmentsBase}?status=${encodeURIComponent(row.original.status)}`}
              className="inline-flex"
            >
              <Badge variant="outline">{formatAppointmentStatus(row.original.status)}</Badge>
            </Link>
          ) : (
            '—'
          ),
        meta: { label: 'Status' },
      },
      {
        id: 'location',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
        cell: ({ row }) => (
          <ClinicCell location={row.original.location} appointmentsBase={appointmentsBase} />
        ),
        meta: { label: 'Location' },
      },
      {
        id: 'provider',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Provider" />,
        cell: ({ row }) => (
          <StaffCell staff={row.original.provider} appointmentsBase={appointmentsBase} />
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
    ]
  }, [appointmentsBase, basePath])

  const pagination: PaginationState = { pageIndex: paging.page - 1, pageSize: paging.pageSize }
  const sorting: SortingState = [{ id: sort, desc: paging.order === 'DESC' }]

  if (listQuery.isError) {
    return (
      <QueryError message="Failed to load appointments." onRetry={() => void listQuery.refetch()} />
    )
  }

  const upcomingHref = hrefWithParams(appointmentsBase, searchParams, {
    from: patientFilter != null ? startOfLocalTodayIso() : null,
    to: null,
    order: null,
    page: null,
  })
  const pastHref = hrefWithParams(appointmentsBase, searchParams, {
    from: null,
    to: new Date().toISOString(),
    order: 'DESC',
    page: null,
  })
  const isPast = toParam != null && fromParam == null
  const isUpcoming = !isPast && (implicitUpcoming || (fromParam != null && toParam == null))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Appointments</h1>
        {contextLabel != null && contextLabel.length > 0 ? (
          <p className="text-muted-foreground font-mono text-sm">{contextLabel}</p>
        ) : null}
        <p className="text-muted-foreground text-sm">
          {isUpcoming ? (
            <span>Upcoming</span>
          ) : isPast ? (
            <span>Past</span>
          ) : (
            <span>All scheduled</span>
          )}
          {' · '}
          <Link
            className={isUpcoming ? 'text-foreground font-medium' : 'text-primary hover:underline'}
            to={upcomingHref}
          >
            Upcoming
          </Link>
          {' · '}
          <Link
            className={isPast ? 'text-foreground font-medium' : 'text-primary hover:underline'}
            to={pastHref}
          >
            Past
          </Link>
          {patientFilter != null ||
          locationFilter != null ||
          staffFilter != null ||
          statusFilter != null ? (
            <>
              {patientFilter != null ? ` · patient ${patientFilter}` : ''}
              {locationFilter != null ? ` · location ${locationFilter}` : ''}
              {staffFilter != null ? ` · staff ${staffFilter}` : ''}
              {statusFilter != null ? ` · ${formatAppointmentStatus(statusFilter)}` : ''}
              {' · '}
              <Link
                className="text-primary hover:underline"
                to={hrefWithParams(appointmentsBase, searchParams, {
                  patient: null,
                  location: null,
                  staff: null,
                  status: null,
                  page: null,
                })}
              >
                Clear filters
              </Link>
            </>
          ) : null}
        </p>
      </div>

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.slug}
        accessibleName="Appointments"
        searchPlaceholder="Patient, appointment id, type…"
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
          if (first == null || !isVisitSort(first.id)) {
            setPaging({ page: 1, sort: 'scheduledAt', order: defaultOrder })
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
            icon={Calendar}
            noFilterMatches={filtersActive}
            title={filtersActive ? 'No appointments match' : 'No appointments yet'}
            description={
              filtersActive
                ? 'Try changing search or clearing filters.'
                : 'Sync appointments from the connected EHR first.'
            }
          />
        }
      />
    </div>
  )
}
