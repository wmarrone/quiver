import type { DataSource } from 'typeorm'
import { AuditLog } from '../entities/AuditLog'

const APPEND_ONLY_MSG = 'audit_log is append-only'

/** Blocks mutating ORM entry points; inserts still use the base repository. */
export const appendOnlyAuditLogGuards = {
  update: (): never => {
    throw new Error(`${APPEND_ONLY_MSG}: update() is not allowed`)
  },
  delete: (): never => {
    throw new Error(`${APPEND_ONLY_MSG}: delete() is not allowed`)
  },
  remove: (): never => {
    throw new Error(`${APPEND_ONLY_MSG}: remove() is not allowed`)
  },
  softDelete: (): never => {
    throw new Error(`${APPEND_ONLY_MSG}: softDelete() is not allowed`)
  },
} as const

export function getAppendOnlyAuditLogRepository(dataSource: DataSource) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TypeORM's extend() merges a partial override
  return dataSource.getRepository(AuditLog).extend(appendOnlyAuditLogGuards as any)
}

export type AuditLogQueryTarget = {
  resourceType: string
  resourceId?: number
  resourceIds?: readonly number[]
  actions?: readonly string[]
  /** Matches rows where effectiveOrgId is in orgIds OR (effectiveOrgId IS NULL AND actorOrgId is in orgIds). */
  orgIds?: readonly number[]
}

export type AuditLogQueryFilter = {
  resourceType?: string
  resourceId?: number
  actions?: readonly string[]
  excludeActions?: readonly string[]
  actorUserId?: number
  /** Matches `JSON_UNQUOTE(JSON_EXTRACT(details, '$.via')) = via`. */
  via?: string
  /** Matches rows where effectiveOrgId is in orgIds OR (effectiveOrgId IS NULL AND actorOrgId is in orgIds). */
  orgIds?: readonly number[]
  /** Optional disjunctive target clauses (e.g. user-resource rows OR org-level FEATURE_OVERRIDE_UPDATED). */
  targets?: readonly AuditLogQueryTarget[]
  from?: Date
  to?: Date
  /** Exclusive upper bound on `audit_log.id` (newest-first pagination). */
  beforeId?: string
  /** Page size (clamped to 1..200, default 50). */
  limit?: number
}

export type AuditLogQueryResult = {
  rows: AuditLog[]
  nextCursor: string | null
}

/**
 * Actions representing PHI reads/lists or clinical patient-level access.
 * Never returned by security-event list endpoints; counted only by org and day in summary.
 */
export const PHI_ACCESS_AUDIT_ACTIONS = [
  'cdr_patient.read',
  'cdr_patient.list',
  'cdr_noah_patient.list',
  'cdr_noah_patient.read',
  'cdr_visit.list',
  'cdr_invoice.read',
  'cdr_invoice.list',
  'cdr_line_item.list',
  'cdr_payment.read',
  'cdr_payment.list',
  'cdr_patient_device.list',
  'cdr_adjustment_type_mapping.sample_read',
  'cdr_clinical_measures_backfill.started',
  'bullseye.compute',
  'asi.compute',
  'marketing_list.view',
  'marketing_list.export',
  'care_presenter.start',
  'care_presenter.resume',
  'care_presenter.end',
  'workflow.phi_read',
  'questionnaire.phi_read',
] as const

/**
 * Allowlisted security-relevant audit actions returned by `GET /api/operator/security-events`
 * (R7). Deliberately excludes all PHI-access actions and routine non-security CRUD noise.
 */
