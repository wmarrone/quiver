import { formatCellAmount, formatCount } from '@/components/valuation/formatValuation'
import {
  buildPnlDetailRows,
  multiBenchmarkValue,
  type PnlDetailRow,
} from '@/lib/valuation/buildPnlDetailRows'
import type { ValuationEngine } from '@/lib/valuation/engine'
import type { ParameterOverrides } from '@quiver/types'
import { VALUATION_PARAMETER_CATALOG } from '@quiver/types'
import { Input } from '@quiver/core-ui/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { useMemo, useState, type ReactNode } from 'react'

const columnHelper = createColumnHelper<PnlDetailRow>()

/** Click-to-edit cells: visibly distinct from read-only totals and formulas. */
const editableTriggerClass =
  'inline-flex min-h-8 w-full min-w-[6rem] cursor-pointer items-center justify-end rounded-md border border-dashed border-primary/50 bg-muted/40 px-2 py-1 text-right font-medium tabular-nums text-foreground shadow-sm transition-colors hover:border-primary hover:bg-primary/10 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background'

const editableInputClass =
  'ml-auto h-8 min-w-[6rem] border-primary/60 text-right font-medium tabular-nums shadow-sm focus-visible:ring-2 focus-visible:ring-ring'

/** Computed / benchmark values — not interactive in this table. */
const readOnlyNumericClass = 'text-muted-foreground tabular-nums'

/**
 * For these parameters, `type` is Percentage and `getMonthlyValue` returns the same rate as
 * Current Value — show Monthly as empty to avoid duplicate controls.
 */
const PERCENTAGE_MONTHLY_DUPLICATES_CURRENT = new Set([41, 47])

function formatMonthlyCell(row: PnlDetailRow): ReactNode {
  if (row.monthly === '' || row.monthly === undefined) return null
  if (typeof row.monthly === 'string')
    return <span className={`text-right ${readOnlyNumericClass}`}>{row.monthly}</span>
  if (row.id === 'total_margin_')
    return <span className={`text-right ${readOnlyNumericClass}`}>{row.monthly}%</span>
  if (typeof row.parameter_id === 'number' && [41, 44, 45, 47].includes(row.parameter_id)) {
    return <span className={`text-right ${readOnlyNumericClass}`}>{row.monthly}%</span>
  }
  if (typeof row.parameter_id === 'number' && [40, 46].includes(row.parameter_id)) {
    return <span className={`text-right ${readOnlyNumericClass}`}>{formatCount(row.monthly)}</span>
  }
  return (
    <span className={`text-right ${readOnlyNumericClass}`}>{formatCellAmount(row.monthly)}</span>
  )
}

function formatAnnualCell(row: PnlDetailRow): ReactNode {
  if (row.annual === '' || row.annual === undefined) return null
  if (typeof row.annual === 'string')
    return <span className={`text-right ${readOnlyNumericClass}`}>{row.annual}</span>
  if (row.id === 'total_margin_')
    return <span className={`text-right ${readOnlyNumericClass}`}>{row.annual}%</span>
  if (typeof row.parameter_id === 'number' && [41, 44, 45, 47].includes(row.parameter_id)) {
    return <span className={`text-right ${readOnlyNumericClass}`}>{row.annual}%</span>
  }
  if (typeof row.parameter_id === 'number' && [40, 46].includes(row.parameter_id)) {
    return (
      <span className={`text-right ${readOnlyNumericClass}`}>
        {formatCount(row.annual as number)}
      </span>
    )
  }
  return (
    <span className={`text-right ${readOnlyNumericClass}`}>
      {formatCellAmount(row.annual as number)}
    </span>
  )
}

type Props = {
  engine: ValuationEngine
  overrides: ParameterOverrides
  onOverridesChange: (next: ParameterOverrides) => void
  locationCount: number
}

