import {
  BULLSEYE_TARGET_GAIN_LABEL,
  BULLSEYE_TARGET_GAIN_TOOLTIP,
  BullseyeMetricRowLabel,
} from '@/components/bullseye/BullseyeMetricRowLabel'
import {
  BULLSEYE_EAR_ORDER,
  BullseyeEarHeadingSpacerCell,
  BullseyeEarSubtableCaption,
  BullseyeRotatedEarHeadingCell,
  BullseyeSplitEarGrid,
  BullseyeStackedFrequencyHeaderRow,
  BullseyeTableCardHeader,
  earGroupDataCellClassName,
  earGroupMetricCellClassName,
} from '@/components/bullseye/BullseyeEarTableLayout'
import {
  computeActualReigForCell,
  computeReagForCell,
  computeReugForCell,
  type ActualReigEntryMode,
  type BullseyeSimulatorState,
  type RemComponentMaps,
} from '@/components/bullseye/simulator/bullseyeSimulatorState'
import { parseUiWeight } from '@/components/bullseye/bullseyeWeightUtils'
import {
  BULLSEYE_ALIGNED_TABLE_CLASS,
  BullseyeStackedEarColGroup,
} from '@/components/bullseye/BullseyeFrequencyColGroup'
import type { BullseyeComputeResponse, BullseyeEarFreqMap, BullseyeEarSide } from '@quiver/types'
import { Input } from '@quiver/core-ui/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { cn } from '@quiver/core-ui/lib/utils'
import { Fragment } from 'react'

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
  splitByEar?: boolean
  onSplitByEarChange?: (value: boolean) => void
  calculateReig?: boolean
  onCalculateReigChange?: (value: boolean) => void
  showHeader?: boolean
}

function updateEarFreqCell(
  map: BullseyeEarFreqMap,
  ear: BullseyeEarSide,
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
  ear: BullseyeEarSide,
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
  tooltip?: string
  readOnly?: boolean
  computed?: boolean
  step?: number
  getValue: (state: BullseyeSimulatorState, ear: BullseyeEarSide, freqKey: string) => number | null
  onChange?: (
    state: BullseyeSimulatorState,
    ear: BullseyeEarSide,
    freq: number,
    raw: string,
  ) => BullseyeSimulatorState
}

