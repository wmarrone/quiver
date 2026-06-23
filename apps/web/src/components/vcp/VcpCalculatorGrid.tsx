import { VcpMetricCard } from '@/components/vcp/VcpMetricCard'
import { buildVcpActualHelp } from '@/components/vcp/vcpMetricDataHelpContent'
import { VcpActiveDatabaseDeclineTrendButton } from '@/components/vcp/VcpActiveDatabaseDeclineTrendDialog'
import { VcpActiveDatabaseTrendButton } from '@/components/vcp/VcpActiveDatabaseTrendDialog'
import { VcpHoursAvailableTrendButton } from '@/components/vcp/VcpHoursAvailableTrendDialog'
import { VcpMetricManualFallbackIndicator } from '@/components/vcp/VcpMetricManualFallbackIndicator'
import { VcpNewPatientTrendButton } from '@/components/vcp/VcpNewPatientTrendDialog'
import { VcpRepurchaseTrendButton } from '@/components/vcp/VcpRepurchaseTrendDialog'
import { VcpRevenueTrendButton } from '@/components/vcp/VcpRevenueTrendDialog'
import { VCP_CALCULATOR_ROWS, vcpMetricCardConfig } from '@/components/vcp/vcpCalculatorConfig'
import {
  isVcpPlannerUserEditableActualField,
  type VcpCalculatorMetrics,
  type VcpMetricField,
  type VcpPlannerActualsResponse,
} from '@quiver/types'
import { TooltipProvider } from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import type { ReactNode } from 'react'

const ROW_GRID_CLASS: Record<number, string> = {
  1: 'grid-cols-1 max-w-md',
  3: 'grid-cols-1 sm:grid-cols-3',
  4: 'grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-6',
  8: 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 min-w-[48rem]',
}

/** Horizontal inset for pyramid shape; row 2 uses 2× row 3 side space. */
const PYRAMID_ROW_INSET: Record<number, string> = {
  1: 'px-12 sm:px-20 lg:px-32',
  2: 'px-6 sm:px-10 lg:px-16',
}

type VcpCalculatorGridProps = {
  metrics: VcpCalculatorMetrics
  labelOverrides?: Partial<Record<VcpMetricField, string>>
  variant?: 'calculator' | 'planner'
  actuals?: VcpPlannerActualsResponse | null
  onActiveDatabaseTrendOpen?: () => void
  onActiveDatabaseDeclineTrendOpen?: () => void
  onHoursAvailableTrendOpen?: () => void
  onRevenueTrendOpen?: () => void
  onNewPatientTrendOpen?: () => void
  onRepurchaseTrendOpen?: () => void
  onMetricChange: (field: VcpMetricField, kind: 'actual' | 'goal', value: number | null) => void
}

function plannerTrendButton(
  field: VcpMetricField,
  actuals: VcpPlannerActualsResponse | null | undefined,
  handlers: Pick<
    VcpCalculatorGridProps,
    | 'onRevenueTrendOpen'
    | 'onActiveDatabaseTrendOpen'
    | 'onActiveDatabaseDeclineTrendOpen'
    | 'onHoursAvailableTrendOpen'
    | 'onNewPatientTrendOpen'
    | 'onRepurchaseTrendOpen'
  >,
): ReactNode {
  if (actuals == null) {
    return null
  }
  if (
    field === 'revenue' &&
    actuals.revenueMonthlySeries != null &&
    actuals.revenueMonthlySeries.length > 0
  ) {
    return <VcpRevenueTrendButton onClick={() => handlers.onRevenueTrendOpen?.()} />
  }
  if (
    field === 'activeDatabaseCount' &&
    actuals.activeDatabaseMonthlySeries != null &&
    actuals.activeDatabaseMonthlySeries.length > 0
  ) {
    return <VcpActiveDatabaseTrendButton onClick={() => handlers.onActiveDatabaseTrendOpen?.()} />
  }
  if (
    field === 'activeDatabaseDeclineRate' &&
    actuals.activeDatabaseDeclineMonthlySeries != null &&
    actuals.activeDatabaseDeclineMonthlySeries.length > 0
  ) {
    return (
      <VcpActiveDatabaseDeclineTrendButton
        onClick={() => handlers.onActiveDatabaseDeclineTrendOpen?.()}
      />
    )
  }
  if (
    field === 'hoursAvailable' &&
    actuals.hoursAvailableMonthlySeries != null &&
    actuals.hoursAvailableMonthlySeries.length > 0
  ) {
    return <VcpHoursAvailableTrendButton onClick={() => handlers.onHoursAvailableTrendOpen?.()} />
  }
  if (
    field === 'availableNewPatientCount' &&
    actuals.facts.newPatientCohortMonthlySeries != null &&
    actuals.facts.newPatientCohortMonthlySeries.length > 0
  ) {
    return <VcpNewPatientTrendButton onClick={() => handlers.onNewPatientTrendOpen?.()} />
  }
  if (
    field === 'repurchaseRate' &&
    actuals.facts.repurchaseCohortMonthlySeries != null &&
    actuals.facts.repurchaseCohortMonthlySeries.length > 0
  ) {
    return <VcpRepurchaseTrendButton onClick={() => handlers.onRepurchaseTrendOpen?.()} />
  }
  return null
}

