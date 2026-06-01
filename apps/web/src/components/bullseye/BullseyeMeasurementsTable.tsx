import { Fragment } from 'react'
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
  BULLSEYE_ALIGNED_TABLE_CLASS,
  BullseyeStackedEarColGroup,
} from '@/components/bullseye/BullseyeFrequencyColGroup'
import type { BullseyeComputeResponse, BullseyeEarSide } from '@quiver/types'
import {
  Table,
  TableBody,
  TableCell,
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
  splitByEar?: boolean
  onSplitByEarChange?: (value: boolean) => void
  showHeader?: boolean
}

const MEASUREMENT_ROWS: Array<{
  label: string
  tooltip?: string
  key: keyof BullseyeComputeResponse['measurements']
}> = [
  { label: 'Audiogram (dB HL)', key: 'audiogram' },
  { label: 'REUG Gain (dB)', key: 'reugGain' },
  { label: 'REAG Gain (dB)', key: 'reagGain' },
  { label: BULLSEYE_TARGET_GAIN_LABEL, tooltip: BULLSEYE_TARGET_GAIN_TOOLTIP, key: 'targetRem' },
  { label: 'Actual REIG (dB)', key: 'actualRem' },
]

function MeasurementMetricRows({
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
      {MEASUREMENT_ROWS.map((row, rowIndex) => (
        <TableRow key={`${ear}-${row.key}`}>
          {rowIndex === 0 ? (
            <BullseyeRotatedEarHeadingCell
              ear={ear}
              rowSpan={MEASUREMENT_ROWS.length}
              showEarGroupBorder={showEarGroupBorder}
            />
          ) : null}
          <TableCell
            className={cn(
              'font-medium',
              earGroupMetricCellClassName({
                rowIndex,
                rowCount: MEASUREMENT_ROWS.length,
                enabled: showEarGroupBorder,
              }),
            )}
          >
            <BullseyeMetricRowLabel label={row.label} tooltip={row.tooltip} />
          </TableCell>
          {frequencies.map((freq, index) => {
            const freqKey = String(freq)
            return (
              <TableCell
                key={`${row.key}-${freq}`}
                className={earGroupDataCellClassName({
                  rowIndex,
                  rowCount: MEASUREMENT_ROWS.length,
                  freqIndex: index,
                  freqCount: frequencies.length,
                  enabled: showEarGroupBorder,
                  className: cn('text-center tabular-nums', index === 0 && 'border-l'),
                })}
              >
                {formatCell(result.measurements[row.key][ear][freqKey])}
              </TableCell>
            )
          })}
        </TableRow>
      ))}
    </>
  )
}

function NormalizedWeightRow({
  frequencies,
  result,
}: {
  frequencies: number[]
  result: BullseyeComputeResponse
}) {
  return (
    <TableRow>
      <BullseyeEarHeadingSpacerCell />
      <TableCell className="font-medium">Normalized weight</TableCell>
      {frequencies.map((freq, index) => (
        <TableCell
          key={freq}
          className={cn(
            'bg-muted/40 text-muted-foreground text-center tabular-nums',
            index === 0 && 'border-l',
          )}
        >
          {formatNormalizedWeight(result.perFrequency[String(freq)]?.normalizedWeight)}
        </TableCell>
      ))}
    </TableRow>
  )
}

function SingleEarMeasurementsTable({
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
          <MeasurementMetricRows
            ear={ear}
            frequencies={frequencies}
            result={result}
            showEarGroupBorder={false}
          />
          <NormalizedWeightRow frequencies={frequencies} result={result} />
        </TableBody>
      </Table>
    </div>
  )
}

function StackedMeasurementsTable({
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
              <MeasurementMetricRows ear={ear} frequencies={frequencies} result={result} />
            </Fragment>
          ))}
          <NormalizedWeightRow frequencies={frequencies} result={result} />
        </TableBody>
      </Table>
    </div>
  )
}

export function BullseyeMeasurementsTable({
  result,
  splitByEar = false,
  onSplitByEarChange,
  showHeader = true,
}: BullseyeMeasurementsTableProps) {
  const levelNote = `REIG at ${result.inputLevelDbSpl} dB SPL presentation level.`
  const frequencies = result.frequencies

  return (
    <div>
      {showHeader ? (
        <BullseyeTableCardHeader
          title="Measurements"
          footnote={levelNote}
          splitByEar={onSplitByEarChange != null ? splitByEar : undefined}
          onSplitByEarChange={onSplitByEarChange}
          splitToggleId="bullseye-measurements-split-by-ear"
        />
      ) : null}

      {splitByEar ? (
        <BullseyeSplitEarGrid>
          {BULLSEYE_EAR_ORDER.map((ear) => (
            <SingleEarMeasurementsTable
              key={ear}
              ear={ear}
              frequencies={frequencies}
              result={result}
            />
          ))}
        </BullseyeSplitEarGrid>
      ) : (
        <StackedMeasurementsTable frequencies={frequencies} result={result} />
      )}
    </div>
  )
}
