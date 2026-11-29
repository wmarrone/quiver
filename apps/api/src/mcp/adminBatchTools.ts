import {
  NONCLINICAL_SCOPE_BY_CODE,
  PLATFORM_ORG_TYPE_CODE,
  projectBatchResult,
} from '@quiver/types'
import { In, IsNull } from 'typeorm'
import { z } from 'zod'
import { Location } from '../entities/Location'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { UserFeatureAssignment } from '../entities/UserFeatureAssignment'
import { UserOrgMembership } from '../entities/UserOrgMembership'
import { canonicalSha256 } from '../services/assistant/assistantConfirmToken'
import { isOperator } from '../services/authz/operatorAccess'
import { visibleOrgIdsForAccessAdmin } from '../services/featureAccess/accessVisibilityScope'
import { composeAdminGet, runAdminWrite } from './adminMcpHelper'
import { WRITE_REFUSED } from './iwmsWriteTool'
import { chargeDeactivateHour, chargeMcpWrite } from './mcpRateCharge'
import {
  CROSS_ORG_DENIED_TOOL_BODY,
  INTERNAL_TOOL_BODY,
  isRecord,
  type McpToolContext,
  type McpToolOutcome,
} from './mcpToolContract'

const SLUG = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{1,24}$/)

export const BULK_INVITE_MAX_ITEMS = 50

const bulkInviteItemSchema = z
  .object({
    email: z.string().trim().email().max(255),
    isAdmin: z.boolean().optional(),
    isProvider: z.boolean().optional(),
    nonclinicalScope: z.enum(['none', 'practice', 'units']).optional(),
    operatingUnitSlugs: z.array(SLUG).optional(),
    locationSlugs: z.array(SLUG).optional(),
  })
  .strict()

export const BULK_INVITE_USERS_DESCRIPTION =
  'Invite up to 50 users into the acting organization. Omit confirmToken to preview accepted and refused rows and receive a single-use confirmToken. Pass confirmToken to execute only the previewed accepted invites (1 hourly confirmed-change slot + 1 write-bucket slot per invite).'

export const bulkInviteUsersInputSchema = z
  .object({
    orgSlug: SLUG.optional(),
    items: z.array(bulkInviteItemSchema).min(1),
    confirmToken: z.string().trim().min(16).max(128).optional(),
  })
  .strict()

