import { useState, type ReactNode } from 'react'
import type { BullseyeEarSide } from '@quiver/types'
import { formatBullseyeFreqLabel } from '@/components/bullseye/bullseyeTableUtils'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { TableCell, TableHead, TableRow } from '@quiver/core-ui/components/ui/table'
import { cn } from '@quiver/core-ui/lib/utils'

/** Right first, then left — primary ear grouping order for Bullseye tables. */
export const BULLSEYE_EAR_ORDER: readonly BullseyeEarSide[] = ['right', 'left'] as const

export function earDisplayLabel(ear: BullseyeEarSide): string {
  return ear === 'right' ? 'Right' : 'Left'
}

export function useSplitByEar(initial = false): {
  splitByEar: boolean
  setSplitByEar: (value: boolean) => void
} {
  const [splitByEar, setSplitByEar] = useState(initial)
  return { splitByEar, setSplitByEar }
}

/** Thicker outline for Right / Left row groups in stacked tables. */
export const EAR_GROUP_BORDER = 'border-border'

export function earGroupEarCellClassName(enabled = true): string {
  if (!enabled) return ''
  return cn('border-l-2 border-t-2 border-b-2', EAR_GROUP_BORDER)
}

export function earGroupMetricCellClassName({
  rowIndex,
  rowCount,
  enabled = true,
}: {
  rowIndex: number
  rowCount: number
  enabled?: boolean
}): string {
  if (!enabled) return ''
  return cn(
    rowIndex === 0 && `border-t-2 ${EAR_GROUP_BORDER}`,
    rowIndex === rowCount - 1 && `border-b-2 ${EAR_GROUP_BORDER}`,
  )
}

export function earGroupDataCellClassName({
  rowIndex,
  rowCount,
  freqIndex,
  freqCount,
  className,
  enabled = true,
}: {
  rowIndex: number
  rowCount: number
  freqIndex: number
  freqCount: number
  className?: string
  enabled?: boolean
}): string {
  return cn(
    className,
    enabled && rowIndex === 0 && `border-t-2 ${EAR_GROUP_BORDER}`,
    enabled && rowIndex === rowCount - 1 && `border-b-2 ${EAR_GROUP_BORDER}`,
    enabled && freqIndex === freqCount - 1 && `border-r-2 ${EAR_GROUP_BORDER}`,
  )
}

type BullseyeRotatedEarHeadingCellProps = {
  ear: BullseyeEarSide
  rowSpan: number
  showEarGroupBorder?: boolean
}

/** Row-spanning ear label with vertical rotated text. */
export function BullseyeRotatedEarHeadingCell({
  ear,
  rowSpan,
  showEarGroupBorder = true,
}: BullseyeRotatedEarHeadingCellProps) {
  return (
    <TableCell
      rowSpan={rowSpan}
      className={cn(
        'bg-muted/30 border-r p-0 align-middle',
        earGroupEarCellClassName(showEarGroupBorder),
      )}
    >
      <div className="flex h-full min-h-16 items-center justify-center py-2">
        <span
          className="text-muted-foreground rotate-180 text-xs font-semibold tracking-wide [writing-mode:vertical-rl]"
          aria-hidden
        >
          {earDisplayLabel(ear)}
        </span>
        <span className="sr-only">{earDisplayLabel(ear)}</span>
      </div>
    </TableCell>
  )
}

export function BullseyeStackedFrequencyHeaderRow({
  frequencies,
}: {
  frequencies: readonly number[]
}) {
  return (
    <TableRow>
      <TableHead className="align-bottom" aria-hidden />
      <TableHead className="align-bottom" aria-hidden />
      {frequencies.map((freq, index) => (
        <TableHead key={freq} className={cn('text-center', index === 0 && 'border-l')}>
          {formatBullseyeFreqLabel(freq)}
        </TableHead>
      ))}
    </TableRow>
  )
}

/** Empty placeholder cell under the ear heading column. */
export function BullseyeEarHeadingSpacerCell() {
  return <TableCell className="bg-muted/10 border-r p-0" aria-hidden />
}

type BullseyeSplitByEarToggleProps = {
  id: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  className?: string
}

export function BullseyeSplitByEarToggle({
  id,
  checked,
  onCheckedChange,
  className,
}: BullseyeSplitByEarToggleProps) {
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label="Show separate Right and Left tables"
      />
      <Label htmlFor={id} className="text-muted-foreground cursor-pointer text-sm font-normal">
        Split by ear
      </Label>
    </div>
  )
}

type BullseyeCalculateReigToggleProps = {
  id: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  className?: string
}

export function BullseyeCalculateReigToggle({
  id,
  checked,
  onCheckedChange,
  className,
}: BullseyeCalculateReigToggleProps) {
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label="Calculate REIG from unaided and aided components"
      />
      <Label htmlFor={id} className="text-muted-foreground cursor-pointer text-sm font-normal">
        Calculate REIG
      </Label>
    </div>
  )
}

type BullseyeTableCardHeaderProps = {
  title: string
  footnote?: string | null
  splitByEar?: boolean
  onSplitByEarChange?: (value: boolean) => void
  splitToggleId: string
  calculateReig?: boolean
  onCalculateReigChange?: (value: boolean) => void
  calculateReigToggleId?: string
}

export function BullseyeTableCardHeader({
  title,
  footnote,
  splitByEar,
  onSplitByEarChange,
  splitToggleId,
  calculateReig,
  onCalculateReigChange,
  calculateReigToggleId,
}: BullseyeTableCardHeaderProps) {
  const showSplitToggle = splitByEar != null && onSplitByEarChange != null
  const showCalculateReigToggle =
    calculateReig != null &&
    onCalculateReigChange != null &&
    calculateReigToggleId != null &&
    calculateReigToggleId.length > 0

  return (
    <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {footnote != null ? <p className="text-muted-foreground text-xs">{footnote}</p> : null}
      </div>
      {showSplitToggle || showCalculateReigToggle ? (
        <div className="flex shrink-0 flex-wrap items-center gap-4 sm:pt-0.5">
          {showCalculateReigToggle ? (
            <BullseyeCalculateReigToggle
              id={calculateReigToggleId}
              checked={calculateReig}
              onCheckedChange={onCalculateReigChange}
            />
          ) : null}
          {showSplitToggle ? (
            <BullseyeSplitByEarToggle
              id={splitToggleId}
              checked={splitByEar}
              onCheckedChange={onSplitByEarChange}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

type BullseyeSplitEarGridProps = {
  children: ReactNode
}

export function BullseyeSplitEarGrid({ children }: BullseyeSplitEarGridProps) {
  return <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{children}</div>
}

type BullseyeEarSubtableCaptionProps = {
  ear: BullseyeEarSide
}

export function BullseyeEarSubtableCaption({ ear }: BullseyeEarSubtableCaptionProps) {
  return <p className="sr-only">{earDisplayLabel(ear)} ear measurements</p>
}
