import {
  formatVcpMinutesForDisplay,
  stepVcpMinutesByQuarterHour,
  VCP_TIME_MAX_HOURS,
} from '@/components/vcp/vcpTimeFormat'
import { Button } from '@quiver/core-ui/components/ui/button'
import { cn } from '@quiver/core-ui/lib/utils'

type VcpTimeStepperInputProps = {
  value: number | null
  onChange: (minutes: number | null) => void
  compact?: boolean
  'aria-label'?: string
}

export function VcpTimeStepperInput({
  value,
  onChange,
  compact = false,
  'aria-label': ariaLabel,
}: VcpTimeStepperInputProps) {
  const maxMinutes = VCP_TIME_MAX_HOURS * 60 + 45
  const canIncrease = value === null || value < maxMinutes
  const canDecrease = value !== null

  return (
    <div
      className={cn(
        'flex w-full max-w-[11rem] items-center justify-between gap-1',
        compact ? 'text-sm' : 'text-base',
      )}
      aria-label={ariaLabel}
    >
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        className={cn('shrink-0', compact ? 'size-7' : 'size-8')}
        disabled={!canDecrease}
        aria-label={ariaLabel != null ? `Decrease ${ariaLabel}` : 'Decrease time'}
        onClick={() => onChange(stepVcpMinutesByQuarterHour(value, -1))}
      >
        <span aria-hidden="true" className="text-base font-semibold leading-none">
          −
        </span>
      </Button>
      <span
        className={cn(
          'min-w-0 flex-1 text-center font-semibold tabular-nums tracking-tight',
          compact ? 'text-sm' : 'text-3xl',
        )}
      >
        {formatVcpMinutesForDisplay(value)}
      </span>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        className={cn('shrink-0', compact ? 'size-7' : 'size-8')}
        disabled={!canIncrease}
        aria-label={ariaLabel != null ? `Increase ${ariaLabel}` : 'Increase time'}
        onClick={() => onChange(stepVcpMinutesByQuarterHour(value, 1))}
      >
        <span aria-hidden="true" className="text-base font-semibold leading-none">
          +
        </span>
      </Button>
    </div>
  )
}
