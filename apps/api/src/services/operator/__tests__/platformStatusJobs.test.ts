import {
  PLATFORM_FINDING_THRESHOLDS,
  PLATFORM_JOB_CATALOG,
  type PlatformJobStatus,
} from '@quiver/types'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { evaluatePlatformFindings } from '../evaluatePlatformFindings'
import {
  buildPlatformJobStatuses,
  queryLatestJobs,
  type LatestJobRunRow,
} from '../platformStatusService'

const NOW = new Date('2026-12-01T15:00:00.000Z')
const MIN = 60_000

function minutesAgo(mins: number): Date {
  return new Date(NOW.getTime() - mins * MIN)
}

function makeHealthyFinishedRows(): LatestJobRunRow[] {
  return PLATFORM_JOB_CATALOG.map((def) => ({
    job_key: def.key,
    slug: `fin-${def.key}`,
    started_at: minutesAgo(3),
    finished_at: minutesAgo(2),
    outcome: 'ok',
    counts: { processed: 1 },
    error_code: null,
  }))
}

function evaluateJobFindings(jobs: readonly PlatformJobStatus[]) {
  return evaluatePlatformFindings({
    now: NOW,
    dbOk: true,
    jobs,
    backgroundWork: {
      pendingCount: 0,
      failedLast24hCount: 0,
      oldestPendingAvailableAt: null,
      latestFailedAt: null,
    },
    ehrConnections: [],
    inbound: {
      failedDropsLast7d: 0,
      latestFailedDropAt: null,
      mismatchDropsLast7d: 0,
      latestMismatchDropAt: null,
      missingTypeWarningsCount: 0,
      oldestMissingTypeAt: null,
      inboxObjectCount: 0,
      inboxOldestObjectAt: null,
      failedFilesByOrg: [],
      sagePublishFailedCount: 0,
      latestSagePublishFailedAt: null,
    },
    noahEs: [],
    authDomains: [],
    financialFreshnessByOrg: [],
    orgsWithoutAdmin: [],
    staleInvitedUsersByOrg: [],
    clinicalSupportWithoutBa: [],
    securitySpikes: {
      loginFailures: { lastHourCount: 0, trailing7dTotalCount: 0 },
      accessDenied: { lastHourCount: 0, trailing7dTotalCount: 0 },
      assistantDenials: { lastHourCount: 0, trailing7dTotalCount: 0 },
    },
    assistantAccessPathChanges: { count: 0, latestAt: null },
  })
}

