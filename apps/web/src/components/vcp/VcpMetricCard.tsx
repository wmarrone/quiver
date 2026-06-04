import {
  formatVcpTripleValue,
  type VcpMetricCardConfig,
} from '@/components/vcp/vcpCalculatorConfig'
import { emptyVcpMetricTriple, type VcpMetricTriple } from '@quiver/types'
import { Card, CardContent, CardFooter } from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'

type VcpMetricCardProps = {
  config: VcpMetricCardConfig
  values?: VcpMetricTriple
  compact?: boolean
}

function IndicatorFooter({
  projectedLabel,
}: {
  projectedLabel: VcpMetricCardConfig['projectedLabel']
}) {
  return (
    <div className="grid w-full grid-cols-2 gap-3">
      <div className="flex flex-col items-center gap-1.5">
        <div
          className="bg-primary/15 border-primary/40 h-8 w-full max-w-[4.5rem] rounded-md border"
          aria-hidden
        />
        <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
          {projectedLabel}
        </span>
      </div>
      <div className="flex flex-col items-center gap-1.5">
        <div
          className="bg-muted border-border h-8 w-full max-w-[4.5rem] rounded-md border"
          aria-hidden
        />
        <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
          GOAL
        </span>
      </div>
    </div>
  )
}

function ValuesFooter({
  config,
  values,
}: {
  config: VcpMetricCardConfig
  values: VcpMetricTriple
}) {
  return (
    <div className="grid w-full grid-cols-2 gap-6 text-center">
      <div className="flex flex-col gap-0.5">
        <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
          {config.projectedLabel}
        </span>
        <span className="text-sm font-semibold tabular-nums">
          {formatVcpTripleValue(config.format, values, 'projected')}
        </span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
          GOAL
        </span>
        <span className="text-sm font-semibold tabular-nums">
          {formatVcpTripleValue(config.format, values, 'goal')}
        </span>
      </div>
    </div>
  )
}

export function VcpMetricCard({
  config,
  values = emptyVcpMetricTriple(),
  compact,
}: VcpMetricCardProps) {
  const actual = formatVcpTripleValue(config.format, values, 'actual')

  return (
    <Card size={compact ? 'sm' : 'default'} className="h-full">
      <CardContent className="flex flex-col items-center gap-1 pt-2 text-center">
        <p
          className={cn(
            'text-muted-foreground font-medium uppercase tracking-wide',
            compact ? 'text-[10px] leading-tight' : 'text-xs',
          )}
        >
          {config.label}
        </p>
        <p
          className={cn(
            'font-semibold tabular-nums tracking-tight',
            compact ? 'text-xl' : 'text-3xl',
          )}
        >
          {actual}
        </p>
        <p className="text-muted-foreground text-[10px] font-medium uppercase tracking-widest">
          ACTUAL
        </p>
      </CardContent>
      <CardFooter className="justify-center py-3">
        {config.footerVariant === 'values' ? (
          <ValuesFooter config={config} values={values} />
        ) : (
          <IndicatorFooter projectedLabel={config.projectedLabel} />
        )}
      </CardFooter>
    </Card>
  )
}
