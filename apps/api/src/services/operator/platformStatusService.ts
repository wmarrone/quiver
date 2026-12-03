import {
  EHR_SYSTEM_BY_KEY,
  PLATFORM_FINDING_THRESHOLDS,
  PLATFORM_JOB_CATALOG,
  PLATFORM_ORG_TYPE_CODE,
  USER_PROVISIONING_STATUS_BY_KEY,
  type PlatformJobStatus,
  type PlatformStatusResponse,
} from '@quiver/types'
import { IsNull, MoreThanOrEqual, type DataSource } from 'typeorm'
import { getCommitSha, getEnvName } from '../../config/env'
import { AssistantOauthGrant } from '../../entities/AssistantOauthGrant'
import { AuthDomain } from '../../entities/AuthDomain'
import { CdrInboundFile } from '../../entities/CdrInboundFile'
import { NoahEsConnection } from '../../entities/NoahEsConnection'
import { NoahEsEvent } from '../../entities/NoahEsEvent'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { SageExportPublish } from '../../entities/SageExportPublish'
import { createCdrInboundDropService } from '../cdr/cdrInboundDropService'
import { createCdrInboundInboxService } from '../cdr/cdrInboundInboxService'
import type { SunoSplitObjectStore } from '../cdr/sunoSplit/sunoSplitPorts'
import {
  SUPPORT_SERVICE_CONTEXT_CODE,
  SUPPORT_SERVICE_ORG_TYPE_CODE,
  loadActiveOutgoingSupportServiceEdges,
  orgHasEnabledClinicalFeatures,
  supportServiceClinicalRequiresAllOutgoingBa,
} from '../featureAccess/supportServiceClinicalBa'
import { latestFinancialSyncDate, queryFinancialFreshness } from '../financial/financialFreshness'
import type { PlatformSettingsService } from '../platformSettings/PlatformSettingsService'
import {
  evaluatePlatformFindings,
  type AuthDomainFindingInput,
  type EhrConnectionFindingInput,
  type NoahEsFindingInput,
  type SpikeWindowInput,
} from './evaluatePlatformFindings'

export type PlatformStatusDeps = {
  dataSource: DataSource
  platformSettings: PlatformSettingsService
  inboundInboxStore?: SunoSplitObjectStore | null
  /** Injectable DB connectivity probe (defaults to `SELECT 1`); lets AC5 test `database_down`. */
  dbProbe?: () => Promise<boolean>
  now?: () => Date
}

const INVITED_STATUS_CODE = USER_PROVISIONING_STATUS_BY_KEY.get('invited')!.code
const SUNO_EHR_CODE = EHR_SYSTEM_BY_KEY.get('suno')!.code

function asDate(v: Date | string | null | undefined): Date | null {
  if (v == null) return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

function emptyDegradedStatus(now: Date, version: string, env: string): PlatformStatusResponse {
  const jobs: PlatformJobStatus[] = PLATFORM_JOB_CATALOG.map((j) => ({
    key: j.key,
    label: j.label,
    expectedIntervalMinutes: j.expectedIntervalMinutes,
    lastRunSlug: null,
    lastStartedAt: null,
    lastFinishedAt: null,
    lastOutcome: null,
    lastCounts: null,
    lastErrorCode: null,
    overdue: false,
  }))
  const findings = evaluatePlatformFindings({
    now,
    dbOk: false,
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
  return {
    checkedAt: now.toISOString(),
    release: {
      version,
      env,
      dbOk: false,
      latestMigration: null,
    },
    assistant: {
      mcpEnabled: false,
      mcpWriteEnabled: false,
      mcpOperatorEnabled: false,
      activeGrantsByScope: { read: 0, read_write: 0 },
    },
    jobs,
    backgroundWork: {
      pendingCount: 0,
      runningCount: 0,
      failedLast24hCount: 0,
      oldestPendingAt: null,
    },
    sunoInbound: {
      dropsLast7d: 0,
      failedDropsLast7d: 0,
      mismatchDropsLast7d: 0,
      missingTypeWarningsCount: 0,
      inboxObjectCount: 0,
      inboxOldestObjectAt: null,
      latestSagePublishStatus: null,
      latestSagePublishDate: null,
    },
    findings,
  }
}

async function queryLatestMigration(dataSource: DataSource): Promise<string | null> {
  try {
    const rows = await dataSource.query<Array<{ name: string }>>(
      'SELECT name FROM typeorm_migrations ORDER BY id DESC LIMIT 1',
    )
    return rows[0]?.name ?? null
  } catch {
    return null
  }
}

export type LatestJobRunRow = {
  job_key: string
  slug: string
  started_at: Date | string
  finished_at: Date | string | null
  outcome: 'ok' | 'partial' | 'failed' | null
  counts: Record<string, number> | string | null
  error_code: string | null
}

function parseJobCounts(
  raw: Record<string, number> | string | null | undefined,
): Record<string, number> | null {
  if (raw == null) return null
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, number>
      }
    } catch {
      return null
    }
    return null
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw
  }
  return null
}

