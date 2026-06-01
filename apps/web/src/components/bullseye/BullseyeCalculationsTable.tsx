import type { ReactNode } from 'react'
import { Fragment } from 'react'
import { BullseyeSignBadge } from '@/components/bullseye/BullseyeSignBadge'
import {
  BULLSEYE_EAR_ORDER,
  BullseyeEarSubtableCaption,
  BullseyeRotatedEarHeadingCell,
  BullseyeSplitEarGrid,
  BullseyeStackedFrequencyHeaderRow,
  BullseyeTableCardHeader,
  earGroupDataCellClassName,
  earGroupMetricCellClassName,
} from '@/components/bullseye/BullseyeEarTableLayout'
import {
  BULLSEYE_ALIGNED_TABLE_CLASS,
  BullseyeStackedEarColGroup,
} from '@/components/bullseye/BullseyeFrequencyColGroup'
import type {
  BullseyeBandId,
  BullseyeComputeResponse,
  BullseyeEarCalc,
  BullseyeEarSide,
} from '@quiver/types'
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
  splitByEar?: boolean
  onSplitByEarChange?: (value: boolean) => void
  showHeader?: boolean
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

function CalculationMetricRows({
  ear,
  frequencies,
  result,
  showEarGroupBorder = true,
}: {
  ear: BullseyeEarSide
  frequencies: number[]
  result: BullseyeComputeResponse
  showEarGroupBorder?: boolean
}) {
  return (
    <>
      {CALCULATION_ROWS.map((row, rowIndex) => (
        <TableRow key={`${ear}-${row.label}`}>
          {rowIndex === 0 ? (
            <BullseyeRotatedEarHeadingCell
              ear={ear}
              rowSpan={CALCULATION_ROWS.length}
              showEarGroupBorder={showEarGroupBorder}
            />
          ) : null}
          <TableCell
            className={cn(
              'font-medium',
              earGroupMetricCellClassName({
                rowIndex,
                rowCount: CALCULATION_ROWS.length,
                enabled: showEarGroupBorder,
              }),
            )}
          >
            {row.label}
          </TableCell>
          {frequencies.map((freq, index) => {
            const freqKey = String(freq)
            const perFreq = result.perFrequency[freqKey]
            return (
              <TableCell
                key={`${row.label}-${freq}`}
                className={earGroupDataCellClassName({
                  rowIndex,
                  rowCount: CALCULATION_ROWS.length,
                  freqIndex: index,
                  freqCount: frequencies.length,
                  enabled: showEarGroupBorder,
                  className: cn(
                    'text-center',
                    row.label !== 'Sign' && 'tabular-nums',
                    index === 0 && 'border-l',
                  ),
                })}
              >
                {row.render(
                  perFreq?.[ear] ?? { diff: null, absError: null, wtError: null, sign: null },
                )}
              </TableCell>
            )
          })}
        </TableRow>
      ))}
    </>
  )
}

function SingleEarCalculationsTable({
  ear,
  frequencies,
  result,
}: {
  ear: BullseyeEarSide
  frequencies: number[]
  result: BullseyeComputeResponse
}) {
  return (
    <div className="overflow-x-auto">
      <BullseyeEarSubtableCaption ear={ear} />
      <Table className={BULLSEYE_ALIGNED_TABLE_CLASS}>
        <BullseyeStackedEarColGroup frequencies={frequencies} />
        <TableHeader>
          <BullseyeStackedFrequencyHeaderRow frequencies={frequencies} />
        </TableHeader>
        <TableBody>
          <CalculationMetricRows
            ear={ear}
            frequencies={frequencies}
            result={result}
            showEarGroupBorder={false}
          />
        </TableBody>
      </Table>
    </div>
  )
}

function StackedCalculationsTable({
  frequencies,
  result,
}: {
  frequencies: number[]
  result: BullseyeComputeResponse
}) {
  return (
    <div className="overflow-x-auto">
      <Table className={BULLSEYE_ALIGNED_TABLE_CLASS}>
        <BullseyeStackedEarColGroup frequencies={frequencies} />
        <TableHeader>
          <BullseyeStackedFrequencyHeaderRow frequencies={frequencies} />
        </TableHeader>
        <TableBody>
          {BULLSEYE_EAR_ORDER.map((ear) => (
            <Fragment key={ear}>
              <CalculationMetricRows ear={ear} frequencies={frequencies} result={result} />
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export function BullseyeCalculationsTable({
  result,
  splitByEar = false,
  onSplitByEarChange,
  showHeader = true,
}: BullseyeCalculationsTableProps) {
  const frequencies = result.frequencies

  return (
    <div className="space-y-6">
      <div>
        {showHeader ? (
          <BullseyeTableCardHeader
            title="Calculations"
            splitByEar={onSplitByEarChange != null ? splitByEar : undefined}
            onSplitByEarChange={onSplitByEarChange}
            splitToggleId="bullseye-calculations-split-by-ear"
          />
        ) : (
          <h3 className="mb-2 text-sm font-semibold">Calculations</h3>
        )}

        {splitByEar ? (
          <BullseyeSplitEarGrid>
            {BULLSEYE_EAR_ORDER.map((ear) => (
              <SingleEarCalculationsTable
                key={ear}
                ear={ear}
                frequencies={frequencies}
                result={result}
              />
            ))}
          </BullseyeSplitEarGrid>
        ) : (
          <StackedCalculationsTable frequencies={frequencies} result={result} />
        )}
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
