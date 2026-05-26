import { formatVcpValue, type VcpMetricCardConfig } from '@/components/vcp/vcpCalculatorConfig'
import { Card, CardContent, CardFooter } from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'

type VcpMetricCardProps = {
  config: VcpMetricCardConfig
  compact?: boolean
}

function IndicatorFooter({
  benchmarkLabel,
}: {
  benchmarkLabel: VcpMetricCardConfig['benchmarkLabel']
}) {
  return (
    <div className="grid w-full grid-cols-2 gap-3">
      <div className="flex flex-col items-center gap-1.5">
        <div
          className="bg-primary/15 border-primary/40 h-8 w-full max-w-[4.5rem] rounded-md border"
          aria-hidden
        />
        <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
          {benchmarkLabel}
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
  benchmarkLabel,
}: {
  benchmarkLabel: VcpMetricCardConfig['benchmarkLabel']
}) {
  return (
    <div className="grid w-full grid-cols-2 gap-6 text-center">
      <div className="flex flex-col gap-0.5">
        <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
          {benchmarkLabel}
        </span>
        <span className="text-sm font-semibold tabular-nums">$0</span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
          GOAL
        </span>
        <span className="text-sm font-semibold tabular-nums">$0</span>
      </div>
    </div>
  )
}

export function VcpMetricCard({ config, compact }: VcpMetricCardProps) {
  const actual = formatVcpValue(config.format)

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
          <ValuesFooter benchmarkLabel={config.benchmarkLabel} />
        ) : (
          <IndicatorFooter benchmarkLabel={config.benchmarkLabel} />
        )}
      </CardFooter>
    </Card>
  )
}
