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

type MeasurementRowDef = {
  label: string
  tooltip?: string
  key: keyof BullseyeComputeResponse['measurements']
}

function hasGainBreakdown(result: BullseyeComputeResponse): boolean {
  for (const ear of BULLSEYE_EAR_ORDER) {
    for (const freq of result.frequencies) {
      const key = String(freq)
      if (
        result.measurements.reugGain[ear][key] != null ||
        result.measurements.reagGain[ear][key] != null
      ) {
        return true
      }
    }
  }
  return false
}

function measurementRowsForResult(result: BullseyeComputeResponse): MeasurementRowDef[] {
  const shared = [
    { label: 'Audiogram (dB HL)', key: 'audiogram' as const },
    {
      label: BULLSEYE_TARGET_GAIN_LABEL,
      tooltip: BULLSEYE_TARGET_GAIN_TOOLTIP,
      key: 'targetRem' as const,
    },
    { label: 'Actual REIG (dB)', key: 'actualRem' as const },
  ]

  if (hasGainBreakdown(result)) {
    return [
      shared[0]!,
      { label: 'REUG Gain (dB)', key: 'reugGain' },
      { label: 'REAG Gain (dB)', key: 'reagGain' },
      shared[1]!,
      shared[2]!,
    ]
  }

  return [
    shared[0]!,
    { label: 'REUR (dB SPL)', key: 'reurSpl' },
    { label: 'REAR (dB SPL)', key: 'rearSpl' },
    shared[1]!,
    shared[2]!,
  ]
}

function MeasurementMetricRows({
  ear,
  frequencies,
  result,
  rows,
  showEarGroupBorder = true,
}: {
  ear: BullseyeEarSide
  frequencies: number[]
  result: BullseyeComputeResponse
  rows: MeasurementRowDef[]
  showEarGroupBorder?: boolean
}) {
  return (
    <>
      {rows.map((row, rowIndex) => (
        <TableRow key={`${ear}-${row.key}`}>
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
            return (
              <TableCell
                key={`${row.key}-${freq}`}
                className={earGroupDataCellClassName({
                  rowIndex,
                  rowCount: rows.length,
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
  rows,
}: {
  ear: BullseyeEarSide
  frequencies: number[]
  result: BullseyeComputeResponse
  rows: MeasurementRowDef[]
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
            rows={rows}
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
  rows,
}: {
  frequencies: number[]
  result: BullseyeComputeResponse
  rows: MeasurementRowDef[]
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
              <MeasurementMetricRows
                ear={ear}
                frequencies={frequencies}
                result={result}
                rows={rows}
              />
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
  const gainBreakdown = hasGainBreakdown(result)
  const rows = measurementRowsForResult(result)
  const levelNote = gainBreakdown
    ? `REIG at ${result.inputLevelDbSpl} dB SPL presentation level.`
    : `REIG at ${result.inputLevelDbSpl} dB SPL. Gain components unavailable in imported data — showing REUR/REAR SPL; Actual REIG from insertion response.`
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
              rows={rows}
            />
          ))}
        </BullseyeSplitEarGrid>
      ) : (
        <StackedMeasurementsTable frequencies={frequencies} result={result} rows={rows} />
      )}
    </div>
  )
}
