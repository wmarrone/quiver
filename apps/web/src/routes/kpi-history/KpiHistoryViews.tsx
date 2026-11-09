import { DEFINITIONS, kpiAlignmentNotice, kpiHistoryGroup } from '@quiver/definitions'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import type { Column } from '@tanstack/react-table'
import { ChevronRight } from 'lucide-react'
import type { ComponentProps } from 'react'
import type { KpiCell, KpiHistoryResponse } from '@quiver/types'
import { asOfLabel, yoyTone } from './formatKpi'

export type KpiHistoryRow = {
  id: string
  label: string
  cells: readonly KpiCell[]
  /** 0 is the rollup. Each step is one level under that row. */
  depth?: number
  /** The row this one rolls up into. Null or absent for the pooled total. */
  parentId?: string | null
  hasChildren?: boolean
  /** Starts collapsed until the user opens it. */
  collapsedByDefault?: boolean
}

export type RowExpansion = {
  /** User choices by row id. A row with no entry follows its default. */
  overrides: Readonly<Record<string, boolean>>
  onToggle: (id: string, expanded: boolean) => void
}

function isOpen(row: KpiHistoryRow, expansion: RowExpansion): boolean {
  return expansion.overrides[row.id] ?? row.collapsedByDefault !== true
}

/** Drops every row that sits under a collapsed row. */
export function visibleRows<T extends KpiHistoryRow>(
  rows: readonly T[],
  expansion: RowExpansion,
): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const shown = (row: T, hops = 0): boolean => {
    const parent = row.parentId == null ? undefined : byId.get(row.parentId)
    if (parent == null || hops > rows.length) return true
    return isOpen(parent, expansion) && shown(parent, hops + 1)
  }
  return rows.filter((row) => shown(row))
}

type KpiYoy = KpiHistoryResponse['scope']['yoy'][string]

const PAGE_SIZES = [25, 50, 100]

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

export function KpiHeading({
  kpiId,
  className,
  ...props
}: { kpiId: string } & ComponentProps<'h2'>) {
  const definition = DEFINITIONS.find((entry) => entry.id === kpiId)
  const notice = kpiAlignmentNotice(kpiId)
  const lower = kpiHistoryGroup(kpiId)?.lowerIsBetter === true
  return (
    <h2 {...props} className={className} title={definition?.plainLanguage}>
      {definition?.label ?? kpiId}
      {definition?.reviewStatus === 'provisional-pending-sme' ? (
        <span className="ml-2 text-xs font-normal">Provisional</span>
      ) : null}
      {notice == null ? null : <span className="ml-2 text-xs font-normal">{notice}</span>}
      {kpiId === 'vcp.new-patient-channel-series' ? (
        <span className="sr-only"> Private plus TPA. See the private and TPA rows.</span>
      ) : null}
      {lower ? <span className="sr-only">Lower is better</span> : null}
    </h2>
  )
}

export type ByKpiRow = KpiHistoryRow & { yoy?: KpiYoy }

function byKpiColumns(input: {
  kpiId: string
  months: readonly string[]
  expansion: RowExpansion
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
    enableSorting: false,
    header: ({ column }) => monthTitle(column, month, input.openMonth, input.asOf),
    cell: ({ row }) => {
      const shown = input.cellText(input.kpiId, row.original.cells[index])
      const rollup = (row.original.depth ?? 0) === 0
      return (
        <ShownValue
          text={shown.text}
          note={shown.note}
          className={rollup ? 'font-semibold' : undefined}
        />
      )
    },
    meta: { label: month },
  }))
  const yoyColumn: ColumnDef<ByKpiRow, unknown>[] = input.showYoy
    ? [
        {
          id: 'yoy',
          accessorFn: (row) => row.yoy?.value ?? null,
          enableSorting: false,
          header: ({ column }) => <DataTableColumnHeader column={column} title="Year over year" />,
          cell: ({ row }) => {
            const shown = input.yoyText(row.original.yoy)
            const rollup = (row.original.depth ?? 0) === 0
            return (
              <ShownValue
                text={shown.text}
                note={shown.note}
                className={[
                  yoyTone(input.kpiId, row.original.yoy?.value),
                  rollup ? 'font-semibold' : null,
                ]
                  .filter((name) => name != null && name !== '')
                  .join(' ')}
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
      enableSorting: false,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Scope" />,
      cell: ({ row }) => {
        const depth = row.original.depth ?? 0
        const open = isOpen(row.original, input.expansion)
        return (
          <div className="flex items-center gap-1" style={{ paddingLeft: `${depth * 1.25}rem` }}>
            {row.original.hasChildren === true ? (
              <button
                type="button"
                aria-label={`${open ? 'Collapse' : 'Expand'} ${row.original.label}`}
                aria-expanded={open}
                className="text-muted-foreground hover:text-foreground inline-flex size-6 shrink-0 items-center justify-center rounded-sm"
                onClick={() => input.expansion.onToggle(row.original.id, !open)}
              >
                <ChevronRight
                  className={`size-3.5 transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
                  aria-hidden
                />
              </button>
            ) : (
              <span className="inline-flex size-6 shrink-0" aria-hidden />
            )}
            <span className={depth === 0 ? 'font-semibold' : undefined}>{row.original.label}</span>
          </div>
        )
      },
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
  expansion,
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
  expansion: RowExpansion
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
  const group = kpiHistoryGroup(kpiId)
  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle asChild className="text-xl font-semibold">
          <KpiHeading kpiId={kpiId} />
        </CardTitle>
        {group == null ? null : (
          <CardAction className="flex items-center gap-2">
            <Badge variant="secondary" className="capitalize" data-testid="kpi-domain-badge">
              {group.domain}
            </Badge>
            <Badge variant={group.kpiClass === 'leading' ? 'info' : 'outline'}>
              {group.kpiClass === 'leading' ? 'Leading' : 'Lagging'}
            </Badge>
          </CardAction>
        )}
        {kpiId === 'vcp.active-database' && databaseNote != null ? (
          <p className="text-muted-foreground">{databaseNote}</p>
        ) : null}
      </CardHeader>
      <CardContent>
        <DataTable
          data={visibleRows(rows, expansion)}
          columns={byKpiColumns({
            kpiId,
            months,
            expansion,
            showYoy,
            openMonth,
            asOf,
            cellText,
            yoyText,
          })}
          getRowId={(row) => row.id}
          accessibleName={`KPI history: ${DEFINITIONS.find((entry) => entry.id === kpiId)?.label ?? kpiId}`}
          enableSorting={false}
          enableColumnVisibility={false}
          pageSize={100}
          pageSizeOptions={PAGE_SIZES}
          showSearch={false}
          emptyState={<p>No KPI history for this scope.</p>}
        />
      </CardContent>
    </Card>
  )
}