/**
 * Pure job-status projection from the latest run row and latest finished run row per job key.
 * - `lastFinishedAt`, `lastOutcome`, `lastCounts`, `lastErrorCode`, and staleness use the
 *   latest FINISHED row so an in-flight tick does not trigger a false `job_overdue` or hide
 *   a failed latest finished outcome (`RD247C1-1`).
 * - A newer unfinished row is treated as running (not overdue) unless it has been running
 *   longer than the job's existing overdue threshold (`2 * expectedIntervalMinutes`) or the
 *   latest finished row is already stale past that threshold.
 */
export function buildPlatformJobStatuses(
  latestRows: readonly LatestJobRunRow[],
  latestFinishedRows: readonly LatestJobRunRow[],
  now: Date,
): PlatformJobStatus[] {
  const latestByKey = new Map(latestRows.map((r) => [r.job_key, r]))
  const finishedByKey = new Map(latestFinishedRows.map((r) => [r.job_key, r]))
  const nowMs = now.getTime()

  return PLATFORM_JOB_CATALOG.map((def) => {
    const latestRow = latestByKey.get(def.key)
    const finishedRow = finishedByKey.get(def.key)
    const runningRow = latestRow != null && latestRow.finished_at == null ? latestRow : undefined
    const startedAt = asDate(latestRow?.started_at ?? finishedRow?.started_at)
    const finishedAt = asDate(finishedRow?.finished_at)
    const runningStartedAt = runningRow != null ? asDate(runningRow.started_at) : null
    const maxAgeMs =
      def.expectedIntervalMinutes * PLATFORM_FINDING_THRESHOLDS.JOB_OVERDUE_MULTIPLIER * 60_000
    const overdue =
      runningStartedAt != null
        ? nowMs - runningStartedAt.getTime() > maxAgeMs ||
          (finishedAt != null && nowMs - finishedAt.getTime() > maxAgeMs)
        : finishedAt == null || nowMs - finishedAt.getTime() > maxAgeMs

    return {
      key: def.key,
      label: def.label,
      expectedIntervalMinutes: def.expectedIntervalMinutes,
      lastRunSlug: (finishedRow ?? runningRow)?.slug ?? null,
      lastStartedAt: startedAt?.toISOString() ?? null,
      lastFinishedAt: finishedAt?.toISOString() ?? null,
      lastOutcome: finishedRow?.outcome ?? null,
      lastCounts: parseJobCounts(finishedRow?.counts),
      lastErrorCode: finishedRow?.error_code ?? null,
      overdue,
    }
  })
}

