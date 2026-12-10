import { classifyDueDateStatus, dueDateStatusText } from '@/components/operational/opsDueStatus'
import { SeverityIcon } from '@/components/operational/OpsSeverityIcon'
import { formatDate } from '@/lib/format'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'

type OpsDueDateCellProps = {
  dueDate: string | null
  deactivatedAt: string | null
  label?: string | null
  statusPrefix: string
}

export function OpsDueDateCell({
  dueDate,
  deactivatedAt,
  label,
  statusPrefix,
}: OpsDueDateCellProps) {
  if (dueDate == null || dueDate.trim() === '') {
    return <span className="text-muted-foreground text-sm">—</span>
  }

  const formattedDate = formatDate(dueDate)
  const status = classifyDueDateStatus({ dueDate, deactivatedAt })

  if (status.kind === 'none') {
    if (label == null) {
      return <span className="text-sm tabular-nums">{formattedDate}</span>
    }
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm tabular-nums">
        <span>{formattedDate}</span> <span className="text-muted-foreground">{label}</span>
      </span>
    )
  }

  const severity = status.kind === 'overdue' ? 'critical' : 'warning'
  const statusText = dueDateStatusText(status, statusPrefix)

  return (
    <span
      className={
        label != null
          ? 'inline-flex items-center gap-1.5 whitespace-nowrap text-sm tabular-nums'
          : 'inline-flex items-center gap-1.5 text-sm tabular-nums'
      }
    >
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
      {label != null ? (
        <>
          {' '}
          <span className="text-muted-foreground">{label}</span>
        </>
      ) : null}
    </span>
  )
}
