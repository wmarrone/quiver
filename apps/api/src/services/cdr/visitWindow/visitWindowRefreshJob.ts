import type { DataSource } from 'typeorm'
import type { EncryptedFieldService } from '../../crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../../platformSettings/PlatformSettingsService'
import { CdrHarvestService } from '../CdrHarvestService'
import {
  auditScheduledHarvestOrgTerminals,
  auditScheduledHarvestTickStart,
} from '../eligibleAutoSyncConnections'
import { HarvestBudgetAbortedError } from '../harvestAbortOutcome'
import { createVisitWindowLeaseHolder, VISIT_WINDOW_ORG_LEASE_MS } from '../orgIngestLease'
import { interruptStaleRunningIngests } from '../staleIngestRuns'
import {
  runVisitDayIntakeForDueOrgs,
  type VisitDayIntakeOrgResult,
} from '../intake/visitDayIntakePull'
import { runVisitWindowCandidatePool } from './candidatePool'
import {
  filterAndSortVisitWindowCandidates,
  loadOpenVisitWindowCandidates,
} from './candidateSelection'
import {
  REPEATED_TIME_BUDGET_CONSECUTIVE_TICKS,
  VISIT_WINDOW_HARD_EXIT_GRACE_MS,
  VISIT_WINDOW_LAUNCH_RESERVE_MS,
  VISIT_WINDOW_LOG_PREFIX,
  VISIT_WINDOW_ORG_LEASE_RENEW_MS,
  VISIT_WINDOW_RUN_BUDGET_MS,
  VISIT_WINDOW_TICK_LEASE_MS,
  VISIT_WINDOW_TICK_LEASE_RENEW_GRACE_MS,
  VISIT_WINDOW_TICK_LEASE_RENEW_MS,
} from './constants'
import { countRecentConsecutiveTimeBudgetTicks } from './schedulingRules'
import {
  acquireVisitWindowTickLease,
  releaseVisitWindowTickLease,
  startTickLeaseGuard,
} from './tickLease'
import type { VisitWindowOrgResult } from './visitWindowOrgPull'
import { isWeekdayCatchUpOpenWindow } from './windowCalc'

export type VisitWindowTickCounts = {
  enabled: number
  due: number
  orgsRun: number
  orgsSucceeded: number
  orgsFailed: number
  orgsSkipped: number
  timeBudgetSkips: number
  singleFlightBusy: number
}

export type VisitWindowIntakeLaneCounts = {
  readonly orgs: number
  readonly succeeded: number
  readonly failed: number
  readonly skipped: number
}

export type VisitWindowTickResult = {
  holder: string | null
  enabled: boolean
  singleFlightBusy: boolean
  due: number
  results: VisitWindowOrgResult[]
  counts: VisitWindowTickCounts
  /** Optional Lane B intake-pull summary alongside Lane A counts (Bob Nit 3). */
  intakeLaneCounts?: VisitWindowIntakeLaneCounts
}

export type VisitWindowRefreshJobDeps = {
  dataSource: DataSource
  encryptedFields: EncryptedFieldService
  platformSettings: PlatformSettingsService
  createHarvestService?: () => CdrHarvestService
  now?: () => Date
  holderId?: string
  budgetMs?: number
  launchReserveMs?: number
  tickLeaseMs?: number
  tickLeaseRenewMs?: number
  tickLeaseRenewCapMs?: number
  hardExitWatchdogMs?: number
  orgLeaseMs?: number
  orgLeaseRenewMs?: number
  onHardExit?: () => void
  runIntakeLane?: (opts: {
    openCandidates: readonly Awaited<ReturnType<typeof loadOpenVisitWindowCandidates>>[number][]
    holder: string
    nowFn: () => Date
    tickSignal: AbortSignal
  }) => Promise<VisitDayIntakeOrgResult[]>
}

function emptyCounts(overrides: Partial<VisitWindowTickCounts> = {}): VisitWindowTickCounts {
  return {
    enabled: 1,
    due: 0,
    orgsRun: 0,
    orgsSucceeded: 0,
    orgsFailed: 0,
    orgsSkipped: 0,
    timeBudgetSkips: 0,
    singleFlightBusy: 0,
    ...overrides,
  }
}

