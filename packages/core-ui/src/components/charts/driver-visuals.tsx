import { ChartContainer, type ChartConfig } from '../ui/chart'
import { cn } from '../../lib/utils'
import type { ReactNode } from 'react'
import { Cell, Pie, PieChart } from 'recharts'

const mixConfig = {
  private: { label: 'Private', color: 'var(--muted-foreground)' },
  tpa: { label: 'TPA', color: 'var(--color-forest-700, var(--foreground))' },
} satisfies ChartConfig

/** Compact private vs TPA donut. */
export function MixDonut({
  privateShare,
  centerLabel,
  className,
  size = 'md',
}: {
  /** 0–1 private share; remainder is TPA. */
  privateShare: number
  centerLabel?: string
  className?: string
  size?: 'md' | 'lg'
}) {
  const priv = Math.max(0, Math.min(1, privateShare))
  const tpa = 1 - priv
  const data = [
    { key: 'private', value: Math.max(priv, 0.0001) },
    { key: 'tpa', value: Math.max(tpa, 0.0001) },
  ]
  const box = size === 'lg' ? 'size-[96px]' : 'size-20'
  const inner = size === 'lg' ? 30 : 24
  const outer = size === 'lg' ? 44 : 36
  return (
    <div className={cn('relative shrink-0', box, className)}>
      <ChartContainer config={mixConfig} className="aspect-square size-full">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="key"
            innerRadius={inner}
            outerRadius={outer}
            strokeWidth={0}
            isAnimationActive={false}
          >
            <Cell fill="var(--color-private)" />
            <Cell fill="var(--color-tpa)" />
          </Pie>
        </PieChart>
      </ChartContainer>
      {centerLabel != null ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span
            className={cn(
              'text-foreground font-semibold tabular-nums',
              size === 'lg' ? 'text-sm' : 'text-xs',
            )}
          >
            {centerLabel}
          </span>
        </div>
      ) : null}
    </div>
  )
}

export function MixLegend({ privateLabel, tpaLabel }: { privateLabel: string; tpaLabel: string }) {
  return (
    <div className="text-muted-foreground flex flex-col gap-0.5 text-[11px] tabular-nums">
      <span className="inline-flex items-center gap-1.5">
        <span className="bg-muted-foreground size-1.5 shrink-0 rounded-full" aria-hidden />
        {privateLabel}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span
          className="bg-(--color-forest-700,var(--foreground)) size-1.5 shrink-0 rounded-full"
          aria-hidden
        />
        {tpaLabel}
      </span>
    </div>
  )
}

export function DriverPanel({
  title,
  children,
  alert = false,
  titleAction,
}: {
  title: string
  children: ReactNode
  alert?: boolean
  titleAction?: ReactNode
}) {
  return (
    <div
      className={cn(
        'border-border/80 flex min-w-0 flex-col gap-3 rounded-xl border p-3',
        alert && 'border-destructive bg-destructive/5',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
          {title}
        </div>
        {titleAction}
      </div>
      {children}
    </div>
  )
}
