import type { UserAccessHistoryItem, UserAccessHistoryResponse } from '@quiver/types'
import { In, type DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { queryAuditLogs } from '../../repositories/auditLogRepository'
import type { Principal } from '../../types/principal'
import {
  loadVisibleOrgForAccessAdmin,
  loadVisibleUserForAccessAdmin,
  visibleOrgIdsForAccessAdmin,
} from './accessVisibilityScope'
import { displayNameForUser } from './featureAssignmentHelpers'

export const ACCESS_HISTORY_ACTIONS = [
  'USER_CREATED',
  'USER_UPDATED',
  'USER_DEACTIVATED',
  'MEMBERSHIP_ADDED',
  'MEMBERSHIP_UPDATED',
  'MEMBERSHIP_REMOVED',
  'HOME_ORG_CHANGED',
  'FEATURE_ASSIGNMENT_GRANTED',
  'FEATURE_ASSIGNMENT_UPDATED',
  'FEATURE_ASSIGNMENT_REVOKED',
] as const

export type VisibilityServiceError = {
  ok: false
  status: 400 | 403 | 404
  title: string
  detail: string
}

export type VisibilityServiceOk<T> = {
  ok: true
  data: T
  targetId: number
}

export type VisibilityServiceResult<T> = VisibilityServiceOk<T> | VisibilityServiceError

export async function getUserAccessHistoryReport(
  dataSource: DataSource,
  principal: Principal,
  userSlug: string,
  opts?: {
    limit?: number
    cursor?: string
    from?: string
    to?: string
    orgSlug?: string
    action?: string
  },
): Promise<VisibilityServiceResult<UserAccessHistoryResponse>> {
  const user = await loadVisibleUserForAccessAdmin(dataSource, principal, userSlug, {
    allowDeactivatedForOperator: true,
  })
  if (user == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'User not found' }
  }

  let fromDate: Date | undefined
  if (opts?.from != null && opts.from.length > 0) {
    const d = new Date(opts.from)
    if (Number.isNaN(d.getTime())) {
      return { ok: false, status: 400, title: 'Invalid query', detail: 'Invalid from timestamp' }
    }
    fromDate = d
  }

  let toDate: Date | undefined
  if (opts?.to != null && opts.to.length > 0) {
    const d = new Date(opts.to)
    if (Number.isNaN(d.getTime())) {
      return { ok: false, status: 400, title: 'Invalid query', detail: 'Invalid to timestamp' }
    }
    toDate = d
  }

  let actions: readonly string[] = ACCESS_HISTORY_ACTIONS
  if (opts?.action != null && opts.action.length > 0) {
    const requested = opts.action
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
    const allowed = new Set<string>(ACCESS_HISTORY_ACTIONS)
    for (const a of requested) {
      if (!allowed.has(a)) {
        return {
          ok: false,
          status: 400,
          title: 'Invalid query',
          detail: `Unsupported access history action "${a}".`,
        }
      }
    }
    actions = requested
  }

  let orgIds: number[] | undefined =
    (await visibleOrgIdsForAccessAdmin(dataSource, principal)) ?? undefined
  if (opts?.orgSlug != null && opts.orgSlug.length > 0) {
    const org = await loadVisibleOrgForAccessAdmin(dataSource, principal, opts.orgSlug)
    if (org == null) {
      if (orgIds != null) {
        return {
          ok: false,
          status: 403,
          title: 'Access denied',
          detail: 'You do not have access to view access history for this organization.',
        }
      }
      return { ok: false, status: 404, title: 'Not found', detail: 'Organization not found' }
    }
    orgIds = [org.id]
  }

  const queried = await queryAuditLogs(dataSource, {
    resourceType: 'user',
    resourceId: user.id,
    actions,
    orgIds,
    from: fromDate,
    to: toDate,
    beforeId: opts?.cursor,
    limit: opts?.limit,
  })

  const referencedOrgIds = [
    ...new Set(
      queried.rows
        .map((r) => r.effectiveOrgId ?? r.actorOrgId)
        .filter((id): id is number => id != null),
    ),
  ]
  const referencedActorIds = [
    ...new Set(queried.rows.map((r) => r.actorUserId).filter((id): id is number => id != null)),
  ]

  const [orgs, actors] = await Promise.all([
    referencedOrgIds.length === 0
      ? Promise.resolve([])
      : dataSource.getRepository(Org).find({
          where: { id: In(referencedOrgIds) },
          select: ['id', 'slug', 'name'],
        }),
    referencedActorIds.length === 0
      ? Promise.resolve([])
      : dataSource.getRepository(User).find({
          where: { id: In(referencedActorIds) },
          select: ['id', 'slug', 'firstName', 'lastName', 'email'],
        }),
  ])
  const orgById = new Map(orgs.map((o) => [o.id, o]))
  const actorById = new Map(actors.map((u) => [u.id, u]))

  const items: UserAccessHistoryItem[] = queried.rows.map((row) => {
    const orgId = row.effectiveOrgId ?? row.actorOrgId
    const org = orgId != null ? orgById.get(orgId) : undefined
    const actor = row.actorUserId != null ? actorById.get(row.actorUserId) : undefined
    const details = (row.details ?? {}) as Record<string, unknown>
    let channel: 'web' | 'assistant' | 'system' = 'web'
    if (
      row.actorUserId == null ||
      details.systemActor != null ||
      details.revokedVia === 'system' ||
      details.channel === 'system'
    ) {
      channel = 'system'
    } else if (
      details.channel === 'assistant' ||
      details.grantedVia === 'assistant' ||
      details.revokedVia === 'assistant' ||
      details.authMethod === 'oauth_bearer_assistant'
    ) {
      channel = 'assistant'
    }

    return {
      id: String(row.id),
      action: row.action,
      createdAt: row.createdAt.toISOString(),
      orgSlug: org?.slug ?? null,
      orgName: org?.name ?? null,
      actorUserSlug: actor?.slug ?? null,
      actorName: actor != null ? displayNameForUser(actor) : null,
      channel,
      details,
    }
  })

  return {
    ok: true,
    targetId: user.id,
    data: {
      userSlug: user.slug,
      items,
      nextCursor: queried.nextCursor,
    },
  }
}
