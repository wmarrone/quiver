import type { UserAccessHistoryItem, UserAccessHistoryResponse } from '@quiver/types'
import { In, type DataSource } from 'typeorm'
import type { AuditLog } from '../../entities/AuditLog'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { queryAuditLogs, type AuditLogQueryTarget } from '../../repositories/auditLogRepository'
import type { Principal } from '../../types/principal'
import {
  loadVisibleOrgForAccessAdmin,
  loadVisibleUserForAccessAdmin,
  visibleOrgIdsForAccessAdmin,
} from './accessVisibilityScope'
import { displayNameForUser } from './featureAssignmentHelpers'

export const ACCESS_HISTORY_ACTIONS = [
  'MEMBERSHIP_ADDED',
  'MEMBERSHIP_UPDATED',
  'MEMBERSHIP_REMOVED',
  'FEATURE_ASSIGNMENT_GRANTED',
  'FEATURE_ASSIGNMENT_UPDATED',
  'FEATURE_ASSIGNMENT_REVOKED',
  'USER_UPDATED',
  'FEATURE_OVERRIDE_UPDATED',
] as const

const USER_ACCESS_FIELDS = new Set([
  'isAdmin',
  'isProvider',
  'nonclinicalScope',
  'operatingUnitSlugs',
])

const MAX_SCAN_PAGES = 10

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

function isAccessRelevantUserUpdate(details: Record<string, unknown>): boolean {
  if (Array.isArray(details.changed)) {
    return details.changed.some(
      (field) => typeof field === 'string' && USER_ACCESS_FIELDS.has(field),
    )
  }
  const before = details.before
  if (before != null && typeof before === 'object' && !Array.isArray(before)) {
    if (Object.keys(before as Record<string, unknown>).some((k) => USER_ACCESS_FIELDS.has(k))) {
      return true
    }
  }
  const after = details.after
  if (after != null && typeof after === 'object' && !Array.isArray(after)) {
    if (Object.keys(after as Record<string, unknown>).some((k) => USER_ACCESS_FIELDS.has(k))) {
      return true
    }
  }
  return false
}

function detailsOrgSlug(details: Record<string, unknown>): string | null {
  if (typeof details.orgSlug === 'string' && details.orgSlug.length > 0) return details.orgSlug
  if (typeof details.networkSlug === 'string' && details.networkSlug.length > 0) {
    return details.networkSlug
  }
  return null
}

function isRowVisibleToCaller(
  row: AuditLog,
  allowedOrgSlugs: ReadonlySet<string> | null,
  requestedOrgSlug: string | null,
): boolean {
  const details = (row.details ?? {}) as Record<string, unknown>
  if (row.action === 'USER_UPDATED' && !isAccessRelevantUserUpdate(details)) {
    return false
  }
  const slug = detailsOrgSlug(details)
  if (slug != null) {
    if (requestedOrgSlug != null && slug !== requestedOrgSlug) return false
    if (allowedOrgSlugs != null && !allowedOrgSlugs.has(slug)) return false
  }
  return true
}

function channelForAuditRow(
  row: AuditLog,
  details: Record<string, unknown>,
): 'web' | 'assistant' | 'system' {
  if (
    row.actorUserId == null ||
    details.systemActor != null ||
    details.revokedVia === 'system' ||
    details.channel === 'system'
  ) {
    return 'system'
  }
  if (
    details.assistant != null ||
    details.channel === 'assistant' ||
    details.grantedVia === 'assistant' ||
    details.revokedVia === 'assistant' ||
    details.authMethod === 'oauth_bearer_assistant'
  ) {
    return 'assistant'
  }
  return 'web'
}

function parseOptionalDate(
  raw: string | undefined,
  label: string,
): { ok: true; value: Date | undefined } | VisibilityServiceError {
  if (raw == null || raw.length === 0) return { ok: true, value: undefined }
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) {
    return { ok: false, status: 400, title: 'Invalid query', detail: `Invalid ${label} timestamp` }
  }
  return { ok: true, value: d }
}

function parseActionFilter(
  raw: string | undefined,
): { ok: true; actions: readonly string[] } | VisibilityServiceError {
  if (raw == null || raw.length === 0) return { ok: true, actions: ACCESS_HISTORY_ACTIONS }
  const requested = raw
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
  return { ok: true, actions: requested }
}

