import { OpsAttentionPanel } from '@/components/operational/OpsAttentionPanel'
import {
  formatDueLabel,
  type OpsSignals,
  type Severity,
} from '@/components/operational/opsSignals'
import { formatUsdCompactFromCents } from '@/lib/format'
import type { LocationResponse, VendorContractResponse } from '@quiver/types'
import { LOCATION_TENURE_BY_KEY, OPERATIONAL_STATUS_BY_KEY } from '@quiver/types'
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

type LocationSummaryCardProps = {
  location: LocationResponse
  signals: OpsSignals
  /** Active rent contracts for this location (to show lease end). */
  rentContracts?: VendorContractResponse[]
  loading?: boolean
  /** Hide the owner practice link (when already on a practice detail page). */
  hideOwnerLink?: boolean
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

export function LocationSummaryCard({
  location: loc,
  signals,
  rentContracts = [],
  loading = false,
  hideOwnerLink = false,
}: LocationSummaryCardProps) {
  const href = `/operational/locations/${encodeURIComponent(loc.slug)}`
  const cityState = [loc.city, loc.state].filter((p) => p != null && p.trim().length > 0).join(', ')
  const statusLabel =
    loc.operationalStatus != null
      ? (OPERATIONAL_STATUS_BY_KEY.get(loc.operationalStatus)?.name ?? loc.operationalStatus)
      : null
  const tenureLabel =
    loc.tenure != null ? (LOCATION_TENURE_BY_KEY.get(loc.tenure)?.name ?? loc.tenure) : null

  const leaseEnd = rentContracts
    .map((c) => c.endDate)
    .filter((d): d is string => d != null && d.length > 0)
    .sort()[0]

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
                {loc.name}
              </Link>
            </CardTitle>
            {!hideOwnerLink ? (
              <p className="text-muted-foreground mt-0.5 text-xs">
                <Link
                  to={`/operational/practices/${encodeURIComponent(loc.ownerOrgSlug)}`}
                  className="hover:underline"
                  data-slug={loc.ownerOrgSlug}
                >
                  {loc.ownerName?.trim() || '—'}
                </Link>
              </p>
            ) : null}
          </div>
          {severityBadge(signals.worst)}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {statusLabel != null ? (
            <Badge variant="secondary" className="text-xs font-normal">
              {statusLabel}
            </Badge>
          ) : null}
          {tenureLabel != null ? (
            <Badge variant="outline" className="text-xs font-normal">
              {tenureLabel}
            </Badge>
          ) : null}
          {cityState.length > 0 ? (
            <span className="text-muted-foreground text-xs">{cityState}</span>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 pb-3">
        <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <span>
            {loc.squareFootage != null ? `${loc.squareFootage.toLocaleString()} sq ft` : '— sq ft'}
          </span>
          <span>
            {loc.treatmentRoomCount != null
              ? `${loc.treatmentRoomCount} room${loc.treatmentRoomCount === 1 ? '' : 's'}`
              : '— rooms'}
          </span>
          <span>
            Spend{' '}
            <span className="text-foreground font-medium tabular-nums">
              {loading ? '…' : formatUsdCompactFromCents(signals.annualSpendCents)}
            </span>
            /yr
          </span>
          {leaseEnd != null ? (
            <span>
              Lease ends{' '}
              <span className="text-foreground font-medium">{formatDueLabel(null, leaseEnd)}</span>
            </span>
          ) : null}
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <MetricCell label="Contracts" value={signals.counts.contracts} loading={loading} />
          <MetricCell label="Licenses" value={signals.counts.licenses} loading={loading} />
          <MetricCell label="Equipment" value={signals.counts.equipment} loading={loading} />
        </div>
        <OpsAttentionPanel items={signals.attention} variant="compact" />
      </CardContent>
      <CardFooter className="pt-0">
        <Link
          to={href}
          className="text-foreground inline-flex items-center gap-1 text-sm font-medium underline-offset-2 hover:underline"
        >
          Open location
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