export async function queryLatestJobs(
  dataSource: DataSource,
  now: Date,
): Promise<PlatformJobStatus[]> {
  const [latestRows, latestFinishedRows] = await Promise.all([
    dataSource.query<LatestJobRunRow[]>(
      `SELECT r.job_key, r.slug, r.started_at, r.finished_at, r.outcome, r.counts, r.error_code
         FROM platform_job_run r
         INNER JOIN (
           SELECT job_key, MAX(id) AS max_id
             FROM platform_job_run
            GROUP BY job_key
         ) latest ON latest.max_id = r.id`,
    ),
    dataSource.query<LatestJobRunRow[]>(
      `SELECT r.job_key, r.slug, r.started_at, r.finished_at, r.outcome, r.counts, r.error_code
         FROM platform_job_run r
         INNER JOIN (
           SELECT job_key, MAX(id) AS max_id
             FROM platform_job_run
            WHERE finished_at IS NOT NULL
            GROUP BY job_key
         ) latest_finished ON latest_finished.max_id = r.id`,
    ),
  ])

  return buildPlatformJobStatuses(latestRows, latestFinishedRows, now)
}

async function querySpikesAndAccessPathChanges(
  dataSource: DataSource,
  now: Date,
): Promise<{
  loginFailures: SpikeWindowInput
  accessDenied: SpikeWindowInput
  assistantDenials: SpikeWindowInput
  assistantAccessPathChanges: { count: number; latestAt: Date | null }
}> {
  const since7d = new Date(
    now.getTime() - PLATFORM_FINDING_THRESHOLDS.ACCESS_PATH_CHANGE_WINDOW_DAYS * 86_400_000,
  )
  const since1h = new Date(now.getTime() - 3_600_000)

  const [loginRows, denialRows, accessPathRows] = await Promise.all([
    dataSource.query<Array<{ cnt7d: string | number; cnt1h: string | number }>>(
      `SELECT COUNT(*) AS cnt7d,
              SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS cnt1h
         FROM audit_log
        WHERE action = 'LOGIN_FAILURE'
          AND created_at >= ?`,
      [since1h, since7d],
    ),
    dataSource.query<
      Array<{
        isAssistantGate: number | string
        cnt7d: string | number
        cnt1h: string | number
      }>
    >(
      `SELECT CASE
                WHEN action = 'AUTHZ_FORBIDDEN'
                 AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.via')) = 'assistant_bearer'
                 AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.reason')) = 'write_not_permitted'
                THEN 1 ELSE 0 END AS isAssistantGate,
              COUNT(*) AS cnt7d,
              SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS cnt1h
         FROM audit_log
        WHERE action IN ('ACCESS_DENIED', 'CROSS_ORG_DENIED', 'AUTHZ_FORBIDDEN')
          AND created_at >= ?
        GROUP BY isAssistantGate`,
      [since1h, since7d],
    ),
    dataSource.query<Array<{ cnt: string | number; latestAt: Date | string | null }>>(
      `SELECT COUNT(*) AS cnt, MAX(created_at) AS latestAt
         FROM audit_log
        WHERE created_at >= ?
          AND JSON_EXTRACT(details, '$.assistant') IS NOT NULL
          AND (
            action IN ('AUTH_DOMAIN_CREATED', 'AUTH_DOMAIN_MEMBERSHIP_ADDED', 'RELATIONSHIP_CREATED')
            OR (
              action = 'AUTH_DOMAIN_UPDATED'
              AND (
                (JSON_EXTRACT(details, '$.after.allowJitProvisioning') = true
                  AND JSON_EXTRACT(details, '$.before.allowJitProvisioning') = false)
                OR
                (JSON_EXTRACT(details, '$.after.emailOtpLoginEnabled') = true
                  AND JSON_EXTRACT(details, '$.before.emailOtpLoginEnabled') = false)
              )
            )
            OR (
              action = 'AUTH_DOMAIN_MEMBERSHIP_UPDATED'
              AND JSON_EXTRACT(details, '$.after.jitEnabled') = true
              AND JSON_EXTRACT(details, '$.before.jitEnabled') = false
            )
          )`,
      [since7d],
    ),
  ])

  const loginFailures: SpikeWindowInput = {
    lastHourCount: Number(loginRows[0]?.cnt1h ?? 0) || 0,
    trailing7dTotalCount: Number(loginRows[0]?.cnt7d ?? 0) || 0,
  }
  const accessDenied: SpikeWindowInput = { lastHourCount: 0, trailing7dTotalCount: 0 }
  const assistantDenials: SpikeWindowInput = { lastHourCount: 0, trailing7dTotalCount: 0 }
  for (const row of denialRows) {
    const target = Number(row.isAssistantGate) === 1 ? assistantDenials : accessDenied
    target.lastHourCount += Number(row.cnt1h ?? 0) || 0
    target.trailing7dTotalCount += Number(row.cnt7d ?? 0) || 0
  }

  return {
    loginFailures,
    accessDenied,
    assistantDenials,
    assistantAccessPathChanges: {
      count: Number(accessPathRows[0]?.cnt ?? 0) || 0,
      latestAt: asDate(accessPathRows[0]?.latestAt),
    },
  }
}

