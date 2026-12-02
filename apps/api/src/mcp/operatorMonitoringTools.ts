import {
  projectMyAccount,
  projectOperatorOrgStatus,
  projectPlatformStatus,
  projectSecurityEventsList,
  projectSecurityEventsSummary,
  type FeatureDecision,
  type OperatorOrgStatusResponse,
  type PlatformStatusResponse,
  type SecurityEventsListResponse,
  type SecurityEventsSummaryResponse,
} from '@quiver/types'
import { z } from 'zod'
import { User } from '../entities/User'
import { isOperator } from '../services/authz/operatorAccess'
import { composeAdminGet, encodeQuery } from './adminMcpHelper'
import { isRecord, type McpToolContext, type McpToolOutcome } from './mcpToolContract'

const SLUG = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{1,24}$/)

// ---------------------------------------------------------------------------
// get_my_account (R8, AC21)
// ---------------------------------------------------------------------------

export const GET_MY_ACCOUNT_DESCRIPTION =
  'Read your connected Quiver account, assistant grant details (connector kind, scope level, granted time), platform assistant switches, and effective feature decisions for the current or named orgSlug. PHI-gated features always appear unavailable on assistant tokens.'

export const getMyAccountInputSchema = z
  .object({
    orgSlug: SLUG.optional(),
  })
  .strict()

export async function executeGetMyAccount(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = getMyAccountInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'get_my_account accepts only an optional orgSlug.' }
  }
  const res = await composeAdminGet(ctx, '/api/me/feature-access', {
    audit: { adminResource: 'my_account' },
  })
  if (!res.ok) return res.outcome

  const principal = res.result.principal!
  const body = res.result.body
  const features: Record<string, FeatureDecision> =
    isRecord(body) && isRecord(body.features)
      ? (body.features as Record<string, FeatureDecision>)
      : {}

  const [userRow, grantRow, writesEnabled, operatorEnabled] = await Promise.all([
    ctx.dataSource != null && ctx.homeUserId != null
      ? ctx.dataSource.getRepository(User).findOne({
          where: { id: ctx.homeUserId },
          select: ['id', 'slug', 'email', 'firstName', 'lastName'],
        })
      : Promise.resolve(null),
    ctx.grants != null && ctx.homeUserId != null && ctx.oauthClientId != null
      ? ctx.grants.findForUser(ctx.homeUserId, ctx.oauthClientId)
      : Promise.resolve(null),
    ctx.platformSettings != null
      ? ctx.platformSettings.getAssistantMcpWrite().catch(() => false)
      : Promise.resolve(false),
    ctx.platformSettings != null
      ? ctx.platformSettings.getAssistantMcpOperator().catch(() => false)
      : Promise.resolve(false),
  ])

  const displayName =
    userRow != null
      ? `${userRow.firstName ?? ''} ${userRow.lastName ?? ''}`.trim() || userRow.email || ''
      : ''

  const projected = projectMyAccount({
    email: userRow?.email ?? '',
    displayName,
    userSlug: userRow?.slug ?? '',
    connectorKind: grantRow?.connectorKind ?? 'other',
    scopeLevel: grantRow?.scopeLevel === 'read_write' ? 'read_write' : 'read',
    grantedAt: grantRow?.connectedAt.toISOString() ?? new Date(0).toISOString(),
    isOperator: isOperator(principal),
    assistantWritesEnabled: writesEnabled,
    operatorAgentEnabled: operatorEnabled,
    actingOrgSlug: principal.effectiveOrgSlug,
    actingOrgSource: ctx.actingOrgSource ?? 'default',
    features,
  })

  return {
    kind: 'ok',
    principal,
    body: projected,
    audit: { adminResource: 'my_account' },
  }
}

// ---------------------------------------------------------------------------
// get_platform_status (R5)
// ---------------------------------------------------------------------------

export const GET_PLATFORM_STATUS_DESCRIPTION =
  'Read platform-wide operational status: release/DB/migration state, effective assistant settings, scheduled job heartbeats, background work, Suno file feed & Sage publish, and the ranked list of active operational findings. Platform operators only.'

export const getPlatformStatusInputSchema = z.object({}).strict()

