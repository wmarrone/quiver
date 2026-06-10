import { Badge } from '@quiver/core-ui/components/ui/badge'
import { cn } from '@quiver/core-ui/lib/utils'

export type ImpersonationOnlyBadgeProps = {
  className?: string
}

export function ImpersonationOnlyBadge({ className }: ImpersonationOnlyBadgeProps) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'border-violet-500/30 bg-violet-500/10 text-violet-800 dark:text-violet-300',
        className,
      )}
      aria-label="Impersonation only"
    >
      Impersonation only
    </Badge>
  )
}
