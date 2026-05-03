import {
  formatCellAmount,
  formatCount,
  formatPercentDisplay,
} from '@/components/valuation/formatValuation'
import {
  buildPnlDetailRows,
  multiBenchmarkValue,
  type PnlDetailRow,
} from '@/lib/valuation/buildPnlDetailRows'
import type { ValuationEngine } from '@/lib/valuation/engine'
import type { AssumptionCode, LineItemCode, Overrides } from '@quiver/types'
import { ASSUMPTION_META, LINE_ITEMS_BY_CODE } from '@quiver/types'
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

const editableTriggerClass =
  'inline-flex min-h-8 w-full min-w-[6rem] cursor-pointer items-center justify-end rounded-md border border-dashed border-primary/50 bg-muted/40 px-2 py-1 text-right font-medium tabular-nums text-foreground shadow-sm transition-colors hover:border-primary hover:bg-primary/10 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background'

const editableInputClass =
  'ml-auto h-8 min-w-[6rem] border-primary/60 text-right font-medium tabular-nums shadow-sm focus-visible:ring-2 focus-visible:ring-ring'

const readOnlyNumericClass = 'text-muted-foreground tabular-nums'

const ASSUMPTION_RATE_DUPLICATES_MONTHLY = new Set<AssumptionCode>([
  'binaural_rate_pct',
  'tpa_binaural_rate_pct',
])

function isComputedGrossMarginLine(code: LineItemCode | undefined): boolean {
  return code === 'ha_gross_margin_pct' || code === 'gross_margin_pct'
}

function formatGrossMarginPct(n: number): string {
  return `${formatPercentDisplay(n)}%`
}

function mergeAssumption(overrides: Overrides, code: AssumptionCode, v: number): Overrides {
  return {
    ...overrides,
    assumptions: { ...overrides.assumptions, [code]: v },
  }
}

function mergeRate(overrides: Overrides, code: LineItemCode, v: number): Overrides {
  return {
    ...overrides,
    rates: { ...overrides.rates, [code]: v },
  }
}

function mergeFixed(overrides: Overrides, code: LineItemCode, v: number): Overrides {
  return {
    ...overrides,
    fixed: { ...overrides.fixed, [code]: v },
  }
}

function mergeRoleSalary(
  overrides: Overrides,
  role: NonNullable<PnlDetailRow['role']>,
  v: number,
): Overrides {
  return {
    ...overrides,
    roles: {
      ...overrides.roles,
      [role]: { ...overrides.roles?.[role], annualSalary: v },
    },
  }
}

function mergeRoleCommission(
  overrides: Overrides,
  role: NonNullable<PnlDetailRow['role']>,
  v: number,
): Overrides {
  return {
    ...overrides,
    roles: {
      ...overrides.roles,
      [role]: { ...overrides.roles?.[role], commissionPct: v },
    },
  }
}