function plannerHeaderAccessory(
  field: VcpMetricField,
  actuals: VcpPlannerActualsResponse | null | undefined,
  handlers: Pick<
    VcpCalculatorGridProps,
    | 'onRevenueTrendOpen'
    | 'onActiveDatabaseTrendOpen'
    | 'onActiveDatabaseDeclineTrendOpen'
    | 'onHoursAvailableTrendOpen'
    | 'onNewPatientTrendOpen'
    | 'onRepurchaseTrendOpen'
  >,
): ReactNode {
  const manualFallback =
    actuals != null && isVcpPlannerUserEditableActualField(field, actuals) ? (
      <VcpMetricManualFallbackIndicator metricLabel={vcpMetricCardConfig(field).label} />
    ) : null
  const trendButton = plannerTrendButton(field, actuals, handlers)

  if (manualFallback == null && trendButton == null) {
    return undefined
  }

  return (
    <div className="flex items-center gap-0.5">
      {manualFallback}
      {trendButton}
    </div>
  )
}

export function VcpCalculatorGrid({
  metrics,
  labelOverrides,
  variant = 'calculator',
  actuals,
  onActiveDatabaseTrendOpen,
  onActiveDatabaseDeclineTrendOpen,
  onHoursAvailableTrendOpen,
  onRevenueTrendOpen,
  onNewPatientTrendOpen,
  onRepurchaseTrendOpen,
  onMetricChange,
}: VcpCalculatorGridProps) {
  const grid = (
    <div className="relative mx-auto flex w-full max-w-6xl flex-col items-center gap-6 py-2">
      {VCP_CALCULATOR_ROWS.map((row, rowIndex) => {
        const compact = row.columns >= 6
        const scrollRow = row.columns === 8

        const pyramidInset = PYRAMID_ROW_INSET[rowIndex]

        return (
          <div
            key={rowIndex}
            className={cn(
              'relative z-10 w-full',
              pyramidInset,
              scrollRow && 'overflow-x-auto pb-1',
            )}
          >
            <div
              className={cn(
                'mx-auto grid w-full gap-3',
                ROW_GRID_CLASS[row.columns] ?? `grid-cols-${row.columns}`,
                scrollRow && !pyramidInset && 'px-1',
              )}
            >
              {row.cards.map((field) => (
                <VcpMetricCard
                  key={field}
                  config={vcpMetricCardConfig(field, labelOverrides)}
                  values={metrics[field]}
                  compact={compact}
                  variant={variant}
                  actualEditable={
                    variant === 'planner' && isVcpPlannerUserEditableActualField(field, actuals)
                  }
                  actualHelp={
                    variant === 'planner' ? buildVcpActualHelp(field, actuals ?? null) : undefined
                  }
                  headerAccessory={
                    variant === 'planner'
                      ? plannerHeaderAccessory(field, actuals, {
                          onRevenueTrendOpen,
                          onActiveDatabaseTrendOpen,
                          onActiveDatabaseDeclineTrendOpen,
                          onHoursAvailableTrendOpen,
                          onNewPatientTrendOpen,
                          onRepurchaseTrendOpen,
                        })
                      : undefined
                  }
                  onMetricChange={onMetricChange}
                />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )

  if (variant === 'planner') {
    return <TooltipProvider>{grid}</TooltipProvider>
  }

  return grid
}
