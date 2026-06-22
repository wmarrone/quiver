import {
  formatVcpTripleValue,
  formatVcpValue,
  parseVcpInputValue,
  vcpInputDisplayValue,
  type VcpMetricCardConfig,
} from '@/components/vcp/vcpCalculatorConfig'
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
  /** Planner shows actual/projected as display text; calculator uses inputs for actual. */
  variant?: 'calculator' | 'planner'
  /** Planner: allow typing Actual on fields not org-hydrated. */
  actualEditable?: boolean
  /** Planner: tooltip on the Actual label describing how the value is sourced. */
  actualHelp?: string
  headerAccessory?: ReactNode
  onMetricChange: (field: VcpMetricField, kind: 'actual' | 'goal', value: number | null) => void
}

function displayActualValue(config: VcpMetricCardConfig, values: VcpMetricTriple): string {
  if (values.actual === null) return '—'
  return formatVcpTripleValue(config.format, values, 'actual')
}

function displayProjectedValue(config: VcpMetricCardConfig, values: VcpMetricTriple): string {
  if (values.projected === null) return '—'
  return formatVcpTripleValue(config.format, values, 'projected')
}

function goalControlClassName(config: VcpMetricCardConfig): string {
  if (config.field === 'revenue') {
    return 'w-full max-w-[12rem] min-w-[9rem]'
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
        {displayProjectedValue(config, values)}
      </span>
      <div className="flex min-h-8 items-center justify-center">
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
      </div>
      <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
        {config.projectedLabel}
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
  const showActualInput = variant === 'calculator' || actualEditable
  const actualDisplayClass = cn(
    'font-semibold tabular-nums tracking-tight',
    compact ? 'text-xl' : 'text-3xl',
  )

  return (
    <Card size={compact ? 'sm' : 'default'} className="h-full">
      <CardContent className="flex flex-col items-center gap-1 pt-2 text-center">
        <div
          className={cn(
            'relative flex w-full items-center justify-center',
            compact ? 'min-h-5' : 'min-h-6',
          )}
        >
          <p
            className={cn(
              'text-muted-foreground font-medium uppercase tracking-wide',
              compact ? 'text-[10px] leading-tight' : 'text-xs',
            )}
          >
            {config.label}
          </p>
          {headerAccessory != null ? (
            <div className="absolute right-0 top-1/2 -translate-y-1/2">{headerAccessory}</div>
          ) : null}
        </div>
        {showActualInput ? (
          <Input
            type="number"
            className={cn(
              'w-full max-w-[9rem] text-center font-semibold tabular-nums tracking-tight',
              compact ? 'h-9 text-xl' : 'h-12 text-3xl',
            )}
            placeholder="—"
            value={vcpInputDisplayValue(values.actual)}
            onChange={(e) =>
              onMetricChange(config.field, 'actual', parseVcpInputValue(e.target.value))
            }
            aria-label={`${config.label} actual`}
          />
        ) : (
          <span
            className={cn(actualDisplayClass, compact ? 'min-h-7' : 'min-h-9')}
            aria-label={`${config.label} actual`}
          >
            {displayActualValue(config, values)}
          </span>
        )}
        {actualHelp != null ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className="text-muted-foreground cursor-help text-[10px] font-medium uppercase tracking-widest underline decoration-dotted underline-offset-2"
                aria-label={`${config.label} actual definition`}
              >
                ACTUAL
              </span>
            </TooltipTrigger>
            <TooltipContent
              side="bottom"
              className="max-w-sm whitespace-normal text-left leading-snug"
            >
              {actualHelp}
            </TooltipContent>
          </Tooltip>
        ) : (
          <p className="text-muted-foreground text-[10px] font-medium uppercase tracking-widest">
            ACTUAL
          </p>
        )}
      </CardContent>
      <CardFooter className="justify-center py-3">
        <MetricFooter config={config} values={values} onMetricChange={onMetricChange} />
      </CardFooter>
    </Card>
  )
}
