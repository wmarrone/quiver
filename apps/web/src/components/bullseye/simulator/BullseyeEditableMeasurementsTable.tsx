import { formatBullseyeFreqLabel } from '@/components/bullseye/bullseyeTableUtils'
import {
  BULLSEYE_ALIGNED_TABLE_CLASS,
  BullseyeFrequencyColGroup,
} from '@/components/bullseye/BullseyeFrequencyColGroup'
import type {
  BullseyeComputeResponse,
  BullseyeEarFreqMap,
  BullseyeMeasurementMaps,
} from '@quiver/types'
import { Input } from '@quiver/core-ui/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

type MeasurementKey = keyof BullseyeMeasurementMaps

const MEASUREMENT_ROWS: Array<{ label: string; key: MeasurementKey }> = [
  { label: 'Audiogram', key: 'audiogram' },
  { label: 'Target REM', key: 'targetRem' },
  { label: 'Actual REM', key: 'actualRem' },
]

function formatNormalizedWeight(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return value.toFixed(3)
}

type BullseyeEditableMeasurementsTableProps = {
  frequencies: number[]
  measurements: BullseyeMeasurementMaps
  weights: Record<string, number>
  result: BullseyeComputeResponse | null
  onChange: (measurements: BullseyeMeasurementMaps) => void
  onWeightsChange: (weights: Record<string, number>) => void
}

function updateCell(
  measurements: BullseyeMeasurementMaps,
  mapKey: MeasurementKey,
  ear: 'left' | 'right',
  freq: number,
  raw: string,
): BullseyeMeasurementMaps {
  const freqKey = String(freq)
  const nextEarMap: BullseyeEarFreqMap = {
    ...measurements[mapKey],
    [ear]: { ...measurements[mapKey][ear] },
  }
  if (raw.trim() === '') {
    nextEarMap[ear][freqKey] = null
  } else {
    const n = parseFloat(raw)
    nextEarMap[ear][freqKey] = Number.isFinite(n) ? n : null
  }
  return { ...measurements, [mapKey]: nextEarMap }
}

export function BullseyeEditableMeasurementsTable({
  frequencies,
  measurements,
  weights,
  result,
  onChange,
  onWeightsChange,
}: BullseyeEditableMeasurementsTableProps) {
  return (
    <div className="overflow-x-auto">
      <h3 className="mb-2 text-sm font-semibold">Measurements</h3>
      <Table className={BULLSEYE_ALIGNED_TABLE_CLASS}>
        <BullseyeFrequencyColGroup frequencies={frequencies} />
        <TableHeader>
          <TableRow>
            <TableHead rowSpan={2} className="align-bottom" aria-hidden />
            {frequencies.map((freq) => (
              <TableHead key={freq} colSpan={2} className="border-l text-center">
                {formatBullseyeFreqLabel(freq)}
              </TableHead>
            ))}
          </TableRow>
          <TableRow>
            {frequencies.flatMap((freq) => [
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
              <TableCell className="font-medium">{row.label}</TableCell>
              {frequencies.flatMap((freq) => {
                const freqKey = String(freq)
                return (['left', 'right'] as const).map((ear) => {
                  const value = measurements[row.key][ear][freqKey]
                  return (
                    <TableCell
                      key={`${row.key}-${freq}-${ear}`}
                      className={`p-1 ${ear === 'left' ? 'border-l' : ''}`}
                    >
                      <Input
                        type="number"
                        className="h-8 text-center tabular-nums"
                        value={value ?? ''}
                        onChange={(e) =>
                          onChange(updateCell(measurements, row.key, ear, freq, e.target.value))
                        }
                      />
                    </TableCell>
                  )
                })
              })}
            </TableRow>
          ))}
          <TableRow>
            <TableCell className="font-medium">Frequency weight</TableCell>
            {frequencies.map((freq) => {
              const freqKey = String(freq)
              return (
                <TableCell key={`wt-${freq}`} colSpan={2} className="border-l p-1">
                  <Input
                    type="number"
                    step={0.1}
                    className="h-8 text-center tabular-nums"
                    value={weights[freqKey] ?? 1}
                    onChange={(e) =>
                      onWeightsChange({
                        ...weights,
                        [freqKey]: parseFloat(e.target.value) || 0,
                      })
                    }
                  />
                </TableCell>
              )
            })}
          </TableRow>
          <TableRow>
            <TableCell className="font-medium">Normalized weight</TableCell>
            {frequencies.map((freq) => {
              const freqKey = String(freq)
              return (
                <TableCell
                  key={`norm-wt-${freq}`}
                  colSpan={2}
                  className="bg-muted/40 text-muted-foreground border-l text-center tabular-nums"
                >
                  {formatNormalizedWeight(result?.perFrequency[freqKey]?.normalizedWeight)}
                </TableCell>
              )
            })}
          </TableRow>
        </TableBody>
      </Table>
    </div>
  )
}