function rowsForMode(mode: ActualReigEntryMode): RowDef[] {
  const audiogramRow: RowDef = {
    label: 'Audiogram (dB HL)',
    step: 5,
    getValue: (s, ear, freqKey) => s.audiogram[ear][freqKey],
    onChange: (s, ear, freq, raw) => ({
      ...s,
      audiogram: updateEarFreqCell(s.audiogram, ear, freq, raw),
    }),
  }

  const targetRow: RowDef = {
    label: BULLSEYE_TARGET_GAIN_LABEL,
    tooltip: BULLSEYE_TARGET_GAIN_TOOLTIP,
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

function WeightRows({
  frequencies,
  weights,
  result,
  onWeightsChange,
}: {
  frequencies: number[]
  weights: Record<string, number>
  result: BullseyeComputeResponse | null
  onWeightsChange: (weights: Record<string, number>) => void
}) {
  return (
    <>
      <TableRow>
        <BullseyeEarHeadingSpacerCell />
        <TableCell className="font-medium">Frequency weight</TableCell>
        {frequencies.map((freq, index) => {
          const freqKey = String(freq)
          return (
            <TableCell key={`wt-${freq}`} className={cn('p-1', index === 0 && 'border-l')}>
              <Input
                type="number"
                step={0.01}
                className="h-8 text-center tabular-nums"
                value={weights[freqKey] ?? 1}
                onChange={(e) =>
                  onWeightsChange({
                    ...weights,
                    [freqKey]: parseUiWeight(e.target.value),
                  })
                }
              />
            </TableCell>
          )
        })}
      </TableRow>
      <TableRow>
        <BullseyeEarHeadingSpacerCell />
        <TableCell className="font-medium">Normalized weight</TableCell>
        {frequencies.map((freq, index) => {
          const freqKey = String(freq)
          return (
            <TableCell
              key={`norm-wt-${freq}`}
              className={cn(
                'bg-muted/40 text-muted-foreground p-1 text-center tabular-nums',
                index === 0 && 'border-l',
              )}
            >
              {formatNormalizedWeight(result?.perFrequency[freqKey]?.normalizedWeight)}
            </TableCell>
          )
        })}
      </TableRow>
    </>
  )
}

function EditableMetricRows({
  ear,
  frequencies,
  rows,
  state,
  onStateChange,
  showEarGroupBorder = true,
}: {
  ear: BullseyeEarSide
  frequencies: number[]
  rows: RowDef[]
  state: BullseyeSimulatorState
  onStateChange: (state: BullseyeSimulatorState) => void
  showEarGroupBorder?: boolean
}) {
  return (
    <>
      {rows.map((row, rowIndex) => (
        <TableRow key={`${ear}-${row.label}`}>
          {rowIndex === 0 ? (
            <BullseyeRotatedEarHeadingCell
              ear={ear}
              rowSpan={rows.length}
              showEarGroupBorder={showEarGroupBorder}
            />
          ) : null}
          <TableCell
            className={cn(
              'font-medium',
              earGroupMetricCellClassName({
                rowIndex,
                rowCount: rows.length,
                enabled: showEarGroupBorder,
              }),
            )}
          >
            <BullseyeMetricRowLabel label={row.label} tooltip={row.tooltip} />
          </TableCell>
          {frequencies.map((freq, index) => {
            const freqKey = String(freq)
            const value = row.getValue(state, ear, freqKey)
            const readOnly = row.readOnly === true
            return (
              <TableCell
                key={`${row.label}-${freq}`}
                className={earGroupDataCellClassName({
                  rowIndex,
                  rowCount: rows.length,
                  freqIndex: index,
                  freqCount: frequencies.length,
                  enabled: showEarGroupBorder,
                  className: cn('p-1', index === 0 && 'border-l'),
                })}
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
                    step={row.step}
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
          })}
        </TableRow>
      ))}
    </>
  )
}

function SingleEarEditableTable({
  ear,
  frequencies,
  rows,
  state,
  weights,
  result,
  onStateChange,
  onWeightsChange,
}: {
  ear: BullseyeEarSide
  frequencies: number[]
  rows: RowDef[]
  state: BullseyeSimulatorState
  weights: Record<string, number>
  result: BullseyeComputeResponse | null
  onStateChange: (state: BullseyeSimulatorState) => void
  onWeightsChange: (weights: Record<string, number>) => void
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
          <EditableMetricRows
            ear={ear}
            frequencies={frequencies}
            rows={rows}
            state={state}
            onStateChange={onStateChange}
            showEarGroupBorder={false}
          />
          <WeightRows
            frequencies={frequencies}
            weights={weights}
            result={result}
            onWeightsChange={onWeightsChange}
          />
        </TableBody>
      </Table>
    </div>
  )
}

function StackedEditableTable({
  frequencies,
  rows,
  state,
  weights,
  result,
  onStateChange,
  onWeightsChange,
}: {
  frequencies: number[]
  rows: RowDef[]
  state: BullseyeSimulatorState
  weights: Record<string, number>
  result: BullseyeComputeResponse | null
  onStateChange: (state: BullseyeSimulatorState) => void
  onWeightsChange: (weights: Record<string, number>) => void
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
              <EditableMetricRows
                ear={ear}
                frequencies={frequencies}
                rows={rows}
                state={state}
                onStateChange={onStateChange}
              />
            </Fragment>
          ))}
          <WeightRows
            frequencies={frequencies}
            weights={weights}
            result={result}
            onWeightsChange={onWeightsChange}
          />
        </TableBody>
      </Table>
    </div>
  )
}

export function BullseyeEditableMeasurementsTable({
  frequencies,
  state,
  weights,
  result,
  onStateChange,
  onWeightsChange,
  splitByEar = false,
  onSplitByEarChange,
  calculateReig = false,
  onCalculateReigChange,
  showHeader = true,
}: BullseyeEditableMeasurementsTableProps) {
  const rows = rowsForMode(state.actualReigEntryMode)

  return (
    <div>
      {showHeader ? (
        <BullseyeTableCardHeader
          title="Measurements"
          footnote="REIG at 65 dB SPL presentation level. Target and actual values are in dB gain (REIG)."
          splitByEar={onSplitByEarChange != null ? splitByEar : undefined}
          onSplitByEarChange={onSplitByEarChange}
          splitToggleId="bullseye-simulator-measurements-split-by-ear"
          calculateReig={onCalculateReigChange != null ? calculateReig : undefined}
          onCalculateReigChange={onCalculateReigChange}
          calculateReigToggleId="bullseye-simulator-calculate-reig"
        />
      ) : null}

      {splitByEar ? (
        <BullseyeSplitEarGrid>
          {BULLSEYE_EAR_ORDER.map((ear) => (
            <SingleEarEditableTable
              key={ear}
              ear={ear}
              frequencies={frequencies}
              rows={rows}
              state={state}
              weights={weights}
              result={result}
              onStateChange={onStateChange}
              onWeightsChange={onWeightsChange}
            />
          ))}
        </BullseyeSplitEarGrid>
      ) : (
        <StackedEditableTable
          frequencies={frequencies}
          rows={rows}
          state={state}
          weights={weights}
          result={result}
          onStateChange={onStateChange}
          onWeightsChange={onWeightsChange}
        />
      )}
    </div>
  )
}
