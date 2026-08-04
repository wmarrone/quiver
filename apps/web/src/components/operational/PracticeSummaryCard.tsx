import { OpsAttentionPanel } from '@/components/operational/OpsAttentionPanel'
import {
  formatCurrencyCompact,
  type OpsSignals,
  type Severity,
} from '@/components/operational/opsSignals'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

type PracticeSummaryCardProps = {
  name: string
  orgSlug: string
  signals: OpsSignals
  /** Distinct state codes across the practice's locations. */
  states: string[]
  loading?: boolean
}

function severityBadge(worst: Severity | null) {
  if (worst == null) {
    return (
      <Badge variant="outline" className="border-forest/30 bg-forest/10 text-forest">
        All clear
      </Badge>
    )
  }
  if (worst === 'critical') {
    return (
      <Badge variant="outline" className="border-destructive/40 bg-destructive/10 text-destructive">
        Critical
      </Badge>
    )
  }
  if (worst === 'warning') {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200"
      >
        Needs attention
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="text-muted-foreground">
      Watch
    </Badge>
  )
}

export function PracticeSummaryCard({
  name,
  orgSlug,
  signals,
  states,
  loading = false,
}: PracticeSummaryCardProps) {
  const href = `/operational/practices/${encodeURIComponent(orgSlug)}`
  const footprint =
    states.length > 0
      ? `${signals.counts.locations} site${signals.counts.locations === 1 ? '' : 's'} · ${states.join(', ')}`
      : `${signals.counts.locations} site${signals.counts.locations === 1 ? '' : 's'}`

  return (
    <Card
      className={cn(
        'flex h-full flex-col transition-shadow hover:shadow-md',
        signals.worst === 'critical' && 'border-destructive/40',
      )}
    >
      <CardHeader className="space-y-2 pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="text-base leading-snug">
              <Link to={href} className="text-primary hover:underline">
                {name}
              </Link>
            </CardTitle>
            <p className="text-muted-foreground mt-0.5 font-mono text-xs">{orgSlug}</p>
          </div>
          {severityBadge(signals.worst)}
        </div>
        <p className="text-muted-foreground text-sm">{loading ? '…' : footprint}</p>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 pb-3">
        <div className="grid grid-cols-4 gap-2 text-center">
          <MetricCell label="Sites" value={signals.counts.locations} loading={loading} />
          <MetricCell label="Contracts" value={signals.counts.contracts} loading={loading} />
          <MetricCell label="Licenses" value={signals.counts.licenses} loading={loading} />
          <MetricCell label="Equipment" value={signals.counts.equipment} loading={loading} />
        </div>
        <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <span>
            Run-rate{' '}
            <span className="text-foreground font-medium tabular-nums">
              {loading ? '…' : formatCurrencyCompact(signals.annualSpend)}
            </span>
            /yr
          </span>
          <span>
            Assets{' '}
            <span className="text-foreground font-medium tabular-nums">
              {loading ? '…' : formatCurrencyCompact(signals.assetValue)}
            </span>
          </span>
        </div>
        <OpsAttentionPanel items={signals.attention} variant="compact" />
      </CardContent>
      <CardFooter className="pt-0">
        <Link
          to={href}
          className="text-foreground inline-flex items-center gap-1 text-sm font-medium underline-offset-2 hover:underline"
        >
          Open practice
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </CardFooter>
    </Card>
  )
}

function MetricCell({ label, value, loading }: { label: string; value: number; loading: boolean }) {
  return (
    <div className="rounded-md border px-1 py-1.5">
      <div className="text-foreground text-sm font-medium tabular-nums">
        {loading ? '…' : value}
      </div>
      <div className="text-muted-foreground text-[0.65rem] uppercase tracking-wide">{label}</div>
    </div>
  )
}
