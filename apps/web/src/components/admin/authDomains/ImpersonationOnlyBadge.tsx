import { Badge } from '@quiver/core-ui/components/ui/badge'

export type ImpersonationOnlyBadgeProps = {
  className?: string
}

export function ImpersonationOnlyBadge({ className }: ImpersonationOnlyBadgeProps) {
  return (
    <Badge variant="warning" className={className} aria-label="Impersonation only">
      Impersonation only
    </Badge>
  )
}
