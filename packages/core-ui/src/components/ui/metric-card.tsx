import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@quiver/core-ui/lib/utils'

const metricCardVariants = cva('relative text-[var(--metric-color)]', {
  variants: {
    variant: {
      gold: '[--metric-color:var(--gold)]',
      nightfall: '[--metric-color:var(--night)]',
      forest: '[--metric-color:var(--forest)]',
      danger: '[--metric-color:var(--destructive)]',
    },
  },
  defaultVariants: {
    variant: 'gold',
  },
})

const deltaVariants = cva('flex items-center gap-1 text-[0.6875rem] font-medium', {
  variants: {
    tone: {
      up: 'text-forest',
      down: 'text-destructive',
      flat: 'text-muted-foreground',
      warn: 'text-destructive',
    },
  },
  defaultVariants: {
    tone: 'flat',
  },
})

function MetricCardArrow({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      className={cn('pointer-events-none absolute left-0 top-0 z-10 block h-7 w-full', className)}
      viewBox="0 110 1206 110"
      preserveAspectRatio="xMidYMin meet"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M71.0947 212.776H0L90.8506 107.889L0 3L71.0947 3L172.303 107.889L71.0947 212.776Z"
        fill="currentColor"
      />
      <path
        d="M166.095 212.776L95 212.776L185.851 107.889L95 3L166.095 3L267.303 107.889L166.095 212.776Z"
        fill="currentColor"
      />
      <path
        d="M261.095 212.776H190L280.851 107.889L190 3L261.095 3L362.303 107.889L261.095 212.776Z"
        fill="currentColor"
      />
      <rect
        x="1018.3"
        y="96"
        width="24"
        height="828.3"
        transform="rotate(90 1018.3 96)"
        fill="currentColor"
      />
      <path
        d="M1014.3 108C1014.3 63 979.303 48.9803 979.303 48.9803V0L1205.3 108L979.303 216V166.715C979.303 166.715 1014.3 153 1014.3 108Z"
        fill="currentColor"
      />
    </svg>
  )
}

function MetricCard({
  className,
  variant,
  children,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof metricCardVariants>) {
  return (
    <div
      data-slot="metric-card"
      data-variant={variant}
      className={cn(metricCardVariants({ variant }), className)}
      {...props}
    >
      <MetricCardArrow />
      <div className="card-chamfer border-border bg-card shadow-card relative border pb-3.5 pt-8">
        {children}
      </div>
    </div>
  )
}

function MetricCardLabel({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="metric-card-label"
      className={cn(
        'text-muted-foreground px-3.5 text-[0.625rem] font-medium uppercase tracking-[0.05em]',
        className,
      )}
      {...props}
    />
  )
}

function MetricCardValue({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="metric-card-value"
      className={cn(
        'font-heading px-3.5 text-[2rem] font-medium tabular-nums leading-none',
        className,
      )}
      {...props}
    />
  )
}

function MetricCardDelta({
  className,
  tone,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof deltaVariants>) {
  return (
    <div
      data-slot="metric-card-delta"
      className={cn(deltaVariants({ tone }), 'mt-1.5 px-3.5', className)}
      {...props}
    />
  )
}

export {
  MetricCard,
  MetricCardArrow,
  MetricCardLabel,
  MetricCardValue,
  MetricCardDelta,
  metricCardVariants,
}
