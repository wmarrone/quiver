import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { PLATFORM_JOB_CATALOG } from '@quiver/types'
import {
  HARVEST_SHUTDOWN_ERROR_LOG_LINE,
  WATCHDOG_FAILURE_LOG_LINE,
} from '../../../../jobs/cdr-harvest/watchdogExit'
import { VISIT_WINDOW_LOG_PREFIX } from '../constants'

const REPO_ROOT = path.resolve(__dirname, '../../../../../../..')

/**
 * Evaluates CloudWatch Logs metric filter quoted-token syntax used in observability/main.tf:
 * - `"a" "b"` -> AND of substrings
 * - `?"a" ?"b"` -> OR of substrings
 */
function matchesCloudWatchFilter(pattern: string, line: string): boolean {
  const isOr = pattern.trim().startsWith('?')
  const tokens = [...pattern.matchAll(/"([^"]+)"/g)].map((m) => m[1]!)
  if (tokens.length === 0) return false
  return isOr ? tokens.some((t) => line.includes(t)) : tokens.every((t) => line.includes(t))
}

function extractFilterPattern(tf: string, resourceName: string): string {
  const marker = `resource "aws_cloudwatch_log_metric_filter" "${resourceName}"`
  const start = tf.indexOf(marker)
  if (start < 0) throw new Error(`Missing metric filter ${resourceName}`)
  const block = tf.slice(start, start + 600)
  const match = block.match(/pattern\s*=\s*"((?:\\.|[^"\\])*)"/)
  if (!match) throw new Error(`Could not extract pattern for ${resourceName}`)
  return match[1]!.replace(/\\"/g, '"')
}