async function resolveTargetUserVisibleOrgIds(
  dataSource: DataSource,
  user: Pick<User, 'id' | 'orgId'>,
  callerOrgIds: readonly number[] | undefined,
): Promise<number[]> {
  const memberships = await dataSource.getRepository(UserOrgMembership).find({
    where: { userId: user.id },
    select: ['orgId'],
  })
  const userOrgIds = new Set<number>([user.orgId, ...memberships.map((m) => m.orgId)])
  if (callerOrgIds == null) return [...userOrgIds]
  const allowed = new Set(callerOrgIds)
  return [...userOrgIds].filter((id) => allowed.has(id))
}

async function fetchFilteredHistoryRows(
  dataSource: DataSource,
  args: {
    targets: readonly AuditLogQueryTarget[]
    fromDate: Date | undefined
    toDate: Date | undefined
    cursor: string | undefined
    limit: number
    allowedOrgSlugs: ReadonlySet<string> | null
    requestedOrgSlug: string | null
  },
): Promise<{ rows: AuditLog[]; nextCursor: string | null }> {
  const kept: AuditLog[] = []
  let scanCursor = args.cursor
  let pages = 0

  while (kept.length <= args.limit && pages < MAX_SCAN_PAGES) {
    pages += 1
    const queried = await queryAuditLogs(dataSource, {
      targets: args.targets,
      from: args.fromDate,
      to: args.toDate,
      beforeId: scanCursor,
      limit: Math.max(args.limit, 25),
    })
    for (const row of queried.rows) {
      if (isRowVisibleToCaller(row, args.allowedOrgSlugs, args.requestedOrgSlug)) {
        kept.push(row)
        if (kept.length > args.limit) break
      }
    }
    if (queried.nextCursor == null || kept.length > args.limit) break
    scanCursor = queried.nextCursor
  }

  const hasMore = kept.length > args.limit
  const rows = hasMore ? kept.slice(0, args.limit) : kept
  const nextCursor = hasMore ? rows[rows.length - 1]!.id : null
  return { rows, nextCursor }
}

