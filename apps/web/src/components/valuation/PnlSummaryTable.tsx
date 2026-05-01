import { formatCellAmount } from '@/components/valuation/formatValuation'
import { applyPnlSummaryEdit, type PnlSummaryEditableKind } from '@/lib/valuation/pnlSummary'
import type { ValuationEngine } from '@/lib/valuation/engine'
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
  onPnlChange: (next: PnlSummaryState) => void
}

type RowKind =
  | 'revenue'
  | 'cogs'
  | 'gross_profit'
  | 'payroll'
  | 'marketing'
  | 'rent'
  | 'other_opex'
  | 'ebitda'
  | 'margin'
  | 'revenue_improvement_pct'
  | 'pct_section_header'
  | 'cogs_pct'
  | 'payroll_pct'
  | 'marketing_pct'
  | 'rent_pct'
  | 'other_opex_pct'

type Row = {
  kind: RowKind
  metric: string
  preacq: number | string
  improve: number | string
  proForma: number | string
}

/** Rows whose Improvement cell is an editable dollar delta. */
const IMPROVE_EDITABLE: Partial<Record<RowKind, PnlSummaryEditableKind>> = {
  revenue: 'revenue_delta',
  payroll: 'payroll_savings',
  marketing: 'marketing_savings',
  rent: 'rent_savings',
  other_opex: 'other_opex_savings',
}

/** Rows whose Pro Forma cell is editable (dollar for cogs, percent for pct rows). */
const PROFORMA_EDITABLE: Partial<Record<RowKind, PnlSummaryEditableKind>> = {
  cogs: 'pro_forma_cogs',
  revenue_improvement_pct: 'revenue_improvement_pct',
  cogs_pct: 'cogs_pct',
}

/** Rows that format their Pro Forma / Pre-Acquisition cells as percent (with 1 decimal). */
const PCT_ROW_KINDS = new Set<RowKind>([
  'margin',
  'revenue_improvement_pct',
  'cogs_pct',
  'payroll_pct',
  'marketing_pct',
  'rent_pct',
  'other_opex_pct',
])

function roundPct1(n: number): string {
  return `${Math.round(n * 10) / 10}%`
}

function formatNumericCell(kind: RowKind, v: number): string {
  return PCT_ROW_KINDS.has(kind) ? roundPct1(v) : formatCellAmount(v)
}

