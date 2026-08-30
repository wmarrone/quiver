import type { OrgEhrConnectionAutoSyncResponse } from '@quiver/types'

export type AutoSyncConnectionFields = {
  autoSyncEnabled: boolean
  autoSyncIntervalMinutes: number | null
  lastScheduledSuccessAt: Date | null
  lastScheduledFinishedAt: Date | null
  autoSyncPausedAt: Date | null
  autoSyncPauseReason: string | null
  lastTestStatus: string | null
  pendingFullResyncAt?: Date | null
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
  // MySQL tinyint(1) can arrive as 0/1 from TypeORM; JSON must be true/false for clients.
  const enabled = Boolean(connection.autoSyncEnabled)
  return {
    enabled,
    intervalMinutes: connection.autoSyncIntervalMinutes,
    effectiveIntervalMinutes,
    nextDueAt:
      enabled && connection.autoSyncPausedAt == null && !retestRequired
        ? connection.pendingFullResyncAt != null
          ? now.toISOString()
          : computeNextDueAt(connection.lastScheduledSuccessAt, effectiveIntervalMinutes, now)
        : null,
    pausedAt: connection.autoSyncPausedAt?.toISOString() ?? null,
    pauseReason: connection.autoSyncPauseReason,
    lastScheduledSuccessAt: connection.lastScheduledSuccessAt?.toISOString() ?? null,
    lastScheduledFinishedAt: connection.lastScheduledFinishedAt?.toISOString() ?? null,
    retestRequired: enabled && retestRequired,
    pendingFullResyncAt: connection.pendingFullResyncAt?.toISOString() ?? null,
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
  if (connection.pendingFullResyncAt != null) return true
  const interval = effectiveAutoSyncIntervalMinutes(
    connection.autoSyncIntervalMinutes,
    platformDefaultMinutes,
  )
  if (connection.lastScheduledSuccessAt == null) return true
  const elapsedMs = now.getTime() - connection.lastScheduledSuccessAt.getTime()
  return elapsedMs >= interval * 60_000
}