export const SECURITY_EVENT_AUDIT_ACTIONS = [
  'LOGIN_SUCCESS',
  'LOGIN_FAILURE',
  'LOGOUT',
  'ACCESS_DENIED',
  'CROSS_ORG_DENIED',
  'AUTHZ_FORBIDDEN',
  'PHI_ACCESS_DENIED',
  'IMPERSONATION_STARTED',
  'IMPERSONATION_ENDED',
  'assistant.connect',
  'assistant.disconnect',
  'assistant.scope_change',
  'assistant.downgrade',
  'assistant.write_denied',
  'AUTH_DOMAIN_CREATED',
  'AUTH_DOMAIN_UPDATED',
  'AUTH_DOMAIN_DEACTIVATED',
  'DOMAIN_VERIFIED',
  'AUTH_DOMAIN_RECONCILED',
  'COGNITO_SYNC_FAILED',
  'COGNITO_IDP_REATTACHED',
  'PLATFORM_SETTING_UPDATED',
  'USER_DEACTIVATED',
  'USER_HOME_ORG_CHANGED',
  'USER_MEMBERSHIP_CREATED',
  'USER_MEMBERSHIP_UPDATED',
  'USER_MEMBERSHIP_REMOVED',
  'USER_FEATURE_ASSIGNMENT_CREATED',
  'USER_FEATURE_ASSIGNMENT_UPDATED',
  'USER_FEATURE_ASSIGNMENT_REVOKED',
  'FEATURE_OVERRIDE_UPDATED',
  'FEATURE_DEFAULTS_UPDATED',
  'FEATURE_TEMPLATE_APPLIED',
  'ORG_RELATIONSHIP_CREATED',
  'ORG_RELATIONSHIP_UPDATED',
  'ORG_RELATIONSHIP_DEACTIVATED',
] as const

export type SecurityEventRawBucket = {
  hourStart: string
  action: string
  reasonCode: string | null
  orgId: number | null
  gate: string | null
  count: number
}

export type SecurityEventPhiDayRawRow = {
  day: string
  orgId: number | null
  count: number
}

export type SecurityEventSummaryRaw = {
  loginFailures: SecurityEventRawBucket[]
  accessDenied: SecurityEventRawBucket[]
  assistantDenials: SecurityEventRawBucket[]
  impersonationStarted: SecurityEventRawBucket[]
  assistantWrites: SecurityEventRawBucket[]
  phiAccessByOrgAndDay: SecurityEventPhiDayRawRow[]
}

/**
 * Shared read query for `audit_log` rows (newest-first, keyset paginated by `id`).
 * Used by QVR-176 access-history (`GET /api/users/:slug/access-history`) and future
 * audit inspection surfaces (QVR-171).
 */
export async function queryAuditLogs(
  dataSource: DataSource,
  filter: AuditLogQueryFilter,
): Promise<AuditLogQueryResult> {
  const limit = Math.max(1, Math.min(200, Math.floor(filter.limit ?? 50)))

  const qb = dataSource
    .getRepository(AuditLog)
    .createQueryBuilder('a')
    .orderBy('a.id', 'DESC')
    .take(limit + 1)

  if (filter.targets != null) {
    const clauses: string[] = []
    const params: Record<string, unknown> = {}
    filter.targets.forEach((t, idx) => {
      const parts: string[] = [`a.resourceType = :rt_${idx}`]
      params[`rt_${idx}`] = t.resourceType
      if (t.resourceId != null) {
        parts.push(`a.resourceId = :rid_${idx}`)
        params[`rid_${idx}`] = t.resourceId
      } else if (t.resourceIds != null) {
        const ids = [...new Set(t.resourceIds)]
        if (ids.length === 0) return
        parts.push(`a.resourceId IN (:...rids_${idx})`)
        params[`rids_${idx}`] = ids
      }
      if (t.actions != null) {
        if (t.actions.length === 0) return
        parts.push(`a.action IN (:...acts_${idx})`)
        params[`acts_${idx}`] = [...t.actions]
      }
      if (t.orgIds != null) {
        const orgIds = [...new Set(t.orgIds)]
        if (orgIds.length === 0) return
        parts.push(
          `(a.effectiveOrgId IN (:...oids_${idx}) OR (a.effectiveOrgId IS NULL AND a.actorOrgId IN (:...oids_${idx})))`,
        )
        params[`oids_${idx}`] = orgIds
      }
      clauses.push(`(${parts.join(' AND ')})`)
    })
    if (clauses.length === 0) {
      return { rows: [], nextCursor: null }
    }
    qb.andWhere(`(${clauses.join(' OR ')})`, params)
  } else {
    if (filter.resourceType != null) {
      qb.andWhere('a.resourceType = :resourceType', { resourceType: filter.resourceType })
    }
    if (filter.resourceId != null) {
      qb.andWhere('a.resourceId = :resourceId', { resourceId: filter.resourceId })
    }
    if (filter.actions != null) {
      if (filter.actions.length === 0) {
        return { rows: [], nextCursor: null }
      }
      qb.andWhere('a.action IN (:...actions)', { actions: [...filter.actions] })
    }
    if (filter.orgIds != null) {
      if (filter.orgIds.length === 0) {
        return { rows: [], nextCursor: null }
      }
      const orgIds = [...new Set(filter.orgIds)]
      qb.andWhere(
        '(a.effectiveOrgId IN (:...orgIds) OR (a.effectiveOrgId IS NULL AND a.actorOrgId IN (:...orgIds)))',
        {
          orgIds,
        },
      )
    }
  }
  if (filter.excludeActions != null && filter.excludeActions.length > 0) {
    qb.andWhere('a.action NOT IN (:...excludeActions)', {
      excludeActions: [...filter.excludeActions],
    })
  }
  if (filter.actorUserId != null) {
    qb.andWhere('a.actorUserId = :actorUserId', { actorUserId: filter.actorUserId })
  }
  if (filter.via != null) {
    qb.andWhere("JSON_UNQUOTE(JSON_EXTRACT(a.details, '$.via')) = :via", { via: filter.via })
  }
  if (filter.from != null) {
    qb.andWhere('a.createdAt >= :from', { from: filter.from })
  }
  if (filter.to != null) {
    qb.andWhere('a.createdAt <= :to', { to: filter.to })
  }
  if (filter.beforeId != null && /^\d+$/.test(filter.beforeId)) {
    qb.andWhere('a.id < :beforeId', { beforeId: filter.beforeId })
  }

  const fetched = await qb.getMany()
  const hasMore = fetched.length > limit
  const rows = hasMore ? fetched.slice(0, limit) : fetched
  const nextCursor = hasMore ? rows[rows.length - 1]!.id : null
  return { rows, nextCursor }
}

