import {
  PLATFORM_FINDING_CATALOG,
  PLATFORM_FINDING_CODES,
  PLATFORM_FINDING_THRESHOLDS,
  PLATFORM_JOB_CATALOG,
  type PlatformFindingCode,
  type PlatformJobStatus,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { evaluatePlatformFindings, type PlatformFindingsInput } from '../evaluatePlatformFindings'

const NOW = new Date('2026-11-28T12:00:00.000Z')

function healthyJobs(): PlatformJobStatus[] {
  return PLATFORM_JOB_CATALOG.map((meta) => ({
    key: meta.key,
    label: meta.label,
    expectedIntervalMinutes: meta.expectedIntervalMinutes,
    lastRunSlug: `run-${meta.key}`,
    lastStartedAt: new Date(NOW.getTime() - 10 * 60_000).toISOString(),
    lastFinishedAt: new Date(NOW.getTime() - 5 * 60_000).toISOString(),
    lastOutcome: 'ok',
    lastCounts: { processed: 1 },
    lastErrorCode: null,
    overdue: false,
  }))
}

function cleanInput(overrides: Partial<PlatformFindingsInput> = {}): PlatformFindingsInput {
  return {
    now: NOW,
    dbOk: true,
    jobs: healthyJobs(),
    backgroundWork: {
      pendingCount: 0,
      failedLast24hCount: 0,
      oldestPendingAvailableAt: null,
      latestFailedAt: null,
    },
    ehrConnections: [
      {
        orgSlug: 'prac1',
        lastTestStatus: 'succeeded',
        lastTestAt: new Date(NOW.getTime() - 3600_000),
        lastSyncStatus: 'succeeded',
        lastSyncAt: new Date(NOW.getTime() - 10 * 60_000),
        autoSyncEnabled: true,
        effectiveIntervalMinutes: 30,
      },
    ],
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
    noahEs: [
      {
        orgSlug: 'prac1',
        operatorStatus: 'connected_full',
        lastFailureCode: null,
        readProbeListStatus: 'succeeded',
        readProbeDetailStatus: 'succeeded',
        eventSubscriptionState: 'active',
        updatedAt: new Date(NOW.getTime() - 3600_000),
        pendingEventCount: 0,
        oldestPendingEventAt: null,
      },
    ],
    authDomains: [
      // Active domain
      {
        slug: 'adActive',
        syncStatus: 'active',
        updatedAt: new Date(NOW.getTime() - 86_400_000),
        createdAt: new Date(NOW.getTime() - 10 * 86_400_000),
        verifiedAt: new Date(NOW.getTime() - 9 * 86_400_000),
        latestSyncFailedAt: null,
        latestSyncSucceededAt: null,
      },
      // Provisioning within grace window (must NOT fire)
      {
        slug: 'adGrace',
        syncStatus: 'provisioning',
        updatedAt: new Date(
          NOW.getTime() - (PLATFORM_FINDING_THRESHOLDS.AUTH_DOMAIN_SYNC_GRACE_MINUTES - 5) * 60_000,
        ),
        createdAt: new Date(NOW.getTime() - 3600_000),
        verifiedAt: new Date(NOW.getTime() - 1800_000),
        latestSyncFailedAt: null,
        latestSyncSucceededAt: null,
      },
      // Previously failed but later succeeded via reattach/reconcile (must NOT fire)
      {
        slug: 'adRecovered',
        syncStatus: 'active',
        updatedAt: new Date(NOW.getTime() - 3600_000),
        createdAt: new Date(NOW.getTime() - 5 * 86_400_000),
        verifiedAt: new Date(NOW.getTime() - 5 * 86_400_000),
        latestSyncFailedAt: new Date(NOW.getTime() - 7200_000),
        latestSyncSucceededAt: new Date(NOW.getTime() - 3600_000),
      },
    ],
    financialFreshnessByOrg: [
      { orgSlug: 'prac1', latestSyncAt: new Date(NOW.getTime() - 6 * 3600_000) },
    ],
    orgsWithoutAdmin: [],
    staleInvitedUsersByOrg: [],
    clinicalSupportWithoutBa: [],
    securitySpikes: {
      // Below-threshold denials (must NOT fire)
      loginFailures: {
        lastHourCount: PLATFORM_FINDING_THRESHOLDS.SPIKE_MIN_HOUR_COUNT - 1,
        trailing7dTotalCount: 0,
      },
      accessDenied: { lastHourCount: 2, trailing7dTotalCount: 10 },
      assistantDenials: { lastHourCount: 3, trailing7dTotalCount: 10 },
    },
    assistantAccessPathChanges: { count: 0, latestAt: null },
    ...overrides,
  }
}

describe('evaluatePlatformFindings (26 R5 finding codes)', () => {
  it('returns zero findings on a healthy baseline (including grace-period auth domain and below-threshold denials)', () => {
    const findings = evaluatePlatformFindings(cleanInput())
    expect(findings).toEqual([])
  })

  it('covers every single code in PLATFORM_FINDING_CODES', () => {
    const scenarios: Record<PlatformFindingCode, PlatformFindingsInput> = {
      database_down: cleanInput({ dbOk: false }),
      job_failed: cleanInput({
        jobs: healthyJobs().map((j, i) => (i === 0 ? { ...j, lastOutcome: 'failed' } : j)),
      }),
      job_overdue: cleanInput({
        jobs: healthyJobs().map((j, i) =>
          i === 0
            ? {
                ...j,
                overdue: true,
                lastFinishedAt: new Date(NOW.getTime() - 48 * 3600_000).toISOString(),
              }
            : j,
        ),
      }),
      background_work_failed: cleanInput({
        backgroundWork: {
          pendingCount: 0,
          failedLast24hCount: 3,
          oldestPendingAvailableAt: null,
          latestFailedAt: new Date(NOW.getTime() - 15 * 60_000),
        },
      }),
      background_work_backlog: cleanInput({
        backgroundWork: {
          pendingCount: 4,
          failedLast24hCount: 0,
          oldestPendingAvailableAt: new Date(
            NOW.getTime() -
              (PLATFORM_FINDING_THRESHOLDS.BACKGROUND_WORK_BACKLOG_MINUTES + 15) * 60_000,
          ),
          latestFailedAt: null,
        },
      }),
      ehr_test_failed: cleanInput({
        ehrConnections: [
          {
            orgSlug: 'prac1',
            lastTestStatus: 'failed',
            lastTestAt: new Date(NOW.getTime() - 10 * 60_000),
            lastSyncStatus: 'succeeded',
            lastSyncAt: new Date(NOW.getTime() - 10 * 60_000),
            autoSyncEnabled: true,
            effectiveIntervalMinutes: 30,
          },
        ],
      }),
      ehr_sync_failed: cleanInput({
        ehrConnections: [
          {
            orgSlug: 'prac1',
            lastTestStatus: 'succeeded',
            lastTestAt: new Date(NOW.getTime() - 10 * 60_000),
            lastSyncStatus: 'failed',
            lastSyncAt: new Date(NOW.getTime() - 10 * 60_000),
            autoSyncEnabled: true,
            effectiveIntervalMinutes: 30,
          },
        ],
      }),
      ehr_sync_stale: cleanInput({
        ehrConnections: [
          {
            orgSlug: 'prac1',
            lastTestStatus: 'succeeded',
            lastTestAt: new Date(NOW.getTime() - 10 * 60_000),
            lastSyncStatus: 'succeeded',
            lastSyncAt: new Date(NOW.getTime() - 120 * 60_000),
            autoSyncEnabled: true,
            effectiveIntervalMinutes: 30,
          },
        ],
      }),
      inbound_drop_failed: cleanInput({
        inbound: {
          ...cleanInput().inbound,
          failedDropsLast7d: 2,
          latestFailedDropAt: new Date(NOW.getTime() - 3600_000),
        },
      }),
      inbound_count_mismatch: cleanInput({
        inbound: {
          ...cleanInput().inbound,
          mismatchDropsLast7d: 1,
          latestMismatchDropAt: new Date(NOW.getTime() - 3600_000),
        },
      }),
      inbound_missing_type: cleanInput({
        inbound: {
          ...cleanInput().inbound,
          missingTypeWarningsCount: 3,
          oldestMissingTypeAt: new Date(NOW.getTime() - 3600_000),
        },
      }),
      inbound_inbox_backlog: cleanInput({
        inbound: {
          ...cleanInput().inbound,
          inboxObjectCount: 5,
          inboxOldestObjectAt: new Date(
            NOW.getTime() -
              (PLATFORM_FINDING_THRESHOLDS.INBOUND_INBOX_BACKLOG_HOURS + 2) * 3600_000,
          ),
        },
      }),
      inbound_file_import_failed: cleanInput({
        inbound: {
          ...cleanInput().inbound,
          failedFilesByOrg: [
            { orgSlug: 'prac1', count: 2, latestAt: new Date(NOW.getTime() - 60_000) },
          ],
        },
      }),
      sage_publish_failed: cleanInput({
        inbound: {
          ...cleanInput().inbound,
          sagePublishFailedCount: 1,
          latestSagePublishFailedAt: new Date(NOW.getTime() - 3600_000),
        },
      }),
      noah_es_failed: cleanInput({
        noahEs: [
          {
            orgSlug: 'prac1',
            operatorStatus: 'connected_full',
            lastFailureCode: 'auth_failed',
            readProbeListStatus: 'succeeded',
            readProbeDetailStatus: 'succeeded',
            eventSubscriptionState: 'active',
            updatedAt: new Date(NOW.getTime() - 60_000),
            pendingEventCount: 0,
            oldestPendingEventAt: null,
          },
        ],
      }),
      noah_es_event_backlog: cleanInput({
        noahEs: [
          {
            orgSlug: 'prac1',
            operatorStatus: 'connected_full',
            lastFailureCode: null,
            readProbeListStatus: 'succeeded',
            readProbeDetailStatus: 'succeeded',
            eventSubscriptionState: 'active',
            updatedAt: new Date(NOW.getTime() - 60_000),
            pendingEventCount: 7,
            oldestPendingEventAt: new Date(
              NOW.getTime() -
                (PLATFORM_FINDING_THRESHOLDS.NOAH_ES_EVENT_BACKLOG_MINUTES + 10) * 60_000,
            ),
          },
        ],
      }),
      auth_domain_sync_failed: cleanInput({
        authDomains: [
          {
            slug: 'adBroken',
            syncStatus: 'provisioning',
            updatedAt: new Date(
              NOW.getTime() -
                (PLATFORM_FINDING_THRESHOLDS.AUTH_DOMAIN_SYNC_GRACE_MINUTES + 15) * 60_000,
            ),
            createdAt: new Date(NOW.getTime() - 3 * 3600_000),
            verifiedAt: new Date(NOW.getTime() - 2 * 3600_000),
            latestSyncFailedAt: new Date(NOW.getTime() - 30 * 60_000),
            latestSyncSucceededAt: null,
          },
        ],
      }),
      auth_domain_unverified_stale: cleanInput({
        authDomains: [
          {
            slug: 'adStale',
            syncStatus: 'unverified',
            updatedAt: new Date(NOW.getTime() - 10 * 86_400_000),
            createdAt: new Date(
              NOW.getTime() -
                (PLATFORM_FINDING_THRESHOLDS.AUTH_DOMAIN_UNVERIFIED_STALE_DAYS + 3) * 86_400_000,
            ),
            verifiedAt: null,
            latestSyncFailedAt: null,
            latestSyncSucceededAt: null,
          },
        ],
      }),
      financial_data_stale: cleanInput({
        financialFreshnessByOrg: [
          {
            orgSlug: 'prac1',
            latestSyncAt: new Date(
              NOW.getTime() -
                (PLATFORM_FINDING_THRESHOLDS.FINANCIAL_DATA_STALE_HOURS + 5) * 3600_000,
            ),
          },
        ],
      }),
      org_without_admin: cleanInput({
        orgsWithoutAdmin: [
          { orgSlug: 'pracOrphan', createdAt: new Date(NOW.getTime() - 86_400_000) },
        ],
      }),
      invited_user_stale: cleanInput({
        staleInvitedUsersByOrg: [
          {
            orgSlug: 'prac1',
            count: 2,
            oldestInvitedAt: new Date(NOW.getTime() - 20 * 86_400_000),
          },
        ],
      }),
      clinical_support_without_ba: cleanInput({
        clinicalSupportWithoutBa: [
          { orgSlug: 'prac1', count: 1, since: new Date(NOW.getTime() - 86_400_000) },
        ],
      }),
      login_failure_spike: cleanInput({
        securitySpikes: {
          ...cleanInput().securitySpikes,
          loginFailures: { lastHourCount: 25, trailing7dTotalCount: 168 },
        },
      }),
      access_denied_spike: cleanInput({
        securitySpikes: {
          ...cleanInput().securitySpikes,
          accessDenied: { lastHourCount: 20, trailing7dTotalCount: 168 },
        },
      }),
      assistant_denial_spike: cleanInput({
        securitySpikes: {
          ...cleanInput().securitySpikes,
          assistantDenials: { lastHourCount: 18, trailing7dTotalCount: 168 },
        },
      }),
      assistant_access_path_change: cleanInput({
        assistantAccessPathChanges: { count: 2, latestAt: new Date(NOW.getTime() - 600_000) },
      }),
    }

    expect(Object.keys(scenarios).sort()).toEqual([...PLATFORM_FINDING_CODES].sort())

    for (const code of PLATFORM_FINDING_CODES) {
      const results = evaluatePlatformFindings(scenarios[code])
      const match = results.find((f) => f.code === code)
      expect(match, `Expected finding ${code} to fire`).toBeDefined()
      expect(match!.severity).toBe(PLATFORM_FINDING_CATALOG[code].severity)
      expect(match!.summary.length).toBeGreaterThan(0)
      expect(match!.adminPath.startsWith('/admin')).toBe(true)
    }
  })

  it('orders findings critical -> warning -> info', () => {
    const findings = evaluatePlatformFindings(
      cleanInput({
        orgsWithoutAdmin: [{ orgSlug: 'orgA', createdAt: new Date(NOW.getTime() - 86_400_000) }],
        assistantAccessPathChanges: { count: 1, latestAt: NOW },
        inbound: {
          ...cleanInput().inbound,
          failedDropsLast7d: 1,
          latestFailedDropAt: NOW,
        },
      }),
    )
    const severities = findings.map((f) => f.severity)
    expect(severities).toEqual(['critical', 'warning', 'info'])
  })

  it('emits neither noah_es_failed nor noah_es_event_backlog for revoked, denied, or pending_approval connections (QVR-218 AC7)', () => {
    const findings = evaluatePlatformFindings(
      cleanInput({
        noahEs: (['revoked', 'denied', 'pending_approval'] as const).map((operatorStatus, idx) => ({
          orgSlug: `prac-${idx}`,
          operatorStatus,
          lastFailureCode: 'client_credentials_rejected',
          readProbeListStatus: 'failed',
          readProbeDetailStatus: 'failed',
          eventSubscriptionState: 'failed',
          updatedAt: new Date(NOW.getTime() - 60_000),
          pendingEventCount: 12,
          oldestPendingEventAt: new Date(
            NOW.getTime() -
              (PLATFORM_FINDING_THRESHOLDS.NOAH_ES_EVENT_BACKLOG_MINUTES + 30) * 60_000,
          ),
        })),
      }),
    )
    expect(
      findings.filter((f) => f.code === 'noah_es_failed' || f.code === 'noah_es_event_backlog'),
    ).toEqual([])
  })
})
