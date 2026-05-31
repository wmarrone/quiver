import type { CdrVisit } from '../../entities/CdrVisit'

function sameCalendarDayUtc(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  )
}

export function resolveVisitForMeasure(
  observedAt: Date,
  visits: readonly CdrVisit[],
): CdrVisit | null {
  const dayMs = 24 * 60 * 60 * 1000
  const windowStart = new Date(observedAt.getTime() - dayMs)
  const windowEnd = new Date(observedAt.getTime() + dayMs)

  const candidates = visits.filter((v) => {
    const anchor = v.scheduledAt ?? v.startedAt
    if (anchor == null) return false
    return anchor >= windowStart && anchor <= windowEnd
  })

  const inProgress = candidates.filter((v) => {
    if (v.startedAt == null || v.endedAt == null) return false
    return (
      v.startedAt.getTime() <= observedAt.getTime() && observedAt.getTime() <= v.endedAt.getTime()
    )
  })

  if (inProgress.length === 1) return inProgress[0]!
  if (inProgress.length > 1) return null

  const sameDay = candidates.filter((v) => {
    if (v.scheduledAt == null) return false
    return sameCalendarDayUtc(v.scheduledAt, observedAt)
  })

  if (sameDay.length === 1) return sameDay[0]!
  return null
}