describe('CDR visit-window observability, job catalog, routes, and docs (QVR-247-AC31, Flo P-3, BH247P-2)', () => {
  const obsTf = readFileSync(path.join(REPO_ROOT, 'infra/modules/observability/main.tf'), 'utf8')

  it('keeps every visit-window skip and budget-abort log line out of 30-min skip metrics and cdr_harvest_failed', () => {
    const failedPattern = extractFilterPattern(obsTf, 'cdr_harvest_failed')
    const skipPatterns = [
      extractFilterPattern(obsTf, 'cdr_harvest_skip_concurrency_cap'),
      extractFilterPattern(obsTf, 'cdr_harvest_skip_heavy_cap'),
      extractFilterPattern(obsTf, 'cdr_harvest_skip_already_running'),
      extractFilterPattern(obsTf, 'cdr_harvest_tick_all_skipped'),
    ]

    const nonPagingVisitWindowLines = [
      `${VISIT_WINDOW_LOG_PREFIX} single-flight-busy`,
      `${VISIT_WINDOW_LOG_PREFIX} org=acme status=skipped skip=concurrency-cap`,
      `${VISIT_WINDOW_LOG_PREFIX} org=acme status=skipped skip=already-running`,
      `${VISIT_WINDOW_LOG_PREFIX} org=acme status=skipped skip=scheduled-priority`,
      `${VISIT_WINDOW_LOG_PREFIX} org=acme status=skipped skip=scheduled-active`,
      `${VISIT_WINDOW_LOG_PREFIX} org=acme status=skipped skip=pending-import`,
      `${VISIT_WINDOW_LOG_PREFIX} org=acme status=skipped skip=full-lease-needed`,
      `${VISIT_WINDOW_LOG_PREFIX} org=acme status=skipped skip=already-caught-up`,
      `${VISIT_WINDOW_LOG_PREFIX} org=acme status=skipped skip=time-budget`,
      `${VISIT_WINDOW_LOG_PREFIX} org=acme status=skipped skip=time-budget run=run123`,
      `${VISIT_WINDOW_LOG_PREFIX} org=acme status=skipped skip=lost_lease`,
      `${VISIT_WINDOW_LOG_PREFIX} repeated-time-budget-cutoff consecutiveTicks=3 timeBudgetSkips=2`,
    ]

    for (const line of nonPagingVisitWindowLines) {
      expect(matchesCloudWatchFilter(failedPattern, line), `unexpected failed match: ${line}`).toBe(
        false,
      )
      for (const sp of skipPatterns) {
        expect(matchesCloudWatchFilter(sp, line), `unexpected 30-min skip match: ${line}`).toBe(
          false,
        )
      }
    }

    // Genuine per-org failure DOES match cdr_harvest_failed so on-call is alerted
    expect(
      matchesCloudWatchFilter(
        failedPattern,
        `${VISIT_WINDOW_LOG_PREFIX} org=acme run=run123 status=failed`,
      ),
    ).toBe(true)
    expect(
      matchesCloudWatchFilter(
        failedPattern,
        `${VISIT_WINDOW_LOG_PREFIX} org=acme status=failed reason=auth`,
      ),
    ).toBe(true)
    expect(matchesCloudWatchFilter(failedPattern, WATCHDOG_FAILURE_LOG_LINE)).toBe(true)
    expect(matchesCloudWatchFilter(failedPattern, HARVEST_SHUTDOWN_ERROR_LOG_LINE)).toBe(true)
  })

  it('registers cdr_visit_window in PLATFORM_JOB_CATALOG (8 total jobs, 5-minute cadence)', () => {
    expect(PLATFORM_JOB_CATALOG).toHaveLength(8)
    const entry = PLATFORM_JOB_CATALOG.find((e) => e.key === 'cdr_visit_window')
    expect(entry).toBeDefined()
    expect(entry?.expectedIntervalMinutes).toBe(5)
    expect(entry?.label).toBe('CDR visit-window refresh')
  })

  it('updates all 5 operator/architecture docs and syncs operator-docs copies via pnpm updocs', () => {
    const docChecks: Array<{ repoDoc: string; operatorCopy?: string; mustContain: string[] }> = [
      {
        repoDoc: 'docs/cdr-ingest-and-clinical-review-operations.md',
        operatorCopy: 'apps/api/content/operator-docs/cdr-ingest-and-clinical-review-operations.md',
        mustContain: [
          'Visit-window refresh',
          'suno.visitWindowRefreshEnabled',
          '06:00–21:00',
          'Visit window (catch-up)',
          WATCHDOG_FAILURE_LOG_LINE,
          'not `job_overdue`',
        ],
      },
      {
        repoDoc: 'docs/background-processes.md',
        operatorCopy: 'apps/api/content/operator-docs/background-processes.md',
        mustContain: ['cdr_visit_window', 'rate(5 minutes)', 'Visit-window refresh'],
      },
      {
        repoDoc: 'docs/suno-file-feed-architecture.md',
        operatorCopy: 'apps/api/content/operator-docs/suno-file-feed-architecture.md',
        mustContain: ['06:00–21:00'],
      },
      {
        repoDoc: 'docs/assistant-mcp-operations.md',
        operatorCopy: 'apps/api/content/operator-docs/assistant-mcp-operations.md',
        mustContain: ['cdr_visit_window', 'all 8 scheduled job heartbeats'],
      },
      {
        repoDoc: 'docs/adr/0008-per-practice-parallel-ingest-execution.md',
        mustContain: ['cdr_visit_window_tick_lease', 'scheduled_priority'],
      },
    ]

    for (const check of docChecks) {
      const repoContent = readFileSync(path.join(REPO_ROOT, check.repoDoc), 'utf8')
      for (const needle of check.mustContain) {
        expect(repoContent, `${check.repoDoc} missing "${needle}"`).toContain(needle)
      }
      if (check.operatorCopy != null) {
        const copyPath = path.join(REPO_ROOT, check.operatorCopy)
        expect(existsSync(copyPath), `Missing synced doc ${check.operatorCopy}`).toBe(true)
        expect(readFileSync(copyPath, 'utf8')).toBe(repoContent)
      }
    }
  })

  it('adds zero new visit-window routes under apps/api/src/routes', () => {
    const routeFiles = readdirSync(path.join(REPO_ROOT, 'apps/api/src/routes'))
    for (const file of routeFiles) {
      expect(file.toLowerCase()).not.toContain('visitwindow')
      expect(file.toLowerCase()).not.toContain('visit-window')
    }
  })
})
