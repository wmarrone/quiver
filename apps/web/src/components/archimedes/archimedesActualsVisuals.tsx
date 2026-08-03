import { Cell, Pie, PieChart } from '@quiver/core-ui/components/charts'
import { ChartContainer, type ChartConfig } from '@quiver/core-ui/components/ui/chart'
import { cn } from '@quiver/core-ui/lib/utils'

export type RingSegment = {
  key: string
  value: number
  color: string
}

const EMPTY_SEGMENT: RingSegment = {
  key: 'empty',
  value: 1,
  color: 'var(--muted)',
}

/** Compact multi-segment donut sized to match the plan projection driver donuts. */
export function Ring({
  segments,
  centerLabel,
  className,
}: {
  segments: RingSegment[]
  centerLabel?: string
  className?: string
}) {
  const positive = segments.filter((s) => Number.isFinite(s.value) && s.value > 0)
  const data = positive.length > 0 ? positive : [EMPTY_SEGMENT]

  const config = Object.fromEntries(
    data.map((s) => [s.key, { label: s.key, color: s.color }]),
  ) satisfies ChartConfig

  return (
    <div className={cn('relative size-24 shrink-0', className)} aria-hidden>
      <ChartContainer config={config} className="aspect-square size-full">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="key"
            innerRadius={30}
            outerRadius={44}
            strokeWidth={0}
            isAnimationActive={false}
          >
            {data.map((s) => (
              <Cell key={s.key} fill={`var(--color-${s.key})`} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
      {centerLabel != null ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="text-foreground text-lg font-semibold tabular-nums tracking-tight">
            {centerLabel}
          </span>
        </div>
      ) : null}
    </div>
  )
}

/** Dotted legend rows with the value emphasized over its label. */
export function RingLegend({
  items,
}: {
  items: Array<{ color: string; value: string; label: string }>
}) {
  return (
    <div className="flex flex-col gap-0.5">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-baseline gap-1.5">
          <span
            className="size-1.5 shrink-0 -translate-y-px rounded-full"
            style={{ backgroundColor: item.color }}
            aria-hidden
          />
          <span className="text-foreground text-sm font-semibold tabular-nums">{item.value}</span>
          <span className="text-muted-foreground text-xs">{item.label}</span>
        </span>
      ))}
    </div>
  )
}
