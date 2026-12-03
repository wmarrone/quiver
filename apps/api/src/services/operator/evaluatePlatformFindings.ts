import {
  PLATFORM_FINDING_CATALOG,
  PLATFORM_FINDING_THRESHOLDS,
  type NoahEsOperatorStatus,
  type PlatformFinding,
  type PlatformFindingCode,
  type PlatformFindingSeverity,
  type PlatformJobStatus,
} from '@quiver/types'

export type EhrConnectionFindingInput = {
  orgSlug: string
  lastTestStatus: string | null
  lastTestAt: Date | null
  lastSyncStatus: string | null
  lastSyncAt: Date | null
  autoSyncEnabled: boolean
  effectiveIntervalMinutes: number
}

const NOAH_ES_QUIET_STATUSES = new Set<NoahEsOperatorStatus>([
  'revoked',
  'denied',
  'pending_approval',
])

export type NoahEsFindingInput = {
  orgSlug: string
  operatorStatus: NoahEsOperatorStatus
  lastFailureCode: string | null
  readProbeListStatus: string | null
  readProbeDetailStatus: string | null
  eventSubscriptionState: string | null
  updatedAt: Date
  pendingEventCount: number
  oldestPendingEventAt: Date | null
}

export type AuthDomainFindingInput = {
  slug: string
  syncStatus: string
  updatedAt: Date
  createdAt: Date
  verifiedAt: Date | null
  /** Latest `COGNITO_SYNC_FAILED` audit timestamp for this domain, if any. */
  latestSyncFailedAt: Date | null
  /** Latest `COGNITO_IDP_REATTACHED` or `AUTH_DOMAIN_RECONCILED` (with repaired > 0) timestamp. */
  latestSyncSucceededAt: Date | null
}

export type SpikeWindowInput = {
  lastHourCount: number
  trailing7dTotalCount: number
}

export type PlatformFindingsInput = {
  now: Date
  dbOk: boolean
  jobs: readonly PlatformJobStatus[]
  backgroundWork: {
    pendingCount: number
    failedLast24hCount: number
    oldestPendingAvailableAt: Date | null
    latestFailedAt: Date | null
  }
  ehrConnections: readonly EhrConnectionFindingInput[]
  inbound: {
    failedDropsLast7d: number
    latestFailedDropAt: Date | null
    mismatchDropsLast7d: number
    latestMismatchDropAt: Date | null
    missingTypeWarningsCount: number
    oldestMissingTypeAt: Date | null
    inboxObjectCount: number
    inboxOldestObjectAt: Date | null
    failedFilesByOrg: ReadonlyArray<{ orgSlug: string; count: number; latestAt: Date }>
    sagePublishFailedCount: number
    latestSagePublishFailedAt: Date | null
  }
  noahEs: readonly NoahEsFindingInput[]
  authDomains: readonly AuthDomainFindingInput[]
  financialFreshnessByOrg: ReadonlyArray<{
    orgSlug: string
    latestSyncAt: Date | null
  }>
  orgsWithoutAdmin: ReadonlyArray<{ orgSlug: string; createdAt: Date }>
  staleInvitedUsersByOrg: ReadonlyArray<{ orgSlug: string; count: number; oldestInvitedAt: Date }>
  clinicalSupportWithoutBa: ReadonlyArray<{ orgSlug: string; count: number; since: Date }>
  securitySpikes: {
    loginFailures: SpikeWindowInput
    accessDenied: SpikeWindowInput
    assistantDenials: SpikeWindowInput
  }
  assistantAccessPathChanges: {
    count: number
    latestAt: Date | null
  }
}

const SEVERITY_RANK: Record<PlatformFindingSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
}

function makeFinding(
  code: PlatformFindingCode,
  args: {
    since: Date
    count: number
    orgSlug?: string
    subjectSlug?: string
    minutes?: number
    hours?: number
    days?: number
  },
): PlatformFinding {
  const entry = PLATFORM_FINDING_CATALOG[code]
  return {
    code,
    severity: entry.severity,
    ...(args.orgSlug != null ? { orgSlug: args.orgSlug } : {}),
    ...(args.subjectSlug != null ? { subjectSlug: args.subjectSlug } : {}),
    since: args.since.toISOString(),
    count: args.count,
    summary: entry.buildSummary({
      count: args.count,
      orgSlug: args.orgSlug,
      subjectSlug: args.subjectSlug,
      minutes: args.minutes,
      hours: args.hours,
      days: args.days,
    }),
    adminPath: entry.buildAdminPath({
      orgSlug: args.orgSlug,
      subjectSlug: args.subjectSlug,
    }),
  }
}

