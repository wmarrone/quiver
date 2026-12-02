import type { DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import { PlatformJobRun } from '../../../entities/PlatformJobRun'
import { SCHEDULED_FAILURE_PAUSE_THRESHOLD } from '../scheduledHarvestJob'
import {
  isRunningIngestHeartbeatStale,
  SCHEDULED_FULL_SOURCE_REF,
  SCHEDULED_HARVEST_SOURCE_REFS,
  SCHEDULED_INCREMENTAL_SOURCE_REF,
  VISIT_WINDOW_SOURCE_REFS,
} from '../staleIngestRuns'
import { chicagoTodayOpenUtc } from '../sunoFeed/chicagoWeekdayHours'
import {
  REPEATED_TIME_BUDGET_CONSECUTIVE_TICKS,
  SCHEDULED_ACTIVE_WINDOW_MS,
  type VisitWindowTrigger,
} from './constants'

const SCHEDULED_ONLY_SOURCE_REFS = [
  SCHEDULED_INCREMENTAL_SOURCE_REF,
  SCHEDULED_FULL_SOURCE_REF,
] as const

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value)
}

/**
 * Narrow scheduled-active check (AC-19, BR-9): true iff a 30-min scheduled run for the org
 * is currently running with a live heartbeat, OR started within the last 5 minutes.
 * Never reuses `isOrgDueForScheduledHarvest`. Zero SQL `NOW()`.
 */
export async function findScheduledActiveOrgIds(
  dataSource: DataSource,
  orgIds: readonly number[],
  now: Date,
): Promise<Set<number>> {
  const active = new Set<number>()
  if (orgIds.length === 0) return active

  const cutoff = new Date(now.getTime() - SCHEDULED_ACTIVE_WINDOW_MS)
  const rows = await dataSource
    .getRepository(CdrIngestionRun)
    .createQueryBuilder('r')
    .select([
      'r.org_id AS orgId',
      'r.status AS status',
      'r.started_at AS startedAt',
      'r.updated_at AS updatedAt',
    ])
    .where('r.org_id IN (:...orgIds)', { orgIds })
    .andWhere('r.source_ref IN (:...refs)', { refs: [...SCHEDULED_ONLY_SOURCE_REFS] })
    .andWhere('(r.status = :running OR r.started_at >= :cutoff)', {
      running: 'running',
      cutoff,
    })
    .getRawMany<{
      orgId: number | string
      status: string
      startedAt: Date | string
      updatedAt: Date | string
    }>()

  for (const row of rows) {
    const orgId = Number(row.orgId)
    if (!Number.isFinite(orgId)) continue
    const startedAt = toDate(row.startedAt)
    if (startedAt.getTime() >= cutoff.getTime()) {
      active.add(orgId)
      continue
    }
    if (row.status === 'running' && !isRunningIngestHeartbeatStale(toDate(row.updatedAt), now)) {
      active.add(orgId)
    }
  }
  return active
}

/**
 * Weekday 06:00 CT catch-up dedup (AC-08): true iff any scheduled harvest or visit-window
 * run has already started at or after today's 06:00 America/Chicago instant. Zero SQL `NOW()`.
 */
export async function findAlreadyCaughtUpOrgIds(
  dataSource: DataSource,
  orgIds: readonly number[],
  now: Date,
): Promise<Set<number>> {
  const caughtUp = new Set<number>()
  if (orgIds.length === 0) return caughtUp

  const todayOpenUtc = chicagoTodayOpenUtc(now)
  const rows = await dataSource
    .getRepository(CdrIngestionRun)
    .createQueryBuilder('r')
    .select('DISTINCT r.org_id', 'orgId')
    .where('r.org_id IN (:...orgIds)', { orgIds })
    .andWhere('r.source_ref IN (:...refs)', { refs: [...SCHEDULED_HARVEST_SOURCE_REFS] })
    .andWhere('r.started_at >= :todayOpenUtc', { todayOpenUtc })
    .getRawMany<{ orgId: number | string }>()

  for (const row of rows) {
    const orgId = Number(row.orgId)
    if (Number.isFinite(orgId)) caughtUp.add(orgId)
  }
  return caughtUp
}

export async function findLastVisitWindowStartedAtByOrg(
  dataSource: DataSource,
  orgIds: readonly number[],
): Promise<Map<number, Date>> {
  const byOrg = new Map<number, Date>()
  if (orgIds.length === 0) return byOrg

  const rows = await dataSource
    .getRepository(CdrIngestionRun)
    .createQueryBuilder('r')
    .select('r.org_id', 'orgId')
    .addSelect('MAX(r.started_at)', 'lastStartedAt')
    .where('r.org_id IN (:...orgIds)', { orgIds })
    .andWhere('r.source_ref IN (:...refs)', { refs: [...VISIT_WINDOW_SOURCE_REFS] })
    .groupBy('r.org_id')
    .getRawMany<{ orgId: number | string; lastStartedAt: Date | string | null }>()

  for (const row of rows) {
    const orgId = Number(row.orgId)
    if (!Number.isFinite(orgId) || row.lastStartedAt == null) continue
    byOrg.set(orgId, toDate(row.lastStartedAt))
  }
  return byOrg
}