export function PnlSummaryTable({ engine, pnl, onPnlChange }: Props) {
  const annualRevenue = engine.getTotalRevenue() * 12
  const annualCogs = engine.getTotalCogs() * 12
  const annualPayroll = engine.getTotalPayroll() * 12
  const annualMarketing = engine.getTotalMarketing() * 12
  const annualRent = engine.getTotalRent() * 12
  const annualOtherExpenses = engine.getOtherExpenses() * 12

  const [editingKind, setEditingKind] = useState<RowKind | null>(null)
  const [editingField, setEditingField] = useState<'improve' | 'proForma' | null>(null)
  const [tempValue, setTempValue] = useState('')

  const rows: Row[] = useMemo(() => {
    if (annualRevenue === 0) return []
    const revDelta = pnl.improvement.revenueDelta || 0
    const pfRevenue = annualRevenue + revDelta
    const pfCogs = pnl.proForma.cogs || 0
    const improveCogs = pfCogs - annualCogs
    const EBITDA =
      annualRevenue -
      annualCogs -
      (annualPayroll + annualMarketing + annualRent + annualOtherExpenses)
    const pfEBITDA =
      pfRevenue - pfCogs - (annualPayroll + annualMarketing + annualRent + annualOtherExpenses)

    const pPay = pnl.improvement.payrollSavings || 0
    const pMkt = pnl.improvement.marketingSavings || 0
    const pRent = pnl.improvement.rentSavings || 0
    const pOther = pnl.improvement.otherOpexSavings || 0

    return [
      {
        kind: 'revenue',
        metric: 'Revenue',
        preacq: annualRevenue,
        improve: revDelta,
        proForma: annualRevenue + revDelta,
      },
      {
        kind: 'cogs',
        metric: 'Cost of Goods Sold',
        preacq: annualCogs,
        improve: improveCogs,
        proForma: pfCogs,
      },
      {
        kind: 'gross_profit',
        metric: 'Gross Profit',
        preacq: annualRevenue - annualCogs,
        improve: revDelta - improveCogs,
        proForma: pfRevenue - pfCogs,
      },
      {
        kind: 'payroll',
        metric: 'Payroll',
        preacq: annualPayroll,
        improve: pPay,
        proForma: annualPayroll + pPay,
      },
      {
        kind: 'marketing',
        metric: 'Marketing',
        preacq: annualMarketing,
        improve: pMkt,
        proForma: annualMarketing + pMkt,
      },
      {
        kind: 'rent',
        metric: 'Rent',
        preacq: annualRent,
        improve: pRent,
        proForma: annualRent + pRent,
      },
      {
        kind: 'other_opex',
        metric: 'Other',
        preacq: annualOtherExpenses,
        improve: pOther,
        proForma: annualOtherExpenses + pOther,
      },
      {
        kind: 'ebitda',
        metric: 'EBITDA',
        preacq: EBITDA,
        improve: revDelta - improveCogs - pPay - pMkt - pRent - pOther,
        proForma: EBITDA + revDelta - improveCogs - pPay - pMkt - pRent - pOther,
      },
      {
        kind: 'margin',
        metric: 'Margin',
        preacq: (EBITDA / annualRevenue) * 100,
        improve: '',
        proForma: (pfEBITDA / pfRevenue) * 100,
      },
      {
        kind: 'revenue_improvement_pct',
        metric: 'Revenue improvement',
        preacq: '',
        improve: '',
        proForma: pnl.improvement.revenueImprovementPct,
      },
      { kind: 'pct_section_header', metric: 'Revenue (%):', preacq: '', improve: '', proForma: '' },
      {
        kind: 'cogs_pct',
        metric: 'Cost of Goods Sold',
        preacq: (annualCogs / annualRevenue) * 100,
        improve: '',
        proForma: pnl.proForma.cogsPct,
      },
      {
        kind: 'payroll_pct',
        metric: 'Payroll',
        preacq: (annualPayroll / annualRevenue) * 100,
        improve: '',
        proForma: (annualPayroll / pfRevenue) * 100,
      },
      {
        kind: 'marketing_pct',
        metric: 'Marketing',
        preacq: (annualMarketing / annualRevenue) * 100,
        improve: '',
        proForma: (annualMarketing / pfRevenue) * 100,
      },
      {
        kind: 'rent_pct',
        metric: 'Rent',
        preacq: (annualRent / annualRevenue) * 100,
        improve: '',
        proForma: (annualRent / pfRevenue) * 100,
      },
      {
        kind: 'other_opex_pct',
        metric: 'Other',
        preacq: (annualOtherExpenses / annualRevenue) * 100,
        improve: '',
        proForma: (annualOtherExpenses / pfRevenue) * 100,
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

  const startEdit = useCallback(
    (kind: RowKind, field: 'improve' | 'proForma', current: number | string) => {
      setEditingKind(kind)
      setEditingField(field)
      setTempValue(String(current))
    },
    [],
  )

  const saveEdit = useCallback(() => {
    if (editingKind != null) {
      const editable =
        editingField === 'improve'
          ? IMPROVE_EDITABLE[editingKind]
          : editingField === 'proForma'
            ? PROFORMA_EDITABLE[editingKind]
            : undefined
      if (editable != null) {
        const n = Number.parseFloat(tempValue)
        if (!Number.isNaN(n)) {
          onPnlChange(applyPnlSummaryEdit(pnl, editable, n, annualRevenue))
        }
      }
    }
    setEditingKind(null)
    setEditingField(null)
    setTempValue('')
  }, [annualRevenue, editingField, editingKind, onPnlChange, pnl, tempValue])

  const cancelEdit = useCallback(() => {
    if (editingKind != null && tempValue.trim() !== '') {
      saveEdit()
      return
    }
    setEditingKind(null)
    setEditingField(null)
    setTempValue('')
  }, [editingKind, saveEdit, tempValue])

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
          {rows.map((r) => {
            const improveEditable = IMPROVE_EDITABLE[r.kind] != null
            const proformaEditable = PROFORMA_EDITABLE[r.kind] != null
            const isEditingImprove = editingKind === r.kind && editingField === 'improve'
            const isEditingProforma = editingKind === r.kind && editingField === 'proForma'

            return (
              <TableRow key={r.kind}>
                <TableCell className="font-medium">{r.metric}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {typeof r.preacq === 'number' ? formatNumericCell(r.kind, r.preacq) : r.preacq}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {improveEditable ? (
                    isEditingImprove ? (
                      <Input
                        className="ml-auto h-8 w-32 text-right"
                        value={tempValue}
                        autoFocus
                        onChange={(e) => setTempValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveEdit()
                          if (e.key === 'Escape') cancelEdit()
                        }}
                        onBlur={() => cancelEdit()}
                      />
                    ) : (
                      <button
                        type="button"
                        className="hover:bg-muted w-full rounded px-2 py-1 text-right"
                        onClick={() => startEdit(r.kind, 'improve', r.improve as number)}
                      >
                        {formatCellAmount(r.improve as number)}
                      </button>
                    )
                  ) : typeof r.improve === 'number' ? (
                    formatNumericCell(r.kind, r.improve)
                  ) : (
                    r.improve
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {proformaEditable ? (
                    isEditingProforma ? (
                      <Input
                        className="ml-auto h-8 w-32 text-right"
                        value={tempValue}
                        autoFocus
                        onChange={(e) => setTempValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveEdit()
                          if (e.key === 'Escape') cancelEdit()
                        }}
                        onBlur={() => cancelEdit()}
                      />
                    ) : (
                      <button
                        type="button"
                        className="hover:bg-muted w-full rounded px-2 py-1 text-right"
                        onClick={() => startEdit(r.kind, 'proForma', r.proForma as number)}
                      >
                        {formatNumericCell(r.kind, r.proForma as number)}
                      </button>
                    )
                  ) : typeof r.proForma === 'number' ? (
                    formatNumericCell(r.kind, r.proForma)
                  ) : (
                    r.proForma
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
