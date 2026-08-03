import { formatRelativeChangePct, relativeChangeTone } from '@/components/vcp/vcpBreakoutMetrics'
import { SignatureCard } from '@quiver/core-ui/components/ui/metric-card'
import { cn } from '@quiver/core-ui/lib/utils'
import type { CSSProperties, ReactNode } from 'react'

export function toneClass(tone: 'up' | 'down' | 'flat'): string {
  if (tone === 'up') return 'text-forest'
  if (tone === 'down') return 'text-destructive'
  return 'text-muted-foreground'
}

export function ScenarioMetricRow({
  name,
  swatchClass,
  swatchStyle,
  value,
  delta,
  hint,
  isBest,
}: {
  name: string
  swatchClass?: string
  swatchStyle?: CSSProperties
  value: string
  delta: number | null
  hint?: ReactNode
  isBest?: boolean
}) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-2 rounded-md px-1.5 py-1 text-xs leading-snug',
        isBest && 'bg-muted/70',
      )}
    >
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <span
          className={cn('size-2 shrink-0 rounded-full', swatchClass)}
          style={swatchStyle}
          aria-hidden
        />
        <span className={cn('truncate font-medium', isBest && 'font-semibold')}>{name}</span>
        {isBest ? (
          <span className="bg-foreground text-background shrink-0 rounded px-1 py-px text-[9px] font-semibold uppercase tracking-wide">
            Best
          </span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
        <span className={cn('font-semibold', isBest && 'text-foreground')}>{value}</span>
        {delta == null ? (
          <span className="text-muted-foreground w-10 text-right">—</span>
        ) : (
          <span
            className={cn('w-10 text-right font-semibold', toneClass(relativeChangeTone(delta)))}
          >
            {formatRelativeChangePct(delta)}
          </span>
        )}
        {hint}
      </span>
    </div>
  )
}

export function MetricCardShell({
  variant,
  title,
  subtitle,
  titleAction,
  children,
}: {
  variant: 'gold' | 'forest' | 'nightfall' | 'danger'
  title: string
  subtitle?: string
  titleAction?: ReactNode
  children: ReactNode
}) {
  return (
    <SignatureCard variant={variant} contentClassName="flex flex-col gap-2.5 px-4 pb-3.5">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <div className="inline-flex min-w-0 items-center gap-1">
          <div className="text-foreground text-sm font-semibold tracking-tight">{title}</div>
          {titleAction}
        </div>
        {subtitle != null ? (
          <div className="text-muted-foreground text-xs leading-snug">{subtitle}</div>
        ) : null}
      </div>
      <div className="flex flex-col gap-0.5">{children}</div>
    </SignatureCard>
  )
}

export function bestIds<T extends { id: string }>(
  entries: T[],
  valueOf: (e: T) => number,
): Set<string> {
  const best = Math.max(...entries.map(valueOf))
  return new Set(entries.filter((e) => valueOf(e) === best).map((e) => e.id))
}
