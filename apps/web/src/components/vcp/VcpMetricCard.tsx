import {
  formatVcpTripleValue,
  parseVcpInputValue,
  vcpInputDisplayValue,
  type VcpMetricCardConfig,
} from '@/components/vcp/vcpCalculatorConfig'
import { emptyVcpMetricTriple, type VcpMetricField, type VcpMetricTriple } from '@quiver/types'
import { Card, CardContent, CardFooter } from '@quiver/core-ui/components/ui/card'
import { Input } from '@quiver/core-ui/components/ui/input'
import { cn } from '@quiver/core-ui/lib/utils'

type VcpMetricCardProps = {
  config: VcpMetricCardConfig
  values?: VcpMetricTriple
  compact?: boolean
  onMetricChange: (field: VcpMetricField, kind: 'actual' | 'goal', value: number | null) => void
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
    <div className="grid w-full grid-cols-2 gap-6 text-center">
      <div className="flex flex-col items-center gap-1.5">
        <span className="text-sm font-semibold tabular-nums">
          {formatVcpTripleValue(config.format, values, 'projected')}
        </span>
        <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
          {config.projectedLabel}
        </span>
      </div>
      <div className="flex flex-col items-center gap-1.5">
        <Input
          type="number"
          className="h-8 max-w-[4.5rem] text-center tabular-nums"
          placeholder="—"
          value={vcpInputDisplayValue(values.goal)}
          onChange={(e) => onMetricChange(config.field, 'goal', parseVcpInputValue(e.target.value))}
          aria-label={`${config.label} goal`}
        />
        <span className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
          GOAL
        </span>
      </div>
    </div>
  )
}

export function VcpMetricCard({
  config,
  values = emptyVcpMetricTriple(),
  compact,
  onMetricChange,
}: VcpMetricCardProps) {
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
        <p className="text-muted-foreground text-[10px] font-medium uppercase tracking-widest">
          ACTUAL
        </p>
      </CardContent>
      <CardFooter className="justify-center py-3">
        <MetricFooter config={config} values={values} onMetricChange={onMetricChange} />
      </CardFooter>
    </Card>
  )
}
