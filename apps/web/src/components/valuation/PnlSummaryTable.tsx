import { round2, type ValuationEngine } from '@/lib/valuation/engine'
import { formatCellAmount } from '@/components/valuation/formatValuation'
import type { PnlSummaryDeltas } from '@quiver/types'
import { Input } from '@quiver/core-ui/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { useCallback, useMemo, useState } from 'react'

type Props = {
  engine: ValuationEngine
  pnl: PnlSummaryDeltas
  onPnlChange: (next: PnlSummaryDeltas) => void
}

function roundPct1(n: number): string {
  return `${Math.round(n * 10) / 10}%`
}

function applyPnlEdit(
  prev: PnlSummaryDeltas,
  rowId: number,
  newValue: number,
  annualRevenue: number,
): PnlSummaryDeltas {
  const next: PnlSummaryDeltas = { ...prev, [rowId]: newValue }
  if (rowId === 2) {
    next[12] = round2((newValue / (annualRevenue + next[1])) * 100)
  } else if (rowId === 1) {
    next[10] = round2((newValue / annualRevenue) * 100)
  } else if (rowId === 10) {
    const new1 = round2((newValue * annualRevenue) / 100)
    next[1] = new1
    next[2] = round2((next[12] * (annualRevenue + new1)) / 100)
  } else if (rowId === 12) {
    next[2] = round2((newValue * (annualRevenue + next[1])) / 100)
  }
  return next
}

