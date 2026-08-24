import type { OrgEhrConnectionAutoSyncResponse } from '@quiver/types'

export type AutoSyncConnectionFields = {
  autoSyncEnabled: boolean
  autoSyncIntervalMinutes: number | null
  lastScheduledSuccessAt: Date | null
  lastScheduledFinishedAt: Date | null
  autoSyncPausedAt: Date | null
  autoSyncPauseReason: string | null
  lastTestStatus: string | null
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

export function isAutoSyncRetestRequired(lastTestStatus: string | null): boolean {
  return lastTestStatus !== 'success'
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
  return {
    enabled: connection.autoSyncEnabled,
    intervalMinutes: connection.autoSyncIntervalMinutes,
    effectiveIntervalMinutes,
    nextDueAt:
      connection.autoSyncEnabled && connection.autoSyncPausedAt == null && !retestRequired
        ? computeNextDueAt(connection.lastScheduledSuccessAt, effectiveIntervalMinutes, now)
        : null,
    pausedAt: connection.autoSyncPausedAt?.toISOString() ?? null,
    pauseReason: connection.autoSyncPauseReason,
    lastScheduledSuccessAt: connection.lastScheduledSuccessAt?.toISOString() ?? null,
    lastScheduledFinishedAt: connection.lastScheduledFinishedAt?.toISOString() ?? null,
    retestRequired: connection.autoSyncEnabled && retestRequired,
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
  const interval = effectiveAutoSyncIntervalMinutes(
    connection.autoSyncIntervalMinutes,
    platformDefaultMinutes,
  )
  if (connection.lastScheduledSuccessAt == null) return true
  const elapsedMs = now.getTime() - connection.lastScheduledSuccessAt.getTime()
  return elapsedMs >= interval * 60_000
}
