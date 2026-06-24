import {
  formatVcpTripleValue,
  formatVcpValue,
  parseVcpInputValue,
  vcpInputDisplayValue,
  type VcpMetricCardConfig,
} from '@/components/vcp/vcpCalculatorConfig'
import { VcpTimeDurationInput } from '@/components/vcp/VcpTimeDurationInput'
import { VcpTimeStepperInput } from '@/components/vcp/VcpTimeStepperInput'
import { VcpTimeGoalEditable } from '@/components/vcp/VcpTimeGoalEditable'
import { emptyVcpMetricTriple, type VcpMetricField, type VcpMetricTriple } from '@quiver/types'
import { Card, CardContent, CardFooter } from '@quiver/core-ui/components/ui/card'
import { FormattedEditableValue } from '@quiver/core-ui/components/ui/formatted-editable-value'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import type { ReactNode } from 'react'

type VcpMetricCardProps = {
  config: VcpMetricCardConfig
  values?: VcpMetricTriple
  compact?: boolean
  /** Planner shows hero/potential as display text; calculator uses inputs for editable levers. */
  variant?: 'calculator' | 'planner'
  /** Planner: allow typing on fields not org-hydrated. */
  actualEditable?: boolean
  /** Planner: tooltip on the Actual label describing how the value is sourced. */
  actualHelp?: string
  headerAccessory?: ReactNode
  onMetricChange: (field: VcpMetricField, kind: 'actual' | 'goal', value: number | null) => void
}

const COMPUTED_ACTUAL_FIELDS = new Set<VcpMetricField>(['revenue', 'revenuePerHour'])

function displayActualValue(config: VcpMetricCardConfig, values: VcpMetricTriple): string {
  if (values.actual === null) return '—'
  return formatVcpTripleValue(config.format, values, 'actual')
}

function displayPotentialValue(config: VcpMetricCardConfig, values: VcpMetricTriple): string {
  if (values.potential === null) return '—'
  return formatVcpTripleValue(config.format, values, 'potential')
}

function goalControlClassName(config: VcpMetricCardConfig): string {
  if (config.field === 'revenue') {
    return 'w-full max-w-[12rem] min-w-[9rem]'
  }
  if (config.format === 'time') {
    return 'max-w-[6rem]'
  }
  return 'max-w-[4.5rem]'
}

function formatGoalDisplay(config: VcpMetricCardConfig, value: number | null): string {
  return formatVcpValue(config.format, value)
}

function MetricFooter({
  config,
  values,
  onMetricChange,
}: {
  config: VcpMetricCardConfig
  values: VcpMetricTriple
  onMetricChange: VcpMetricCardProps['onMetricChange']
}) {
  return (
    <div className="grid w-full grid-cols-2 gap-x-6 gap-y-1.5 text-center">
      <span className="inline-flex min-h-8 items-center justify-center text-sm font-semibold tabular-nums">
        {displayPotentialValue(config, values)}
      </span>
      <div className="flex min-h-8 items-center justify-center">
        {config.format === 'time' ? (
          <VcpTimeGoalEditable
            value={values.goal}
            onValueChange={(value) => onMetricChange(config.field, 'goal', value)}
            className={goalControlClassName(config)}
            aria-label={`${config.label} goal`}
          />
        ) : (
          <FormattedEditableValue
            value={values.goal}
            onValueChange={(value) => onMetricChange(config.field, 'goal', value)}
            formatDisplay={(value) => formatGoalDisplay(config, value)}
            formatEdit={vcpInputDisplayValue}
            parseEdit={parseVcpInputValue}
            className={goalControlClassName(config)}
            inputClassName="h-8"
            aria-label={`${config.label} goal`}
          />
        )}
      </div>
      <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
        {config.potentialLabel}
      </span>
      <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
        GOAL
      </span>
    </div>
  )
}

export function VcpMetricCard({
  config,
  values = emptyVcpMetricTriple(),
  compact,
  variant = 'calculator',
  actualEditable = false,
  actualHelp,
  headerAccessory,
  onMetricChange,
}: VcpMetricCardProps) {
  const isComputedActual = COMPUTED_ACTUAL_FIELDS.has(config.field)
  const showActualInput = !isComputedActual && (variant === 'calculator' || actualEditable)
  const actualDisplayClass = cn(
    'font-semibold tabular-nums tracking-tight',
    compact ? 'text-xl' : 'text-3xl',
  )
  const labelClassName = cn(
    'text-muted-foreground font-medium uppercase tracking-wide',
    compact ? 'text-[10px] leading-tight' : 'text-xs',
    actualHelp != null && 'cursor-help underline decoration-dotted underline-offset-4',
  )

  const label = <p className={labelClassName}>{config.label}</p>

  return (
    <Card
      size={compact ? 'sm' : 'default'}
      className="h-full [&>div]:flex [&>div]:h-full [&>div]:flex-col"
    >
      <CardContent className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 pb-1 pt-2 text-center">
        <div
          className={cn(
            'relative flex w-full shrink-0 items-center justify-center',
            compact ? 'min-h-5' : 'min-h-6',
          )}
        >
          {actualHelp != null ? (
            <Tooltip>
              <TooltipTrigger asChild>{label}</TooltipTrigger>
              <TooltipContent
                side="bottom"
                className="max-w-sm whitespace-normal text-left leading-snug"
              >
                {actualHelp}
              </TooltipContent>
            </Tooltip>
          ) : (
            label
          )}
          {headerAccessory != null ? (
            <div className="absolute right-0 top-1/2 -translate-y-1/2">{headerAccessory}</div>
          ) : null}
        </div>
        <div className={cn('flex w-full items-center justify-center', compact ? 'h-9' : 'h-12')}>
          {showActualInput ? (
            config.format === 'time' ? (
              variant === 'calculator' ? (
                <VcpTimeStepperInput
                  value={values.actual}
                  onChange={(minutes) => onMetricChange(config.field, 'actual', minutes)}
                  compact={compact}
                  aria-label={config.label}
                />
              ) : (
                <VcpTimeDurationInput
                  value={values.actual}
                  onChange={(minutes) => onMetricChange(config.field, 'actual', minutes)}
                  size="hero"
                  aria-label={config.label}
                />
              )
            ) : (
              <Input
                type="number"
                className={cn(
                  'h-full w-full max-w-[9rem] text-center font-semibold tabular-nums tracking-tight',
                  compact ? 'text-xl' : 'text-3xl',
                )}
                placeholder="—"
                value={vcpInputDisplayValue(values.actual)}
                onChange={(e) =>
                  onMetricChange(config.field, 'actual', parseVcpInputValue(e.target.value))
                }
                aria-label={config.label}
              />
            )
          ) : (
            <span
              className={cn(actualDisplayClass, 'flex h-full items-center justify-center')}
              aria-label={config.label}
            >
              {displayActualValue(config, values)}
            </span>
          )}
        </div>
      </CardContent>
      <CardFooter className="shrink-0 justify-center py-3">
        <MetricFooter config={config} values={values} onMetricChange={onMetricChange} />
      </CardFooter>
    </Card>
  )
}
