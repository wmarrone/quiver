import type { DataSource } from 'typeorm'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { getAuthSystemAuditOrgId } from '../../config/env'
import type { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import { SCHEDULED_INCREMENTAL_SOURCE_REF } from './staleIngestRuns'

export const HARVEST_AUDIT_IP = '127.0.0.1'
export const HARVEST_AUDIT_PATH = '/internal/cdr-harvest'

export type EligibleAutoSyncConnection = {
  org: Org
  connection: OrgEhrConnection
}

export async function listAutoSyncEligibleConnections(
  dataSource: DataSource,
  orgFilter?: { orgId?: number; orgSlug?: string },
): Promise<EligibleAutoSyncConnection[]> {
  const qb = dataSource
    .getRepository(OrgEhrConnection)
    .createQueryBuilder('c')
    .innerJoinAndSelect('c.org', 'org')
    .where('c.auto_sync_enabled = 1')
    .andWhere('c.auto_sync_paused_at IS NULL')
    .andWhere('c.last_test_status = :ok', { ok: 'success' })
    .andWhere('org.ehr_system IS NOT NULL')
    .andWhere('org.ehr_practice_id IS NOT NULL')

  if (orgFilter?.orgId != null) {
    qb.andWhere('c.org_id = :orgId', { orgId: orgFilter.orgId })
  }
  if (orgFilter?.orgSlug != null) {
    qb.andWhere('org.slug = :slug', { slug: orgFilter.orgSlug })
  }

  const rows = await qb.getMany()
  const eligible: EligibleAutoSyncConnection[] = []
  for (const connection of rows) {
    if (connection.org != null) {
      eligible.push({ org: connection.org, connection })
    }
  }
  return eligible
}

export async function auditScheduledHarvestTickStart(
  dataSource: DataSource,
  holder: string,
  dueOrgCount: number,
  opts: { mode?: 'scheduled' | 'visit_window' } = {},
): Promise<void> {
  const systemOrgId = getAuthSystemAuditOrgId()
  const details: Record<string, unknown> = {
    holder,
    dueOrgCount,
  }
  if (opts.mode != null) details.mode = opts.mode
  await appendAuditEvent(dataSource, {
    action: CDR_AUDIT_ACTIONS.scheduledHarvest.tickStart,
    actorUserId: null,
    actorOrgId: systemOrgId,
    effectiveOrgId: systemOrgId,
    resourceType: 'cdr_scheduled_harvest',
    resourceId: systemOrgId,
    details,
    ipAddress: HARVEST_AUDIT_IP,
    requestPath: HARVEST_AUDIT_PATH,
    requestMethod: 'POST',
  })
}

export type ScheduledHarvestOrgAuditRow = {
  orgId: number
  orgSlug: string
  status: string
  runSlug?: string
  skipReason?: string
  sourceRef?: string
  trigger?: string
}

export async function auditScheduledHarvestOrgTerminal(
  dataSource: DataSource,
  result: ScheduledHarvestOrgAuditRow,
): Promise<void> {
  const details: Record<string, unknown> = {
    orgSlug: result.orgSlug,
    status: result.status,
    sourceRef: result.sourceRef ?? SCHEDULED_INCREMENTAL_SOURCE_REF,
  }
  if (result.trigger != null) details.trigger = result.trigger
  if (result.runSlug != null) details.runSlug = result.runSlug
  if (result.skipReason != null) details.skipReason = result.skipReason
  await appendAuditEvent(dataSource, {
    action: CDR_AUDIT_ACTIONS.scheduledHarvest.orgTerminal,
    actorUserId: null,
    actorOrgId: getAuthSystemAuditOrgId(),
    effectiveOrgId: result.orgId,
    resourceType: 'org',
    resourceId: result.orgId,
    details,
    ipAddress: HARVEST_AUDIT_IP,
    requestPath: HARVEST_AUDIT_PATH,
    requestMethod: 'POST',
  })
}

export async function auditScheduledHarvestOrgTerminals(
  dataSource: DataSource,
  results: readonly ScheduledHarvestOrgAuditRow[],
  opts: { logPrefix?: string } = {},
): Promise<void> {
  const prefix = opts.logPrefix ?? '[cdr-harvest]'
  for (const row of results) {
    try {
      await auditScheduledHarvestOrgTerminal(dataSource, row)
    } catch (err) {
      // Must not reject the tick or bump the failure streak. Do not log status=failed.
      console.error(`${prefix} org=${row.orgSlug} audit-terminal-failed`, err)
    }
  }
}
