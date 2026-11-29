import type {
  SecurityEventHourlyBucket,
  SecurityEventListItem,
  SecurityEventsListResponse,
  SecurityEventsSummaryResponse,
  SecurityEventsWindow,
} from '@quiver/types'
import { In, type DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import {
  PHI_ACCESS_AUDIT_ACTIONS,
  SECURITY_EVENT_AUDIT_ACTIONS,
  queryAuditLogs,
  querySecurityEventSummary,
  type SecurityEventRawBucket,
} from '../../repositories/auditLogRepository'

const WINDOW_MS: Record<SecurityEventsWindow, number> = {
  '1h': 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
}

const PHI_ACTION_SET = new Set<string>(PHI_ACCESS_AUDIT_ACTIONS)
const SECURITY_ACTION_SET = new Set<string>(SECURITY_EVENT_AUDIT_ACTIONS)

/**
 * Closed allowlist of machine-readable reason / gate codes surfaced in security-event
 * projections. Any unrecognized or free-text `details.reason` / `details.gate` / `details.code`
 * value is suppressed (`null`) so raw error strings or user-supplied data never leak.
 */
const ALLOWED_REASON_CODES = new Set<string>([
  'flag_off',
  'operator_flag_off',
  'user_unknown',
  'user_deactivated',
  'grant_revoked',
  'stale_token',
  'bad_token',
  'org_deactivated',
  'x_org_context_forbidden',
  'write_flag_off',
  'grant',
  'scope',
  'route',
  'rate_limit',
  'confirm_rate_limit',
  'platform_protected',
  'field_not_agent',
  'confirm_required',
  'missing_feature',
  'operator_required',
  'phi_denied',
  'cross_org_denied',
  'home_org_to_platform',
  'home_org_from_platform',
  'platform_admin_granted',
  'platform_admin_revoked',
  'invalid_credentials',
  'domain_not_verified',
  'idp_mismatch',
  'user_inactive',
  'missing_session',
  'session_expired',
])

function readStringField(
  details: Record<string, unknown> | null | undefined,
  key: string,
): string | null {
  if (details == null || typeof details !== 'object') return null
  const val = details[key]
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null
}

function readAssistantGrantSlug(
  details: Record<string, unknown> | null | undefined,
): string | null {
  if (details == null || typeof details !== 'object') return null
  const direct = readStringField(details, 'grantSlug')
  if (direct != null) return direct
  const assistant = details.assistant
  if (assistant != null && typeof assistant === 'object' && !Array.isArray(assistant)) {
    const nested = (assistant as Record<string, unknown>).grantSlug
    if (typeof nested === 'string' && nested.trim().length > 0) return nested.trim()
  }
  return null
}

function readVia(details: Record<string, unknown> | null | undefined): string | null {
  if (details == null || typeof details !== 'object') return null
  const direct = readStringField(details, 'via')
  if (direct != null) return direct
  if (details.assistant != null && typeof details.assistant === 'object') {
    return 'assistant_bearer'
  }
  return null
}

function readReasonCode(details: Record<string, unknown> | null | undefined): string | null {
  if (details == null || typeof details !== 'object') return null
  const candidate =
    readStringField(details, 'reason') ??
    readStringField(details, 'gate') ??
    readStringField(details, 'code')
  if (candidate == null) return null
  return ALLOWED_REASON_CODES.has(candidate) ? candidate : null
}

async function loadOrgSlugById(
  dataSource: DataSource,
  orgIds: ReadonlySet<number>,
): Promise<Map<number, string>> {
  if (orgIds.size === 0) return new Map()
  const orgs = await dataSource.getRepository(Org).find({
    where: { id: In([...orgIds]) },
    select: ['id', 'slug'],
  })
  return new Map(orgs.map((o) => [o.id, o.slug]))
}

async function loadUserSlugById(
  dataSource: DataSource,
  userIds: ReadonlySet<number>,
): Promise<Map<number, string>> {
  if (userIds.size === 0) return new Map()
  const users = await dataSource.getRepository(User).find({
    where: { id: In([...userIds]) },
    select: ['id', 'slug'],
  })
  return new Map(users.map((u) => [u.id, u.slug]))
}

function mapBuckets(
  buckets: readonly SecurityEventRawBucket[],
  orgSlugById: ReadonlyMap<number, string>,
): SecurityEventHourlyBucket[] {
  return buckets.map((b) => ({
    hourStart: b.hourStart,
    action: b.action,
    reasonCode: b.reasonCode,
    orgSlug: b.orgId != null ? (orgSlugById.get(b.orgId) ?? null) : null,
    gate: b.gate,
    count: b.count,
  }))
}

export async function getSecurityEventsSummary(
  dataSource: DataSource,
  window: SecurityEventsWindow,
  now: Date = new Date(),
): Promise<SecurityEventsSummaryResponse> {
  const from = new Date(now.getTime() - WINDOW_MS[window])
  const raw = await querySecurityEventSummary(dataSource, { from, to: now })

  const orgIds = new Set<number>()
  for (const list of [
    raw.loginFailures,
    raw.accessDenied,
    raw.assistantDenials,
    raw.impersonationStarted,
    raw.assistantWrites,
  ]) {
    for (const row of list) {
      if (row.orgId != null) orgIds.add(row.orgId)
    }
  }
  for (const row of raw.phiAccessByOrgAndDay) {
    if (row.orgId != null) orgIds.add(row.orgId)
  }

  const orgSlugById = await loadOrgSlugById(dataSource, orgIds)

  return {
    window,
    since: from.toISOString(),
    until: now.toISOString(),
    loginFailures: mapBuckets(raw.loginFailures, orgSlugById),
    accessDenied: mapBuckets(raw.accessDenied, orgSlugById),
    assistantDenials: mapBuckets(raw.assistantDenials, orgSlugById),
    impersonationStarted: mapBuckets(raw.impersonationStarted, orgSlugById),
    assistantWrites: mapBuckets(raw.assistantWrites, orgSlugById),
    phiAccessByOrgAndDay: raw.phiAccessByOrgAndDay.map((row) => ({
      day: row.day,
      orgSlug: row.orgId != null ? (orgSlugById.get(row.orgId) ?? null) : null,
      count: row.count,
    })),
  }
}

export type ListSecurityEventsInput = {
  action?: string
  orgSlug?: string
  actorUserSlug?: string
  via?: string
  from?: Date
  to?: Date
  cursor?: string
  limit?: number
}

/**
 * Projected security-event list (R7):
 * - Hard cap 100 rows per page, keyset cursor on `audit_log.id`.
 * - Never returns PHI-access rows, raw `details`, or `resource_id`.
 */
export async function listSecurityEvents(
  dataSource: DataSource,
  input: ListSecurityEventsInput,
): Promise<SecurityEventsListResponse> {
  const limit = Math.max(1, Math.min(100, Math.floor(input.limit ?? 50)))

  // Refuse/empty-set any request filtering to a PHI-access action or a non-security action.
  if (
    input.action != null &&
    (PHI_ACTION_SET.has(input.action) || !SECURITY_ACTION_SET.has(input.action))
  ) {
    return { items: [], nextCursor: null }
  }

  let orgIds: number[] | undefined
  if (input.orgSlug != null) {
    const org = await dataSource.getRepository(Org).findOne({
      where: { slug: input.orgSlug },
      select: ['id'],
    })
    if (org == null) {
      return { items: [], nextCursor: null }
    }
    orgIds = [org.id]
  }

  let actorUserId: number | undefined
  if (input.actorUserSlug != null) {
    const user = await dataSource.getRepository(User).findOne({
      where: { slug: input.actorUserSlug },
      select: ['id'],
    })
    if (user == null) {
      return { items: [], nextCursor: null }
    }
    actorUserId = user.id
  }

  const queried = await queryAuditLogs(dataSource, {
    actions: input.action != null ? [input.action] : SECURITY_EVENT_AUDIT_ACTIONS,
    excludeActions: PHI_ACCESS_AUDIT_ACTIONS,
    ...(orgIds != null ? { orgIds } : {}),
    ...(actorUserId != null ? { actorUserId } : {}),
    ...(input.via != null ? { via: input.via } : {}),
    ...(input.from != null ? { from: input.from } : {}),
    ...(input.to != null ? { to: input.to } : {}),
    ...(input.cursor != null ? { beforeId: input.cursor } : {}),
    limit,
  })

  const orgIdSet = new Set<number>()
  const userIdSet = new Set<number>()
  for (const row of queried.rows) {
    if (row.actorOrgId != null) orgIdSet.add(row.actorOrgId)
    if (row.effectiveOrgId != null) orgIdSet.add(row.effectiveOrgId)
    if (row.actorUserId != null) userIdSet.add(row.actorUserId)
  }

  const [orgSlugById, userSlugById] = await Promise.all([
    loadOrgSlugById(dataSource, orgIdSet),
    loadUserSlugById(dataSource, userIdSet),
  ])

  const items: SecurityEventListItem[] = queried.rows.map((row) => {
    const details = (row.details ?? null) as Record<string, unknown> | null
    return {
      cursor: row.id,
      action: row.action,
      reasonCode: readReasonCode(details),
      actorUserSlug: row.actorUserId != null ? (userSlugById.get(row.actorUserId) ?? null) : null,
      actorOrgSlug: row.actorOrgId != null ? (orgSlugById.get(row.actorOrgId) ?? null) : null,
      effectiveOrgSlug:
        row.effectiveOrgId != null ? (orgSlugById.get(row.effectiveOrgId) ?? null) : null,
      via: readVia(details),
      assistantGrantSlug: readAssistantGrantSlug(details),
      createdAt: row.createdAt.toISOString(),
    }
  })

  return {
    items,
    nextCursor: queried.nextCursor,
  }
}
