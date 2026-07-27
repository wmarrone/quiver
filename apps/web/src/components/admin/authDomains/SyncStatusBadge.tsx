import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { cn } from '@quiver/core-ui/lib/utils'

type StatusKey =
  | 'unverified'
  | 'verifying'
  | 'verified'
  | 'provisioning'
  | 'active'
  | 'deprovisioning'
  | 'inactive'
  | 'error'

type BadgeVariant = 'outline' | 'info' | 'success' | 'warning' | 'destructive'

type StatusConfig = {
  label: string
  variant: BadgeVariant
  spin?: boolean
  strikethrough?: boolean
}

const STATUS_CONFIG: Record<StatusKey, StatusConfig> = {
  unverified: {
    label: 'Unverified',
    variant: 'outline',
  },
  // In-flight and intermediate states share Info; the spinner and label distinguish them.
  verifying: {
    label: 'Verifying',
    variant: 'info',
    spin: true,
  },
  verified: {
    label: 'Verified',
    variant: 'info',
  },
  provisioning: {
    label: 'Provisioning',
    variant: 'info',
    spin: true,
  },
  active: {
    label: 'Active',
    variant: 'success',
  },
  deprovisioning: {
    label: 'Deprovisioning',
    variant: 'warning',
    spin: true,
  },
  inactive: {
    label: 'Inactive',
    variant: 'outline',
    strikethrough: true,
  },
  error: {
    label: 'Error',
    variant: 'destructive',
  },
}

function isKnownStatus(s: string): s is StatusKey {
  return Object.prototype.hasOwnProperty.call(STATUS_CONFIG, s)
}

export type SyncStatusBadgeProps = {
  status: string
  className?: string
}

/**
 * Color-coded sync-status indicator. Maps the seven auth-domain sync states
 * (plus an `error` synthetic state for client-side surfaces) to Badge variants.
 * See docs/identity-and-auth-architecture.md §3.5.
 */
export function SyncStatusBadge({ status, className }: SyncStatusBadgeProps) {
  const key = isKnownStatus(status) ? status : 'unverified'
  const cfg = STATUS_CONFIG[key]
  return (
    <Badge
      variant={cfg.variant}
      className={cn('gap-1 capitalize', cfg.strikethrough === true && 'line-through', className)}
      data-status={key}
      aria-label={`Sync status: ${cfg.label}`}
    >
      {cfg.spin === true ? <Spinner className="size-3" aria-hidden="true" /> : null}
      <span>{cfg.label}</span>
    </Badge>
  )
}