function isSpike(s: SpikeWindowInput): boolean {
  if (s.lastHourCount < PLATFORM_FINDING_THRESHOLDS.SPIKE_MIN_HOUR_COUNT) return false
  const meanPerHour = s.trailing7dTotalCount / (7 * 24)
  return s.lastHourCount > PLATFORM_FINDING_THRESHOLDS.SPIKE_MULTIPLIER * meanPerHour
}

/**
 * Pure evaluator for all 26 R5 launch finding codes.
 * Every summary comes from `PLATFORM_FINDING_CATALOG` fixed templates; never embeds raw errors or PHI.
 */
export function evaluatePlatformFindings(input: PlatformFindingsInput): PlatformFinding[] {
  const findings: PlatformFinding[] = []
  const nowMs = input.now.getTime()

  // 1. database_down
  if (!input.dbOk) {
    findings.push(makeFinding('database_down', { since: input.now, count: 1 }))
    return findings
  }

  // 2-3. job_failed, job_overdue
  for (const job of input.jobs) {
    if (job.lastOutcome === 'failed') {
      findings.push(
        makeFinding('job_failed', {
          subjectSlug: job.key,
          since: job.lastFinishedAt != null ? new Date(job.lastFinishedAt) : input.now,
          count: 1,
        }),
      )
    }
    if (job.overdue) {
      const minutes =
        job.lastFinishedAt != null
          ? Math.max(0, Math.floor((nowMs - new Date(job.lastFinishedAt).getTime()) / 60_000))
          : undefined
      findings.push(
        makeFinding('job_overdue', {
          subjectSlug: job.key,
          since: job.lastFinishedAt != null ? new Date(job.lastFinishedAt) : input.now,
          count: 1,
          minutes,
        }),
      )
    }
  }

  // 4. background_work_failed
  if (input.backgroundWork.failedLast24hCount > 0) {
    findings.push(
      makeFinding('background_work_failed', {
        since: input.backgroundWork.latestFailedAt ?? input.now,
        count: input.backgroundWork.failedLast24hCount,
      }),
    )
  }

  // 5. background_work_backlog
  if (
    input.backgroundWork.pendingCount > 0 &&
    input.backgroundWork.oldestPendingAvailableAt != null
  ) {
    const overdueMinutes = Math.floor(
      (nowMs - input.backgroundWork.oldestPendingAvailableAt.getTime()) / 60_000,
    )
    if (overdueMinutes > PLATFORM_FINDING_THRESHOLDS.BACKGROUND_WORK_BACKLOG_MINUTES) {
      findings.push(
        makeFinding('background_work_backlog', {
          since: input.backgroundWork.oldestPendingAvailableAt,
          count: input.backgroundWork.pendingCount,
          minutes: overdueMinutes,
        }),
      )
    }
  }

  // 6-8. ehr_test_failed, ehr_sync_failed, ehr_sync_stale
  for (const conn of input.ehrConnections) {
    if (conn.lastTestStatus === 'failed') {
      findings.push(
        makeFinding('ehr_test_failed', {
          orgSlug: conn.orgSlug,
          since: conn.lastTestAt ?? input.now,
          count: 1,
        }),
      )
    }
    if (conn.lastSyncStatus === 'failed') {
      findings.push(
        makeFinding('ehr_sync_failed', {
          orgSlug: conn.orgSlug,
          since: conn.lastSyncAt ?? input.now,
          count: 1,
        }),
      )
    }
    if (conn.autoSyncEnabled && conn.effectiveIntervalMinutes > 0) {
      const overdueMinutes =
        conn.lastSyncAt != null
          ? Math.floor((nowMs - conn.lastSyncAt.getTime()) / 60_000)
          : conn.effectiveIntervalMinutes * PLATFORM_FINDING_THRESHOLDS.JOB_OVERDUE_MULTIPLIER + 1
      if (
        overdueMinutes >
        conn.effectiveIntervalMinutes * PLATFORM_FINDING_THRESHOLDS.JOB_OVERDUE_MULTIPLIER
      ) {
        findings.push(
          makeFinding('ehr_sync_stale', {
            orgSlug: conn.orgSlug,
            since: conn.lastSyncAt ?? input.now,
            count: 1,
            minutes: overdueMinutes,
          }),
        )
      }
    }
  }

  // 9. inbound_drop_failed
  if (input.inbound.failedDropsLast7d > 0) {
    findings.push(
      makeFinding('inbound_drop_failed', {
        since: input.inbound.latestFailedDropAt ?? input.now,
        count: input.inbound.failedDropsLast7d,
      }),
    )
  }

  // 10. inbound_count_mismatch
  if (input.inbound.mismatchDropsLast7d > 0) {
    findings.push(
      makeFinding('inbound_count_mismatch', {
        since: input.inbound.latestMismatchDropAt ?? input.now,
        count: input.inbound.mismatchDropsLast7d,
      }),
    )
  }

  // 11. inbound_missing_type
  if (input.inbound.missingTypeWarningsCount > 0) {
    findings.push(
      makeFinding('inbound_missing_type', {
        since: input.inbound.oldestMissingTypeAt ?? input.now,
        count: input.inbound.missingTypeWarningsCount,
      }),
    )
  }

  // 12. inbound_inbox_backlog
  if (input.inbound.inboxObjectCount > 0 && input.inbound.inboxOldestObjectAt != null) {
    const ageHours = Math.floor((nowMs - input.inbound.inboxOldestObjectAt.getTime()) / 3_600_000)
    if (ageHours >= PLATFORM_FINDING_THRESHOLDS.INBOUND_INBOX_BACKLOG_HOURS) {
      findings.push(
        makeFinding('inbound_inbox_backlog', {
          since: input.inbound.inboxOldestObjectAt,
          count: input.inbound.inboxObjectCount,
          hours: ageHours,
        }),
      )
    }
  }

  // 13. inbound_file_import_failed
  for (const row of input.inbound.failedFilesByOrg) {
    if (row.count > 0) {
      findings.push(
        makeFinding('inbound_file_import_failed', {
          orgSlug: row.orgSlug,
          since: row.latestAt,
          count: row.count,
        }),
      )
    }
  }

  // 14. sage_publish_failed
  if (input.inbound.sagePublishFailedCount > 0) {
    findings.push(
      makeFinding('sage_publish_failed', {
        since: input.inbound.latestSagePublishFailedAt ?? input.now,
        count: input.inbound.sagePublishFailedCount,
      }),
    )
  }

  // 15-16. noah_es_failed, noah_es_event_backlog
  for (const noah of input.noahEs) {
    if (NOAH_ES_QUIET_STATUSES.has(noah.operatorStatus)) {
      continue
    }
    const failed =
      noah.lastFailureCode != null ||
      noah.readProbeListStatus === 'failed' ||
      noah.readProbeDetailStatus === 'failed' ||
      noah.eventSubscriptionState === 'failed'
    if (failed) {
      findings.push(
        makeFinding('noah_es_failed', {
          orgSlug: noah.orgSlug,
          since: noah.updatedAt,
          count: 1,
        }),
      )
    }
    if (noah.pendingEventCount > 0 && noah.oldestPendingEventAt != null) {
      const minutes = Math.floor((nowMs - noah.oldestPendingEventAt.getTime()) / 60_000)
      if (minutes > PLATFORM_FINDING_THRESHOLDS.NOAH_ES_EVENT_BACKLOG_MINUTES) {
        findings.push(
          makeFinding('noah_es_event_backlog', {
            orgSlug: noah.orgSlug,
            since: noah.oldestPendingEventAt,
            count: noah.pendingEventCount,
            minutes,
          }),
        )
      }
    }
  }

  // 17-18. auth_domain_sync_failed (Plan Ruling 2), auth_domain_unverified_stale
  const syncGraceMs = PLATFORM_FINDING_THRESHOLDS.AUTH_DOMAIN_SYNC_GRACE_MINUTES * 60_000
  const unverifiedStaleMs =
    PLATFORM_FINDING_THRESHOLDS.AUTH_DOMAIN_UNVERIFIED_STALE_DAYS * 86_400_000
  for (const ad of input.authDomains) {
    const failedAuditNewer =
      ad.latestSyncFailedAt != null &&
      (ad.latestSyncSucceededAt == null ||
        ad.latestSyncFailedAt.getTime() > ad.latestSyncSucceededAt.getTime())
    const stuckInTransient =
      (ad.syncStatus === 'verified' ||
        ad.syncStatus === 'provisioning' ||
        ad.syncStatus === 'deprovisioning') &&
      nowMs - ad.updatedAt.getTime() > syncGraceMs

    if (failedAuditNewer || stuckInTransient) {
      findings.push(
        makeFinding('auth_domain_sync_failed', {
          subjectSlug: ad.slug,
          since: failedAuditNewer ? ad.latestSyncFailedAt! : ad.updatedAt,
          count: 1,
        }),
      )
    }

    if (ad.syncStatus === 'unverified' && nowMs - ad.createdAt.getTime() > unverifiedStaleMs) {
      const days = Math.floor((nowMs - ad.createdAt.getTime()) / 86_400_000)
      findings.push(
        makeFinding('auth_domain_unverified_stale', {
          subjectSlug: ad.slug,
          since: ad.createdAt,
          count: 1,
          days,
        }),
      )
    }
  }

  // 19. financial_data_stale
  const finStaleMs = PLATFORM_FINDING_THRESHOLDS.FINANCIAL_DATA_STALE_HOURS * 3_600_000
  for (const fin of input.financialFreshnessByOrg) {
    if (fin.latestSyncAt == null) {
      findings.push(
        makeFinding('financial_data_stale', {
          orgSlug: fin.orgSlug,
          since: input.now,
          count: 1,
          hours: PLATFORM_FINDING_THRESHOLDS.FINANCIAL_DATA_STALE_HOURS,
        }),
      )
    } else if (nowMs - fin.latestSyncAt.getTime() > finStaleMs) {
      const hours = Math.floor((nowMs - fin.latestSyncAt.getTime()) / 3_600_000)
      findings.push(
        makeFinding('financial_data_stale', {
          orgSlug: fin.orgSlug,
          since: fin.latestSyncAt,
          count: 1,
          hours,
        }),
      )
    }
  }

  // 20. org_without_admin
  for (const org of input.orgsWithoutAdmin) {
    findings.push(
      makeFinding('org_without_admin', {
        orgSlug: org.orgSlug,
        since: org.createdAt,
        count: 1,
      }),
    )
  }

  // 21. invited_user_stale
  for (const row of input.staleInvitedUsersByOrg) {
    if (row.count > 0) {
      findings.push(
        makeFinding('invited_user_stale', {
          orgSlug: row.orgSlug,
          since: row.oldestInvitedAt,
          count: row.count,
        }),
      )
    }
  }

  // 22. clinical_support_without_ba
  for (const row of input.clinicalSupportWithoutBa) {
    if (row.count > 0) {
      findings.push(
        makeFinding('clinical_support_without_ba', {
          orgSlug: row.orgSlug,
          since: row.since,
          count: row.count,
        }),
      )
    }
  }

  // 23-25. login_failure_spike, access_denied_spike, assistant_denial_spike
  if (isSpike(input.securitySpikes.loginFailures)) {
    findings.push(
      makeFinding('login_failure_spike', {
        since: new Date(nowMs - 3_600_000),
        count: input.securitySpikes.loginFailures.lastHourCount,
      }),
    )
  }
  if (isSpike(input.securitySpikes.accessDenied)) {
    findings.push(
      makeFinding('access_denied_spike', {
        since: new Date(nowMs - 3_600_000),
        count: input.securitySpikes.accessDenied.lastHourCount,
      }),
    )
  }
  if (isSpike(input.securitySpikes.assistantDenials)) {
    findings.push(
      makeFinding('assistant_denial_spike', {
        since: new Date(nowMs - 3_600_000),
        count: input.securitySpikes.assistantDenials.lastHourCount,
      }),
    )
  }

  // 26. assistant_access_path_change
  if (input.assistantAccessPathChanges.count > 0) {
    findings.push(
      makeFinding('assistant_access_path_change', {
        since: input.assistantAccessPathChanges.latestAt ?? input.now,
        count: input.assistantAccessPathChanges.count,
      }),
    )
  }

  findings.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.code.localeCompare(b.code) ||
      (a.orgSlug ?? '').localeCompare(b.orgSlug ?? '') ||
      (a.subjectSlug ?? '').localeCompare(b.subjectSlug ?? ''),
  )
  return findings
}