export async function executeBulkInviteUsers(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = bulkInviteUsersInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid bulk_invite_users arguments.' }
  }
  if (ctx.writeAllowed !== true) {
    return { kind: 'result', body: WRITE_REFUSED, isError: true }
  }
  const d = parsed.data
  if (d.items.length > BULK_INVITE_MAX_ITEMS) {
    return {
      kind: 'invalid',
      detail: `bulk_invite_users accepts at most ${BULK_INVITE_MAX_ITEMS} items per batch.`,
    }
  }
  if (
    ctx.dataSource == null ||
    ctx.confirmTokens == null ||
    ctx.homeUserId == null ||
    ctx.grantId == null
  ) {
    return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
  }

  const targetOrg = await ctx.dataSource.getRepository(Org).findOne({
    where: { id: ctx.effectiveActingOrgId },
  })
  if (targetOrg == null) return { kind: 'invalid', detail: 'Target organization not found.' }

  // Load allowed invite domains for the acting org via the real composed route
  const domainsRes = await composeAdminGet(ctx, '/api/users/invite-domains')
  if (!domainsRes.ok) return domainsRes.outcome
  const domainsBody = isRecord(domainsRes.result.body) ? domainsRes.result.body : {}
  const allowAnyDomain = domainsBody.allowAnyDomain === true
  const allowedDomains = new Set<string>(
    Array.isArray(domainsBody.domains)
      ? domainsBody.domains
          .map((x) =>
            typeof x === 'string'
              ? x.toLowerCase()
              : isRecord(x) && typeof x.domain === 'string'
                ? x.domain.toLowerCase()
                : '',
          )
          .filter((x) => x.length > 0)
      : [],
  )

  // Check ONLY active memberships in the target acting org for the requested batch emails.
  // Never scan all users across tenants or reveal whether an email exists in another org.
  const batchEmails = [...new Set(d.items.map((i) => i.email.trim().toLowerCase()))]
  const existingInOrgRows =
    batchEmails.length > 0
      ? ((await ctx.dataSource.query(
          `SELECT LOWER(u.email) AS email
           FROM user_org_membership m
           INNER JOIN \`user\` u ON u.id = m.user_id
           WHERE m.org_id = ?
             AND m.deactivated_at IS NULL
             AND LOWER(u.email) IN (${batchEmails.map(() => '?').join(', ')})`,
          [targetOrg.id, ...batchEmails],
        )) as Array<{ email: string }>)
      : []
  const existingEmailsInOrg = new Set(
    existingInOrgRows.map((r) => r.email.trim().toLowerCase()).filter((e) => e.length > 0),
  )

  // Resolve any requested locationSlugs within targetOrg.id (MCP surface uses slugs, never numeric IDs).
  const allRequestedLocationSlugs = [...new Set(d.items.flatMap((i) => i.locationSlugs ?? []))]
  const locationIdBySlug = new Map<string, number>()
  if (allRequestedLocationSlugs.length > 0) {
    const locs = await ctx.dataSource.getRepository(Location).find({
      where: {
        orgId: targetOrg.id,
        slug: In(allRequestedLocationSlugs),
        deactivatedAt: IsNull(),
      },
      select: ['id', 'slug'],
    })
    for (const loc of locs) {
      locationIdBySlug.set(loc.slug, loc.id)
    }
  }

  const accepted: Array<z.infer<typeof bulkInviteItemSchema>> = []
  const refused: Array<{ email: string; reason: string }> = []
  const seenInBatch = new Set<string>()

  for (const item of d.items) {
    const emailLower = item.email.trim().toLowerCase()
    if (targetOrg.type === PLATFORM_ORG_TYPE_CODE) {
      refused.push({ email: emailLower, reason: 'platform_protected' })
      continue
    }
    if (seenInBatch.has(emailLower)) {
      refused.push({ email: emailLower, reason: 'duplicate_in_batch' })
      continue
    }
    seenInBatch.add(emailLower)
    if (existingEmailsInOrg.has(emailLower)) {
      refused.push({ email: emailLower, reason: 'already_member_in_org' })
      continue
    }
    const domain = emailLower.split('@')[1] ?? ''
    if (!allowAnyDomain && allowedDomains.size > 0 && !allowedDomains.has(domain)) {
      refused.push({ email: emailLower, reason: 'domain_not_allowed' })
      continue
    }
    if (
      item.locationSlugs != null &&
      item.locationSlugs.some((slug) => !locationIdBySlug.has(slug))
    ) {
      refused.push({ email: emailLower, reason: 'location_not_found' })
      continue
    }
    accepted.push({ ...item, email: emailLower })
  }

  const stateFingerprint = canonicalSha256({
    orgSlug: targetOrg.slug,
    orgType: targetOrg.type,
    domains: [...allowedDomains].sort(),
    existingMatches: batchEmails.filter((e) => existingEmailsInOrg.has(e)).sort(),
    resolvedLocationSlugs: [...locationIdBySlug.keys()].sort(),
  })
  const payloadHash = canonicalSha256(accepted)

  // Preview phase (no confirmToken)
  if (d.confirmToken == null) {
    const issued = await ctx.confirmTokens.issue({
      userId: ctx.homeUserId,
      grantId: ctx.grantId,
      actingOrgId: ctx.effectiveActingOrgId,
      kind: 'bulk_invite_users',
      targetSlug: targetOrg.slug,
      stateFingerprint,
      payloadHash,
    })
    if (issued.kind !== 'issued') {
      return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
    }
    await ctx.audit?.({
      mcpTool: 'bulk_invite_users',
      confirmKind: 'bulk_invite_users',
      targetSlug: targetOrg.slug,
    })
    const expiresAt = new Date(Date.now() + 300_000).toISOString()
    return {
      kind: 'result',
      isError: false,
      body: projectBatchResult({
        mode: 'preview',
        confirmToken: issued.token,
        expiresAt,
        acceptedCount: accepted.length,
        skippedCount: refused.length,
        accepted: accepted.map((a) => ({
          email: a.email,
          ...(a.isAdmin !== undefined ? { isAdmin: a.isAdmin } : {}),
          ...(a.isProvider !== undefined ? { isProvider: a.isProvider } : {}),
        })),
        skipped: refused.map((r) => ({ label: r.email, reason: r.reason })),
      }),
    }
  }

  // Apply phase
  if (ctx.writeAllowed !== true) {
    return { kind: 'result', body: WRITE_REFUSED, isError: true }
  }
  if (ctx.limiter == null || ctx.deactivateHourMax == null) {
    return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
  }

  const claim = await ctx.confirmTokens.claim({
    userId: ctx.homeUserId,
    grantId: ctx.grantId,
    actingOrgId: ctx.effectiveActingOrgId,
    token: d.confirmToken,
    kind: 'bulk_invite_users',
    targetSlug: targetOrg.slug,
    payloadHash,
    computeLiveFingerprint: async () => stateFingerprint,
  })
  const hourAllowed = await chargeDeactivateHour(ctx.limiter, ctx.homeUserId, ctx.deactivateHourMax)
  if (!hourAllowed) return { kind: 'rate_limited' }
  if (claim.kind !== 'claimed') {
    return {
      kind: 'result',
      isError: true,
      body: { error: 'Confirmation token rejected.', reason: claim.kind },
    }
  }

  const appliedAccepted: Array<Record<string, unknown>> = []
  const skippedOut: Array<{ label: string; reason: string }> = refused.map((r) => ({
    label: r.email,
    reason: r.reason,
  }))
  for (const item of accepted) {
    const allowed = await chargeMcpWrite(
      ctx.limiter,
      ctx.homeUserId,
      ctx.writePerMinute ?? -1,
      ctx.writePerDay ?? -1,
    )
    if (!allowed) {
      skippedOut.push({ label: item.email, reason: 'rate_limited' })
      continue
    }
    const postBody: Record<string, unknown> = { email: item.email }
    if (item.isAdmin !== undefined) postBody.isAdmin = item.isAdmin
    if (item.isProvider !== undefined) postBody.isProvider = item.isProvider
    if (item.locationSlugs !== undefined) {
      postBody.locationIds = item.locationSlugs
        .map((slug) => locationIdBySlug.get(slug))
        .filter((id): id is number => id != null)
    }
    if (item.nonclinicalScope !== undefined) postBody.nonclinicalScope = item.nonclinicalScope
    if (item.operatingUnitSlugs !== undefined) postBody.operatingUnitSlugs = item.operatingUnitSlugs
    const { outcome, rawBody } = await runAdminWrite(ctx, {
      tool: 'bulk_invite_users',
      resource: 'user_invite',
      writeOp: 'create',
      method: 'POST',
      path: '/api/users',
      body: postBody,
      confirmed: {
        stateFingerprint: claim.stateFingerprint,
        payloadHash: claim.payloadHash,
      },
    })
    if (outcome.kind === 'result' && !outcome.isError) {
      appliedAccepted.push({
        email: item.email,
        slug: isRecord(rawBody) && typeof rawBody.slug === 'string' ? rawBody.slug : null,
      })
    } else {
      skippedOut.push({ label: item.email, reason: 'invite_failed' })
    }
  }

  return {
    kind: 'result',
    isError: false,
    body: projectBatchResult({
      mode: 'applied',
      confirmToken: null,
      expiresAt: null,
      acceptedCount: appliedAccepted.length,
      skippedCount: skippedOut.length,
      accepted: appliedAccepted,
      skipped: skippedOut,
    }),
  }
}