function summarizeCounts(
  results: readonly VisitWindowOrgResult[],
  due: number,
): VisitWindowTickCounts {
  let orgsRun = 0
  let orgsSucceeded = 0
  let orgsFailed = 0
  let orgsSkipped = 0
  let timeBudgetSkips = 0

  for (const row of results) {
    if (row.status === 'succeeded' || row.status === 'partial') {
      orgsRun++
      orgsSucceeded++
    } else if (row.status === 'failed') {
      orgsRun++
      orgsFailed++
    } else if (row.status === 'interrupted') {
      orgsRun++
      orgsSkipped++
    } else {
      orgsSkipped++
      if (row.timeBudgetAborted === true) orgsRun++
      if (row.skipReason === 'time-budget') timeBudgetSkips++
    }
  }

  return emptyCounts({ due, orgsRun, orgsSucceeded, orgsFailed, orgsSkipped, timeBudgetSkips })
}

export function buildVisitWindowHeartbeatReturn(result: VisitWindowTickResult): {
  outcome: 'ok' | 'partial'
  counts: VisitWindowTickCounts
  errorCode?: string
} {
  const hasFailures = result.counts.orgsFailed > 0
  return {
    outcome: hasFailures ? 'partial' : 'ok',
    counts: result.counts,
    ...(hasFailures ? { errorCode: 'visit_window_org_failed' } : {}),
  }
}

async function executeLockedTick(opts: {
  deps: VisitWindowRefreshJobDeps
  holder: string
  startedAt: Date
  budgetMs: number
  nowFn: () => Date
  tickSignal: AbortSignal
  orgFilter: { orgId?: number; orgSlug?: string }
}): Promise<VisitWindowTickResult> {
  const { deps, holder, startedAt, budgetMs, nowFn, tickSignal, orgFilter } = opts
  await interruptStaleRunningIngests(deps.dataSource, { now: nowFn() })

  const evalNow = nowFn()
  const catchUpOpen = isWeekdayCatchUpOpenWindow(evalNow)
  const openCandidates = await loadOpenVisitWindowCandidates({
    dataSource: deps.dataSource,
    now: evalNow,
    catchUpOpen,
    orgFilter,
  })
  if (openCandidates.length === 0) {
    return {
      holder,
      enabled: true,
      singleFlightBusy: false,
      due: 0,
      results: [],
      counts: emptyCounts(),
    }
  }

  await auditScheduledHarvestTickStart(deps.dataSource, holder, openCandidates.length, {
    mode: 'visit_window',
  })
  const caps = await deps.platformSettings.getScheduledHarvestCaps()
  const { runnable, preSkipped } = await filterAndSortVisitWindowCandidates(
    deps.dataSource,
    openCandidates,
    nowFn(),
    catchUpOpen,
  )
  const harvestService =
    deps.createHarvestService?.() ??
    new CdrHarvestService({
      dataSource: deps.dataSource,
      encryptedFields: deps.encryptedFields,
      platformSettings: deps.platformSettings,
    })

  const runLaneB =
    deps.runIntakeLane ??
    ((laneOpts) =>
      runVisitDayIntakeForDueOrgs({
        dataSource: deps.dataSource,
        encryptedFields: deps.encryptedFields,
        openCandidates: laneOpts.openCandidates,
        holder: laneOpts.holder,
        nowFn: laneOpts.nowFn,
        tickSignal: laneOpts.tickSignal,
      }))

  const [laneASettled, laneBSettled] = await Promise.allSettled([
    runVisitWindowCandidatePool({
      dataSource: deps.dataSource,
      harvestService,
      candidates: runnable,
      holder,
      caps,
      nowFn,
      budgetDeadlineMs: startedAt.getTime() + budgetMs,
      launchReserveMs: deps.launchReserveMs ?? VISIT_WINDOW_LAUNCH_RESERVE_MS,
      orgLeaseMs: deps.orgLeaseMs ?? VISIT_WINDOW_ORG_LEASE_MS,
      orgLeaseRenewMs: deps.orgLeaseRenewMs ?? VISIT_WINDOW_ORG_LEASE_RENEW_MS,
      tickSignal,
    }),
    runLaneB({
      openCandidates,
      holder,
      nowFn,
      tickSignal,
    }),
  ])

  let intakeLaneCounts: VisitWindowIntakeLaneCounts | undefined
  if (laneBSettled.status === 'rejected') {
    console.error(`${VISIT_WINDOW_LOG_PREFIX} intake-lane-error`, laneBSettled.reason)
  } else {
    const succeeded = laneBSettled.value.filter((r) => r.status === 'succeeded').length
    const failed = laneBSettled.value.filter((r) => r.status === 'failed').length
    const skipped = laneBSettled.value.filter(
      (r) => r.status !== 'succeeded' && r.status !== 'failed',
    ).length
    if (laneBSettled.value.length > 0) {
      intakeLaneCounts = {
        orgs: laneBSettled.value.length,
        succeeded,
        failed,
        skipped,
      }
      console.log(
        `${VISIT_WINDOW_LOG_PREFIX} intake-lane orgs=${laneBSettled.value.length} ok=${succeeded} failed=${failed} skipped=${skipped}`,
      )
    }
  }

  if (laneASettled.status === 'rejected') {
    throw laneASettled.reason
  }
  const { results: poolResults, unauditedSkips } = laneASettled.value

  const allResults = [...preSkipped, ...poolResults]
  await auditScheduledHarvestOrgTerminals(deps.dataSource, [...preSkipped, ...unauditedSkips], {
    logPrefix: VISIT_WINDOW_LOG_PREFIX,
  })
  const counts = summarizeCounts(allResults, openCandidates.length)
  const consecutiveBudgetTicks = await countRecentConsecutiveTimeBudgetTicks(
    deps.dataSource,
    counts.timeBudgetSkips,
  )
  if (consecutiveBudgetTicks >= REPEATED_TIME_BUDGET_CONSECUTIVE_TICKS) {
    console.log(
      `${VISIT_WINDOW_LOG_PREFIX} repeated-time-budget-cutoff` +
        ` consecutiveTicks=${consecutiveBudgetTicks} timeBudgetSkips=${counts.timeBudgetSkips}`,
    )
  }

  return {
    holder,
    enabled: true,
    singleFlightBusy: false,
    due: openCandidates.length,
    results: allResults,
    counts,
    ...(intakeLaneCounts != null ? { intakeLaneCounts } : {}),
  }
}

