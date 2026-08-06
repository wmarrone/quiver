import { VcpTimeDurationInput } from '@/components/vcp/VcpTimeDurationInput'
import { formatVcpMinutesAsHoursMinutes } from '@/components/vcp/vcpTimeFormat'
import { Popover, PopoverContent, PopoverTrigger } from '@quiver/core-ui/components/ui/popover'
import { cn } from '@quiver/core-ui/lib/utils'
import { useCallback, useState } from 'react'

type VcpTimeGoalEditableProps = {
  value: number | null
  onValueChange: (value: number | null) => void
  className?: string
  'aria-label'?: string
  disabled?: boolean
}

export function VcpTimeGoalEditable({
  value,
  onValueChange,
  className,
  'aria-label': ariaLabel,
  disabled = false,
}: VcpTimeGoalEditableProps) {
  const [open, setOpen] = useState(false)

  const handleChange = useCallback(
    (minutes: number | null) => {
      onValueChange(minutes)
      setOpen(false)
    },
    [onValueChange],
  )

  const displayText = value === null ? '—' : formatVcpMinutesAsHoursMinutes(value)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex min-h-8 min-w-0 items-center justify-center rounded-lg px-2.5 py-1 text-sm font-semibold tabular-nums transition-colors',
            'hover:bg-muted/60 focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-0',
            disabled && 'pointer-events-none opacity-50',
            className,
          )}
          aria-label={ariaLabel}
          disabled={disabled}
        >
          {displayText}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-3" align="center">
        <VcpTimeDurationInput
          value={value}
          onChange={handleChange}
          size="compact"
          aria-label={ariaLabel}
        />
      </PopoverContent>
    </Popover>
  )
}
