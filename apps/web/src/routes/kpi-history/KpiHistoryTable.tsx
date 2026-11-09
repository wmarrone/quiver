import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import type {
  KpiCell,
  KpiHistoryResponse,
  KpiHistoryScopeOption,
  KpiNullReason,
} from '@quiver/types'
import { activeDatabaseNote, formatKpiValue, formatYoy, yoyTone } from './formatKpi'
import {
  ByKpiBreakdown,
  GroupingReference,
  KpiName,
  ShownValue,
  monthTitle,
  type ByKpiRow,
  type KpiHistoryRow,
} from './KpiHistoryViews'

type KpiYoy = KpiHistoryResponse['scope']['yoy'][string]

const KPI_BLANK_COPY: Record<KpiNullReason, string> = {
  mixed_versions_pending_recompute:
    'Blank: practices in this total are on different calculation versions. It fills in after the next nightly update.',
  live_queue_closed_month:
    'Blank: this number is a live queue and is only shown for the current month.',
  no_data: 'Blank: there is no activity to report for this month.',
}

const PAGE_SIZES = [25, 50, 100]

export type { ByKpiRow, KpiHistoryRow }

export type KpiHistoryTableProps = {
  scopes: readonly KpiHistoryScopeOption[]
  months: readonly string[]
  rows: readonly KpiHistoryRow[]
  onScope: (slug: string) => void
  selectedScope: string
  yoy?: Record<string, KpiYoy>
  notes?: Record<string, 'sum_of_locations' | 'sum_of_practices'>
  includedPracticeCount?: number
  view?: 'table' | 'byKpi' | 'grouping'
  openMonth?: string | null
  currentMonthComputedAt?: string | null
  kpiId?: string
  byKpiRows?: readonly ByKpiRow[]
  visibleKpiIds?: ReadonlySet<string>
}

function scopeValue(option: KpiHistoryScopeOption): string {
  return `${option.kind}:${option.slug ?? ''}`
}

function cellText(id: string, cell: KpiCell | undefined): { text: string; note: string | null } {
  if (cell == null || cell.value == null) {
    const reason = cell?.value === null ? cell.nullReason : 'no_data'
    return { text: '—', note: KPI_BLANK_COPY[reason] }
  }
  return { text: formatKpiValue(id, cell.value), note: null }
}

function yoyText(change: KpiYoy | undefined): { text: string; note: string | null } {
  if (change == null || change.value == null) {
    const reason = change != null && change.value === null ? change.nullReason : 'no_data'
    return { text: '—', note: KPI_BLANK_COPY[reason] }
  }
  return { text: formatYoy(change.kind, change.value), note: null }
}

function historyColumns(input: {
  months: readonly string[]
  showYoy: boolean
  yoy?: Record<string, KpiYoy>
  openMonth?: string | null
  asOf?: string | null
  databaseNote: string | null
}): ColumnDef<KpiHistoryRow, unknown>[] {
  const monthColumns: ColumnDef<KpiHistoryRow, unknown>[] = input.months.map((month, index) => ({
    id: month,
    accessorFn: (row) => row.cells[index]?.value ?? null,
    header: ({ column }) => monthTitle(column, month, input.openMonth, input.asOf),
    cell: ({ row }) => {
      const shown = cellText(row.original.id, row.original.cells[index])
      return <ShownValue text={shown.text} note={shown.note} />
    },
    meta: { label: month },
  }))
  const yoyColumn: ColumnDef<KpiHistoryRow, unknown>[] = input.showYoy
    ? [
        {
          id: 'yoy',
          accessorFn: (row) => input.yoy?.[row.id]?.value ?? null,
          header: ({ column }) => <DataTableColumnHeader column={column} title="Year over year" />,
          cell: ({ row }) => {
            const change = input.yoy?.[row.original.id]
            const shown = yoyText(change)
            return (
              <ShownValue
                text={shown.text}
                note={shown.note}
                className={yoyTone(row.original.id, change?.value)}
              />
            )
          },
          meta: { label: 'Year over year' },
        },
      ]
    : []
  return [
    {
      id: 'kpi',
      accessorFn: (row) => row.label,
      header: ({ column }) => <DataTableColumnHeader column={column} title="KPI" />,
      cell: ({ row }) => (
        <KpiName
          id={row.original.id}
          label={row.original.label}
          databaseNote={row.original.id === 'vcp.active-database' ? input.databaseNote : null}
        />
      ),
      meta: { label: 'KPI', sticky: 'left' },
    },
    ...monthColumns,
    ...yoyColumn,
  ]
}

/** Month columns for one scope. Operating units are whatever the scope list already contains. */
export function KpiHistoryTable({
  scopes,
  months,
  rows,
  onScope,
  selectedScope,
  yoy,
  notes,
  includedPracticeCount,
  view = 'table',
  openMonth,
  currentMonthComputedAt,
  kpiId,
  byKpiRows,
  visibleKpiIds,
}: KpiHistoryTableProps) {
  const showYoy = months.length >= 13
  const databaseNote = activeDatabaseNote(notes?.['vcp.active-database'])
  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        Scope
        <select
          aria-label="KPI history scope"
          value={selectedScope}
          onChange={(event) => onScope(event.target.value)}
        >
          {scopes.map((option) => (
            <option key={scopeValue(option)} value={scopeValue(option)}>
              {option.label}
              {option.inactive ? ' (inactive)' : ''}
            </option>
          ))}
        </select>
      </label>
      {includedPracticeCount == null ? null : (
        <p>Total of {includedPracticeCount} practices you can access</p>
      )}
      {view === 'grouping' ? (
        <GroupingReference ids={visibleKpiIds} />
      ) : view === 'byKpi' ? (
        (byKpiRows ?? []).length === 0 ? (
          <p>No KPI history for this scope.</p>
        ) : (
          <ByKpiBreakdown
            kpiId={kpiId ?? ''}
            months={months}
            rows={byKpiRows ?? []}
            showYoy={showYoy}
            openMonth={openMonth}
            asOf={currentMonthComputedAt}
            databaseNote={databaseNote}
            cellText={cellText}
            yoyText={yoyText}
          />
        )
      ) : rows.length === 0 ? (
        <p>No KPI history for this scope.</p>
      ) : (
        <DataTable
          data={[...rows]}
          columns={historyColumns({
            months,
            showYoy,
            yoy,
            openMonth,
            asOf: currentMonthComputedAt,
            databaseNote,
          })}
          getRowId={(row) => row.id}
          accessibleName="KPI history"
          pageSize={100}
          pageSizeOptions={PAGE_SIZES}
          showSearch={false}
          emptyState={<p>No KPI history for this scope.</p>}
        />
      )}
    </div>
  )
}