// ---------------------------------------------------------------------------
// copy_user_access (R9, AC17)
// ---------------------------------------------------------------------------

export const COPY_USER_ACCESS_DESCRIPTION =
  'Add-only copy of customer organization memberships and per-person feature assignments from sourceUserSlug to targetUserSlug. Never removes or alters existing target memberships or assignments, and skips Platform memberships and unadministered orgs. Omit confirmToken to preview; pass confirmToken to apply.'

export const copyUserAccessInputSchema = z
  .object({
    sourceUserSlug: SLUG,
    targetUserSlug: SLUG,
    orgSlug: SLUG.optional(),
    confirmToken: z.string().trim().min(16).max(128).optional(),
  })
  .strict()

type PlannedMembershipAdd = {
  orgSlug: string
  body: {
    orgSlug: string
    isAdmin: boolean
    isProvider: boolean
    nonclinicalScope: 'none' | 'practice' | 'units'
    operatingUnitSlugs?: string[]
  }
}

type PlannedAssignmentAdd = {
  orgSlug: string
  featureKey: string
  practiceSlugs: string[]
}

export async function executeCopyUserAccess(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = copyUserAccessInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid copy_user_access arguments.' }
  }
  const d = parsed.data
  if (d.sourceUserSlug === d.targetUserSlug) {
    return { kind: 'invalid', detail: 'sourceUserSlug and targetUserSlug must differ.' }
  }
  if (
    ctx.dataSource == null ||
    ctx.confirmTokens == null ||
    ctx.homeUserId == null ||
    ctx.grantId == null ||
    ctx.outerPrincipal == null
  ) {
    return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
  }

  const [sourceUser, targetUser] = await Promise.all([
    ctx.dataSource.getRepository(User).findOne({
      where: { slug: d.sourceUserSlug },
      relations: ['org'],
    }),
    ctx.dataSource.getRepository(User).findOne({
      where: { slug: d.targetUserSlug },
      relations: ['org'],
    }),
  ])
  if (sourceUser == null || targetUser == null) {
    return { kind: 'invalid', detail: 'Source or target user not found.' }
  }
  if (targetUser.org?.type === PLATFORM_ORG_TYPE_CODE) {
    return {
      kind: 'result',
      isError: true,
      body: { status: 403, gate: 'platform_protected', error: 'Cannot modify a Platform user.' },
    }
  }

  const visibleOrgIds = await visibleOrgIdsForAccessAdmin(ctx.dataSource, ctx.outerPrincipal)
  if (ctx.writeAllowed !== true) {
    return { kind: 'result', body: WRITE_REFUSED, isError: true }
  }
  const [sourceMemberships, targetMemberships, sourceAssignments, targetAssignments] =
    await Promise.all([
      ctx.dataSource.getRepository(UserOrgMembership).find({
        where: { userId: sourceUser.id, deactivatedAt: IsNull() },
        relations: ['org'],
        order: { orgId: 'ASC' },
      }),
      ctx.dataSource.getRepository(UserOrgMembership).find({
        where: { userId: targetUser.id, deactivatedAt: IsNull() },
        order: { orgId: 'ASC' },
      }),
      ctx.dataSource.getRepository(UserFeatureAssignment).find({
        where: { userId: sourceUser.id, revokedAt: IsNull() },
        relations: ['org', 'practices', 'practices.practiceOrg'],
        order: { id: 'ASC' },
      }),
      ctx.dataSource.getRepository(UserFeatureAssignment).find({
        where: { userId: targetUser.id, revokedAt: IsNull() },
        order: { id: 'ASC' },
      }),
    ])

  if (visibleOrgIds != null) {
    const canSeeSource =
      visibleOrgIds.includes(sourceUser.orgId) ||
      sourceMemberships.some((m) => visibleOrgIds.includes(m.orgId))
    const canSeeTarget =
      visibleOrgIds.includes(targetUser.orgId) ||
      targetMemberships.some((m) => visibleOrgIds.includes(m.orgId))
    if (!canSeeSource || !canSeeTarget) {
      return { kind: 'result', body: CROSS_ORG_DENIED_TOOL_BODY, isError: true }
    }
  }

  const targetOrgIds = new Set(targetMemberships.map((m) => m.orgId))
  const targetAssignmentKeys = new Set(targetAssignments.map((a) => `${a.orgId}:${a.featureKey}`))

  const membershipsToAdd: PlannedMembershipAdd[] = []
  const assignmentsToAdd: PlannedAssignmentAdd[] = []
  const skipped: Array<{ label: string; reason: string }> = []

  for (const m of sourceMemberships) {
    if (m.org == null || m.org.deactivatedAt != null) continue
    // Never reveal unadministered or Platform org slugs to non-operators.
    if (visibleOrgIds != null && !visibleOrgIds.includes(m.orgId)) {
      continue
    }
    if (m.org.type === PLATFORM_ORG_TYPE_CODE) {
      skipped.push({ label: `membership:${m.org.slug}`, reason: 'platform_protected' })
      continue
    }
    if (targetOrgIds.has(m.orgId)) {
      skipped.push({ label: `membership:${m.org.slug}`, reason: 'already_exists' })
      continue
    }
    const scopeKey = NONCLINICAL_SCOPE_BY_CODE.get(m.nonclinicalScope)?.key ?? 'none'
    // Load operating-unit slugs if scope is 'units'
    let operatingUnitSlugs: string[] | undefined
    if (scopeKey === 'units') {
      const unitRows = (await ctx.dataSource.query(
        `SELECT ou.slug FROM user_operating_unit_grant g
         INNER JOIN operating_unit ou ON ou.id = g.operating_unit_id
         WHERE g.user_id = ? AND g.org_id = ? AND g.deactivated_at IS NULL AND ou.deactivated_at IS NULL
         ORDER BY ou.slug ASC`,
        [sourceUser.id, m.orgId],
      )) as Array<{ slug: string }>
      operatingUnitSlugs = unitRows.map((r) => r.slug)
    }
    membershipsToAdd.push({
      orgSlug: m.org.slug,
      body: {
        orgSlug: m.org.slug,
        isAdmin: m.isAdmin,
        isProvider: m.isProvider,
        nonclinicalScope:
          scopeKey === 'units' && (operatingUnitSlugs?.length ?? 0) > 0
            ? 'units'
            : scopeKey === 'practice'
              ? 'practice'
              : 'none',
        ...(scopeKey === 'units' && (operatingUnitSlugs?.length ?? 0) > 0
          ? { operatingUnitSlugs }
          : {}),
      },
    })
  }

  for (const a of sourceAssignments) {
    if (a.org == null || a.org.deactivatedAt != null) continue
    // Never reveal unadministered org slugs to non-operators.
    if (visibleOrgIds != null && !visibleOrgIds.includes(a.orgId)) {
      continue
    }
    if (a.org.type === PLATFORM_ORG_TYPE_CODE) {
      skipped.push({
        label: `assignment:${a.org.slug}:${a.featureKey}`,
        reason: 'platform_protected',
      })
      continue
    }
    if (targetAssignmentKeys.has(`${a.orgId}:${a.featureKey}`)) {
      skipped.push({
        label: `assignment:${a.org.slug}:${a.featureKey}`,
        reason: 'already_exists',
      })
      continue
    }
    const practiceSlugs = (a.practices ?? [])
      .map((p) => p.practiceOrg?.slug)
      .filter((s): s is string => typeof s === 'string' && s.length > 0)
      .sort()
    assignmentsToAdd.push({
      orgSlug: a.org.slug,
      featureKey: a.featureKey,
      practiceSlugs,
    })
  }

  const stateFingerprint = canonicalSha256({
    sourceUserSlug: sourceUser.slug,
    targetUserSlug: targetUser.slug,
    sourceMemberships: sourceMemberships.map((m) => `${m.orgId}:${m.isAdmin}:${m.isProvider}`),
    targetMemberships: targetMemberships.map((m) => m.orgId),
    sourceAssignments: sourceAssignments.map((a) => `${a.orgId}:${a.featureKey}`),
    targetAssignments: targetAssignments.map((a) => `${a.orgId}:${a.featureKey}`),
  })
  const payloadHash = canonicalSha256({ membershipsToAdd, assignmentsToAdd })

  if (d.confirmToken == null) {
    const issued = await ctx.confirmTokens.issue({
      userId: ctx.homeUserId,
      grantId: ctx.grantId,
      actingOrgId: ctx.effectiveActingOrgId,
      kind: 'copy_user_access',
      targetSlug: targetUser.slug,
      stateFingerprint,
      payloadHash,
    })
    if (issued.kind !== 'issued') {
      return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
    }
    await ctx.audit?.({
      mcpTool: 'copy_user_access',
      confirmKind: 'copy_user_access',
      targetSlug: targetUser.slug,
    })
    const expiresAt = new Date(Date.now() + 300_000).toISOString()
    return {
      kind: 'result',
      isError: false,
      body: projectBatchResult({
        mode: 'preview',
        confirmToken: issued.token,
        expiresAt,
        acceptedCount: membershipsToAdd.length + assignmentsToAdd.length,
        skippedCount: skipped.length,
        accepted: [
          ...membershipsToAdd.map((m) => ({ kind: 'membership', ...m.body })),
          ...assignmentsToAdd.map((a) => ({ kind: 'feature_assignment', ...a })),
        ],
        skipped,
      }),
    }
  }

  // Apply phase
  if (ctx.writeAllowed !== true) {
    return { kind: 'result', body: WRITE_REFUSED, isError: true }
  }
  if (ctx.limiter == null || ctx.deactivateHourMax == null) {
    return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
  }

  const claim = await ctx.confirmTokens.claim({
    userId: ctx.homeUserId,
    grantId: ctx.grantId,
    actingOrgId: ctx.effectiveActingOrgId,
    token: d.confirmToken,
    kind: 'copy_user_access',
    targetSlug: targetUser.slug,
    payloadHash,
    computeLiveFingerprint: async () => stateFingerprint,
  })
  const hourAllowed = await chargeDeactivateHour(ctx.limiter, ctx.homeUserId, ctx.deactivateHourMax)
  if (!hourAllowed) return { kind: 'rate_limited' }
  if (claim.kind !== 'claimed') {
    return {
      kind: 'result',
      isError: true,
      body: { error: 'Confirmation token rejected.', reason: claim.kind },
    }
  }

  const appliedAccepted: Array<Record<string, unknown>> = []
  const skippedOut: Array<{ label: string; reason: string }> = [...skipped]

  // When an operator invokes copy_user_access from Platform context (no explicit orgSlug),
  // compose user-membership / feature-assignment writes under targetUser's home org context
  // so `loadUserInEffectiveOrg` locates targetUser cleanly.
  const writeCtx: McpToolContext =
    ctx.xOrgContext == null &&
    isOperator(ctx.outerPrincipal) &&
    targetUser.org != null &&
    targetUser.org.type !== PLATFORM_ORG_TYPE_CODE
      ? { ...ctx, xOrgContext: targetUser.org.slug }
      : ctx

  for (const m of membershipsToAdd) {
    const allowed = await chargeMcpWrite(
      ctx.limiter,
      ctx.homeUserId,
      ctx.writePerMinute ?? -1,
      ctx.writePerDay ?? -1,
    )
    if (!allowed) {
      skippedOut.push({ label: `membership:${m.orgSlug}`, reason: 'rate_limited' })
      continue
    }
    const { outcome } = await runAdminWrite(writeCtx, {
      tool: 'copy_user_access',
      resource: 'user_membership',
      writeOp: 'create',
      method: 'POST',
      path: `/api/users/${targetUser.slug}/memberships`,
      body: m.body,
      targetSlug: targetUser.slug,
      confirmed: {
        stateFingerprint: claim.stateFingerprint,
        payloadHash: claim.payloadHash,
      },
    })
    if (outcome.kind === 'result' && !outcome.isError) {
      appliedAccepted.push({ kind: 'membership', orgSlug: m.orgSlug })
    } else {
      skippedOut.push({ label: `membership:${m.orgSlug}`, reason: 'membership_failed' })
    }
  }

  for (const a of assignmentsToAdd) {
    const allowed = await chargeMcpWrite(
      ctx.limiter,
      ctx.homeUserId,
      ctx.writePerMinute ?? -1,
      ctx.writePerDay ?? -1,
    )
    if (!allowed) {
      skippedOut.push({
        label: `assignment:${a.orgSlug}:${a.featureKey}`,
        reason: 'rate_limited',
      })
      continue
    }
    const { outcome, rawBody } = await runAdminWrite(writeCtx, {
      tool: 'copy_user_access',
      resource: 'feature_assignment',
      writeOp: 'create',
      method: 'POST',
      path: `/api/users/${targetUser.slug}/memberships/${a.orgSlug}/feature-assignments`,
      body: {
        featureKey: a.featureKey,
        practiceSlugs: a.practiceSlugs,
        reasonCode: 'role_responsibility',
      },
      targetSlug: targetUser.slug,
      confirmed: {
        stateFingerprint: claim.stateFingerprint,
        payloadHash: claim.payloadHash,
      },
    })
    if (outcome.kind === 'result' && !outcome.isError) {
      appliedAccepted.push({
        kind: 'feature_assignment',
        orgSlug: a.orgSlug,
        featureKey: a.featureKey,
        slug: isRecord(rawBody) && typeof rawBody.slug === 'string' ? rawBody.slug : null,
      })
    } else {
      skippedOut.push({
        label: `assignment:${a.orgSlug}:${a.featureKey}`,
        reason: 'assignment_failed',
      })
    }
  }

  return {
    kind: 'result',
    isError: false,
    body: projectBatchResult({
      mode: 'applied',
      confirmToken: null,
      expiresAt: null,
      acceptedCount: appliedAccepted.length,
      skippedCount: skippedOut.length,
      accepted: appliedAccepted,
      skipped: skippedOut,
    }),
  }
}
