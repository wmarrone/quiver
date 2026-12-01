import type { DataSource } from 'typeorm'
import type { CdrHarvestService } from '../CdrHarvestService'
import {
  acquireOrgIngestLease,
  LostOrgIngestLeaseError,
  releaseOrgIngestLease,
  renewOrgIngestLease,
  type OrgIngestLeaseSkipReason,
  type ScheduledHarvestCaps,
} from '../orgIngestLease'
import { isScheduledPriorityActive } from '../scheduledHarvestPriority'
import { VISIT_WINDOW_LOG_PREFIX, type VisitWindowSkipReason } from './constants'
import {
  makeSkippedVisitWindowResult,
  type OpenVisitWindowCandidate,
} from './candidateSelection'
import { runVisitWindowPullForOrg, type VisitWindowOrgResult } from './visitWindowOrgPull'

export type CandidatePoolOptions = {
  dataSource: DataSource
  harvestService: CdrHarvestService
  candidates: readonly OpenVisitWindowCandidate[]
  holder: string
  caps: ScheduledHarvestCaps
  nowFn: () => Date
  budgetDeadlineMs: number
  launchReserveMs: number
  orgLeaseMs: number
  orgLeaseRenewMs: number
  tickSignal: AbortSignal
}

function mapLeaseSkipReason(reason: OrgIngestLeaseSkipReason): VisitWindowSkipReason {
  if (
    reason === 'scheduled-priority' ||
    reason === 'already-running' ||
    reason === 'concurrency-cap'
  ) {
    return reason
  }
  return 'concurrency-cap'
}

async function runWithHeldOrgLease(opts: {
  dataSource: DataSource
  harvestService: CdrHarvestService
  candidate: OpenVisitWindowCandidate
  holder: string
  nowFn: () => Date
  orgLeaseMs: number
  orgLeaseRenewMs: number
  tickSignal: AbortSignal
}): Promise<VisitWindowOrgResult> {
  const { dataSource, candidate, holder, nowFn, tickSignal } = opts
  const orgAbort = new AbortController()
  const onTickAbort = () => {
    if (!orgAbort.signal.aborted) orgAbort.abort(tickSignal.reason)
  }
  if (tickSignal.aborted) onTickAbort()
  else tickSignal.addEventListener('abort', onTickAbort, { once: true })

  const renewLease = () =>
    renewOrgIngestLease(dataSource, candidate.orgId, holder, {
      now: nowFn(),
      leaseMs: opts.orgLeaseMs,
    })

  const renewInterval = setInterval(() => {
    void renewLease().catch((err) => {
      if (err instanceof LostOrgIngestLeaseError) {
        clearInterval(renewInterval)
        if (!orgAbort.signal.aborted) orgAbort.abort(err)
        return
      }
      console.error(`${VISIT_WINDOW_LOG_PREFIX} org=${candidate.org.slug} lease-renew-error`, err)
    })
  }, opts.orgLeaseRenewMs)

  try {
    return await runVisitWindowPullForOrg(
      { dataSource, harvestService: opts.harvestService },
      {
        org: candidate.org,
        connection: candidate.connection,
        sourceRef: candidate.sourceRef,
        trigger: candidate.trigger,
        heldLease: { holder, onHeartbeat: renewLease },
        nowFn,
        signal: orgAbort.signal,
      },
    )
  } finally {
    clearInterval(renewInterval)
    tickSignal.removeEventListener('abort', onTickAbort)
    try {
      await releaseOrgIngestLease(dataSource, candidate.orgId, holder)
    } catch (err) {
      console.error(`${VISIT_WINDOW_LOG_PREFIX} org=${candidate.org.slug} lease-release-error`, err)
    }
  }
}

async function runCandidateWithOrgLease(
  opts: Omit<CandidatePoolOptions, 'candidates'> & { candidate: OpenVisitWindowCandidate },
): Promise<{ result: VisitWindowOrgResult; audited: boolean }> {
  const { candidate, dataSource, holder, nowFn, tickSignal } = opts
  const remainingMs = opts.budgetDeadlineMs - nowFn().getTime()
  if (tickSignal.aborted || remainingMs < opts.launchReserveMs) {
    return { result: makeSkippedVisitWindowResult(candidate, 'time-budget'), audited: false }
  }
  if (await isScheduledPriorityActive(dataSource, nowFn())) {
    return {
      result: makeSkippedVisitWindowResult(candidate, 'scheduled-priority'),
      audited: false,
    }
  }

  const acquired = await acquireOrgIngestLease(dataSource, {
    orgId: candidate.orgId,
    holder,
    class: 'incremental',
    countTowardCap: true,
    caps: opts.caps,
    now: nowFn(),
    leaseMs: opts.orgLeaseMs,
    yieldToScheduled: true,
  })
  if (!acquired.ok) {
    return {
      result: makeSkippedVisitWindowResult(candidate, mapLeaseSkipReason(acquired.reason)),
      audited: false,
    }
  }

  const result = await runWithHeldOrgLease({
    dataSource,
    harvestService: opts.harvestService,
    candidate,
    holder,
    nowFn,
    orgLeaseMs: opts.orgLeaseMs,
    orgLeaseRenewMs: opts.orgLeaseRenewMs,
    tickSignal,
  })
  return { result, audited: true }
}

export async function runVisitWindowCandidatePool(
  opts: CandidatePoolOptions,
): Promise<{ results: VisitWindowOrgResult[]; unauditedSkips: VisitWindowOrgResult[] }> {
  const results: VisitWindowOrgResult[] = new Array(opts.candidates.length)
  const unauditedSkips: VisitWindowOrgResult[] = []
  let nextIndex = 0
  const workerCount = Math.min(opts.candidates.length, Math.max(1, opts.caps.maxConcurrent))

  const worker = async () => {
    for (;;) {
      const idx = nextIndex++
      if (idx >= opts.candidates.length) return
      const candidate = opts.candidates[idx]!
      const { result, audited } = await runCandidateWithOrgLease({ ...opts, candidate })
      results[idx] = result
      if (!audited) unauditedSkips.push(result)
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  return { results, unauditedSkips }
}