export async function runVisitWindowRefreshTick(
  deps: VisitWindowRefreshJobDeps,
  options: { orgId?: number; orgSlug?: string; signal?: AbortSignal } = {},
): Promise<VisitWindowTickResult> {
  const nowFn = deps.now ?? (() => new Date())
  const enabled = await deps.platformSettings.getVisitWindowRefreshEnabled()
  if (!enabled) {
    return {
      holder: null,
      enabled: false,
      singleFlightBusy: false,
      due: 0,
      results: [],
      counts: emptyCounts({ enabled: 0 }),
    }
  }

  const holder = deps.holderId ?? createVisitWindowLeaseHolder()
  const startedAt = nowFn()
  const tickLeaseMs = deps.tickLeaseMs ?? VISIT_WINDOW_TICK_LEASE_MS
  const locked = await acquireVisitWindowTickLease(deps.dataSource, holder, startedAt, tickLeaseMs)
  if (!locked) {
    console.log(`${VISIT_WINDOW_LOG_PREFIX} single-flight-busy`)
    return {
      holder: null,
      enabled: true,
      singleFlightBusy: true,
      due: 0,
      results: [],
      counts: emptyCounts({ singleFlightBusy: 1 }),
    }
  }

  const budgetMs = deps.budgetMs ?? VISIT_WINDOW_RUN_BUDGET_MS
  const tickAbort = new AbortController()
  const onExternalAbort = () => {
    if (!tickAbort.signal.aborted) tickAbort.abort(options.signal?.reason)
  }
  if (options.signal?.aborted) onExternalAbort()
  else options.signal?.addEventListener('abort', onExternalAbort, { once: true })

  const budgetTimer = setTimeout(() => {
    if (!tickAbort.signal.aborted) tickAbort.abort(new HarvestBudgetAbortedError())
  }, budgetMs)

  const tickGuard = startTickLeaseGuard({
    dataSource: deps.dataSource,
    holder,
    startedAtMs: startedAt.getTime(),
    nowFn,
    leaseMs: tickLeaseMs,
    renewMs: deps.tickLeaseRenewMs ?? VISIT_WINDOW_TICK_LEASE_RENEW_MS,
    renewCapMs: deps.tickLeaseRenewCapMs ?? budgetMs + VISIT_WINDOW_TICK_LEASE_RENEW_GRACE_MS,
    hardExitWatchdogMs: deps.hardExitWatchdogMs ?? budgetMs + VISIT_WINDOW_HARD_EXIT_GRACE_MS,
    onHardExit: deps.onHardExit,
  })

  try {
    return await executeLockedTick({
      deps,
      holder,
      startedAt,
      budgetMs,
      nowFn,
      tickSignal: tickAbort.signal,
      orgFilter: { orgId: options.orgId, orgSlug: options.orgSlug },
    })
  } finally {
    clearTimeout(budgetTimer)
    tickGuard.stop()
    options.signal?.removeEventListener('abort', onExternalAbort)
    try {
      await releaseVisitWindowTickLease(deps.dataSource, holder)
    } catch (err) {
      console.error(`${VISIT_WINDOW_LOG_PREFIX} tick-lease-release-error`, err)
    }
  }
}