export async function executeGetPlatformStatus(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = getPlatformStatusInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'get_platform_status does not accept arguments.' }
  }
  const res = await composeAdminGet(ctx, '/api/operator/status', {
    omitOrgContext: true,
    audit: { adminResource: 'platform_status' },
  })
  if (!res.ok) return res.outcome
  return {
    kind: 'ok',
    principal: res.result.principal!,
    body: projectPlatformStatus(res.result.body as PlatformStatusResponse),
    audit: { adminResource: 'platform_status' },
  }
}

// ---------------------------------------------------------------------------
// get_org_status (R6)
// ---------------------------------------------------------------------------

export const GET_ORG_STATUS_DESCRIPTION =
  'Read a single organization’s PHI-free operational status: EHR connection health, recent ingestion runs, Suno inbound files, NOAH ES connection health, auth domains, background work, financial freshness, user/grant counts, and org-scoped findings. Platform operators only.'

export const getOrgStatusInputSchema = z
  .object({
    targetOrgSlug: SLUG,
  })
  .strict()

export async function executeGetOrgStatus(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = getOrgStatusInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'get_org_status requires a valid targetOrgSlug.' }
  }
  const slug = parsed.data.targetOrgSlug
  const res = await composeAdminGet(ctx, `/api/operator/orgs/${slug}/status`, {
    omitOrgContext: true,
    audit: { adminResource: 'org_status', targetSlug: slug },
  })
  if (!res.ok) return res.outcome
  return {
    kind: 'ok',
    principal: res.result.principal!,
    body: projectOperatorOrgStatus(res.result.body as OperatorOrgStatusResponse),
    audit: { adminResource: 'org_status', targetSlug: slug },
  }
}

// ---------------------------------------------------------------------------
// get_security_events (R7)
// ---------------------------------------------------------------------------

export const GET_SECURITY_EVENTS_DESCRIPTION =
  'Read security and access-control audit activity. mode="summary" returns hourly aggregate counts over 1h, 24h, or 7d (including login failures, access denials, assistant write denials, impersonations, and daily PHI access counts). mode="list" returns cursor-paginated non-PHI security events (max 100 per page). Platform operators only.'

export const getSecurityEventsInputSchema = z
  .object({
    mode: z.enum(['summary', 'list']).default('summary'),
    window: z.enum(['1h', '24h', '7d']).optional(),
    action: z.string().trim().min(1).max(64).optional(),
    targetOrgSlug: SLUG.optional(),
    actorUserSlug: SLUG.optional(),
    via: z.enum(['assistant_bearer', 'session']).optional(),
    from: z.string().trim().min(1).max(64).optional(),
    to: z.string().trim().min(1).max(64).optional(),
    cursor: z.string().trim().regex(/^\d+$/).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .strict()

export async function executeGetSecurityEvents(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = getSecurityEventsInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid get_security_events arguments.' }
  }
  const d = parsed.data
  if (d.mode === 'summary') {
    const qs = encodeQuery({ window: d.window ?? '24h' })
    const res = await composeAdminGet(ctx, `/api/operator/security-events/summary${qs}`, {
      omitOrgContext: true,
      audit: { adminResource: 'security_events_summary' },
    })
    if (!res.ok) return res.outcome
    return {
      kind: 'ok',
      principal: res.result.principal!,
      body: projectSecurityEventsSummary(res.result.body as SecurityEventsSummaryResponse),
      audit: { adminResource: 'security_events_summary' },
    }
  }
  const qs = encodeQuery({
    action: d.action,
    orgSlug: d.targetOrgSlug,
    actorUserSlug: d.actorUserSlug,
    via: d.via,
    from: d.from,
    to: d.to,
    cursor: d.cursor,
    limit: d.limit,
  })
  const res = await composeAdminGet(ctx, `/api/operator/security-events${qs}`, {
    omitOrgContext: true,
    audit: { adminResource: 'security_events_list' },
  })
  if (!res.ok) return res.outcome
  return {
    kind: 'ok',
    principal: res.result.principal!,
    body: projectSecurityEventsList(res.result.body as SecurityEventsListResponse),
    audit: { adminResource: 'security_events_list' },
  }
}