describe('platformStatusService queryLatestJobs & overdue logic (RD247C1-1)', () => {
  it('treats a running tick (2m old, no prior finished row) as NOT overdue', () => {
    const healthy = makeHealthyFinishedRows().filter((r) => r.job_key !== 'cdr_visit_window')
    const runningRow: LatestJobRunRow = {
      job_key: 'cdr_visit_window',
      slug: 'vw-running-1',
      started_at: minutesAgo(2),
      finished_at: null,
      outcome: null,
      counts: null,
      error_code: null,
    }

    const jobs = buildPlatformJobStatuses([...healthy, runningRow], healthy, NOW)
    const vw = jobs.find((j) => j.key === 'cdr_visit_window')!
    expect(vw.overdue).toBe(false)
    expect(vw.lastRunSlug).toBe('vw-running-1')
    expect(vw.lastStartedAt).toBe(minutesAgo(2).toISOString())
    expect(vw.lastFinishedAt).toBeNull()
    expect(vw.lastOutcome).toBeNull()

    const findings = evaluateJobFindings(jobs)
    expect(
      findings.some((f) => f.code === 'job_overdue' && f.subjectSlug === 'cdr_visit_window'),
    ).toBe(false)
  })

  it('treats finished-then-running as NOT overdue and keeps lastFinishedAt, lastOutcome, and lastCounts from the latest finished row', () => {
    const healthy = makeHealthyFinishedRows()
    const finishedRow: LatestJobRunRow = {
      job_key: 'cdr_visit_window',
      slug: 'vw-fin-1',
      started_at: minutesAgo(6),
      finished_at: minutesAgo(4),
      outcome: 'ok',
      counts: JSON.stringify({ enabled: 1, orgsRun: 2 }),
      error_code: null,
    }
    const runningRow: LatestJobRunRow = {
      job_key: 'cdr_visit_window',
      slug: 'vw-run-2',
      started_at: minutesAgo(1),
      finished_at: null,
      outcome: null,
      counts: null,
      error_code: null,
    }

    const latestRows = [...healthy.filter((r) => r.job_key !== 'cdr_visit_window'), runningRow]
    const finishedRows = [...healthy.filter((r) => r.job_key !== 'cdr_visit_window'), finishedRow]

    const jobs = buildPlatformJobStatuses(latestRows, finishedRows, NOW)
    const vw = jobs.find((j) => j.key === 'cdr_visit_window')!
    expect(vw.overdue).toBe(false)
    expect(vw.lastRunSlug).toBe('vw-fin-1')
    expect(vw.lastStartedAt).toBe(minutesAgo(1).toISOString())
    expect(vw.lastFinishedAt).toBe(minutesAgo(4).toISOString())
    expect(vw.lastOutcome).toBe('ok')
    expect(vw.lastCounts).toEqual({ enabled: 1, orgsRun: 2 })

    const findings = evaluateJobFindings(jobs)
    expect(findings).toEqual([])
  })

  it('keeps job_failed from the latest finished outcome even while a newer tick is running', () => {
    const healthy = makeHealthyFinishedRows().filter((r) => r.job_key !== 'cdr_visit_window')
    const failedFinished: LatestJobRunRow = {
      job_key: 'cdr_visit_window',
      slug: 'vw-fail-1',
      started_at: minutesAgo(6),
      finished_at: minutesAgo(4),
      outcome: 'failed',
      counts: null,
      error_code: 'tick_error',
    }
    const runningRow: LatestJobRunRow = {
      job_key: 'cdr_visit_window',
      slug: 'vw-run-2',
      started_at: minutesAgo(1),
      finished_at: null,
      outcome: null,
      counts: null,
      error_code: null,
    }

    const jobs = buildPlatformJobStatuses(
      [...healthy, runningRow],
      [...healthy, failedFinished],
      NOW,
    )
    const vw = jobs.find((j) => j.key === 'cdr_visit_window')!
    expect(vw.overdue).toBe(false)
    expect(vw.lastOutcome).toBe('failed')
    expect(vw.lastErrorCode).toBe('tick_error')

    const findings = evaluateJobFindings(jobs)
    expect(findings.map((f) => `${f.code}:${f.subjectSlug}`)).toEqual([
      'job_failed:cdr_visit_window',
    ])
  })

  it('flags stale finished with no running row as overdue', () => {
    const healthy = makeHealthyFinishedRows().filter((r) => r.job_key !== 'cdr_visit_window')
    const staleFinished: LatestJobRunRow = {
      job_key: 'cdr_visit_window',
      slug: 'vw-stale-1',
      started_at: minutesAgo(16),
      finished_at: minutesAgo(15),
      outcome: 'ok',
      counts: { enabled: 1 },
      error_code: null,
    }

    const jobs = buildPlatformJobStatuses(
      [...healthy, staleFinished],
      [...healthy, staleFinished],
      NOW,
    )
    const vw = jobs.find((j) => j.key === 'cdr_visit_window')!
    expect(vw.overdue).toBe(true)
    expect(vw.lastFinishedAt).toBe(minutesAgo(15).toISOString())

    const findings = evaluateJobFindings(jobs)
    expect(findings.map((f) => `${f.code}:${f.subjectSlug}`)).toEqual([
      'job_overdue:cdr_visit_window',
    ])
    expect(findings[0]?.summary).toContain('15 minutes')
  })

  it('flags a stuck unfinished row past the 2x interval threshold (15m old, no finished row) as overdue', () => {
    const healthy = makeHealthyFinishedRows().filter((r) => r.job_key !== 'cdr_visit_window')
    const stuckRunning: LatestJobRunRow = {
      job_key: 'cdr_visit_window',
      slug: 'vw-stuck-1',
      started_at: minutesAgo(15),
      finished_at: null,
      outcome: null,
      counts: null,
      error_code: null,
    }

    const jobs = buildPlatformJobStatuses([...healthy, stuckRunning], healthy, NOW)
    const vw = jobs.find((j) => j.key === 'cdr_visit_window')!
    expect(vw.overdue).toBe(true)
    expect(vw.lastFinishedAt).toBeNull()
    expect(vw.lastStartedAt).toBe(minutesAgo(15).toISOString())

    const findings = evaluateJobFindings(jobs)
    expect(findings.map((f) => `${f.code}:${f.subjectSlug}`)).toEqual([
      'job_overdue:cdr_visit_window',
    ])
  })

  it('still flags overdue when the latest finished row is stale even if a fresh tick just started', () => {
    const healthy = makeHealthyFinishedRows().filter((r) => r.job_key !== 'cdr_visit_window')
    const staleFinished: LatestJobRunRow = {
      job_key: 'cdr_visit_window',
      slug: 'vw-stale-fin',
      started_at: minutesAgo(21),
      finished_at: minutesAgo(20),
      outcome: 'ok',
      counts: null,
      error_code: null,
    }
    const freshRunning: LatestJobRunRow = {
      job_key: 'cdr_visit_window',
      slug: 'vw-new-run',
      started_at: minutesAgo(1),
      finished_at: null,
      outcome: null,
      counts: null,
      error_code: null,
    }

    const jobs = buildPlatformJobStatuses(
      [...healthy, freshRunning],
      [...healthy, staleFinished],
      NOW,
    )
    expect(jobs.find((j) => j.key === 'cdr_visit_window')?.overdue).toBe(true)
  })

  it('keeps never-run jobs overdue (preserving first-deploy expectation)', () => {
    const jobs = buildPlatformJobStatuses([], [], NOW)
    expect(jobs).toHaveLength(PLATFORM_JOB_CATALOG.length)
    for (const job of jobs) {
      expect(job.overdue, job.key).toBe(true)
      expect(job.lastFinishedAt).toBeNull()
      expect(job.lastStartedAt).toBeNull()
    }
  })

  it('regression: preserves exact 2x expectedIntervalMinutes thresholds and mid-run semantics for all 8 catalog jobs', async () => {
    for (const def of PLATFORM_JOB_CATALOG) {
      const thresholdMin =
        def.expectedIntervalMinutes * PLATFORM_FINDING_THRESHOLDS.JOB_OVERDUE_MULTIPLIER
      const others = makeHealthyFinishedRows().filter((r) => r.job_key !== def.key)

      // 1. Exactly at threshold -> NOT overdue
      const atBoundary: LatestJobRunRow = {
        job_key: def.key,
        slug: `b-${def.key}`,
        started_at: minutesAgo(thresholdMin + 1),
        finished_at: minutesAgo(thresholdMin),
        outcome: 'ok',
        counts: null,
        error_code: null,
      }
      const atJobs = buildPlatformJobStatuses([...others, atBoundary], [...others, atBoundary], NOW)
      expect(atJobs.find((j) => j.key === def.key)?.overdue, `${def.key} at threshold`).toBe(false)

      // 2. 1 minute past threshold -> overdue
      const pastBoundary: LatestJobRunRow = {
        ...atBoundary,
        finished_at: minutesAgo(thresholdMin + 1),
      }
      const pastJobs = buildPlatformJobStatuses(
        [...others, pastBoundary],
        [...others, pastBoundary],
        NOW,
      )
      expect(pastJobs.find((j) => j.key === def.key)?.overdue, `${def.key} past threshold`).toBe(
        true,
      )

      // 3. Running within threshold after fresh finished -> NOT overdue
      const runningWithin: LatestJobRunRow = {
        job_key: def.key,
        slug: `run-${def.key}`,
        started_at: minutesAgo(1),
        finished_at: null,
        outcome: null,
        counts: null,
        error_code: null,
      }
      const midJobs = buildPlatformJobStatuses(
        [...others, runningWithin],
        [...others, atBoundary],
        NOW,
      )
      expect(midJobs.find((j) => j.key === def.key)?.overdue, `${def.key} mid-run`).toBe(false)

      // 4. Stuck unfinished 1 minute past threshold -> overdue
      const stuckRunning: LatestJobRunRow = {
        ...runningWithin,
        started_at: minutesAgo(thresholdMin + 1),
      }
      const stuckJobs = buildPlatformJobStatuses([...others, stuckRunning], others, NOW)
      expect(stuckJobs.find((j) => j.key === def.key)?.overdue, `${def.key} stuck running`).toBe(
        true,
      )
    }

    // Verify queryLatestJobs issues both latest-row and latest-finished SQL queries
    const querySpy = vi
      .fn()
      .mockResolvedValueOnce([
        {
          job_key: 'cdr_visit_window',
          slug: 'vw-running',
          started_at: minutesAgo(2),
          finished_at: null,
          outcome: null,
          counts: null,
          error_code: null,
        },
      ])
      .mockResolvedValueOnce([
        {
          job_key: 'cdr_visit_window',
          slug: 'vw-prev-fin',
          started_at: minutesAgo(7),
          finished_at: minutesAgo(5),
          outcome: 'ok',
          counts: '{"enabled":1}',
          error_code: null,
        },
      ])

    const ds = { query: querySpy } as unknown as DataSource
    const result = await queryLatestJobs(ds, NOW)
    expect(querySpy).toHaveBeenCalledTimes(2)
    expect(String(querySpy.mock.calls[1]?.[0])).toContain('WHERE finished_at IS NOT NULL')
    const vw = result.find((j) => j.key === 'cdr_visit_window')!
    expect(vw.overdue).toBe(false)
    expect(vw.lastRunSlug).toBe('vw-prev-fin')
    expect(vw.lastStartedAt).toBe(minutesAgo(2).toISOString())
    expect(vw.lastFinishedAt).toBe(minutesAgo(5).toISOString())
    expect(vw.lastOutcome).toBe('ok')
    expect(vw.lastCounts).toEqual({ enabled: 1 })
  })
})
