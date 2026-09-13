import { APPOINTMENT_STATUS_BY_KEY } from '@quiver/types'

export function visitDurationSeconds(
  scheduledAt: string | null,
  scheduledEndAt: string | null,
  typeDefaultSeconds: number | null | undefined,
): number | null {
  if (scheduledAt != null && scheduledEndAt != null) {
    const start = Date.parse(scheduledAt)
    const end = Date.parse(scheduledEndAt)
    if (!Number.isNaN(start) && !Number.isNaN(end) && end > start) {
      return Math.round((end - start) / 1000)
    }
  }
  return typeDefaultSeconds ?? null
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || seconds <= 0) return '—'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const rem = minutes % 60
  return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`
}

export function formatAppointmentStatus(status: string | null): string {
  if (status == null || status.length === 0) return '—'
  return APPOINTMENT_STATUS_BY_KEY.get(status)?.name ?? status
}

export function startOfLocalTodayIso(): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}
