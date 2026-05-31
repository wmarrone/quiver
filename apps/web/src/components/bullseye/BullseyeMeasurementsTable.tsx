import { formatBullseyeFreqLabel } from '@/components/bullseye/bullseyeTableUtils'
import {
  BULLSEYE_ALIGNED_TABLE_CLASS,
  BullseyeFrequencyColGroup,
} from '@/components/bullseye/BullseyeFrequencyColGroup'
import type { BullseyeComputeResponse, BullseyeMeasurementMaps } from '@quiver/types'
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

function formatNormalizedWeight(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return value.toFixed(3)
}

type BullseyeMeasurementsTableProps = {
  result: BullseyeComputeResponse
}

const MEASUREMENT_ROWS: Array<{
  label: string | ((result: BullseyeComputeResponse) => string)
  key: keyof BullseyeMeasurementMaps
}> = [
  { label: 'Audiogram', key: 'audiogram' },
  {
    label: (result) => (result.targetRemUnit === 'gain' ? 'Target REIG (dB)' : 'Target SPL (dB)'),
    key: 'targetRem',
  },
  {
    label: (result) =>
      result.targetRemUnit === 'gain' ? 'Actual insertion (dB)' : 'Actual REM SPL (dB)',
    key: 'actualRem',
  },
]

export function BullseyeMeasurementsTable({ result }: BullseyeMeasurementsTableProps) {
  const levelNote =
    result.inputLevelDbSpl != null
      ? `REM values at ${result.inputLevelDbSpl} dB SPL presentation level.`
      : null

  return (
    <div className="overflow-x-auto">
      <h3 className="mb-2 text-sm font-semibold">Measurements</h3>
      {levelNote != null ? <p className="text-muted-foreground mb-2 text-xs">{levelNote}</p> : null}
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
          {MEASUREMENT_ROWS.map((row) => (
            <TableRow key={row.key}>
              <TableCell className="font-medium">
                {typeof row.label === 'function' ? row.label(result) : row.label}
              </TableCell>
              {result.frequencies.flatMap((freq) => {
                const freqKey = String(freq)
                return (['left', 'right'] as const).map((ear) => (
                  <TableCell
                    key={`${row.key}-${freq}-${ear}`}
                    className={cn('text-center tabular-nums', ear === 'left' && 'border-l')}
                  >
                    {formatCell(result.measurements[row.key][ear][freqKey])}
                  </TableCell>
                ))
              })}
            </TableRow>
          ))}
          <TableRow>
            <TableCell className="font-medium">Normalized weight</TableCell>
            {result.frequencies.map((freq) => (
              <TableCell
                key={freq}
                colSpan={2}
                className="bg-muted/40 text-muted-foreground border-l text-center tabular-nums"
              >
                {formatNormalizedWeight(result.perFrequency[String(freq)]?.normalizedWeight)}
              </TableCell>
            ))}
          </TableRow>
        </TableBody>
      </Table>
    </div>
  )
}