export function PnlDetailTable({ engine, overrides, onOverridesChange, locationCount }: Props) {
  const data = useMemo(() => buildPnlDetailRows(VALUATION_PARAMETER_CATALOG, engine), [engine])

  const [editing, setEditing] = useState<{
    rowId: string
    field: 'current' | 'monthly' | 'annual'
  } | null>(null)
  const [temp, setTemp] = useState('')

  const columns = useMemo(
    () => [
      columnHelper.accessor('displayName', {
        header: '',
        cell: (ctx) => {
          const row = ctx.row.original
          const fw =
            row.level === 'category'
              ? 'text-primary font-bold'
              : row.level === 'sub_category'
                ? 'font-semibold'
                : row.level === 'total'
                  ? 'font-semibold'
                  : 'font-medium'
          return <span className={fw}>{ctx.getValue()}</span>
        },
      }),
      columnHelper.display({
        id: 'current',
        header: () => (
          <span
            className="text-right"
            title="Editable rate (percent). For commission and line-item percents, Monthly shows the dollar effect of that rate."
          >
            Rate (%)
          </span>
        ),
        cell: (ctx) => {
          const row = ctx.row.original
          if (row.level !== 'head' || row.param == null) return null
          const id = row.parameter_id as number
          if (row.type !== 'Percentage') return null
          const v = engine.getValue(id, true)
          const isEditing = editing?.rowId === row.id && editing.field === 'current'
          return (
            <div className="text-right">
              {isEditing ? (
                <Input
                  className={`w-28 ${editableInputClass}`}
                  value={temp}
                  autoFocus
                  onChange={(e) => setTemp(e.target.value)}
                  onBlur={() => {
                    const n = Number.parseFloat(temp)
                    if (!Number.isNaN(n)) onOverridesChange({ ...overrides, [id]: n })
                    setEditing(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      setEditing(null)
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  className={editableTriggerClass}
                  onClick={() => {
                    setEditing({ rowId: row.id, field: 'current' })
                    setTemp(String(v))
                  }}
                >
                  {id === 7 ? `${(100 - engine.calculateMonthlyValue(44)).toFixed(2)}%` : `${v}%`}
                </button>
              )}
            </div>
          )
        },
      }),
      columnHelper.display({
        id: 'monthly',
        header: () => (
          <span
            className="text-right"
            title="Monthly dollar flow. Click dashed cells on Amount rows to edit. Percent-of-revenue rows show dollars here, not a second percent."
          >
            Monthly ($)
          </span>
        ),
        cell: (ctx) => {
          const row = ctx.row.original
          if (row.level === 'category' || row.level === 'sub_category') return null
          if (row.level === 'total') return <div>{formatMonthlyCell(row)}</div>
          if (row.param == null) return null
          const id = row.parameter_id as number
          const p = row.param

          if (p.type === 'Amount' && ![51, 53, 55].includes(id)) {
            const monthly = engine.getMonthlyValue(p)
            const isEditing = editing?.rowId === row.id && editing.field === 'monthly'
            return (
              <div className="text-right">
                {isEditing ? (
                  <Input
                    className={`w-28 ${editableInputClass}`}
                    value={temp}
                    autoFocus
                    onChange={(e) => setTemp(e.target.value)}
                    onBlur={() => {
                      const n = Number.parseFloat(temp)
                      if (!Number.isNaN(n)) onOverridesChange({ ...overrides, [id]: n })
                      setEditing(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        setEditing(null)
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className={editableTriggerClass}
                    onClick={() => {
                      setEditing({ rowId: row.id, field: 'monthly' })
                      setTemp(String(monthly))
                    }}
                  >
                    {[40, 46].includes(id) ? formatCount(monthly) : formatCellAmount(monthly)}
                  </button>
                )}
              </div>
            )
          }

          const mv = engine.getMonthlyValue(p)
          if (p.type === 'Percentage') {
            if (PERCENTAGE_MONTHLY_DUPLICATES_CURRENT.has(id)) {
              return (
                <div
                  className={`text-right ${readOnlyNumericClass} text-xs`}
                  title="Same value as Rate (%) — edit there."
                >
                  —
                </div>
              )
            }
            return (
              <div className={`text-right ${readOnlyNumericClass}`}>{formatCellAmount(mv)}</div>
            )
          }
          if (p.type === 'Calculated') {
            if ([41, 44, 45, 47].includes(id))
              return <div className={`text-right ${readOnlyNumericClass}`}>{`${mv}%`}</div>
            return (
              <div className={`text-right ${readOnlyNumericClass}`}>{formatCellAmount(mv)}</div>
            )
          }
          return null
        },
      }),
      columnHelper.display({
        id: 'annual',
        header: () => (
          <span className="text-right" title="Salary rows: click the dashed annual amount to edit.">
            Annual
          </span>
        ),
        cell: (ctx) => {
          const row = ctx.row.original
          if (row.level === 'category' || row.level === 'sub_category') return null
          if (row.level === 'total') return <div>{formatAnnualCell(row)}</div>
          if (row.param == null) return null
          const id = row.parameter_id as number
          const p = row.param

          if ([51, 53, 55].includes(id)) {
            const annual = engine.getSalaryAnnualValue(id)
            const isEditing = editing?.rowId === row.id && editing.field === 'annual'
            return (
              <div className="text-right">
                {isEditing ? (
                  <Input
                    className={`w-32 ${editableInputClass}`}
                    value={temp}
                    autoFocus
                    onChange={(e) => setTemp(e.target.value)}
                    onBlur={() => {
                      const n = Number.parseFloat(temp)
                      if (!Number.isNaN(n)) onOverridesChange({ ...overrides, [id]: n })
                      setEditing(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        setEditing(null)
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className={editableTriggerClass}
                    onClick={() => {
                      setEditing({ rowId: row.id, field: 'annual' })
                      setTemp(String(annual))
                    }}
                  >
                    {formatCellAmount(annual)}
                  </button>
                )}
              </div>
            )
          }

          const monthly = engine.getMonthlyValue(p)
          const annualVal = [42, 43, 48].includes(id) ? monthly : monthly * 12
          return (
            <div className={`text-right ${readOnlyNumericClass}`}>
              {[40, 46].includes(id) ? formatCount(annualVal) : formatCellAmount(annualVal)}
            </div>
          )
        },
      }),
      columnHelper.display({
        id: 'small',
        header: () => <span className="text-right">Small</span>,
        cell: (ctx) => {
          const row = ctx.row.original
          if (row.level !== 'head' || row.small === undefined) return null
          const id = row.parameter_id as number
          const isPct = row.type === 'Percentage'
          return (
            <div className="text-muted-foreground text-right tabular-nums">
              {isPct
                ? `${row.small}%`
                : [40, 46].includes(id)
                  ? formatCount(row.small)
                  : formatCellAmount(row.small)}
            </div>
          )
        },
      }),
      columnHelper.display({
        id: 'large',
        header: () => <span className="text-right">Large</span>,
        cell: (ctx) => {
          const row = ctx.row.original
          if (row.level !== 'head' || row.large === undefined) return null
          const id = row.parameter_id as number
          const isPct = row.type === 'Percentage'
          return (
            <div className="text-muted-foreground text-right tabular-nums">
              {isPct
                ? `${row.large}%`
                : [40, 46].includes(id)
                  ? formatCount(row.large)
                  : formatCellAmount(row.large)}
            </div>
          )
        },
      }),
      columnHelper.display({
        id: 'multi',
        header: () => <span className="text-right">Multi</span>,
        cell: (ctx) => {
          const row = ctx.row.original
          if (row.level !== 'head' || row.large === undefined) return null
          const id = row.parameter_id as number
          const isPct = row.type === 'Percentage'
          const bench = multiBenchmarkValue(row, locationCount)
          if (bench == null) return null
          return (
            <div className="text-muted-foreground text-right tabular-nums">
              {isPct
                ? `${bench}%`
                : [40, 46].includes(id)
                  ? formatCount(bench)
                  : formatCellAmount(bench)}
            </div>
          )
        },
      }),
    ],
    [editing, engine, locationCount, onOverridesChange, overrides, temp],
  )

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
  })

  return (
    <div className="max-w-7xl space-y-2">
      <p className="text-muted-foreground text-sm">
        <span className="text-foreground font-medium">Editable</span> values use a dashed border —
        click to change. <span className="text-foreground font-medium">Rate (%)</span> is the
        percent you set;
        <span className="text-foreground font-medium"> Monthly ($)</span> is the modeled monthly
        dollars from that rate (for example, commission = revenue × rate). Plain muted numbers are
        calculated totals.
      </p>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((h) => (
                  <TableHead
                    key={h.id}
                    className={h.column.id === 'displayName' ? 'min-w-[220px]' : 'text-right'}
                  >
                    {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((r) => (
              <TableRow key={r.id}>
                {r.getVisibleCells().map((c) => (
                  <TableCell
                    key={c.id}
                    className={c.column.id === 'displayName' ? '' : 'text-right'}
                  >
                    {flexRender(c.column.columnDef.cell, c.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
