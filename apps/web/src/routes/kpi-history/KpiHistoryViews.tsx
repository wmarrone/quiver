import {
  DEFINITIONS,
  KPI_HISTORY_GROUPS,
  kpiAlignmentNotice,
  kpiHistoryGroup,
} from '@quiver/definitions'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import type { Column } from '@tanstack/react-table'
import type { KpiCell, KpiHistoryResponse } from '@quiver/types'
import { asOfLabel, yoyTone } from './formatKpi'

export type KpiHistoryRow = {
  id: string
  label: string
  cells: readonly KpiCell[]
}

type KpiYoy = KpiHistoryResponse['scope']['yoy'][string]

const PAGE_SIZES = [25, 50, 100]

export function KpiName({
  id,
  label,
  databaseNote,
}: {
  id: string
  label: string
  databaseNote?: string | null
}) {
  const definition = DEFINITIONS.find((entry) => entry.id === id)
  const notice = kpiAlignmentNotice(id)
  const lower = kpiHistoryGroup(id)?.lowerIsBetter === true
  return (
    <div>
      <span title={definition?.plainLanguage}>{label}</span>
      {definition?.reviewStatus === 'provisional-pending-sme' ? (
        <span className="ml-2 text-xs">Provisional</span>
      ) : null}
      {id === 'vcp.new-patient-channel-series' ? (
        <span className="sr-only"> Private plus TPA. See the private and TPA rows.</span>
      ) : null}
      {notice == null ? null : <span className="ml-2 text-xs">{notice}</span>}
      {databaseNote == null ? null : <span className="sr-only">{databaseNote}</span>}
      {lower ? <span className="sr-only">Lower is better</span> : null}
    </div>
  )
}

export function ShownValue({
  text,
  note,
  className,
}: {
  text: string
  note: string | null
  className?: string
}) {
  return (
    <>
      <span className={className}>{text}</span>
      {note == null ? null : <span className="sr-only">{note}</span>}
    </>
  )
}

export function monthTitle<T>(
  column: Column<T, unknown>,
  month: string,
  openMonth: string | null | undefined,
  asOf: string | null | undefined,
) {
  return (
    <div>
      <DataTableColumnHeader column={column} title={month} />
      {month === openMonth && asOf != null ? (
        <span className="block text-xs">as of {asOfLabel(asOf)}</span>
      ) : null}
    </div>
  )
}

export function KpiHeading({ kpiId }: { kpiId: string }) {
  const definition = DEFINITIONS.find((entry) => entry.id === kpiId)
  const notice = kpiAlignmentNotice(kpiId)
  return (
    <h2 title={definition?.plainLanguage}>
      {definition?.label ?? kpiId}
      {definition?.reviewStatus === 'provisional-pending-sme' ? (
        <span className="ml-2 text-xs">Provisional</span>
      ) : null}
      {notice == null ? null : <span className="ml-2 text-xs">{notice}</span>}
    </h2>
  )
}

type GroupRow = (typeof KPI_HISTORY_GROUPS)[number]

function groupLabel(id: string): string {
  return DEFINITIONS.find((entry) => entry.id === id)?.label ?? id
}

const GROUP_COLUMNS: ColumnDef<GroupRow, unknown>[] = [
  {
    id: 'kpi',
    accessorFn: (row) => groupLabel(row.id),
    header: ({ column }) => <DataTableColumnHeader column={column} title="KPI" />,
    cell: ({ row }) => <KpiName id={row.original.id} label={groupLabel(row.original.id)} />,
    meta: { label: 'KPI', sticky: 'left' },
  },
  {
    id: 'definitionId',
    accessorFn: (row) => row.id,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Id" />,
    cell: ({ row }) => row.original.id,
    meta: { label: 'Id' },
  },
  {
    id: 'unit',
    accessorFn: (row) => DEFINITIONS.find((entry) => entry.id === row.id)?.unit ?? '',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Unit" />,
    cell: ({ row }) => DEFINITIONS.find((entry) => entry.id === row.original.id)?.unit ?? '',
    meta: { label: 'Unit' },
  },
  {
    id: 'domain',
    accessorFn: (row) => row.domain,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Domain" />,
    cell: ({ row }) => row.original.domain,
    meta: { label: 'Domain' },
  },
  {
    id: 'kpiClass',
    accessorFn: (row) => (row.kpiClass === 'leading' ? 'Leading' : 'Lagging'),
    header: ({ column }) => <DataTableColumnHeader column={column} title="Class" />,
    cell: ({ row }) => (row.original.kpiClass === 'leading' ? 'Leading' : 'Lagging'),
    meta: { label: 'Class' },
  },
  {
    id: 'direction',
    accessorFn: (row) => (row.lowerIsBetter ? 'Lower is better' : 'Higher is better'),
    header: ({ column }) => <DataTableColumnHeader column={column} title="Direction" />,
    cell: ({ row }) => (row.original.lowerIsBetter ? 'Lower is better' : 'Higher is better'),
    meta: { label: 'Direction' },
  },
  {
    id: 'pooling',
    accessorFn: (row) => row.poolingRule.notes,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Pooling" />,
    cell: ({ row }) => row.original.poolingRule.notes,
    meta: { label: 'Pooling' },
  },
]

