import type { Severity } from '@/components/operational/opsSignals'
import { cn } from '@quiver/core-ui/lib/utils'
import { AlertCircleIcon, InfoIcon, TriangleAlertIcon } from 'lucide-react'

export function SeverityIcon({ severity, className }: { severity: Severity; className?: string }) {
  if (severity === 'critical') {
    return (
      <AlertCircleIcon
        className={cn('text-destructive size-3.5 shrink-0', className)}
        aria-hidden
      />
    )
  }
  if (severity === 'warning') {
    return (
      <TriangleAlertIcon className={cn('text-warning size-3.5 shrink-0', className)} aria-hidden />
    )
  }
  return <InfoIcon className={cn('text-info size-3.5 shrink-0', className)} aria-hidden />
}