function pickAccessFields(obj: unknown): Record<string, unknown> | undefined {
  if (obj == null || typeof obj !== 'object' || Array.isArray(obj)) return undefined
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (USER_ACCESS_FIELDS.has(k)) {
      out[k] = v
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * Plan ruling 6: narrow `USER_UPDATED` details returned by access history to
 * `USER_ACCESS_FIELDS` so a combined role-and-email edit never exposes email/name/location
 * values in access history.
 */
function sanitizeAccessHistoryDetails(
  action: string,
  details: Record<string, unknown>,
): Record<string, unknown> {
  if (action !== 'USER_UPDATED') return details
  const out: Record<string, unknown> = {}
  if (typeof details.orgSlug === 'string') out.orgSlug = details.orgSlug
  if (Array.isArray(details.changed)) {
    out.changed = details.changed.filter(
      (f): f is string => typeof f === 'string' && USER_ACCESS_FIELDS.has(f),
    )
  }
  const before = pickAccessFields(details.before)
  if (before != null) out.before = before
  const after = pickAccessFields(details.after)
  if (after != null) out.after = after
  if (details.nonclinicalScope !== undefined) out.nonclinicalScope = details.nonclinicalScope
  if (details.operatingUnitSlugs !== undefined) out.operatingUnitSlugs = details.operatingUnitSlugs
  if (details.assistant !== undefined) out.assistant = details.assistant
  return out
}

async function hydrateHistoryItems(
  dataSource: DataSource,
  rows: readonly AuditLog[],
): Promise<UserAccessHistoryItem[]> {
  const referencedOrgIds = new Set<number>()
  const referencedOrgSlugs = new Set<string>()
  const referencedActorIds = new Set<number>()

  for (const r of rows) {
    if (r.resourceType === 'organization' && r.resourceId != null) {
      referencedOrgIds.add(r.resourceId)
    }
    const fallbackOrgId = r.effectiveOrgId ?? r.actorOrgId
    if (fallbackOrgId != null) referencedOrgIds.add(fallbackOrgId)
    const slug = detailsOrgSlug((r.details ?? {}) as Record<string, unknown>)
    if (slug != null) referencedOrgSlugs.add(slug)
    if (r.actorUserId != null) referencedActorIds.add(r.actorUserId)
  }

  const [orgsByIdRows, orgsBySlugRows, actors] = await Promise.all([
    referencedOrgIds.size === 0
      ? Promise.resolve([])
      : dataSource.getRepository(Org).find({
          where: { id: In([...referencedOrgIds]) },
          select: ['id', 'slug', 'name'],
        }),
    referencedOrgSlugs.size === 0
      ? Promise.resolve([])
      : dataSource.getRepository(Org).find({
          where: { slug: In([...referencedOrgSlugs]) },
          select: ['id', 'slug', 'name'],
        }),
    referencedActorIds.size === 0
      ? Promise.resolve([])
      : dataSource.getRepository(User).find({
          where: { id: In([...referencedActorIds]) },
          select: ['id', 'slug', 'firstName', 'lastName', 'email'],
        }),
  ])

  const orgById = new Map(orgsByIdRows.map((o) => [o.id, o]))
  const orgBySlug = new Map(orgsBySlugRows.map((o) => [o.slug, o]))
  const actorById = new Map(actors.map((u) => [u.id, u]))

  return rows.map((row) => {
    const details = (row.details ?? {}) as Record<string, unknown>
    const dSlug = detailsOrgSlug(details)
    const org =
      row.resourceType === 'organization' && row.resourceId != null
        ? orgById.get(row.resourceId)
        : dSlug != null
          ? (orgBySlug.get(dSlug) ?? orgById.get(row.effectiveOrgId ?? row.actorOrgId))
          : orgById.get(row.effectiveOrgId ?? row.actorOrgId)
    const actor = row.actorUserId != null ? actorById.get(row.actorUserId) : undefined

    return {
      id: String(row.id),
      action: row.action,
      createdAt: row.createdAt.toISOString(),
      orgSlug: org?.slug ?? dSlug ?? null,
      orgName: org?.name ?? null,
      actorUserSlug: actor?.slug ?? null,
      actorName: actor != null ? displayNameForUser(actor) : null,
      channel: channelForAuditRow(row, details),
      details: sanitizeAccessHistoryDetails(row.action, details),
    }
  })
}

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

  const fromParsed = parseOptionalDate(opts?.from, 'from')
  if (!fromParsed.ok) return fromParsed
  const toParsed = parseOptionalDate(opts?.to, 'to')
  if (!toParsed.ok) return toParsed
  const actionParsed = parseActionFilter(opts?.action)
  if (!actionParsed.ok) return actionParsed

  let orgIds: number[] | undefined =
    (await visibleOrgIdsForAccessAdmin(dataSource, principal)) ?? undefined
  let requestedOrgSlug: string | null = null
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
    requestedOrgSlug = org.slug
  }

  let allowedOrgSlugs: Set<string> | null = null
  if (orgIds != null) {
    const allowedOrgs =
      orgIds.length === 0
        ? []
        : await dataSource.getRepository(Org).find({
            where: { id: In(orgIds) },
            select: ['slug'],
          })
    allowedOrgSlugs = new Set(allowedOrgs.map((o) => o.slug))
  }

  const userActions = actionParsed.actions.filter((a) => a !== 'FEATURE_OVERRIDE_UPDATED')
  const includeOrgOverrides = actionParsed.actions.includes('FEATURE_OVERRIDE_UPDATED')
  const targets: AuditLogQueryTarget[] = []
  if (userActions.length > 0) {
    targets.push({
      resourceType: 'user',
      resourceId: user.id,
      actions: userActions,
      orgIds,
    })
  }
  if (includeOrgOverrides) {
    const targetUserOrgIds = await resolveTargetUserVisibleOrgIds(dataSource, user, orgIds)
    if (targetUserOrgIds.length > 0) {
      targets.push({
        resourceType: 'organization',
        resourceIds: targetUserOrgIds,
        actions: ['FEATURE_OVERRIDE_UPDATED'],
      })
    }
  }

  const pageSize = Math.max(1, Math.min(200, Math.floor(opts?.limit ?? 50)))
  const { rows, nextCursor } =
    targets.length === 0
      ? { rows: [], nextCursor: null }
      : await fetchFilteredHistoryRows(dataSource, {
          targets,
          fromDate: fromParsed.value,
          toDate: toParsed.value,
          cursor: opts?.cursor,
          limit: pageSize,
          allowedOrgSlugs,
          requestedOrgSlug,
        })

  const items = await hydrateHistoryItems(dataSource, rows)

  return {
    ok: true,
    targetId: user.id,
    data: {
      userSlug: user.slug,
      items,
      nextCursor,
    },
  }
}
