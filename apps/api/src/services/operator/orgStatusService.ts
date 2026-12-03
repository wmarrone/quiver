import {
  CDR_IMPORT_MECHANISM_BY_CODE,
  EHR_SYSTEM_BY_CODE,
  PLATFORM_FINDING_THRESHOLDS,
  PLATFORM_ORG_TYPE_CODE,
  USER_PROVISIONING_STATUS_BY_KEY,
  type OperatorOrgStatusResponse,
} from '@quiver/types'
import { IsNull, MoreThanOrEqual, type DataSource } from 'typeorm'
import type { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../entities/AuthDomainOrgMembership'
import { CdrInboundFile } from '../../entities/CdrInboundFile'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { NoahEsConnection } from '../../entities/NoahEsConnection'
import { NoahEsEvent } from '../../entities/NoahEsEvent'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { parseHarvestState } from '../cdr/harvestState'
import {
  extractKindErrors,
  extractPatientMeasurePatients,
  extractRunFatal,
} from '../cdr/ingestionRunSummary'
import {
  SUPPORT_SERVICE_ORG_TYPE_CODE,
  loadActiveOutgoingSupportServiceEdges,
  orgHasEnabledClinicalFeatures,
  supportServiceClinicalRequiresAllOutgoingBa,
} from '../featureAccess/supportServiceClinicalBa'
import { latestFinancialSyncDate, queryFinancialFreshness } from '../financial/financialFreshness'
import type { PlatformSettingsService } from '../platformSettings/PlatformSettingsService'
import { evaluatePlatformFindings } from './evaluatePlatformFindings'

const INVITED_STATUS_CODE = USER_PROVISIONING_STATUS_BY_KEY.get('invited')!.code

function asDate(v: Date | string | null | undefined): Date | null {
  if (v == null) return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

function numericCountsRecord(
  errorsSummary: Record<string, unknown> | null,
): Record<string, number> {
  const written = errorsSummary?.records_written_by_kind
  if (written == null || typeof written !== 'object' || Array.isArray(written)) return {}
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(written as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
  }
  return out
}

/**
 * Single-org PHI-free operational status (R6).
 * Strips bearer tokens, error prose, sourceRef, patientEhrId, NOAH tenant/portal IDs,
 * and OIDC/SAML secrets/providerConfig.
 */
export async function getOperatorOrgStatus(
  dataSource: DataSource,
  platformSettings: PlatformSettingsService,
  orgSlug: string,
  now: Date = new Date(),
): Promise<OperatorOrgStatusResponse | null> {
  const org = await dataSource.getRepository(Org).findOne({ where: { slug: orgSlug } })
  if (org == null) return null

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
    effectiveSettings,
    ehrConn,
    recentRuns,
    inboundFiles,
    noahConn,
    domainMemberships,
    bgWorkRows,
    freshness,
    userCountsRows,
    staleInvitedRows,
    activeAdminRows,
    grants,
  ] = await Promise.all([
    platformSettings.getEffective(),
    dataSource.getRepository(OrgEhrConnection).findOne({ where: { orgId: org.id } }),
    dataSource.getRepository(CdrIngestionRun).find({
      where: { orgId: org.id },
      order: { startedAt: 'DESC', id: 'DESC' },
      take: 20,
    }),
    org.ehrPracticeId != null && org.ehrPracticeId.length > 0
      ? dataSource.getRepository(CdrInboundFile).find({
          where: {
            sunoPracticeId: org.ehrPracticeId,
            createdAt: MoreThanOrEqual(since7d),
          },
          order: { createdAt: 'DESC', id: 'DESC' },
          take: 50,
        })
      : Promise.resolve([]),
    dataSource
      .getRepository(NoahEsConnection)
      .findOne({ where: { orgId: org.id, deactivatedAt: IsNull() } }),
    dataSource.getRepository(AuthDomainOrgMembership).find({
      where: { orgId: org.id },
      relations: ['authDomain'],
    }),
    dataSource.query<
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
         FROM scheduled_work_item
        WHERE org_id = ?`,
      [since24h, since24h, org.id],
    ),
    queryFinancialFreshness(dataSource, [org.id]),
    dataSource.query<
      Array<{
        activeCount: string | number
        invitedCount: string | number
        deactivatedCount: string | number
      }>
    >(
      `SELECT
          SUM(CASE WHEN u.deactivated_at IS NULL AND u.provisioning_status <> ? THEN 1 ELSE 0 END) AS activeCount,
          SUM(CASE WHEN u.deactivated_at IS NULL AND u.provisioning_status = ? THEN 1 ELSE 0 END) AS invitedCount,
          SUM(CASE WHEN u.deactivated_at IS NOT NULL THEN 1 ELSE 0 END) AS deactivatedCount
         FROM \`user\` u
        WHERE u.org_id = ?`,
      [INVITED_STATUS_CODE, INVITED_STATUS_CODE, org.id],
    ),
    dataSource.query<Array<{ cnt: string | number; oldestAt: Date | string | null }>>(
      `SELECT COUNT(*) AS cnt, MIN(created_at) AS oldestAt
         FROM \`user\`
        WHERE org_id = ?
          AND deactivated_at IS NULL
          AND provisioning_status = ?
          AND last_login_at IS NULL
          AND created_at < ?`,
      [org.id, INVITED_STATUS_CODE, staleInvitedCutoff],
    ),
    dataSource.query<Array<{ cnt: string | number }>>(
      `SELECT COUNT(*) AS cnt
         FROM user_org_membership m
         INNER JOIN \`user\` u ON u.id = m.user_id
        WHERE m.org_id = ?
          AND m.is_admin = 1
          AND m.deactivated_at IS NULL
          AND u.deactivated_at IS NULL`,
      [org.id],
    ),
    dataSource.getRepository(OrgFeatureGrant).find({
      where: { orgId: org.id, enabled: true },
      select: ['roleKey', 'featureKey'],
    }),
  ])

  const activeDomains: AuthDomain[] = []
  const seenDomainIds = new Set<number>()
  for (const m of domainMemberships) {
    if (
      m.authDomain != null &&
      m.authDomain.deactivatedAt == null &&
      !seenDomainIds.has(m.authDomain.id)
    ) {
      seenDomainIds.add(m.authDomain.id)
      activeDomains.push(m.authDomain)
    }
  }

  let noahPendingCount = 0
  let noahOldestPendingAt: Date | null = null
  if (noahConn != null) {
    const noahRow = await dataSource
      .getRepository(NoahEsEvent)
      .createQueryBuilder('e')
      .select('COUNT(*)', 'cnt')
      .addSelect('MIN(e.availableAt)', 'oldestAt')
      .where('e.connectionId = :cid', { cid: noahConn.id })
      .andWhere('e.status = :pending', { pending: 'pending' })
      .getRawOne<{ cnt: string | number; oldestAt: Date | string | null }>()
    noahPendingCount = Number(noahRow?.cnt ?? 0) || 0
    noahOldestPendingAt = asDate(noahRow?.oldestAt)
  }

  const parsedHarvest = parseHarvestState(ehrConn?.harvestState ?? null)
  const inc = parsedHarvest.incremental ?? {}

  const featureGrantsByRole: Record<string, number> = {}
  let hasFinancialFeature = false
  for (const g of grants) {
    featureGrantsByRole[g.roleKey] = (featureGrantsByRole[g.roleKey] ?? 0) + 1
    if (g.featureKey.startsWith('financial.')) hasFinancialFeature = true
  }

  const latestFinSync = latestFinancialSyncDate(freshness)
  const finStale =
    hasFinancialFeature &&
    (latestFinSync == null ||
      now.getTime() - latestFinSync.getTime() >
        PLATFORM_FINDING_THRESHOLDS.FINANCIAL_DATA_STALE_HOURS * 3_600_000)

  const bgRow = bgWorkRows[0]
  const bgPendingCount = Number(bgRow?.pendingCount ?? 0) || 0
  const bgRunningCount = Number(bgRow?.runningCount ?? 0) || 0
  const bgFailedLast24hCount = Number(bgRow?.failedLast24hCount ?? 0) || 0
  const bgOldestPendingAt = asDate(bgRow?.oldestPendingAt)
  const bgLatestFailedAt = asDate(bgRow?.latestFailedAt)

  const activeAdminCount = Number(activeAdminRows[0]?.cnt ?? 0) || 0
  const staleInvitedCount = Number(staleInvitedRows[0]?.cnt ?? 0) || 0
  const staleInvitedOldestAt = asDate(staleInvitedRows[0]?.oldestAt)

  const failedFiles = inboundFiles.filter((f) => f.status === 'failed' || f.importStatus === 'gap')

  let clinicalSupportMissingBaCount = 0
  if (org.deactivatedAt == null && org.type === SUPPORT_SERVICE_ORG_TYPE_CODE) {
    const clinical = await orgHasEnabledClinicalFeatures(dataSource, org.id, org.type)
    if (clinical) {
      const edges = await loadActiveOutgoingSupportServiceEdges(dataSource, org.id)
      if (
        !supportServiceClinicalRequiresAllOutgoingBa({
          orgType: org.type,
          clinicalEnabled: true,
          activeOutgoingSupportServiceEdges: edges,
        })
      ) {
        clinicalSupportMissingBaCount = Math.max(1, edges.filter((e) => !e.isHipaaBa).length)
      }
    }
  }

  const noahProbe = (noahConn?.readProbeJson ?? null) as { list?: string; detail?: string } | null
  const findings = evaluatePlatformFindings({
    now,
    dbOk: true,
    jobs: [],
    backgroundWork: {
      pendingCount: bgPendingCount,
      failedLast24hCount: bgFailedLast24hCount,
      oldestPendingAvailableAt: bgOldestPendingAt,
      latestFailedAt: bgLatestFailedAt,
    },
    ehrConnections:
      ehrConn != null && org.deactivatedAt == null
        ? [
            {
              orgSlug: org.slug,
              lastTestStatus: ehrConn.lastTestStatus,
              lastTestAt: ehrConn.lastTestAt,
              lastSyncStatus: ehrConn.lastSyncStatus,
              lastSyncAt: ehrConn.lastSyncAt,
              autoSyncEnabled: ehrConn.autoSyncEnabled,
              effectiveIntervalMinutes:
                ehrConn.autoSyncIntervalMinutes ?? effectiveSettings.suno.autoSyncIntervalMinutes,
            },
          ]
        : [],
    inbound: {
      failedDropsLast7d: 0,
      latestFailedDropAt: null,
      mismatchDropsLast7d: 0,
      latestMismatchDropAt: null,
      missingTypeWarningsCount: 0,
      oldestMissingTypeAt: null,
      inboxObjectCount: 0,
      inboxOldestObjectAt: null,
      failedFilesByOrg:
        failedFiles.length > 0
          ? [{ orgSlug: org.slug, count: failedFiles.length, latestAt: failedFiles[0]!.updatedAt }]
          : [],
      sagePublishFailedCount: 0,
      latestSagePublishFailedAt: null,
    },
    noahEs:
      noahConn != null && org.deactivatedAt == null
        ? [
            {
              orgSlug: org.slug,
              operatorStatus: noahConn.operatorStatus,
              lastFailureCode: noahConn.lastFailureCode,
              readProbeListStatus: noahProbe?.list ?? null,
              readProbeDetailStatus: noahProbe?.detail ?? null,
              eventSubscriptionState: noahConn.eventSubscriptionState,
              updatedAt: noahConn.updatedAt,
              pendingEventCount: noahPendingCount,
              oldestPendingEventAt: noahOldestPendingAt,
            },
          ]
        : [],
    authDomains: activeDomains.map((ad) => ({
      slug: ad.slug,
      syncStatus: ad.syncStatus,
      updatedAt: ad.updatedAt,
      createdAt: ad.createdAt,
      verifiedAt: ad.verifiedAt,
      latestSyncFailedAt: null,
      latestSyncSucceededAt: null,
    })),
    financialFreshnessByOrg:
      hasFinancialFeature && org.deactivatedAt == null && org.type !== PLATFORM_ORG_TYPE_CODE
        ? [{ orgSlug: org.slug, latestSyncAt: latestFinSync }]
        : [],
    orgsWithoutAdmin:
      org.deactivatedAt == null && org.type !== PLATFORM_ORG_TYPE_CODE && activeAdminCount === 0
        ? [{ orgSlug: org.slug, createdAt: org.createdAt }]
        : [],
    staleInvitedUsersByOrg:
      org.deactivatedAt == null && staleInvitedCount > 0
        ? [
            {
              orgSlug: org.slug,
              count: staleInvitedCount,
              oldestInvitedAt: staleInvitedOldestAt ?? now,
            },
          ]
        : [],
    clinicalSupportWithoutBa:
      clinicalSupportMissingBaCount > 0
        ? [{ orgSlug: org.slug, count: clinicalSupportMissingBaCount, since: org.createdAt }]
        : [],
    securitySpikes: {
      loginFailures: { lastHourCount: 0, trailing7dTotalCount: 0 },
      accessDenied: { lastHourCount: 0, trailing7dTotalCount: 0 },
      assistantDenials: { lastHourCount: 0, trailing7dTotalCount: 0 },
    },
    assistantAccessPathChanges: { count: 0, latestAt: null },
  })

  return {
    checkedAt: now.toISOString(),
    org: {
      slug: org.slug,
      name: org.name,
      type: org.type,
      isPracticeGroup: org.isPracticeGroup,
      isHipaaCe: org.isHipaaCe,
      active: org.deactivatedAt == null,
      deactivatedAt: org.deactivatedAt?.toISOString() ?? null,
    },
    ehr: {
      configured: ehrConn != null,
      ehrSystem:
        org.ehrSystem != null ? (EHR_SYSTEM_BY_CODE.get(org.ehrSystem)?.key ?? null) : null,
      tokenConfigured: ehrConn != null,
      tokenRotatedAt: ehrConn?.bearerTokenRotatedAt?.toISOString() ?? null,
      autoSyncEnabled: ehrConn?.autoSyncEnabled ?? false,
      pendingFileImportEnabled: ehrConn?.pendingFileImportAt != null,
      pendingFullResync: ehrConn?.pendingFullResyncAt != null,
      lastTestStatus: ehrConn?.lastTestStatus ?? null,
      lastTestAt: ehrConn?.lastTestAt?.toISOString() ?? null,
      hasTestError: ehrConn?.lastTestError != null && ehrConn.lastTestError.length > 0,
      lastSyncStatus: ehrConn?.lastSyncStatus ?? null,
      lastSyncAt: ehrConn?.lastSyncAt?.toISOString() ?? null,
      hasSyncError: ehrConn?.lastSyncStatus === 'failed',
      cursors: {
        patientsUpdatedAt: inc.patient?.updatedThrough ?? null,
        visitsUpdatedAt: inc.visit?.updatedThrough ?? null,
        invoicesUpdatedAt: inc.line_item?.updatedThrough ?? null,
        paymentsUpdatedAt: inc.line_item?.updatedThrough ?? null,
        appointmentsUpdatedAt: parsedHarvest.appointments?.forwardThroughMoment ?? null,
      },
      recentRuns: recentRuns.map((run) => {
        const kindErrors = extractKindErrors(run.errorsSummary)
        const errorCountsByKind: Record<string, number> = {}
        for (const [k, v] of Object.entries(kindErrors)) {
          errorCountsByKind[k] = typeof v === 'number' ? v : 1
        }
        const patientMeasurePatients = extractPatientMeasurePatients(run.errorsSummary)
        const failedPatientCount = patientMeasurePatients.filter(
          (pm) => pm.status === 'failed',
        ).length
        return {
          slug: run.slug,
          mode: CDR_IMPORT_MECHANISM_BY_CODE.get(run.importMechanism)?.key ?? 'api_harvest',
          status: run.status,
          startedAt: run.startedAt.toISOString(),
          finishedAt: run.finishedAt?.toISOString() ?? null,
          counts: numericCountsRecord(run.errorsSummary),
          failedPatientCount,
          errorCountsByKind,
          fatal: extractRunFatal(run.errorsSummary) != null,
        }
      }),
    },
    inboundFilesLast7d: inboundFiles.map((f) => ({
      slug: f.slug,
      fileType: f.kind,
      status: f.importStatus ?? f.status,
      rowCount: f.rowCount,
      importedAt: f.importedAt?.toISOString() ?? null,
      createdAt: f.createdAt.toISOString(),
    })),
    noahEs: {
      configured: noahConn != null,
      status: noahConn?.operatorStatus ?? null,
      eventSubscriptionState: noahConn?.eventSubscriptionState ?? null,
      lastFailureCode: noahConn?.lastFailureCode ?? null,
      pendingEventCount: noahPendingCount,
      oldestPendingEventAt: noahOldestPendingAt?.toISOString() ?? null,
      lastSyncAt: noahConn?.lastEventReceivedAt?.toISOString() ?? null,
    },
    authDomains: activeDomains.map((ad) => ({
      slug: ad.slug,
      domain: ad.domain,
      providerType: ad.providerType,
      syncStatus: ad.syncStatus,
      allowJitProvisioning: ad.allowJitProvisioning,
      emailOtpLoginEnabled: ad.emailOtpLoginEnabled,
      verifiedAt: ad.verifiedAt?.toISOString() ?? null,
    })),
    backgroundWork: {
      pendingCount: bgPendingCount,
      runningCount: bgRunningCount,
      failedLast24hCount: bgFailedLast24hCount,
      oldestPendingAt: bgOldestPendingAt?.toISOString() ?? null,
    },
    financialFreshness: {
      latestSyncAt: latestFinSync?.toISOString() ?? null,
      stale: finStale,
    },
    users: {
      activeCount: Number(userCountsRows[0]?.activeCount ?? 0) || 0,
      invitedCount: Number(userCountsRows[0]?.invitedCount ?? 0) || 0,
      deactivatedCount: Number(userCountsRows[0]?.deactivatedCount ?? 0) || 0,
      activeAdminCount,
    },
    featureGrantsByRole,
    findings,
  }
}