export function PnlSummaryTable({ engine, pnl, onPnlChange }: Props) {
  const annualRevenue = engine.getTotalRevenue() * 12
  const annualCogs = engine.getTotalCogs() * 12
  const annualPayroll = engine.getTotalPayroll() * 12
  const annualMarketing = engine.getTotalMarketing() * 12
  const annualRent = engine.getTotalRent() * 12
  const annualOtherExpenses = engine.getOtherExpenses() * 12

  const [editingRowId, setEditingRowId] = useState<number | null>(null)
  const [tempValue, setTempValue] = useState('')

  const rows = useMemo(() => {
    if (annualRevenue === 0) return []
    const pfRevenue = annualRevenue + pnl[1]
    const improveCogs = pnl[2] - annualCogs
    const EBITDA =
      annualRevenue -
      annualCogs -
      (annualPayroll + annualMarketing + annualRent + annualOtherExpenses)
    const pfEBITDA =
      pfRevenue - pnl[2] - (annualPayroll + annualMarketing + annualRent + annualOtherExpenses)

    return [
      {
        id: 1,
        metric: 'Revenue',
        preacq: annualRevenue,
        improve: pnl[1] || 0,
        proForma: annualRevenue + pnl[1],
      },
      {
        id: 2,
        metric: 'Cost of Goods Sold',
        preacq: annualCogs,
        improve: improveCogs,
        proForma: pnl[2] || 0,
      },
      {
        id: 3,
        metric: 'Gross Profit',
        preacq: annualRevenue - annualCogs,
        improve: (pnl[1] || 0) - improveCogs,
        proForma: pfRevenue - pnl[2],
      },
      {
        id: 4,
        metric: 'Payroll',
        preacq: annualPayroll,
        improve: pnl[4] || 0,
        proForma: annualPayroll + (pnl[4] || 0),
      },
      {
        id: 5,
        metric: 'Marketing',
        preacq: annualMarketing,
        improve: pnl[5] || 0,
        proForma: annualMarketing + (pnl[5] || 0),
      },
      {
        id: 6,
        metric: 'Rent',
        preacq: annualRent,
        improve: pnl[6] || 0,
        proForma: annualRent + (pnl[6] || 0),
      },
      {
        id: 7,
        metric: 'Other',
        preacq: annualOtherExpenses,
        improve: pnl[7] || 0,
        proForma: annualOtherExpenses + (pnl[7] || 0),
      },
      {
        id: 8,
        metric: 'EBITDA',
        preacq: EBITDA,
        improve:
          (pnl[1] || 0) -
          improveCogs -
          (pnl[4] || 0) -
          (pnl[5] || 0) -
          (pnl[6] || 0) -
          (pnl[7] || 0),
        proForma:
          EBITDA +
          (pnl[1] || 0) -
          improveCogs -
          (pnl[4] || 0) -
          (pnl[5] || 0) -
          (pnl[6] || 0) -
          (pnl[7] || 0),
      },
      {
        id: 9,
        metric: 'Margin',
        preacq: roundPct1((EBITDA / annualRevenue) * 100),
        improve: '',
        proForma: roundPct1((pfEBITDA / pfRevenue) * 100),
      },
      { id: 10, metric: 'Revenue improvement', preacq: '', improve: '', proForma: pnl[10] },
      { id: 11, metric: 'Revenue (%):', preacq: '', improve: '', proForma: '' },
      {
        id: 12,
        metric: 'Cost of Goods Sold',
        preacq: roundPct1((annualCogs / annualRevenue) * 100),
        improve: '',
        proForma: pnl[12],
      },
      {
        id: 13,
        metric: 'Payroll',
        preacq: roundPct1((annualPayroll / annualRevenue) * 100),
        improve: '',
        proForma: roundPct1((annualPayroll / pfRevenue) * 100),
      },
      {
        id: 14,
        metric: 'Marketing',
        preacq: roundPct1((annualMarketing / annualRevenue) * 100),
        improve: '',
        proForma: roundPct1((annualMarketing / pfRevenue) * 100),
      },
      {
        id: 15,
        metric: 'Rent',
        preacq: roundPct1((annualRent / annualRevenue) * 100),
        improve: '',
        proForma: roundPct1((annualRent / pfRevenue) * 100),
      },
      {
        id: 16,
        metric: 'Other',
        preacq: roundPct1((annualOtherExpenses / annualRevenue) * 100),
        improve: '',
        proForma: roundPct1((annualOtherExpenses / pfRevenue) * 100),
      },
    ]
  }, [
    annualCogs,
    annualMarketing,
    annualOtherExpenses,
    annualPayroll,
    annualRent,
    annualRevenue,
    pnl,
  ])

  const startEdit = useCallback((rowId: number, current: number | string) => {
    setEditingRowId(rowId)
    setTempValue(String(current))
  }, [])

  const saveEdit = useCallback(
    (rowId: number) => {
      const newValue = Number.parseFloat(tempValue)
      if (!Number.isNaN(newValue)) {
        onPnlChange(applyPnlEdit(pnl, rowId, newValue, annualRevenue))
      }
      setEditingRowId(null)
      setTempValue('')
    },
    [annualRevenue, onPnlChange, pnl, tempValue],
  )

  const cancelEdit = useCallback(() => {
    if (editingRowId != null && tempValue.trim() !== '') {
      const newValue = Number.parseFloat(tempValue)
      if (!Number.isNaN(newValue)) {
        onPnlChange(applyPnlEdit(pnl, editingRowId, newValue, annualRevenue))
      }
    }
    setEditingRowId(null)
    setTempValue('')
  }, [annualRevenue, editingRowId, onPnlChange, pnl, tempValue])

  const isImproveEditable = (id: number) => [1, 4, 5, 6, 7].includes(id)
  const isProformaEditable = (id: number) => [2, 10, 12].includes(id)

  if (annualRevenue === 0) {
    return <p className="text-muted-foreground text-sm">No revenue to summarize.</p>
  }

  return (
    <div className="max-w-5xl overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-48" />
            <TableHead className="text-right">Pre-Acquisition</TableHead>
            <TableHead className="text-right">Improvement</TableHead>
            <TableHead className="text-right">Pro Forma</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="font-medium">{r.metric}</TableCell>
              <TableCell className="text-right tabular-nums">
                {typeof r.preacq === 'number' ? formatCellAmount(r.preacq) : r.preacq}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {isImproveEditable(r.id) ? (
                  editingRowId === r.id ? (
                    <Input
                      className="ml-auto h-8 w-32 text-right"
                      value={tempValue}
                      autoFocus
                      onChange={(e) => setTempValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit(r.id)
                        if (e.key === 'Escape') cancelEdit()
                      }}
                      onBlur={() => cancelEdit()}
                    />
                  ) : (
                    <button
                      type="button"
                      className="hover:bg-muted w-full rounded px-2 py-1 text-right"
                      onClick={() => startEdit(r.id, r.improve as number)}
                    >
                      {formatCellAmount(r.improve as number)}
                    </button>
                  )
                ) : typeof r.improve === 'number' ? (
                  formatCellAmount(r.improve)
                ) : (
                  r.improve
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {isProformaEditable(r.id) ? (
                  editingRowId === r.id ? (
                    <Input
                      className="ml-auto h-8 w-32 text-right"
                      value={tempValue}
                      autoFocus
                      onChange={(e) => setTempValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit(r.id)
                        if (e.key === 'Escape') cancelEdit()
                      }}
                      onBlur={() => cancelEdit()}
                    />
                  ) : (
                    <button
                      type="button"
                      className="hover:bg-muted w-full rounded px-2 py-1 text-right"
                      onClick={() => startEdit(r.id, r.proForma as number)}
                    >
                      {r.id === 10 || r.id === 12
                        ? roundPct1(r.proForma as number)
                        : formatCellAmount(r.proForma as number)}
                    </button>
                  )
                ) : typeof r.proForma === 'number' ? (
                  r.id === 10 || r.id === 12 ? (
                    roundPct1(r.proForma)
                  ) : (
                    formatCellAmount(r.proForma)
                  )
                ) : (
                  r.proForma
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
