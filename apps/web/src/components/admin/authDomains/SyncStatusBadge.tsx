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
  verifying: {
    label: 'Verifying',
    className: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300',
    spin: true,
  },
  verified: {
    label: 'Verified',
    className: 'border-yellow-500/30 bg-yellow-500/10 text-yellow-800 dark:text-yellow-300',
  },
  provisioning: {
    label: 'Provisioning',
    className: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300',
    spin: true,
  },
  active: {
    label: 'Active',
    className: 'border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-300',
  },
  deprovisioning: {
    label: 'Deprovisioning',
    className: 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300',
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
