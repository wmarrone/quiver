import {
  calibrationStatusText,
  classifyCalibrationStatus,
} from '@/components/operational/calibrationStatus'
import { SeverityIcon } from '@/components/operational/OpsSeverityIcon'
import { formatDate } from '@/lib/format'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'

type CalibrationDueCellProps = {
  calibrationDueDate: string | null
  deactivatedAt: string | null
}

export function CalibrationDueCell({ calibrationDueDate, deactivatedAt }: CalibrationDueCellProps) {
  if (calibrationDueDate == null || calibrationDueDate.trim() === '') {
    return <span className="text-muted-foreground text-sm">—</span>
  }

  const formattedDate = formatDate(calibrationDueDate)
  const status = classifyCalibrationStatus({ calibrationDueDate, deactivatedAt })

  if (status.kind === 'none') {
    return <span className="text-sm tabular-nums">{formattedDate}</span>
  }

  const severity = status.kind === 'overdue' ? 'critical' : 'warning'
  const statusText = calibrationStatusText(status)

  return (
    <span className="inline-flex items-center gap-1.5 text-sm tabular-nums">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="focus-visible:ring-ring inline-flex cursor-default items-center rounded-sm focus-visible:outline-none focus-visible:ring-2"
          >
            <SeverityIcon severity={severity} />
            <span className="sr-only">{statusText}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>{statusText}</TooltipContent>
      </Tooltip>
      <span>{formattedDate}</span>
    </span>
  )
}
