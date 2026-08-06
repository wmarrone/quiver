import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'

import { cn } from '@quiver/core-ui/lib/utils'

const badgeVariants = cva(
  'group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-all focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!',
  {
    variants: {
      variant: {
        // Nightfall, per --primary. Badges are usually plural on a page, so the
        // default stays the primary colour; gold is the accent variant below and
        // the guide asks for one dominant gold element per view.
        default: 'bg-primary text-primary-foreground [a]:hover:bg-night-600',
        secondary: 'bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80',
        // Accent badge — Golden Treasure needs a dark label; gold on white fails AA.
        gold: 'bg-gold text-night [a]:hover:bg-gold-deep',
        destructive:
          'bg-destructive/10 text-destructive focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:focus-visible:ring-destructive/40 [a]:hover:bg-destructive/20',
        success:
          'border-success-border bg-success-tint text-success-foreground [a]:hover:bg-success-tint/80',
        warning:
          'border-warning-border bg-warning-tint text-warning-foreground [a]:hover:bg-warning-tint/80',
        info: 'border-info-border bg-info-tint text-info-foreground [a]:hover:bg-info-tint/80',
        outline:
          'border-foreground/30 text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground',
        ghost: 'hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50',
        link: 'text-primary underline-offset-4 hover:underline',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

function Badge({
  className,
  variant = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'span'

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
