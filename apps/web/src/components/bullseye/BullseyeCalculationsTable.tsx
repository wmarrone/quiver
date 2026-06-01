import type { ReactNode } from 'react'
import { BullseyeSignBadge } from '@/components/bullseye/BullseyeSignBadge'
import { formatBullseyeFreqLabel } from '@/components/bullseye/bullseyeTableUtils'
import {
  BULLSEYE_ALIGNED_TABLE_CLASS,
  BullseyeFrequencyColGroup,
} from '@/components/bullseye/BullseyeFrequencyColGroup'
import type { BullseyeBandId, BullseyeComputeResponse, BullseyeEarCalc } from '@quiver/types'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { cn } from '@quiver/core-ui/lib/utils'

function formatCell(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return value.toFixed(1)
}

function formatSign(sign: string | null | undefined): ReactNode {
  return <BullseyeSignBadge sign={sign as 'over' | 'under' | 'perfect' | null | undefined} />
}

type BullseyeCalculationsTableProps = {
  result: BullseyeComputeResponse
}

const BAND_ORDER: BullseyeBandId[] = ['low', 'mid', 'high']

const CALCULATION_ROWS: Array<{
  label: string
  render: (calc: BullseyeEarCalc) => ReactNode
}> = [
  { label: 'REIG delta', render: (calc) => formatCell(calc.diff) },
  { label: 'Abs error', render: (calc) => formatCell(calc.absError) },
  { label: 'Wt error', render: (calc) => formatCell(calc.wtError) },
  { label: 'Sign', render: (calc) => formatSign(calc.sign) },
]

export function BullseyeCalculationsTable({ result }: BullseyeCalculationsTableProps) {
  return (
    <div className="space-y-6">
      <div className="overflow-x-auto">
        <h3 className="mb-2 text-sm font-semibold">Calculations</h3>
        <Table className={BULLSEYE_ALIGNED_TABLE_CLASS}>
          <BullseyeFrequencyColGroup frequencies={result.frequencies} />
          <TableHeader>
            <TableRow>
              <TableHead rowSpan={2} className="align-bottom" aria-hidden />
              {result.frequencies.map((freq) => (
                <TableHead key={freq} colSpan={2} className="border-l text-center">
                  {formatBullseyeFreqLabel(freq)}
                </TableHead>
              ))}
            </TableRow>
            <TableRow>
              {result.frequencies.flatMap((freq) => [
                <TableHead key={`${freq}-l`} className="border-l text-center text-xs">
                  L
                </TableHead>,
                <TableHead key={`${freq}-r`} className="text-center text-xs">
                  R
                </TableHead>,
              ])}
            </TableRow>
          </TableHeader>
          <TableBody>
            {CALCULATION_ROWS.map((row) => (
              <TableRow key={row.label}>
                <TableCell className="font-medium">{row.label}</TableCell>
                {result.frequencies.flatMap((freq) => {
                  const freqKey = String(freq)
                  const perFreq = result.perFrequency[freqKey]
                  return (['left', 'right'] as const).map((ear) => (
                    <TableCell
                      key={`${row.label}-${freq}-${ear}`}
                      className={cn(
                        'text-center',
                        row.label !== 'Sign' && 'tabular-nums',
                        ear === 'left' && 'border-l',
                      )}
                    >
                      {row.render(
                        perFreq?.[ear] ?? { diff: null, absError: null, wtError: null, sign: null },
                      )}
                    </TableCell>
                  ))
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="overflow-x-auto">
        <h3 className="mb-2 text-sm font-semibold">Band summaries</h3>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Band</TableHead>
              <TableHead className="text-right">Total over</TableHead>
              <TableHead className="text-right">Total under</TableHead>
              <TableHead className="text-right">Total error</TableHead>
              <TableHead>Selected error</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {BAND_ORDER.map((bandId) => {
              const band = result.bands[bandId]
              const highlighted = result.highlight.bandId === bandId
              return (
                <TableRow key={bandId} className={cn(highlighted && 'bg-muted/60 font-medium')}>
                  <TableCell>
                    {band.name} ({band.minHz}–{band.maxHz} Hz)
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{band.over.toFixed(1)}</TableCell>
                  <TableCell className="text-right tabular-nums">{band.under.toFixed(1)}</TableCell>
                  <TableCell className="text-right tabular-nums">{band.total.toFixed(1)}</TableCell>
                  <TableCell>
                    {band.selectedError != null ? (
                      <BullseyeSignBadge sign={band.selectedError} />
                    ) : (
                      '—'
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
