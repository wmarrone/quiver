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