export async function getPlatformStatus(deps: PlatformStatusDeps): Promise<PlatformStatusResponse> {
  const now = deps.now ? deps.now() : new Date()
  const version = getCommitSha() ?? process.env.npm_package_version ?? 'dev'
  const env = getEnvName()

  let dbOk = false
  try {
    if (deps.dbProbe != null) {
      dbOk = await deps.dbProbe()
    } else {
      await deps.dataSource.query('SELECT 1')
      dbOk = true
    }
  } catch {
    dbOk = false
  }

  if (!dbOk) {
    return emptyDegradedStatus(now, version, env)
  }

  const ds = deps.dataSource
  const since24h = new Date(
    now.getTime() - PLATFORM_FINDING_THRESHOLDS.BACKGROUND_WORK_FAILED_LOOKBACK_HOURS * 3_600_000,
  )
  const since7d = new Date(
    now.getTime() - PLATFORM_FINDING_THRESHOLDS.INBOUND_LOOKBACK_DAYS * 86_400_000,
  )
  const staleInvitedCutoff = new Date(
    now.getTime() - PLATFORM_FINDING_THRESHOLDS.INVITED_USER_STALE_DAYS * 86_400_000,
  )

  const [
    latestMigration,
    effectiveSettings,
    mcpEnabled,
    mcpWriteEnabled,
    mcpOperatorEnabled,
    activeGrants,
    jobs,
    bgWorkRows,
    activeOrgs,
    ehrConns,
    inboundDrops,
    inboundInbox,
    failedInboundFiles,
    latestSageRows,
    noahConns,
    noahPendingRows,
    authDomains,
    authDomainSyncAuditRows,
    finEnabledOrgRows,
    orgsWithActiveAdminRows,
    staleInvitedRows,
    spikesAndAccess,
  ] = await Promise.all([
    queryLatestMigration(ds),
    deps.platformSettings.getEffective(),
    deps.platformSettings.getAssistantMcp(),
    deps.platformSettings.getAssistantMcpWrite(),
    deps.platformSettings.getAssistantMcpOperator(),
    ds.getRepository(AssistantOauthGrant).find({
      where: { status: 'active' },
      select: ['id', 'scopeLevel'],
    }),
    queryLatestJobs(ds, now),
    ds.query<
      Array<{
        pendingCount: string | number
        runningCount: string | number
        failedLast24hCount: string | number
        oldestPendingAt: Date | string | null
        latestFailedAt: Date | string | null
      }>
    >(
      `SELECT
          SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pendingCount,
          SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) AS runningCount,
          SUM(CASE WHEN status = 'failed' AND finished_at >= ? THEN 1 ELSE 0 END) AS failedLast24hCount,
          MIN(CASE WHEN status = 'pending' THEN available_at ELSE NULL END) AS oldestPendingAt,
          MAX(CASE WHEN status = 'failed' AND finished_at >= ? THEN finished_at ELSE NULL END) AS latestFailedAt
         FROM scheduled_work_item`,
      [since24h, since24h],
    ),
    ds.getRepository(Org).find({
      where: { deactivatedAt: IsNull() },
      select: ['id', 'slug', 'type', 'ehrSystem', 'ehrPracticeId', 'createdAt'],
    }),
    ds.getRepository(OrgEhrConnection).find(),
    createCdrInboundDropService(ds, deps.platformSettings).listDrops(now),
    createCdrInboundInboxService(deps.inboundInboxStore ?? null)
      .listInbox()
      .catch(() => ({ configured: false, objects: [], truncated: false, listedCount: 0 })),
    ds.getRepository(CdrInboundFile).find({
      where: [
        { status: 'failed', createdAt: MoreThanOrEqual(since7d) },
        { importStatus: 'gap', createdAt: MoreThanOrEqual(since7d) },
      ],
      select: ['id', 'sunoPracticeId', 'createdAt', 'updatedAt'],
    }),
    ds.getRepository(SageExportPublish).find({
      order: { nightKey: 'DESC', publishedAt: 'DESC' },
      take: 10,
    }),
    ds.getRepository(NoahEsConnection).find({ where: { deactivatedAt: IsNull() } }),
    ds
      .getRepository(NoahEsEvent)
      .createQueryBuilder('e')
      .select('e.connectionId', 'connectionId')
      .addSelect('COUNT(*)', 'cnt')
      .addSelect('MIN(e.availableAt)', 'oldestAt')
      .where('e.status = :pending', { pending: 'pending' })
      .groupBy('e.connectionId')
      .getRawMany<{
        connectionId: number | string
        cnt: string | number
        oldestAt: Date | string
      }>(),
    ds.getRepository(AuthDomain).find({ where: { deactivatedAt: IsNull() } }),
    ds.query<
      Array<{
        resourceId: number | string
        action: string
        latestAt: Date | string | null
      }>
    >(
      `SELECT resource_id AS resourceId, action, MAX(created_at) AS latestAt
         FROM audit_log
        WHERE resource_type = 'auth_domain'
          AND (
            action IN ('COGNITO_SYNC_FAILED', 'COGNITO_IDP_REATTACHED')
            OR (action = 'AUTH_DOMAIN_RECONCILED' AND CAST(JSON_EXTRACT(details, '$.repaired') AS UNSIGNED) > 0)
          )
        GROUP BY resource_id, action`,
    ),
    ds
      .getRepository(OrgFeatureGrant)
      .createQueryBuilder('g')
      .select('DISTINCT g.orgId', 'orgId')
      .where('g.enabled = :enabled', { enabled: true })
      .andWhere("g.featureKey LIKE 'financial.%'")
      .getRawMany<{ orgId: number | string }>(),
    ds.query<Array<{ orgId: number | string }>>(
      `SELECT DISTINCT m.org_id AS orgId
         FROM user_org_membership m
         INNER JOIN \`user\` u ON u.id = m.user_id
        WHERE m.is_admin = 1
          AND m.deactivated_at IS NULL
          AND u.deactivated_at IS NULL`,
    ),
    ds.query<Array<{ orgId: number | string; cnt: string | number; oldestAt: Date | string }>>(
      `SELECT u.org_id AS orgId, COUNT(*) AS cnt, MIN(u.created_at) AS oldestAt
         FROM \`user\` u
        WHERE u.deactivated_at IS NULL
          AND u.provisioning_status = ?
          AND u.last_login_at IS NULL
          AND u.created_at < ?
        GROUP BY u.org_id`,
      [INVITED_STATUS_CODE, staleInvitedCutoff],
    ),
    querySpikesAndAccessPathChanges(ds, now),
  ])

  const orgById = new Map(activeOrgs.map((o) => [o.id, o]))
  const orgBySunoPracticeId = new Map<string, Org>()
  for (const o of activeOrgs) {
    if (o.ehrSystem === SUNO_EHR_CODE && o.ehrPracticeId != null) {
      orgBySunoPracticeId.set(o.ehrPracticeId, o)
    }
  }

  // Active assistant grants by scope
  const activeGrantsByScope = { read: 0, read_write: 0 }
  for (const g of activeGrants) {
    if (g.scopeLevel === 'read_write') activeGrantsByScope.read_write += 1
    else activeGrantsByScope.read += 1
  }

  // Background work summary
  const bgRow = bgWorkRows[0]
  const bgPendingCount = Number(bgRow?.pendingCount ?? 0) || 0
  const bgRunningCount = Number(bgRow?.runningCount ?? 0) || 0
  const bgFailedLast24hCount = Number(bgRow?.failedLast24hCount ?? 0) || 0
  const bgOldestPendingAt = asDate(bgRow?.oldestPendingAt)
  const bgLatestFailedAt = asDate(bgRow?.latestFailedAt)

  // EHR connections
  const defaultInterval = effectiveSettings.suno.autoSyncIntervalMinutes
  const ehrConnectionInputs: EhrConnectionFindingInput[] = []
  for (const c of ehrConns) {
    const org = orgById.get(c.orgId)
    if (org == null) continue
    ehrConnectionInputs.push({
      orgSlug: org.slug,
      lastTestStatus: c.lastTestStatus,
      lastTestAt: c.lastTestAt,
      lastSyncStatus: c.lastSyncStatus,
      lastSyncAt: c.lastSyncAt,
      autoSyncEnabled: c.autoSyncEnabled,
      effectiveIntervalMinutes: c.autoSyncIntervalMinutes ?? defaultInterval,
    })
  }

  // Suno inbound drops + inbox + failed files by org + Sage publish
  const failedDrops = inboundDrops.drops.filter((d) => d.status === 'failed')
  const mismatchDrops = inboundDrops.drops.filter((d) => d.countMismatch)
  const oldestInboxAt =
    inboundInbox.objects.length > 0
      ? inboundInbox.objects.reduce<Date | null>((oldest, obj) => {
          const d = asDate(obj.lastModified)
          if (d == null) return oldest
          return oldest == null || d.getTime() < oldest.getTime() ? d : oldest
        }, null)
      : null

  const failedFilesByOrgMap = new Map<string, { count: number; latestAt: Date }>()
  for (const f of failedInboundFiles) {
    const org = orgBySunoPracticeId.get(f.sunoPracticeId)
    if (org == null) continue
    const ts = f.updatedAt ?? f.createdAt
    const prev = failedFilesByOrgMap.get(org.slug)
    if (prev == null) {
      failedFilesByOrgMap.set(org.slug, { count: 1, latestAt: ts })
    } else {
      prev.count += 1
      if (ts.getTime() > prev.latestAt.getTime()) prev.latestAt = ts
    }
  }

  const latestSageNightKey = latestSageRows[0]?.nightKey ?? null
  const latestNightSageRows =
    latestSageNightKey != null
      ? latestSageRows.filter((r) => r.nightKey === latestSageNightKey)
      : []
  const failedSageRows = latestNightSageRows.filter((r) => r.status === 'failed')
  const latestSageStatus =
    latestNightSageRows.length === 0 ? null : failedSageRows.length > 0 ? 'failed' : 'ok'

  // NOAH ES
  const noahPendingByConnId = new Map<number, { count: number; oldestAt: Date | null }>()
  for (const r of noahPendingRows) {
    noahPendingByConnId.set(Number(r.connectionId), {
      count: Number(r.cnt) || 0,
      oldestAt: asDate(r.oldestAt),
    })
  }
  const noahEsInputs: NoahEsFindingInput[] = []
  for (const c of noahConns) {
    const org = orgById.get(c.orgId)
    if (org == null) continue
    const pend = noahPendingByConnId.get(c.id)
    const probe = c.readProbeJson as { list?: string; detail?: string } | null
    noahEsInputs.push({
      orgSlug: org.slug,
      operatorStatus: c.operatorStatus,
      lastFailureCode: c.lastFailureCode,
      readProbeListStatus: probe?.list ?? null,
      readProbeDetailStatus: probe?.detail ?? null,
      eventSubscriptionState: c.eventSubscriptionState,
      updatedAt: c.updatedAt,
      pendingEventCount: pend?.count ?? 0,
      oldestPendingEventAt: pend?.oldestAt ?? null,
    })
  }

  // Auth domains sync audit markers (Plan Ruling 2): match strictly per auth_domain resource_id.
  const domainFailedAt = new Map<number, Date>()
  const domainSucceededAt = new Map<number, Date>()
  for (const row of authDomainSyncAuditRows) {
    const ts = asDate(row.latestAt)
    if (ts == null) continue
    const rid = Number(row.resourceId)
    if (!Number.isInteger(rid) || rid <= 0) continue
    if (row.action === 'COGNITO_SYNC_FAILED') {
      const prev = domainFailedAt.get(rid)
      if (prev == null || ts.getTime() > prev.getTime()) domainFailedAt.set(rid, ts)
    } else if (row.action === 'COGNITO_IDP_REATTACHED' || row.action === 'AUTH_DOMAIN_RECONCILED') {
      const prev = domainSucceededAt.get(rid)
      if (prev == null || ts.getTime() > prev.getTime()) domainSucceededAt.set(rid, ts)
    }
  }

  const authDomainInputs: AuthDomainFindingInput[] = authDomains.map((ad) => {
    const bestOk = domainSucceededAt.get(ad.id) ?? null
    return {
      slug: ad.slug,
      syncStatus: ad.syncStatus,
      updatedAt: ad.updatedAt,
      createdAt: ad.createdAt,
      verifiedAt: ad.verifiedAt,
      latestSyncFailedAt: domainFailedAt.get(ad.id) ?? null,
      latestSyncSucceededAt: bestOk,
    }
  })

  // Financial freshness for active orgs with financial.* features enabled
  const finOrgIds = [...new Set(finEnabledOrgRows.map((r) => Number(r.orgId)))].filter((id) => {
    const o = orgById.get(id)
    return o != null && o.type !== PLATFORM_ORG_TYPE_CODE
  })
  const financialFreshnessByOrg: Array<{ orgSlug: string; latestSyncAt: Date | null }> = []
  for (const oid of finOrgIds) {
    const o = orgById.get(oid)
    if (o == null) continue
    const f = await queryFinancialFreshness(ds, [oid])
    financialFreshnessByOrg.push({
      orgSlug: o.slug,
      latestSyncAt: latestFinancialSyncDate(f),
    })
  }

  // Orgs without active admin (customer orgs only)
  const orgsWithAdmin = new Set(orgsWithActiveAdminRows.map((r) => Number(r.orgId)))
  const orgsWithoutAdmin = activeOrgs
    .filter((o) => o.type !== PLATFORM_ORG_TYPE_CODE && !orgsWithAdmin.has(o.id))
    .map((o) => ({ orgSlug: o.slug, createdAt: o.createdAt }))

  // Stale invited users by org
  const staleInvitedUsersByOrg: Array<{ orgSlug: string; count: number; oldestInvitedAt: Date }> =
    []
  for (const r of staleInvitedRows) {
    const o = orgById.get(Number(r.orgId))
    if (o == null) continue
    staleInvitedUsersByOrg.push({
      orgSlug: o.slug,
      count: Number(r.cnt) || 0,
      oldestInvitedAt: asDate(r.oldestAt) ?? now,
    })
  }

  // Clinical support services without BA
  const clinicalSupportWithoutBa: Array<{ orgSlug: string; count: number; since: Date }> = []
  const supportOrgs = activeOrgs.filter((o) => o.type === SUPPORT_SERVICE_ORG_TYPE_CODE)
  for (const ss of supportOrgs) {
    const clinical = await orgHasEnabledClinicalFeatures(ds, ss.id, ss.type)
    if (!clinical) continue
    const edges = await loadActiveOutgoingSupportServiceEdges(ds, ss.id)
    const ok = supportServiceClinicalRequiresAllOutgoingBa({
      orgType: ss.type,
      clinicalEnabled: true,
      activeOutgoingSupportServiceEdges: edges,
    })
    if (!ok) {
      const nonBaCount = edges.filter((e) => !e.isHipaaBa).length
      clinicalSupportWithoutBa.push({
        orgSlug: ss.slug,
        count: Math.max(1, nonBaCount),
        since: ss.createdAt,
      })
    }
  }
  void SUPPORT_SERVICE_CONTEXT_CODE

  const findings = evaluatePlatformFindings({
    now,
    dbOk: true,
    jobs,
    backgroundWork: {
      pendingCount: bgPendingCount,
      failedLast24hCount: bgFailedLast24hCount,
      oldestPendingAvailableAt: bgOldestPendingAt,
      latestFailedAt: bgLatestFailedAt,
    },
    ehrConnections: ehrConnectionInputs,
    inbound: {
      failedDropsLast7d: failedDrops.length,
      latestFailedDropAt: asDate(failedDrops[0]?.receivedAt),
      mismatchDropsLast7d: mismatchDrops.length,
      latestMismatchDropAt: asDate(mismatchDrops[0]?.receivedAt),
      missingTypeWarningsCount: inboundDrops.missingTypeWarnings.length,
      oldestMissingTypeAt: now,
      inboxObjectCount: inboundInbox.listedCount,
      inboxOldestObjectAt: oldestInboxAt,
      failedFilesByOrg: [...failedFilesByOrgMap.entries()].map(([orgSlug, v]) => ({
        orgSlug,
        count: v.count,
        latestAt: v.latestAt,
      })),
      sagePublishFailedCount: failedSageRows.length,
      latestSagePublishFailedAt: failedSageRows[0]?.publishedAt ?? null,
    },
    noahEs: noahEsInputs,
    authDomains: authDomainInputs,
    financialFreshnessByOrg,
    orgsWithoutAdmin,
    staleInvitedUsersByOrg,
    clinicalSupportWithoutBa,
    securitySpikes: {
      loginFailures: spikesAndAccess.loginFailures,
      accessDenied: spikesAndAccess.accessDenied,
      assistantDenials: spikesAndAccess.assistantDenials,
    },
    assistantAccessPathChanges: spikesAndAccess.assistantAccessPathChanges,
  })

  return {
    checkedAt: now.toISOString(),
    release: {
      version,
      env,
      dbOk: true,
      latestMigration,
    },
    assistant: {
      mcpEnabled,
      mcpWriteEnabled,
      mcpOperatorEnabled,
      activeGrantsByScope,
    },
    jobs,
    backgroundWork: {
      pendingCount: bgPendingCount,
      runningCount: bgRunningCount,
      failedLast24hCount: bgFailedLast24hCount,
      oldestPendingAt: bgOldestPendingAt?.toISOString() ?? null,
    },
    sunoInbound: {
      dropsLast7d: inboundDrops.drops.length,
      failedDropsLast7d: failedDrops.length,
      mismatchDropsLast7d: mismatchDrops.length,
      missingTypeWarningsCount: inboundDrops.missingTypeWarnings.length,
      inboxObjectCount: inboundInbox.listedCount,
      inboxOldestObjectAt: oldestInboxAt?.toISOString() ?? null,
      latestSagePublishStatus: latestSageStatus,
      latestSagePublishDate: latestSageNightKey,
    },
    findings,
  }
}