export function GroupingReference({ ids }: { ids?: ReadonlySet<string> }) {
  const groups =
    ids == null ? [...KPI_HISTORY_GROUPS] : KPI_HISTORY_GROUPS.filter((group) => ids.has(group.id))
  return (
    <DataTable
      data={groups}
      columns={GROUP_COLUMNS}
      getRowId={(row) => row.id}
      accessibleName="KPI grouping reference"
      pageSize={100}
      pageSizeOptions={PAGE_SIZES}
      showSearch={false}
      emptyState={<p>No KPI history for this scope.</p>}
    />
  )
}

export type ByKpiRow = KpiHistoryRow & { yoy?: KpiYoy }

function byKpiColumns(input: {
  kpiId: string
  months: readonly string[]
  showYoy: boolean
  openMonth?: string | null
  asOf?: string | null
  cellText: (
    id: string,
    cell: KpiCell | undefined,
  ) => {
    text: string
    note: string | null
  }
  yoyText: (change: KpiYoy | undefined) => { text: string; note: string | null }
}): ColumnDef<ByKpiRow, unknown>[] {
  const monthColumns: ColumnDef<ByKpiRow, unknown>[] = input.months.map((month, index) => ({
    id: month,
    accessorFn: (row) => row.cells[index]?.value ?? null,
    header: ({ column }) => monthTitle(column, month, input.openMonth, input.asOf),
    cell: ({ row }) => {
      const shown = input.cellText(input.kpiId, row.original.cells[index])
      return <ShownValue text={shown.text} note={shown.note} />
    },
    meta: { label: month },
  }))
  const yoyColumn: ColumnDef<ByKpiRow, unknown>[] = input.showYoy
    ? [
        {
          id: 'yoy',
          accessorFn: (row) => row.yoy?.value ?? null,
          header: ({ column }) => <DataTableColumnHeader column={column} title="Year over year" />,
          cell: ({ row }) => {
            const shown = input.yoyText(row.original.yoy)
            return (
              <ShownValue
                text={shown.text}
                note={shown.note}
                className={yoyTone(input.kpiId, row.original.yoy?.value)}
              />
            )
          },
          meta: { label: 'Year over year' },
        },
      ]
    : []
  return [
    {
      id: 'scope',
      accessorFn: (row) => row.label,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Scope" />,
      cell: ({ row }) => row.original.label,
      meta: { label: 'Scope', sticky: 'left' },
    },
    ...monthColumns,
    ...yoyColumn,
  ]
}

export function ByKpiBreakdown({
  kpiId,
  months,
  rows,
  showYoy,
  openMonth,
  asOf,
  databaseNote,
  cellText,
  yoyText,
}: {
  kpiId: string
  months: readonly string[]
  rows: readonly ByKpiRow[]
  showYoy: boolean
  openMonth?: string | null
  asOf?: string | null
  databaseNote: string | null
  cellText: (
    id: string,
    cell: ByKpiRow['cells'][number] | undefined,
  ) => {
    text: string
    note: string | null
  }
  yoyText: (change: KpiYoy | undefined) => { text: string; note: string | null }
}) {
  return (
    <div className="flex flex-col gap-4">
      <KpiHeading kpiId={kpiId} />
      {kpiId === 'vcp.active-database' && databaseNote != null ? <p>{databaseNote}</p> : null}
      <DataTable
        data={[...rows]}
        columns={byKpiColumns({ kpiId, months, showYoy, openMonth, asOf, cellText, yoyText })}
        getRowId={(row) => row.id}
        accessibleName="KPI history by KPI"
        pageSize={100}
        pageSizeOptions={PAGE_SIZES}
        showSearch={false}
        emptyState={<p>No KPI history for this scope.</p>}
      />
    </div>
  )
}
