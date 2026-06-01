import { formatBullseyeFreqLabel } from '@/components/bullseye/bullseyeTableUtils'
import {
  BULLSEYE_ALIGNED_TABLE_CLASS,
  BullseyeFrequencyColGroup,
} from '@/components/bullseye/BullseyeFrequencyColGroup'
import {
  computeActualReigForCell,
  computeReagForCell,
  computeReugForCell,
  type ActualReigEntryMode,
  type BullseyeSimulatorState,
  type RemComponentMaps,
} from '@/components/bullseye/simulator/bullseyeSimulatorState'
import type { BullseyeComputeResponse, BullseyeEarFreqMap } from '@quiver/types'
import { Input } from '@quiver/core-ui/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { cn } from '@quiver/core-ui/lib/utils'

function formatNormalizedWeight(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return value.toFixed(3)
}

function formatComputed(value: number | null): string {
  if (value == null || Number.isNaN(value)) return '—'
  return value.toFixed(1)
}

type BullseyeEditableMeasurementsTableProps = {
  frequencies: number[]
  state: BullseyeSimulatorState
  weights: Record<string, number>
  result: BullseyeComputeResponse | null
  onStateChange: (state: BullseyeSimulatorState) => void
  onWeightsChange: (weights: Record<string, number>) => void
}

function updateEarFreqCell(
  map: BullseyeEarFreqMap,
  ear: 'left' | 'right',
  freq: number,
  raw: string,
): BullseyeEarFreqMap {
  const freqKey = String(freq)
  const nextEar = { ...map[ear], [freqKey]: parseCell(raw) }
  return { ...map, [ear]: nextEar }
}

function updateComponentCell(
  components: RemComponentMaps,
  key: keyof RemComponentMaps,
  ear: 'left' | 'right',
  freq: number,
  raw: string,
): RemComponentMaps {
  return {
    ...components,
    [key]: updateEarFreqCell(components[key], ear, freq, raw),
  }
}

function parseCell(raw: string): number | null {
  if (raw.trim() === '') return null
  const n = parseFloat(raw)
  return Number.isFinite(n) ? n : null
}

type RowDef = {
  label: string
  readOnly?: boolean
  computed?: boolean
  getValue: (state: BullseyeSimulatorState, ear: 'left' | 'right', freqKey: string) => number | null
  onChange?: (
    state: BullseyeSimulatorState,
    ear: 'left' | 'right',
    freq: number,
    raw: string,
  ) => BullseyeSimulatorState
}

function rowsForMode(mode: ActualReigEntryMode): RowDef[] {
  const audiogramRow: RowDef = {
    label: 'Audiogram (dB HL)',
    getValue: (s, ear, freqKey) => s.audiogram[ear][freqKey],
    onChange: (s, ear, freq, raw) => ({
      ...s,
      audiogram: updateEarFreqCell(s.audiogram, ear, freq, raw),
    }),
  }

  const targetRow: RowDef = {
    label: 'Target Gain (NAL-NL2 REIG) (dB)',
    getValue: (s, ear, freqKey) => s.targetReig[ear][freqKey],
    onChange: (s, ear, freq, raw) => ({
      ...s,
      targetReig: updateEarFreqCell(s.targetReig, ear, freq, raw),
    }),
  }

  if (mode === 'direct') {
    return [
      audiogramRow,
      targetRow,
      {
        label: 'Actual REIG (dB)',
        getValue: (s, ear, freqKey) => s.actualReig[ear][freqKey],
        onChange: (s, ear, freq, raw) => ({
          ...s,
          actualReig: updateEarFreqCell(s.actualReig, ear, freq, raw),
        }),
      },
    ]
  }

  const componentRow = (label: string, key: keyof RemComponentMaps): RowDef => ({
    label,
    getValue: (s, ear, freqKey) => s.remComponents[key][ear][freqKey],
    onChange: (s, ear, freq, raw) => ({
      ...s,
      remComponents: updateComponentCell(s.remComponents, key, ear, freq, raw),
    }),
  })

  return [
    audiogramRow,
    targetRow,
    componentRow('Unaided Input (dB SPL)', 'unaidedInput'),
    componentRow('Unaided Output (dB SPL)', 'unaidedOutput'),
    {
      label: 'REUG Gain (dB)',
      readOnly: true,
      computed: true,
      getValue: (s, ear, freqKey) => computeReugForCell(s.remComponents, ear, freqKey),
    },
    componentRow('Aided Input (dB SPL)', 'aidedInput'),
    componentRow('Aided Output (dB SPL)', 'aidedOutput'),
    {
      label: 'REAG Gain (dB)',
      readOnly: true,
      computed: true,
      getValue: (s, ear, freqKey) => computeReagForCell(s.remComponents, ear, freqKey),
    },
    {
      label: 'Actual REIG (dB)',
      readOnly: true,
      computed: true,
      getValue: (s, ear, freqKey) => computeActualReigForCell(s, ear, freqKey),
    },
  ]
}

export function BullseyeEditableMeasurementsTable({
  frequencies,
  state,
  weights,
  result,
  onStateChange,
  onWeightsChange,
}: BullseyeEditableMeasurementsTableProps) {
  const rows = rowsForMode(state.actualReigEntryMode)

  return (
    <div className="overflow-x-auto">
      <h3 className="mb-2 text-sm font-semibold">Measurements</h3>
      <p className="text-muted-foreground mb-2 text-xs">
        REIG at 65 dB SPL presentation level. Target and actual values are in dB gain (REIG).
      </p>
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
          {rows.map((row) => (
            <TableRow key={row.label}>
              <TableCell className="font-medium">{row.label}</TableCell>
              {frequencies.flatMap((freq) => {
                const freqKey = String(freq)
                return (['left', 'right'] as const).map((ear) => {
                  const value = row.getValue(state, ear, freqKey)
                  const readOnly = row.readOnly === true
                  return (
                    <TableCell
                      key={`${row.label}-${freq}-${ear}`}
                      className={cn('p-1', ear === 'left' && 'border-l')}
                    >
                      {readOnly ? (
                        <div
                          className={cn(
                            'flex h-8 items-center justify-center text-sm tabular-nums',
                            row.computed && 'bg-muted/40 text-muted-foreground',
                          )}
                        >
                          {formatComputed(value)}
                        </div>
                      ) : (
                        <Input
                          type="number"
                          className="h-8 text-center tabular-nums"
                          value={value ?? ''}
                          onChange={(e) => {
                            if (row.onChange == null) return
                            onStateChange(row.onChange(state, ear, freq, e.target.value))
                          }}
                        />
                      )}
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
