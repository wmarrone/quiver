export const VCP_TIME_MINUTE_OPTIONS = [0, 15, 30, 45] as const

export type VcpTimeMinuteOption = (typeof VCP_TIME_MINUTE_OPTIONS)[number]

export const VCP_TIME_MAX_HOURS = 12

export function snapVcpMinutesToQuarterHour(minutes: number): VcpTimeMinuteOption {
  const normalized = ((minutes % 60) + 60) % 60
  const snapped = Math.round(normalized / 15) * 15
  return (snapped === 60 ? 0 : snapped) as VcpTimeMinuteOption
}

export function formatVcpMinutesAsHoursMinutes(minutes: number | null): string {
  if (minutes === null) {
    return '0m'
  }
  if (minutes === 0) {
    return '0m'
  }
  if (minutes < 60) {
    return `${minutes}m`
  }
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  if (remainder === 0) {
    return `${hours}h`
  }
  return `${hours}h ${remainder}m`
}

export function splitVcpMinutes(minutes: number | null): {
  hours: number
  minutes: VcpTimeMinuteOption
} {
  if (minutes === null) {
    return { hours: 0, minutes: 0 }
  }
  const maxMinutes = VCP_TIME_MAX_HOURS * 60 + 45
  const capped = Math.min(Math.max(0, minutes), maxMinutes)
  const snappedTotal = Math.min(Math.round(capped / 15) * 15, VCP_TIME_MAX_HOURS * 60)
  return {
    hours: Math.floor(snappedTotal / 60),
    minutes: (snappedTotal % 60) as VcpTimeMinuteOption,
  }
}

export function combineVcpHoursMinutes(hours: number, minutes: VcpTimeMinuteOption): number {
  const cappedHours = Math.min(Math.max(0, hours), VCP_TIME_MAX_HOURS)
  return cappedHours * 60 + minutes
}

const VCP_TIME_MIN_MINUTES = 0
const VCP_TIME_MAX_MINUTES = VCP_TIME_MAX_HOURS * 60 + 45
const VCP_TIME_STEP_MINUTES = 15

export function stepVcpMinutesByQuarterHour(
  minutes: number | null,
  direction: 1 | -1,
): number | null {
  if (minutes === null) {
    return direction > 0 ? VCP_TIME_STEP_MINUTES : null
  }
  const next = minutes + direction * VCP_TIME_STEP_MINUTES
  if (next < VCP_TIME_MIN_MINUTES) {
    return null
  }
  if (next > VCP_TIME_MAX_MINUTES) {
    return VCP_TIME_MAX_MINUTES
  }
  return next
}

export function formatVcpMinutesForDisplay(minutes: number | null): string {
  if (minutes === null) {
    return '—'
  }
  return formatVcpMinutesAsHoursMinutes(minutes)
}