export type SortableVisitWindowCandidate = {
  orgId: number
  trigger: VisitWindowTrigger
  lastVisitWindowStartedAtMs: number | null
  earliestTodayVisitMs: number | null
  earliestOpenTier1VisitMs: number | null
}

/**
 * Fair candidate ordering (AC-08, AC-28 e, Flo247-17, Flo247-18):
 * 1. Tier 2 precedes Tier 1-only catch-up.
 * 2. Tier 2 sorts oldest-refreshed-first (`lastVisitWindowStartedAtMs` ASC, null first), tie `orgId` ASC.
 * 3. Catch-up sorts earliest counting visit on today's Chicago day ASC (fallback earliest open Tier 1), tie `orgId` ASC.
 */
export function sortVisitWindowCandidates<T extends SortableVisitWindowCandidate>(
  candidates: readonly T[],
): T[] {
  return [...candidates].sort((a, b) => {
    if (a.trigger !== b.trigger) {
      return a.trigger === 'tier2' ? -1 : 1
    }
    if (a.trigger === 'tier2') {
      const aTime = a.lastVisitWindowStartedAtMs ?? Number.NEGATIVE_INFINITY
      const bTime = b.lastVisitWindowStartedAtMs ?? Number.NEGATIVE_INFINITY
      if (aTime !== bTime) return aTime - bTime
      return a.orgId - b.orgId
    }
    const aHasToday = a.earliestTodayVisitMs != null ? 0 : 1
    const bHasToday = b.earliestTodayVisitMs != null ? 0 : 1
    if (aHasToday !== bHasToday) return aHasToday - bHasToday
    const aVisit = a.earliestTodayVisitMs ?? a.earliestOpenTier1VisitMs ?? Number.POSITIVE_INFINITY
    const bVisit = b.earliestTodayVisitMs ?? b.earliestOpenTier1VisitMs ?? Number.POSITIVE_INFINITY
    if (aVisit !== bVisit) return aVisit - bVisit
    return a.orgId - b.orgId
  })
}

/**
 * Auth-only 3-strikes streak increment (AC-29 c, BH247P-3).
 * Uses column-scoped update inside a locked transaction so `harvest_state`,
 * `lastSync*`, `lastScheduledSuccessAt`, and `lastScheduledFinishedAt` stay untouched.
 */
export async function recordVisitWindowAuthFailure(
  dataSource: DataSource,
  connectionId: number,
  now: Date,
): Promise<{ scheduledFailureStreak: number; paused: boolean }> {
  return dataSource.transaction(async (manager) => {
    const repo = manager.getRepository(OrgEhrConnection)
    const row = await repo.findOne({
      where: { id: connectionId },
      lock: { mode: 'pessimistic_write' },
    })
    if (row == null) {
      return { scheduledFailureStreak: 0, paused: false }
    }
    const nextStreak = (row.scheduledFailureStreak ?? 0) + 1
    const shouldPause = nextStreak >= SCHEDULED_FAILURE_PAUSE_THRESHOLD
    await repo.update(connectionId, {
      scheduledFailureStreak: nextStreak,
      ...(shouldPause
        ? {
            autoSyncPausedAt: now,
            autoSyncPauseReason: 'consecutive_failures',
          }
        : {}),
    })
    return { scheduledFailureStreak: nextStreak, paused: shouldPause }
  })
}

/**
 * Returns consecutive ticks (including the current tick) that recorded `timeBudgetSkips > 0`
 * by reading the most recent finished `cdr_visit_window` `platform_job_run` rows (BH247P-2).
 */
export async function countRecentConsecutiveTimeBudgetTicks(
  dataSource: DataSource,
  currentTimeBudgetSkips: number,
): Promise<number> {
  if (currentTimeBudgetSkips <= 0) return 0
  const lookback = Math.max(0, REPEATED_TIME_BUDGET_CONSECUTIVE_TICKS - 1)
  if (lookback === 0) return 1

  const recent = await dataSource
    .getRepository(PlatformJobRun)
    .createQueryBuilder('p')
    .where('p.job_key = :jobKey', { jobKey: 'cdr_visit_window' })
    .andWhere('p.finished_at IS NOT NULL')
    .orderBy('p.started_at', 'DESC')
    .addOrderBy('p.id', 'DESC')
    .take(lookback)
    .getMany()

  let priorConsecutive = 0
  for (const row of recent) {
    const skips = Number(row.counts?.timeBudgetSkips ?? 0)
    if (Number.isFinite(skips) && skips > 0) {
      priorConsecutive++
    } else {
      break
    }
  }
  return 1 + priorConsecutive
}