function formatMonthlyCell(row: PnlDetailRow): ReactNode {
  if (row.monthly === '' || row.monthly === undefined) return null
  if (typeof row.monthly === 'string')
    return <span className={`text-right ${readOnlyNumericClass}`}>{row.monthly}</span>
  if (row.id === 'total_margin_')
    return <span className={`text-right ${readOnlyNumericClass}`}>{row.monthly}%</span>

  if (row.level === 'assumption' && row.assumptionCode != null) {
    const u = ASSUMPTION_META[row.assumptionCode].unit
    if (u === 'percent')
      return <span className={`text-right ${readOnlyNumericClass}`}>{row.monthly}%</span>
    if (u === 'count')
      return (
        <span className={`text-right ${readOnlyNumericClass}`}>{formatCount(row.monthly)}</span>
      )
  }

  if (row.level === 'line_item' && row.lineCode != null) {
    const def = LINE_ITEMS_BY_CODE[row.lineCode]
    if (
      def.kind === 'computed' &&
      isComputedGrossMarginLine(row.lineCode) &&
      typeof row.monthly === 'number'
    ) {
      return (
        <span className={`text-right ${readOnlyNumericClass}`}>
          {formatGrossMarginPct(row.monthly)}
        </span>
      )
    }
  }

  if (
    row.level === 'assumption' &&
    row.assumptionCode != null &&
    ASSUMPTION_META[row.assumptionCode].unit === 'count'
  ) {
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

  if (row.level === 'assumption' && row.assumptionCode != null) {
    const u = ASSUMPTION_META[row.assumptionCode].unit
    if (u === 'percent')
      return <span className={`text-right ${readOnlyNumericClass}`}>{row.annual}%</span>
    if (u === 'count')
      return (
        <span className={`text-right ${readOnlyNumericClass}`}>
          {formatCount(row.annual as number)}
        </span>
      )
  }

  if (row.level === 'line_item' && row.lineCode != null) {
    const def = LINE_ITEMS_BY_CODE[row.lineCode]
    if (
      def.kind === 'computed' &&
      isComputedGrossMarginLine(row.lineCode) &&
      typeof row.annual === 'number'
    ) {
      return (
        <span className={`text-right ${readOnlyNumericClass}`}>
          {formatGrossMarginPct(row.annual)}
        </span>
      )
    }
  }

  return (
    <span className={`text-right ${readOnlyNumericClass}`}>
      {formatCellAmount(row.annual as number)}
    </span>
  )
}

type Props = {
  engine: ValuationEngine
  overrides: Overrides
  onOverridesChange: (next: Overrides) => void
  locationCount: number
}

export function PnlDetailTable({ engine, overrides, onOverridesChange, locationCount }: Props) {
  const data = useMemo(() => buildPnlDetailRows(engine), [engine])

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
          <span className="text-right" title="Editable rate (percent).">
            Rate (%)
          </span>
        ),
        cell: (ctx) => {
          const row = ctx.row.original
          if (row.level === 'assumption' && row.assumptionCode != null) {
            const meta = ASSUMPTION_META[row.assumptionCode]
            if (meta.unit !== 'percent') return null
            const v = engine.assumption(row.assumptionCode)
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
                      if (!Number.isNaN(n))
                        onOverridesChange(mergeAssumption(overrides, row.assumptionCode!, n))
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
                    {`${v}%`}
                  </button>
                )}
              </div>
            )
          }

          if (row.level === 'line_item' && row.lineCode != null) {
            const def = LINE_ITEMS_BY_CODE[row.lineCode]
            if (row.lineCode === 'ha_cogs' && def.displayRateAs != null) {
              return (
                <div className={`text-right ${readOnlyNumericClass}`}>
                  {`${engine.haCogsDisplayRatePct().toFixed(2)}%`}
                </div>
              )
            }
            if (def.kind !== 'percentage') return null
            const rateVal =
              def.code === 'provider_commission' ||
              def.code === 'tech_commission' ||
              def.code === 'office_commission'
                ? engine.roleCommissionPct(
                    def.code === 'provider_commission'
                      ? 'provider'
                      : def.code === 'tech_commission'
                        ? 'tech'
                        : 'office_manager',
                  )
                : engine.rate(row.lineCode)
            const display =
              row.lineCode === 'ha_cogs' && def.displayRateAs != null
                ? `${engine.haCogsDisplayRatePct().toFixed(2)}%`
                : `${rateVal}%`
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
                      if (!Number.isNaN(n)) {
                        if (
                          row.lineCode === 'provider_commission' ||
                          row.lineCode === 'tech_commission' ||
                          row.lineCode === 'office_commission'
                        ) {
                          const role =
                            row.lineCode === 'provider_commission'
                              ? 'provider'
                              : row.lineCode === 'tech_commission'
                                ? 'tech'
                                : 'office_manager'
                          onOverridesChange(mergeRoleCommission(overrides, role, n))
                        } else {
                          onOverridesChange(mergeRate(overrides, row.lineCode!, n))
                        }
                      }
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
                      setTemp(String(rateVal))
                    }}
                  >
                    {display}
                  </button>
                )}
              </div>
            )
          }

          return null
        },
      }),
      columnHelper.display({
        id: 'monthly',
        header: () => (
          <span
            className="text-right"
            title="Monthly modeled dollars (or counts for patient rows)."
          >
            Monthly ($)
          </span>
        ),
        cell: (ctx) => {
          const row = ctx.row.original
          if (row.level === 'category' || row.level === 'sub_category') return null
          if (row.level === 'total') return <div>{formatMonthlyCell(row)}</div>

          if (row.level === 'assumption' && row.assumptionCode != null) {
            const meta = ASSUMPTION_META[row.assumptionCode]
            if (
              meta.unit === 'percent' &&
              ASSUMPTION_RATE_DUPLICATES_MONTHLY.has(row.assumptionCode)
            ) {
              return (
                <div
                  className={`text-right ${readOnlyNumericClass} text-xs`}
                  title="Same value as Rate (%) — edit there."
                >
                  —
                </div>
              )
            }
            if (meta.unit === 'currency' || meta.unit === 'count') {
              const monthly = engine.assumption(row.assumptionCode)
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
                        if (!Number.isNaN(n))
                          onOverridesChange(mergeAssumption(overrides, row.assumptionCode!, n))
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
                      {meta.unit === 'count' ? formatCount(monthly) : formatCellAmount(monthly)}
                    </button>
                  )}
                </div>
              )
            }
            const mv = engine.assumption(row.assumptionCode)
            return (
              <div className={`text-right ${readOnlyNumericClass}`}>
                {meta.unit === 'percent' ? `${mv}%` : formatCellAmount(mv)}
              </div>
            )
          }

          if (row.level === 'line_item' && row.lineCode != null) {
            const def = LINE_ITEMS_BY_CODE[row.lineCode]
            const mv = engine.monthly(row.lineCode)
            if (def.kind === 'fixed_amount') {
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
                        if (!Number.isNaN(n))
                          onOverridesChange(mergeFixed(overrides, row.lineCode!, n))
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
                        setTemp(String(mv))
                      }}
                    >
                      {formatCellAmount(mv)}
                    </button>
                  )}
                </div>
              )
            }
            if (def.kind === 'percentage') {
              return (
                <div className={`text-right ${readOnlyNumericClass}`}>{formatCellAmount(mv)}</div>
              )
            }
            if (def.kind === 'computed') {
              if (isComputedGrossMarginLine(row.lineCode)) {
                return (
                  <div className={`text-right ${readOnlyNumericClass}`}>
                    {formatGrossMarginPct(mv)}
                  </div>
                )
              }
              return (
                <div className={`text-right ${readOnlyNumericClass}`}>{formatCellAmount(mv)}</div>
              )
            }
          }

          if (row.level === 'role_salary' && row.role != null) {
            const monthly = engine.roleMonthlySalary(row.role)
            return (
              <div className={`text-right ${readOnlyNumericClass}`}>
                {formatCellAmount(monthly)}
              </div>
            )
          }

          if (row.level === 'role_commission' && row.lineCode != null) {
            const mv = engine.monthly(row.lineCode)
            return (
              <div className={`text-right ${readOnlyNumericClass}`}>{formatCellAmount(mv)}</div>
            )
          }

          return null
        },
      }),
      columnHelper.display({
        id: 'annual',
        header: () => <span className="text-right">Annual</span>,
        cell: (ctx) => {
          const row = ctx.row.original
          if (row.level === 'category' || row.level === 'sub_category') return null
          if (row.level === 'total') return <div>{formatAnnualCell(row)}</div>

          if (row.level === 'role_salary' && row.role != null) {
            const annual = engine.roleAnnualSalary(row.role)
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
                      if (!Number.isNaN(n))
                        onOverridesChange(mergeRoleSalary(overrides, row.role!, n))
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

          if (row.level === 'assumption' && row.assumptionCode != null) {
            const meta = ASSUMPTION_META[row.assumptionCode]
            const monthly = engine.assumption(row.assumptionCode)
            const annualVal = meta.unit === 'count' ? monthly * 12 : monthly
            return (
              <div className={`text-right ${readOnlyNumericClass}`}>
                {meta.unit === 'count'
                  ? formatCount(annualVal)
                  : meta.unit === 'percent'
                    ? `${annualVal}%`
                    : formatCellAmount(annualVal)}
              </div>
            )
          }

          if (row.level === 'line_item' && row.lineCode != null) {
            const annualVal = engine.annualLineItem(row.lineCode)
            return (
              <div className={`text-right ${readOnlyNumericClass}`}>
                {LINE_ITEMS_BY_CODE[row.lineCode].kind === 'computed' &&
                isComputedGrossMarginLine(row.lineCode)
                  ? formatGrossMarginPct(annualVal)
                  : formatCellAmount(annualVal)}
              </div>
            )
          }

          if (row.level === 'role_commission' && row.lineCode != null) {
            const monthly = engine.monthly(row.lineCode)
            return (
              <div className={`text-right ${readOnlyNumericClass}`}>
                {formatCellAmount(monthly * 12)}
              </div>
            )
          }

          return null
        },
      }),
      columnHelper.display({
        id: 'small',
        header: () => <span className="text-right">Small</span>,
        cell: (ctx) => {
          const row = ctx.row.original
          if (
            row.level !== 'assumption' &&
            row.level !== 'line_item' &&
            row.level !== 'role_salary' &&
            row.level !== 'role_commission'
          )
            return null
          if (row.small === undefined) return null
          if (row.level === 'assumption' && row.assumptionCode != null) {
            const u = ASSUMPTION_META[row.assumptionCode].unit
            return (
              <div className="text-muted-foreground text-right tabular-nums">
                {u === 'percent'
                  ? `${row.small}%`
                  : u === 'count'
                    ? formatCount(row.small)
                    : formatCellAmount(row.small)}
              </div>
            )
          }
          if (row.level === 'line_item' && row.lineCode != null) {
            const def = LINE_ITEMS_BY_CODE[row.lineCode]
            const isPct = def.kind === 'percentage'
            return (
              <div className="text-muted-foreground text-right tabular-nums">
                {isPct ? `${row.small}%` : formatCellAmount(row.small)}
              </div>
            )
          }
          if (row.level === 'role_commission' && row.lineCode != null) {
            return (
              <div className="text-muted-foreground text-right tabular-nums">{`${row.small}%`}</div>
            )
          }
          return (
            <div className="text-muted-foreground text-right tabular-nums">
              {formatCellAmount(row.small)}
            </div>
          )
        },
      }),
      columnHelper.display({
        id: 'large',
        header: () => <span className="text-right">Large</span>,
        cell: (ctx) => {
          const row = ctx.row.original
          if (
            row.level !== 'assumption' &&
            row.level !== 'line_item' &&
            row.level !== 'role_salary' &&
            row.level !== 'role_commission'
          )
            return null
          if (row.large === undefined) return null
          if (row.level === 'assumption' && row.assumptionCode != null) {
            const u = ASSUMPTION_META[row.assumptionCode].unit
            return (
              <div className="text-muted-foreground text-right tabular-nums">
                {u === 'percent'
                  ? `${row.large}%`
                  : u === 'count'
                    ? formatCount(row.large)
                    : formatCellAmount(row.large)}
              </div>
            )
          }
          if (row.level === 'line_item' && row.lineCode != null) {
            const def = LINE_ITEMS_BY_CODE[row.lineCode]
            const isPct = def.kind === 'percentage'
            return (
              <div className="text-muted-foreground text-right tabular-nums">
                {isPct ? `${row.large}%` : formatCellAmount(row.large)}
              </div>
            )
          }
          if (row.level === 'role_commission' && row.lineCode != null) {
            return (
              <div className="text-muted-foreground text-right tabular-nums">{`${row.large}%`}</div>
            )
          }
          return (
            <div className="text-muted-foreground text-right tabular-nums">
              {formatCellAmount(row.large)}
            </div>
          )
        },
      }),
      columnHelper.display({
        id: 'multi',
        header: () => <span className="text-right">Multi</span>,
        cell: (ctx) => {
          const row = ctx.row.original
          const bench = multiBenchmarkValue(row, locationCount)
          if (bench == null) return null
          if (row.level === 'assumption' && row.assumptionCode != null) {
            const u = ASSUMPTION_META[row.assumptionCode].unit
            return (
              <div className="text-muted-foreground text-right tabular-nums">
                {u === 'percent'
                  ? `${bench}%`
                  : u === 'count'
                    ? formatCount(bench)
                    : formatCellAmount(bench)}
              </div>
            )
          }
          if (row.level === 'line_item' && row.lineCode != null) {
            const def = LINE_ITEMS_BY_CODE[row.lineCode]
            const isPct = def.kind === 'percentage'
            return (
              <div className="text-muted-foreground text-right tabular-nums">
                {isPct ? `${bench}%` : formatCellAmount(bench)}
              </div>
            )
          }
          if (row.level === 'role_commission') {
            return (
              <div className="text-muted-foreground text-right tabular-nums">{`${bench}%`}</div>
            )
          }
          return (
            <div className="text-muted-foreground text-right tabular-nums">
              {formatCellAmount(bench)}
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
        dollars from that rate where applicable. Plain muted numbers are calculated totals.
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
