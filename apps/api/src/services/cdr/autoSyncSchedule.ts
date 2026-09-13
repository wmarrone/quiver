import type { OrgEhrConnectionAutoSyncResponse } from '@quiver/types'
import {
  isChicagoWeekdayBusinessHours,
  nextChicagoHalfHourAfter,
  nextChicagoWeekdayOpen,
} from './sunoFeed/chicagoWeekdayHours'

export type AutoSyncConnectionFields = {
  autoSyncEnabled: boolean
  autoSyncIntervalMinutes: number | null
  lastScheduledSuccessAt: Date | null
  lastScheduledFinishedAt: Date | null
  autoSyncPausedAt: Date | null
  autoSyncPauseReason: string | null
  lastTestStatus: string | null
  pendingFullResyncAt: Date | null
  pendingFileImportAt: Date | null
  /** Required so weekday due cannot silently no-op when the gate stamp is omitted. */
  patientCsvImportedAt: Date | null
}

export function effectiveAutoSyncIntervalMinutes(
  orgIntervalMinutes: number | null,
  platformDefaultMinutes: number,
): number {
  return orgIntervalMinutes ?? platformDefaultMinutes
}

export function computeNextDueAt(
  lastScheduledSuccessAt: Date | null,
  effectiveIntervalMinutes: number,
  now: Date = new Date(),
): string {
  if (lastScheduledSuccessAt == null) {
    return now.toISOString()
  }
  const next = new Date(lastScheduledSuccessAt.getTime() + effectiveIntervalMinutes * 60_000)
  return next.toISOString()
}

/**
 * Weekday gated display: next in-window Chicago `:00`/`:30`, else overdue-aware
 * interval vs next weekday 08:00. Never returns 18:00 as a weekday due time.
 */
export function computeWeekdayGatedNextDueAt(
  lastScheduledSuccessAt: Date | null,
  effectiveIntervalMinutes: number,
  now: Date,
): string {
  const grid = nextChicagoHalfHourAfter(now)
  if (isChicagoWeekdayBusinessHours(grid)) {
    return grid.toISOString()
  }
  const intervalNext =
    lastScheduledSuccessAt == null
      ? now
      : new Date(lastScheduledSuccessAt.getTime() + effectiveIntervalMinutes * 60_000)
  if (intervalNext.getTime() <= now.getTime()) {
    return now.toISOString()
  }
  const nextOpen = nextChicagoWeekdayOpen(now)
  return new Date(Math.min(intervalNext.getTime(), nextOpen.getTime())).toISOString()
}

export function isAutoSyncRetestRequired(lastTestStatus: string | null): boolean {
  return lastTestStatus !== 'success'
}

function hasDueNowFlag(connection: AutoSyncConnectionFields): boolean {
  return connection.pendingFullResyncAt != null || connection.pendingFileImportAt != null
}

export function toAutoSyncResponse(
  connection: AutoSyncConnectionFields,
  platformDefaultMinutes: number,
  now: Date = new Date(),
): OrgEhrConnectionAutoSyncResponse {
  const effectiveIntervalMinutes = effectiveAutoSyncIntervalMinutes(
    connection.autoSyncIntervalMinutes,
    platformDefaultMinutes,
  )
  const retestRequired = isAutoSyncRetestRequired(connection.lastTestStatus)
  // MySQL tinyint(1) can arrive as 0/1 from TypeORM; JSON must be true/false for clients.
  const enabled = Boolean(connection.autoSyncEnabled)
  let nextDueAt: string | null = null
  if (enabled && connection.autoSyncPausedAt == null && !retestRequired) {
    if (hasDueNowFlag(connection)) {
      nextDueAt = now.toISOString()
    } else if (
      isChicagoWeekdayBusinessHours(now) &&
      connection.patientCsvImportedAt != null
    ) {
      nextDueAt = computeWeekdayGatedNextDueAt(
        connection.lastScheduledSuccessAt,
        effectiveIntervalMinutes,
        now,
      )
    } else {
      nextDueAt = computeNextDueAt(
        connection.lastScheduledSuccessAt,
        effectiveIntervalMinutes,
        now,
      )
    }
  }
  return {
    enabled,
    intervalMinutes: connection.autoSyncIntervalMinutes,
    effectiveIntervalMinutes,
    nextDueAt,
    pausedAt: connection.autoSyncPausedAt?.toISOString() ?? null,
    pauseReason: connection.autoSyncPauseReason,
    lastScheduledSuccessAt: connection.lastScheduledSuccessAt?.toISOString() ?? null,
    lastScheduledFinishedAt: connection.lastScheduledFinishedAt?.toISOString() ?? null,
    retestRequired: enabled && retestRequired,
    pendingFullResyncAt: connection.pendingFullResyncAt?.toISOString() ?? null,
    pendingFileImportAt: connection.pendingFileImportAt?.toISOString() ?? null,
  }
}

export function isOrgDueForScheduledHarvest(
  connection: AutoSyncConnectionFields,
  platformDefaultMinutes: number,
  now: Date = new Date(),
): boolean {
  if (!connection.autoSyncEnabled) return false
  if (connection.autoSyncPausedAt != null) return false
  if (isAutoSyncRetestRequired(connection.lastTestStatus)) return false
  if (hasDueNowFlag(connection)) return true
  if (isChicagoWeekdayBusinessHours(now) && connection.patientCsvImportedAt != null) {
    return true
  }
  const interval = effectiveAutoSyncIntervalMinutes(
    connection.autoSyncIntervalMinutes,
    platformDefaultMinutes,
  )
  if (connection.lastScheduledSuccessAt == null) return true
  const elapsedMs = now.getTime() - connection.lastScheduledSuccessAt.getTime()
  return elapsedMs >= interval * 60_000
}