function toUtcIsoHour(hourStr: string): string {
  // MySQL DATE_FORMAT('%Y-%m-%d %H:00:00') -> ISO-8601 UTC
  return hourStr.includes('T') ? hourStr : `${hourStr.replace(' ', 'T')}Z`
}

function parseOptionalInt(v: unknown): number | null {
  if (v == null) return null
  const n = typeof v === 'number' ? v : Number.parseInt(String(v), 10)
  return Number.isFinite(n) ? n : null
}

function normalizeNullString(v: unknown): string | null {
  if (v == null) return null
  const s = String(v).trim()
  if (s.length === 0 || s === 'null') return null
  return s
}

/**
 * Grouped hourly security-event summary query over `audit_log` (R7).
 * Uses `IX_audit_action_created` for indexed time-window reads.
 * Returns counts only — never raw `details` or PHI.
 */
export async function querySecurityEventSummary(
  dataSource: DataSource,
  opts: { from: Date; to: Date },
): Promise<SecurityEventSummaryRaw> {
  const { from, to } = opts

  const [loginRows, denialRows, impersonationRows, assistantWriteRows, phiRows] = await Promise.all(
    [
      dataSource.query<
        Array<{
          hourStart: string
          action: string
          reasonCode: string | null
          cnt: string | number
        }>
      >(
        `SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:00:00') AS hourStart,
              action,
              JSON_UNQUOTE(JSON_EXTRACT(details, '$.reason')) AS reasonCode,
              COUNT(*) AS cnt
         FROM audit_log
        WHERE action = 'LOGIN_FAILURE'
          AND created_at >= ? AND created_at <= ?
        GROUP BY hourStart, action, reasonCode
        ORDER BY hourStart DESC`,
        [from, to],
      ),
      dataSource.query<
        Array<{
          hourStart: string
          action: string
          reasonCode: string | null
          orgId: number | string | null
          via: string | null
          gate: string | null
          cnt: string | number
        }>
      >(
        `SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:00:00') AS hourStart,
              action,
              JSON_UNQUOTE(JSON_EXTRACT(details, '$.reason')) AS reasonCode,
              COALESCE(effective_org_id, actor_org_id) AS orgId,
              JSON_UNQUOTE(JSON_EXTRACT(details, '$.via')) AS via,
              JSON_UNQUOTE(JSON_EXTRACT(details, '$.gate')) AS gate,
              COUNT(*) AS cnt
         FROM audit_log
        WHERE action IN ('ACCESS_DENIED', 'CROSS_ORG_DENIED', 'AUTHZ_FORBIDDEN')
          AND created_at >= ? AND created_at <= ?
        GROUP BY hourStart, action, reasonCode, orgId, via, gate
        ORDER BY hourStart DESC`,
        [from, to],
      ),
      dataSource.query<
        Array<{
          hourStart: string
          action: string
          orgId: number | string | null
          cnt: string | number
        }>
      >(
        `SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:00:00') AS hourStart,
              action,
              COALESCE(effective_org_id, actor_org_id) AS orgId,
              COUNT(*) AS cnt
         FROM audit_log
        WHERE action = 'IMPERSONATION_STARTED'
          AND created_at >= ? AND created_at <= ?
        GROUP BY hourStart, action, orgId
        ORDER BY hourStart DESC`,
        [from, to],
      ),
      dataSource.query<
        Array<{
          hourStart: string
          action: string
          orgId: number | string | null
          cnt: string | number
        }>
      >(
        `SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:00:00') AS hourStart,
              action,
              COALESCE(effective_org_id, actor_org_id) AS orgId,
              COUNT(*) AS cnt
         FROM audit_log
        WHERE created_at >= ? AND created_at <= ?
          AND JSON_EXTRACT(details, '$.assistant') IS NOT NULL
          AND action NOT IN ('LOGIN_FAILURE', 'ACCESS_DENIED', 'CROSS_ORG_DENIED', 'AUTHZ_FORBIDDEN', 'assistant.api')
        GROUP BY hourStart, action, orgId
        ORDER BY hourStart DESC`,
        [from, to],
      ),
      dataSource.query<Array<{ day: string; orgId: number | string | null; cnt: string | number }>>(
        `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day,
              COALESCE(effective_org_id, actor_org_id) AS orgId,
              COUNT(*) AS cnt
         FROM audit_log
        WHERE action IN (${PHI_ACCESS_AUDIT_ACTIONS.map(() => '?').join(', ')})
          AND created_at >= ? AND created_at <= ?
        GROUP BY day, orgId
        ORDER BY day DESC`,
        [...PHI_ACCESS_AUDIT_ACTIONS, from, to],
      ),
    ],
  )

  const loginFailures: SecurityEventRawBucket[] = loginRows.map((r) => ({
    hourStart: toUtcIsoHour(r.hourStart),
    action: r.action,
    reasonCode: normalizeNullString(r.reasonCode),
    orgId: null,
    gate: null,
    count: Number(r.cnt) || 0,
  }))

  const accessDenied: SecurityEventRawBucket[] = []
  const assistantDenials: SecurityEventRawBucket[] = []
  for (const r of denialRows) {
    const via = normalizeNullString(r.via)
    const reasonCode = normalizeNullString(r.reasonCode)
    const bucket: SecurityEventRawBucket = {
      hourStart: toUtcIsoHour(r.hourStart),
      action: r.action,
      reasonCode,
      orgId: parseOptionalInt(r.orgId),
      gate: normalizeNullString(r.gate),
      count: Number(r.cnt) || 0,
    }
    if (
      r.action === 'AUTHZ_FORBIDDEN' &&
      via === 'assistant_bearer' &&
      reasonCode === 'write_not_permitted'
    ) {
      assistantDenials.push(bucket)
    } else {
      accessDenied.push(bucket)
    }
  }

  const impersonationStarted: SecurityEventRawBucket[] = impersonationRows.map((r) => ({
    hourStart: toUtcIsoHour(r.hourStart),
    action: r.action,
    reasonCode: null,
    orgId: parseOptionalInt(r.orgId),
    gate: null,
    count: Number(r.cnt) || 0,
  }))

  const assistantWrites: SecurityEventRawBucket[] = assistantWriteRows.map((r) => ({
    hourStart: toUtcIsoHour(r.hourStart),
    action: r.action,
    reasonCode: null,
    orgId: parseOptionalInt(r.orgId),
    gate: null,
    count: Number(r.cnt) || 0,
  }))

  const phiAccessByOrgAndDay: SecurityEventPhiDayRawRow[] = phiRows.map((r) => ({
    day: r.day,
    orgId: parseOptionalInt(r.orgId),
    count: Number(r.cnt) || 0,
  }))

  return {
    loginFailures,
    accessDenied,
    assistantDenials,
    impersonationStarted,
    assistantWrites,
    phiAccessByOrgAndDay,
  }
}
