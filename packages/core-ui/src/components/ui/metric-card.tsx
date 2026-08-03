import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@quiver/core-ui/lib/utils'

const metricCardVariants = cva('relative', {
  variants: {
    variant: {
      gold: '[--metric-color:var(--gold)]',
      nightfall: '[--metric-color:var(--night)]',
      /** Mid gray (Nightfall Steel) — informational / secondary surfaces. */
      steel: '[--metric-color:var(--night-steel)]',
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

/**
 * The signature horizontal arrow, verbatim from
 * assets/brand/Brand-Elements/AA-Arrow-Horizontal-*.svg (viewBox 0 0 121 21).
 * Both halves of the card motif crop this same path via viewBox rather than
 * redrawing it, so the geometry can never drift from the Brand Hub source.
 */
const ARROW_BODY_PATH =
  'M120.5 10.4924L102.665 20.4131C103.238 17.8454 103.58 15.2372 103.701 12.621C75.2619 12.622 46.8205 12.6395 18.3831 12.6625L13.5053 17.5454L9.50577 17.5468L14.3822 12.6639L12.3825 12.6652L7.50464 17.5482L3.50514 17.5496L10.5015 10.5449L3.49824 3.54714L7.49911 3.54576L12.3797 8.4232L14.3795 8.42182L9.49886 3.54438L13.4984 3.543L18.379 8.41906L18.3817 8.41768C18.381 8.40581 18.381 8.39363 18.3803 8.38176L103.7 8.37762C103.576 5.7616 103.23 3.15407 102.656 0.586975L120.5 10.4924Z'

const ARROW_FLETCHING_TIP_PATH =
  'M8.50175 10.5463L4.50364 14.5494L0.504143 14.5507L4.50226 10.5477L0.5 6.54875L4.49949 6.54737L8.50175 10.5463Z'

/**
 * Per the brand guide (05 · Signature treatment), only the arrow's *bottom
 * half* hangs from the card's top edge — so every viewBox starts at the
 * arrow's centreline (y=10.5) and is 9.9131 tall (down to the barb at 20.4131).
 *
 * The motif is three pieces so the card can grow without distorting the art:
 * fletching pinned left, arrowhead pinned right, and a plain shaft bar that
 * absorbs all the flex. The bar's height is the shaft's share of the motif —
 * (12.6625 - 10.5) / 9.9131 — so it lines up with the shaft inside both SVGs.
 *
 * The strip insets from the left by --chamfer so the fletching lands on the
 * card's real top edge rather than floating over the cut corner. The right
 * corner is square, so the arrowhead sits flush in it.
 */
const ARROW_FLETCHING_VIEW_BOX = '0.5 10.5 17.8831 9.9131'
const ARROW_HEAD_VIEW_BOX = '102.656 10.5 17.844 9.9131'
const ARROW_SHAFT_HEIGHT = '21.815%'

function MetricCardArrow({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none absolute top-0 z-10 flex items-start text-[var(--metric-color)]',
        'left-[var(--chamfer)] right-0 h-[var(--card-arrow-height)]',
        className,
      )}
    >
      <svg
        className="block h-full w-auto flex-none"
        viewBox={ARROW_FLETCHING_VIEW_BOX}
        xmlns="http://www.w3.org/2000/svg"
      >
        <path d={ARROW_BODY_PATH} fill="currentColor" />
        <path d={ARROW_FLETCHING_TIP_PATH} fill="currentColor" />
      </svg>
      <div className="min-w-0 flex-1 bg-current" style={{ height: ARROW_SHAFT_HEIGHT }} />
      <svg
        className="block h-full w-auto flex-none"
        viewBox={ARROW_HEAD_VIEW_BOX}
        xmlns="http://www.w3.org/2000/svg"
      >
        <path d={ARROW_BODY_PATH} fill="currentColor" />
      </svg>
    </div>
  )
}

type SignatureCardProps = React.ComponentProps<'div'> &
  VariantProps<typeof metricCardVariants> & {
    /** Classes merged onto the chamfered content panel (not the outer wrapper). */
    contentClassName?: string
  }

/**
 * Signature brand chrome only: colored top arrow + chamfered card panel.
 * Put any layout inside — unlike {@link MetricCard}, this does not prescribe
 * label / value / delta structure.
 */
function SignatureCard({
  className,
  contentClassName,
  variant,
  children,
  ...props
}: SignatureCardProps) {
  return (
    <div
      data-slot="signature-card"
      data-variant={variant}
      className={cn(metricCardVariants({ variant }), className)}
      {...props}
    >
      <MetricCardArrow />
      <div
        className={cn(
          'chamfer-tl border-border bg-card shadow-card relative border pt-6',
          contentClassName,
        )}
      >
        {children}
      </div>
    </div>
  )
}

/**
 * Prescriptive signature metric: label, value, and optional delta.
 * For freeform layouts, use {@link SignatureCard} instead.
 */
function MetricCard({
  className,
  variant,
  children,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof metricCardVariants>) {
  return (
    <SignatureCard
      data-slot="metric-card"
      variant={variant}
      className={className}
      contentClassName="pb-3.5"
      {...props}
    >
      {children}
    </SignatureCard>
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
        'font-heading px-3.5 text-[2rem] font-medium tabular-nums leading-none text-[var(--metric-color)]',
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
  SignatureCard,
  MetricCard,
  MetricCardArrow,
  MetricCardLabel,
  MetricCardValue,
  MetricCardDelta,
  metricCardVariants,
}
