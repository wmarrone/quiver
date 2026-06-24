import {
  combineVcpHoursMinutes,
  splitVcpMinutes,
  VCP_TIME_MAX_HOURS,
  VCP_TIME_MINUTE_OPTIONS,
  type VcpTimeMinuteOption,
} from '@/components/vcp/vcpTimeFormat'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { cn } from '@quiver/core-ui/lib/utils'
import { useMemo } from 'react'

type VcpTimeDurationInputProps = {
  value: number | null
  onChange: (minutes: number | null) => void
  size?: 'hero' | 'compact'
  'aria-label'?: string
}

const HOUR_OPTIONS = Array.from({ length: VCP_TIME_MAX_HOURS + 1 }, (_, index) => index)

export function VcpTimeDurationInput({
  value,
  onChange,
  size = 'hero',
  'aria-label': ariaLabel,
}: VcpTimeDurationInputProps) {
  const { hours, minutes } = useMemo(() => splitVcpMinutes(value), [value])
  const compact = size === 'compact'

  const emitChange = (nextHours: number, nextMinutes: VcpTimeMinuteOption) => {
    onChange(combineVcpHoursMinutes(nextHours, nextMinutes))
  }

  return (
    <div
      className={cn('flex items-center justify-center gap-1', compact ? 'text-sm' : 'text-base')}
      aria-label={ariaLabel}
    >
      <Select value={String(hours)} onValueChange={(raw) => emitChange(Number(raw), minutes)}>
        <SelectTrigger
          size={compact ? 'sm' : 'default'}
          className={cn(
            'tabular-nums',
            compact
              ? 'h-8 min-w-[3.25rem]'
              : 'h-full min-w-[3.75rem] max-w-[4.5rem] text-xl font-semibold',
          )}
          aria-label={ariaLabel != null ? `${ariaLabel} hours` : 'Hours'}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {HOUR_OPTIONS.map((hour) => (
            <SelectItem key={hour} value={String(hour)}>
              {hour}h
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={String(minutes)}
        onValueChange={(raw) => emitChange(hours, Number(raw) as VcpTimeMinuteOption)}
      >
        <SelectTrigger
          size={compact ? 'sm' : 'default'}
          className={cn(
            'tabular-nums',
            compact
              ? 'h-8 min-w-[3.75rem]'
              : 'h-full min-w-[4.25rem] max-w-[5rem] text-xl font-semibold',
          )}
          aria-label={ariaLabel != null ? `${ariaLabel} minutes` : 'Minutes'}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {VCP_TIME_MINUTE_OPTIONS.map((minute) => (
            <SelectItem key={minute} value={String(minute)}>
              {minute}m
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
