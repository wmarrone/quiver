import { Badge } from '@quiver/core-ui/components/ui/badge'
import { cn } from '@quiver/core-ui/lib/utils'

export type ImpersonationOnlyBadgeProps = {
  className?: string
}

export function ImpersonationOnlyBadge({ className }: ImpersonationOnlyBadgeProps) {
  return (
    <Badge
      variant="outline"
      className={cn('border-warning-border bg-warning-tint text-warning-foreground', className)}
      aria-label="Impersonation only"
    >
      Impersonation only
    </Badge>
  )
}
