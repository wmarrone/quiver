import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@quiver/core-ui/lib/utils'

/**
 * Panel callout: alert chrome (chamfer + tinted border + left accent) sized for
 * longer guidance blocks. Prefer {@link Alert} for short, urgent inline messages.
 *
 * Chamfer is 10px (same as Alert) so the left accent bar stays readable.
 */
const calloutVariants = cva(
  'chamfer-tl relative flex w-full flex-col gap-2 border p-3 text-left text-sm [--chamfer:0.625rem]',
  {
    variants: {
      variant: {
        default:
          'border-info-border bg-card text-card-foreground border-l-[3px] border-l-info [&_[data-slot=callout-header]>svg]:text-info',
        info: 'border-info-border bg-info-tint text-info-foreground border-l-[3px] border-l-info *:data-[slot=callout-description]:text-info-foreground/80 [&_[data-slot=callout-header]>svg]:text-info',
        warning:
          'border-warning-border bg-warning-tint text-warning-foreground border-l-[3px] border-l-warning *:data-[slot=callout-description]:text-warning-foreground/80 [&_[data-slot=callout-header]>svg]:text-warning',
        success:
          'border-success-border bg-success-tint text-success-foreground border-l-[3px] border-l-success *:data-[slot=callout-description]:text-success-foreground/80 [&_[data-slot=callout-header]>svg]:text-success',
        destructive:
          'border-destructive-border bg-destructive-tint text-destructive border-l-[3px] border-l-destructive *:data-[slot=callout-description]:text-destructive/90 [&_[data-slot=callout-header]>svg]:text-destructive',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

function Callout({
  className,
  variant,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof calloutVariants>) {
  return (
    <div
      data-slot="callout"
      data-variant={variant ?? 'default'}
      role="note"
      className={cn(calloutVariants({ variant }), className)}
      {...props}
    />
  )
}

function CalloutHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="callout-header"
      className={cn('*:[svg]:size-3.5 *:[svg]:shrink-0 flex items-center gap-1.5', className)}
      {...props}
    />
  )
}

function CalloutTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="callout-title"
      className={cn('text-sm font-semibold tracking-tight', className)}
      {...props}
    />
  )
}

function CalloutDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="callout-description"
      className={cn(
        'text-muted-foreground text-xs leading-snug [&_a]:underline [&_a]:underline-offset-2',
        className,
      )}
      {...props}
    />
  )
}

export { Callout, CalloutHeader, CalloutTitle, CalloutDescription, calloutVariants }
