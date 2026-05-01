import {
  computeAcquisitionSummaryRows,
  computeValuationTableRows,
  round1,
  type ValuationEngine,
} from '@/lib/valuation/engine'
import { formatCellAmount } from '@/components/valuation/formatValuation'
import type { PnlSummaryState } from '@quiver/types'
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
  pnl: PnlSummaryState
  epaMultipliers: number[]
  onEpaMultipliersChange: (next: number[]) => void
}

export function AcquisitionSummaryTables({
  engine,
  pnl,
  epaMultipliers,
  onEpaMultipliersChange,
}: Props) {
  const annualRevenue = engine.getTotalRevenue() * 12
  const annualCogs = engine.getTotalCogs() * 12
  const opexAnnual =
    engine.getTotalPayroll() * 12 +
    engine.getTotalMarketing() * 12 +
    engine.getTotalRent() * 12 +
    engine.getOtherExpenses() * 12
  const EBITDA = annualRevenue - annualCogs - opexAnnual
  const improveRevenue = pnl.improvement.revenueDelta || 0
  const pfCogs = pnl.proForma.cogs || 0
  const pfEBITDA = annualRevenue + improveRevenue - pfCogs - opexAnnual

  const summaryRows = useMemo(() => computeAcquisitionSummaryRows(engine, pnl), [engine, pnl])

  const valuationRows = useMemo(
    () =>
      computeValuationTableRows(epaMultipliers, EBITDA, pfEBITDA, annualRevenue, improveRevenue),
    [epaMultipliers, EBITDA, pfEBITDA, annualRevenue, improveRevenue],
  )

  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [tempValue, setTempValue] = useState('')

  const formatSummaryCell = useCallback((v: number | string) => {
    if (typeof v === 'string') return v
    return formatCellAmount(v)
  }, [])

  const startEdit = useCallback((index: number, current: number) => {
    setEditingIndex(index)
    setTempValue(String(current))
  }, [])

  const saveEdit = useCallback(
    (index: number) => {
      const n = Number.parseFloat(tempValue)
      if (!Number.isNaN(n) && n > 0) {
        const next = [...epaMultipliers]
        next[index] = n
        onEpaMultipliersChange(next)
      }
      setEditingIndex(null)
      setTempValue('')
    },
    [epaMultipliers, onEpaMultipliersChange, tempValue],
  )

  const cancelEdit = useCallback(() => {
    if (editingIndex != null && tempValue.trim() !== '') {
      const n = Number.parseFloat(tempValue)
      if (!Number.isNaN(n) && n > 0) {
        const next = [...epaMultipliers]
        next[editingIndex] = n
        onEpaMultipliersChange(next)
      }
    }
    setEditingIndex(null)
    setTempValue('')
  }, [editingIndex, epaMultipliers, onEpaMultipliersChange, tempValue])

  if (annualRevenue === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Enter parameters with non-zero revenue to see summary.
      </p>
    )
  }

  return (
    <div className="flex w-full max-w-5xl flex-col gap-10">
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-40" />
              <TableHead className="text-right">Pre-Acquisition</TableHead>
              <TableHead className="text-right">COGS Savings</TableHead>
              <TableHead className="text-right">Revenue Mktg. Enh.</TableHead>
              <TableHead className="text-right">Pro Forma</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {summaryRows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{r.metric}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatSummaryCell(r.preAcquisition)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatSummaryCell(r.cogsSavings)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatSummaryCell(r.revenueMktgEnh)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatSummaryCell(r.proForma)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-right">Purchase</TableHead>
              <TableHead className="text-center" colSpan={2}>
                EBITDA Multiple
              </TableHead>
              <TableHead className="text-center" colSpan={2}>
                Revenue Multiple
              </TableHead>
            </TableRow>
            <TableRow>
              <TableHead />
              <TableHead className="text-right">Pre-Acquisition</TableHead>
              <TableHead className="text-right">Pro Forma</TableHead>
              <TableHead className="text-right">Pre-Acquisition</TableHead>
              <TableHead className="text-right">Pro Forma</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {valuationRows.map((row, index) => (
              <TableRow key={row.id}>
                <TableCell className="text-right tabular-nums">
                  {formatCellAmount(row.purchase)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {editingIndex === index ? (
                    <Input
                      className="ml-auto h-8 w-24 text-right"
                      value={tempValue}
                      autoFocus
                      onChange={(e) => {
                        const v = e.target.value
                        if (v === '' || /^[0-9]*\.?[0-9]*$/.test(v)) setTempValue(v)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit(index)
                        if (e.key === 'Escape') cancelEdit()
                      }}
                      onBlur={() => cancelEdit()}
                    />
                  ) : (
                    <button
                      type="button"
                      className="hover:bg-muted w-full rounded px-2 py-1 text-right"
                      onClick={() => startEdit(index, row.epa)}
                    >
                      {round1(row.epa).toFixed(1)}x
                    </button>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{row.epf}</TableCell>
                <TableCell className="text-right tabular-nums">{row.rpa}</TableCell>
                <TableCell className="text-right tabular-nums">{row.rpf}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground text-xs">
        Purchase price = Pre-acquisition EBITDA × multiple. RPA / RPF are implied revenue multiples.
      </p>
    </div>
  )
}
