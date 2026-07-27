import { Badge } from '@quiver/core-ui/components/ui/badge'
import { cn } from '@quiver/core-ui/lib/utils'
import { Loader2 } from 'lucide-react'

type StatusKey =
  | 'unverified'
  | 'verifying'
  | 'verified'
  | 'provisioning'
  | 'active'
  | 'deprovisioning'
  | 'inactive'
  | 'error'

type StatusConfig = {
  label: string
  className: string
  spin?: boolean
  strikethrough?: boolean
}

const STATUS_CONFIG: Record<StatusKey, StatusConfig> = {
  unverified: {
    label: 'Unverified',
    className: 'bg-muted text-muted-foreground border-border',
  },
  // In-flight and intermediate states share Info (Nightfall Steel); the spinner and
  // label distinguish them. Green Suede is reserved for the terminal Active state.
  verifying: {
    label: 'Verifying',
    className: 'border-info-border bg-info-tint text-info-foreground',
    spin: true,
  },
  verified: {
    label: 'Verified',
    className: 'border-info-border bg-info-tint text-info-foreground',
  },
  provisioning: {
    label: 'Provisioning',
    className: 'border-info-border bg-info-tint text-info-foreground',
    spin: true,
  },
  active: {
    label: 'Active',
    className: 'border-success-border bg-success-tint text-success-foreground',
  },
  deprovisioning: {
    label: 'Deprovisioning',
    className: 'border-warning-border bg-warning-tint text-warning-foreground',
    spin: true,
  },
  inactive: {
    label: 'Inactive',
    className: 'bg-muted text-muted-foreground border-border',
    strikethrough: true,
  },
  error: {
    label: 'Error',
    className: 'border-destructive/30 bg-destructive/10 text-destructive',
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
 * (plus an `error` synthetic state for client-side surfaces) to consistent
 * colors. See docs/identity-and-auth-architecture.md §3.5.
 */
export function SyncStatusBadge({ status, className }: SyncStatusBadgeProps) {
  const key = isKnownStatus(status) ? status : 'unverified'
  const cfg = STATUS_CONFIG[key]
  return (
    <Badge
      variant="outline"
      className={cn(
        'gap-1 capitalize',
        cfg.className,
        cfg.strikethrough === true && 'line-through',
        className,
      )}
      data-status={key}
      aria-label={`Sync status: ${cfg.label}`}
    >
      {cfg.spin === true ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : null}
      <span>{cfg.label}</span>
    </Badge>
  )
}
