import type { VcpActualsHorizon } from '@quiver/types'

export type TrailingMonthWindow = {
  startInclusive: Date
  endInclusive: Date
  endExclusive: Date
  periodStart: string
  periodEnd: string
}

function isoDateUtc(d: Date): string {
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Last UTC calendar day of the month before `asOf`. */
export function lastCompletedMonthEnd(asOf: Date = new Date()): Date {
  const y = asOf.getUTCFullYear()
  const m = asOf.getUTCMonth()
  return new Date(Date.UTC(y, m, 0, 23, 59, 59, 999))
}

export function trailingMonthWindow(horizon: VcpActualsHorizon, asOf?: Date): TrailingMonthWindow {
  const endInclusive = lastCompletedMonthEnd(asOf)
  const monthCount = horizon === 'T3' ? 3 : 12
  const endYear = endInclusive.getUTCFullYear()
  const endMonth = endInclusive.getUTCMonth()
  const startInclusive = new Date(Date.UTC(endYear, endMonth - (monthCount - 1), 1, 0, 0, 0, 0))
  const endExclusive = new Date(Date.UTC(endYear, endMonth + 1, 1, 0, 0, 0, 0))
  return {
    startInclusive,
    endInclusive,
    endExclusive,
    periodStart: isoDateUtc(startInclusive),
    periodEnd: isoDateUtc(endInclusive),
  }
}
