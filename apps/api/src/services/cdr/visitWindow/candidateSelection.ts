import type { DataSource } from 'typeorm'
import { orgNeedsBillingRemapFullLease } from '../billingRemapGate'
import {
  listAutoSyncEligibleConnections,
  type EligibleAutoSyncConnection,
} from '../eligibleAutoSyncConnections'
import { hasInProgressFeedImport } from '../sunoFeed/feedCandidates'
import {
  VISIT_WINDOW_LOG_PREFIX,
  type VisitWindowSkipReason,
  type VisitWindowTrigger,
} from './constants'
import { loadVisitWindowRoster } from './rosterQuery'
import {
  findAlreadyCaughtUpOrgIds,
  findLastVisitWindowStartedAtByOrg,
  findScheduledActiveOrgIds,
  sortVisitWindowCandidates,
} from './schedulingRules'
import { sourceRefForVisitWindowTrigger, type VisitWindowOrgResult } from './visitWindowOrgPull'
import { evaluateOrgVisitWindowState } from './windowCalc'

export type OpenVisitWindowCandidate = EligibleAutoSyncConnection & {
  orgId: number
  trigger: VisitWindowTrigger
  sourceRef: string
  earliestTodayVisitMs: number | null
  earliestOpenTier1VisitMs: number | null
  lastVisitWindowStartedAtMs: number | null
}

export function makeSkippedVisitWindowResult(
  candidate: OpenVisitWindowCandidate,
  skipReason: VisitWindowSkipReason,
): VisitWindowOrgResult {
  console.log(
    `${VISIT_WINDOW_LOG_PREFIX} org=${candidate.org.slug} status=skipped skip=${skipReason}`,
  )
  return {
    orgId: candidate.org.id,
    orgSlug: candidate.org.slug,
    status: 'skipped',
    trigger: candidate.trigger,
    sourceRef: candidate.sourceRef,
    skipReason,
  }
}

export async function loadOpenVisitWindowCandidates(opts: {
  dataSource: DataSource
  now: Date
  catchUpOpen: boolean
  orgFilter?: { orgId?: number; orgSlug?: string }
}): Promise<OpenVisitWindowCandidate[]> {
  const eligible = await listAutoSyncEligibleConnections(opts.dataSource, opts.orgFilter)
  const rosterByOrg = await loadVisitWindowRoster(
    opts.dataSource,
    eligible.map((item) => item.org.id),
    opts.now,
    opts.catchUpOpen,
  )

  const openCandidates: OpenVisitWindowCandidate[] = []
  for (const item of eligible) {
    const state = evaluateOrgVisitWindowState(
      rosterByOrg.get(item.org.id) ?? [],
      opts.now,
      opts.catchUpOpen,
    )
    if (state.trigger == null) continue
    openCandidates.push({
      ...item,
      orgId: item.org.id,
      trigger: state.trigger,
      sourceRef: sourceRefForVisitWindowTrigger(state.trigger),
      earliestTodayVisitMs: state.earliestTodayVisitMs,
      earliestOpenTier1VisitMs: state.earliestOpenTier1VisitMs,
      lastVisitWindowStartedAtMs: null,
    })
  }
  return openCandidates
}

async function checkConnectionSkipReason(
  dataSource: DataSource,
  candidate: OpenVisitWindowCandidate,
): Promise<VisitWindowSkipReason | null> {
  const { org, connection } = candidate
  if (connection.pendingFileImportAt != null || connection.pendingFullResyncAt != null) {
    return 'pending-import'
  }
  const inProgressFeed =
    org.ehrPracticeId != null &&
    (await hasInProgressFeedImport(dataSource, org.ehrPracticeId, connection.billingIdsRemappedAt))
  const remapFull = await orgNeedsBillingRemapFullLease(dataSource, {
    orgId: org.id,
    sunoPracticeId: org.ehrPracticeId,
    billingIdsRemappedAt: connection.billingIdsRemappedAt,
  })
  return inProgressFeed || remapFull ? 'full-lease-needed' : null
}

export async function filterAndSortVisitWindowCandidates(
  dataSource: DataSource,
  openCandidates: readonly OpenVisitWindowCandidate[],
  now: Date,
  catchUpOpen: boolean,
): Promise<{ runnable: OpenVisitWindowCandidate[]; preSkipped: VisitWindowOrgResult[] }> {
  const preSkipped: VisitWindowOrgResult[] = []
  const afterConnChecks: OpenVisitWindowCandidate[] = []

  for (const candidate of openCandidates) {
    const connSkip = await checkConnectionSkipReason(dataSource, candidate)
    if (connSkip != null) {
      preSkipped.push(makeSkippedVisitWindowResult(candidate, connSkip))
    } else {
      afterConnChecks.push(candidate)
    }
  }

  const remainingIds = afterConnChecks.map((c) => c.orgId)
  const scheduledActive = await findScheduledActiveOrgIds(dataSource, remainingIds, now)
  const alreadyCaughtUp = catchUpOpen
    ? await findAlreadyCaughtUpOrgIds(dataSource, remainingIds, now)
    : new Set<number>()

  const runnableBase: OpenVisitWindowCandidate[] = []
  for (const candidate of afterConnChecks) {
    if (scheduledActive.has(candidate.orgId)) {
      preSkipped.push(makeSkippedVisitWindowResult(candidate, 'scheduled-active'))
      continue
    }
    if (candidate.trigger === 'catch_up' && alreadyCaughtUp.has(candidate.orgId)) {
      preSkipped.push(makeSkippedVisitWindowResult(candidate, 'already-caught-up'))
      continue
    }
    runnableBase.push(candidate)
  }

  const lastStartedMap = await findLastVisitWindowStartedAtByOrg(
    dataSource,
    runnableBase.map((c) => c.orgId),
  )
  for (const candidate of runnableBase) {
    const last = lastStartedMap.get(candidate.orgId)
    candidate.lastVisitWindowStartedAtMs = last != null ? last.getTime() : null
  }

  return { runnable: sortVisitWindowCandidates(runnableBase), preSkipped }
}
