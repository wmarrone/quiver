import {
  MAPPING_IMPACT_KINDS,
  projectAccessHistory,
  projectAdjustmentTypeMapping,
  projectApplyTemplatePreview,
  projectAppointmentTypeMapping,
  projectAuthDomain,
  projectAuthDomainMembershipsList,
  projectAuthDomainsList,
  projectEhrStaffList,
  projectFeatureDefaults,
  projectFeatureHolders,
  projectFeatureOverrides,
  projectFeeMapping,
  projectInviteDomains,
  projectInviteEligibleOrgs,
  projectLocationEhrLinksList,
  projectMappingImpact,
  projectMembershipFeatureAssignments,
  projectOperatorDocDetail,
  projectOperatorDocsList,
  projectOperatorDocsSearch,
  projectOperatorOrgsList,
  projectOperatorUsersList,
  projectOrgDetail,
  projectOrgNetwork,
  projectOrgRelationship,
  projectOrgRelationshipsList,
  projectProviderAssignmentsList,
  projectUserAccess,
  projectUserDetail,
  projectUserLocationOptions,
  projectUserMemberships,
  projectUsersList,
  type MappingImpactResponse,
  type OperatorDocDetailResponse,
  type OperatorDocListResponse,
  type OperatorDocsSearchResponse,
  type OperatorUsersSearchResponse,
} from '@quiver/types'
import { z } from 'zod'
import { composeAdminGet, encodeQuery } from './adminMcpHelper'
import { isRecord, type McpToolContext, type McpToolOutcome } from './mcpToolContract'

const SLUG = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{1,24}$/)

const DOC_SLUG = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{0,127}$/)

function asRecords(body: unknown, key?: string): Array<Record<string, unknown>> {
  const arr = Array.isArray(body)
    ? body
    : key != null && isRecord(body) && Array.isArray(body[key])
      ? (body[key] as unknown[])
      : []
  return arr.filter((r): r is Record<string, unknown> => isRecord(r))
}

// ---------------------------------------------------------------------------
// list_admin_records (R8, plan ruling 4 & 7)
// ---------------------------------------------------------------------------

export const LIST_ADMIN_RESOURCES = [
  'orgs',
  'org_relationships',
  'users',
  'operator_users',
  'invite_eligible_orgs',
  'invite_domains',
  'ehr_staff',
  'auth_domains',
  'auth_domain_memberships',
  'feature_overrides',
  'feature_defaults',
  'apply_template_preview',
  'feature_assignments',
  'operator_docs',
  'adjustment_type_mappings',
  'fee_mappings',
  'appointment_types',
  'provider_assignments',
  'location_ehr_links',
  'mapping_impact',
  'user_location_options',
] as const

export type ListAdminResource = (typeof LIST_ADMIN_RESOURCES)[number]

export const LIST_ADMIN_RECORDS_DESCRIPTION =
  'List administrative, directory, access, mapping, reporting-hours, or operator-doc records. Uses typed projections with no PHI, no secrets, and no numeric IDs. Pass orgSlug to act in a specific customer org.'

export const listAdminRecordsInputSchema = z
  .object({
    resource: z.enum(LIST_ADMIN_RESOURCES),
    orgSlug: SLUG.optional(),
    targetOrgSlug: SLUG.optional(),
    sourceOrgSlug: SLUG.optional(),
    userSlug: SLUG.optional(),
    authDomainSlug: SLUG.optional(),
    mappingKind: z.enum(MAPPING_IMPACT_KINDS).optional(),
    orgType: z.number().int().min(0).max(255).optional(),
    isPracticeGroup: z.boolean().optional(),
    active: z.boolean().optional(),
    q: z.string().trim().max(120).optional(),
    cursor: z.string().trim().regex(/^\d+$/).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .strict()

export async function executeListAdminRecords(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = listAdminRecordsInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid list_admin_records arguments.' }
  }
  const d = parsed.data
  const audit = {
    adminResource: d.resource,
    ...(d.targetOrgSlug != null ? { targetSlug: d.targetOrgSlug } : {}),
  }

  switch (d.resource) {
    case 'orgs': {
      const qs = encodeQuery({
        type: d.orgType,
        active: d.active,
        isPracticeGroup: d.isPracticeGroup,
        q: d.q,
        cursor: d.cursor,
        limit: d.limit,
      })
      const res = await composeAdminGet(ctx, `/api/operator/orgs${qs}`, {
        omitOrgContext: true,
        audit,
      })
      if (!res.ok) return res.outcome
      const raw = res.result.body as {
        items?: Array<Record<string, unknown>>
        nextCursor?: string | null
      }
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectOperatorOrgsList({
          items: Array.isArray(raw?.items) ? raw.items : [],
          nextCursor: typeof raw?.nextCursor === 'string' ? raw.nextCursor : null,
        }),
        audit,
      }
    }

    case 'org_relationships': {
      const path =
        d.targetOrgSlug != null && d.sourceOrgSlug == null
          ? `/api/orgs/${d.targetOrgSlug}/relationships`
          : `/api/org-relationships${encodeQuery({
              sourceOrgSlug: d.sourceOrgSlug,
              targetOrgSlug: d.targetOrgSlug,
            })}`
      const res = await composeAdminGet(ctx, path, { omitOrgContext: true, audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: { items: projectOrgRelationshipsList(asRecords(res.result.body, 'relationships')) },
        audit,
      }
    }

    case 'users': {
      const res = await composeAdminGet(ctx, '/api/users', { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: { items: projectUsersList(asRecords(res.result.body, 'users')) },
        audit,
      }
    }

    case 'operator_users': {
      if (d.q == null || d.q.trim().length < 3) {
        return {
          kind: 'invalid',
          detail: 'operator_users requires q with at least 3 characters.',
        }
      }
      const qs = encodeQuery({ q: d.q.trim(), cursor: d.cursor, limit: d.limit })
      const res = await composeAdminGet(ctx, `/api/operator/users${qs}`, {
        omitOrgContext: true,
        audit,
      })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectOperatorUsersList(res.result.body as OperatorUsersSearchResponse),
        audit,
      }
    }

    case 'invite_eligible_orgs': {
      const res = await composeAdminGet(ctx, '/api/users/invite-eligible-orgs', { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: { items: projectInviteEligibleOrgs(asRecords(res.result.body, 'orgs')) },
        audit,
      }
    }

    case 'invite_domains': {
      const res = await composeAdminGet(ctx, '/api/users/invite-domains', { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: { items: projectInviteDomains(asRecords(res.result.body, 'domains')) },
        audit,
      }
    }

    case 'user_location_options': {
      const res = await composeAdminGet(ctx, '/api/users/location-options', { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: { items: projectUserLocationOptions(asRecords(res.result.body, 'locations')) },
        audit,
      }
    }

    case 'ehr_staff': {
      const res = await composeAdminGet(ctx, '/api/cdr/ehr-users', { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: { items: projectEhrStaffList(asRecords(res.result.body, 'users')) },
        audit,
      }
    }

    case 'auth_domains': {
      if (d.targetOrgSlug == null) {
        return { kind: 'invalid', detail: 'auth_domains requires targetOrgSlug.' }
      }
      const res = await composeAdminGet(ctx, `/api/orgs/${d.targetOrgSlug}/auth-domains`, {
        omitOrgContext: true,
        audit,
      })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: { items: projectAuthDomainsList(asRecords(res.result.body, 'authDomains')) },
        audit,
      }
    }

    case 'auth_domain_memberships': {
      if (d.authDomainSlug == null) {
        return { kind: 'invalid', detail: 'auth_domain_memberships requires authDomainSlug.' }
      }
      const res = await composeAdminGet(ctx, `/api/auth-domains/${d.authDomainSlug}/memberships`, {
        omitOrgContext: true,
        audit: { ...audit, targetSlug: d.authDomainSlug },
      })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: {
          items: projectAuthDomainMembershipsList(asRecords(res.result.body, 'memberships')),
        },
        audit: { ...audit, targetSlug: d.authDomainSlug },
      }
    }

    case 'feature_overrides': {
      if (d.targetOrgSlug == null) {
        return { kind: 'invalid', detail: 'feature_overrides requires targetOrgSlug.' }
      }
      const res = await composeAdminGet(
        ctx,
        `/api/orgs/${d.targetOrgSlug}/feature-access/overrides`,
        { omitOrgContext: true, audit },
      )
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectFeatureOverrides(isRecord(res.result.body) ? res.result.body : {}),
        audit,
      }
    }

    case 'feature_defaults': {
      const res = await composeAdminGet(ctx, '/api/internal/feature-access/defaults', {
        omitOrgContext: true,
        audit,
      })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectFeatureDefaults(isRecord(res.result.body) ? res.result.body : {}),
        audit,
      }
    }

    case 'apply_template_preview': {
      if (d.orgType == null) {
        return { kind: 'invalid', detail: 'apply_template_preview requires orgType.' }
      }
      const qs = encodeQuery({
        orgType: d.orgType,
        ...(d.isPracticeGroup !== undefined ? { isPracticeGroup: d.isPracticeGroup } : {}),
      })
      const res = await composeAdminGet(ctx, `/api/internal/feature-access/apply-template${qs}`, {
        omitOrgContext: true,
        audit,
      })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectApplyTemplatePreview(isRecord(res.result.body) ? res.result.body : {}),
        audit,
      }
    }

    case 'feature_assignments': {
      if (d.userSlug == null || d.targetOrgSlug == null) {
        return {
          kind: 'invalid',
          detail: 'feature_assignments requires userSlug and targetOrgSlug.',
        }
      }
      const res = await composeAdminGet(
        ctx,
        `/api/users/${d.userSlug}/memberships/${d.targetOrgSlug}/feature-assignments`,
        { audit: { ...audit, targetSlug: d.userSlug } },
      )
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: {
          items: projectMembershipFeatureAssignments(asRecords(res.result.body, 'assignments')),
        },
        audit: { ...audit, targetSlug: d.userSlug },
      }
    }

    case 'operator_docs': {
      const res = await composeAdminGet(ctx, '/api/operator-docs', { omitOrgContext: true, audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectOperatorDocsList(res.result.body as OperatorDocListResponse),
        audit,
      }
    }

    case 'adjustment_type_mappings': {
      const res = await composeAdminGet(ctx, '/api/cdr/adjustment-type-mappings', { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: {
          items: asRecords(res.result.body, 'mappings').map(projectAdjustmentTypeMapping),
        },
        audit,
      }
    }

    case 'fee_mappings': {
      const res = await composeAdminGet(ctx, '/api/cdr/fee-mappings', { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: { items: asRecords(res.result.body, 'mappings').map(projectFeeMapping) },
        audit,
      }
    }

    case 'appointment_types': {
      const res = await composeAdminGet(ctx, '/api/cdr/appointment-types', { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: {
          items: asRecords(res.result.body, 'appointmentTypes').map(projectAppointmentTypeMapping),
        },
        audit,
      }
    }

    case 'provider_assignments': {
      const res = await composeAdminGet(ctx, '/api/rpt/provider-assignments', { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: {
          items: projectProviderAssignmentsList(asRecords(res.result.body, 'assignments')),
        },
        audit,
      }
    }

    case 'location_ehr_links': {
      if (d.targetOrgSlug == null) {
        return { kind: 'invalid', detail: 'location_ehr_links requires targetOrgSlug.' }
      }
      const res = await composeAdminGet(ctx, `/api/orgs/${d.targetOrgSlug}/location-ehr-links`, {
        omitOrgContext: true,
        audit,
      })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: { items: projectLocationEhrLinksList(asRecords(res.result.body, 'links')) },
        audit,
      }
    }

    case 'mapping_impact': {
      if (d.mappingKind == null) {
        return { kind: 'invalid', detail: 'mapping_impact requires mappingKind.' }
      }
      const res = await composeAdminGet(
        ctx,
        `/api/cdr/mapping-impact${encodeQuery({ kind: d.mappingKind })}`,
        { audit },
      )
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectMappingImpact(res.result.body as MappingImpactResponse),
        audit,
      }
    }
  }
}

// ---------------------------------------------------------------------------
// get_admin_record (R8, AC3)
// ---------------------------------------------------------------------------

export const GET_ADMIN_RESOURCES = [
  'org',
  'org_network',
  'org_relationship',
  'user',
  'user_memberships',
  'auth_domain',
  'operator_doc',
  'operator_docs_search',
] as const

export const GET_ADMIN_RECORD_DESCRIPTION =
  'Read one administrative record (organization including deactivated orgs, org network, org relationship, user, user memberships, auth domain, or operator doc / doc search). Returns typed projections with no PHI or secrets.'

export const getAdminRecordInputSchema = z
  .object({
    resource: z.enum(GET_ADMIN_RESOURCES),
    slug: SLUG.optional(),
    docSlug: DOC_SLUG.optional(),
    q: z.string().trim().min(1).max(120).optional(),
    orgSlug: SLUG.optional(),
  })
  .strict()

export async function executeGetAdminRecord(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = getAdminRecordInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid get_admin_record arguments.' }
  }
  const d = parsed.data
  const audit = {
    adminResource: d.resource,
    ...(d.slug != null
      ? { targetSlug: d.slug }
      : d.docSlug != null
        ? { targetSlug: d.docSlug }
        : {}),
  }

  switch (d.resource) {
    case 'org': {
      if (d.slug == null) return { kind: 'invalid', detail: 'org requires slug.' }
      // AC3: omit org context so deactivated orgs can be inspected directly via requireOperator route.
      const res = await composeAdminGet(ctx, `/api/orgs/${d.slug}`, {
        omitOrgContext: true,
        audit,
      })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectOrgDetail(isRecord(res.result.body) ? res.result.body : {}),
        audit,
      }
    }

    case 'org_network': {
      const path = d.slug != null ? `/api/orgs/${d.slug}/network` : '/api/orgs/network'
      const res = await composeAdminGet(ctx, path, { omitOrgContext: true, audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectOrgNetwork(isRecord(res.result.body) ? res.result.body : {}),
        audit,
      }
    }

    case 'org_relationship': {
      if (d.slug == null) return { kind: 'invalid', detail: 'org_relationship requires slug.' }
      const res = await composeAdminGet(ctx, `/api/org-relationships/${d.slug}`, {
        omitOrgContext: true,
        audit,
      })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectOrgRelationship(isRecord(res.result.body) ? res.result.body : {}),
        audit,
      }
    }

    case 'user': {
      if (d.slug == null) return { kind: 'invalid', detail: 'user requires slug.' }
      const res = await composeAdminGet(ctx, `/api/users/${d.slug}`, { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectUserDetail(isRecord(res.result.body) ? res.result.body : {}),
        audit,
      }
    }

    case 'user_memberships': {
      if (d.slug == null) return { kind: 'invalid', detail: 'user_memberships requires slug.' }
      const res = await composeAdminGet(ctx, `/api/users/${d.slug}/memberships`, { audit })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: { items: projectUserMemberships(asRecords(res.result.body, 'memberships')) },
        audit,
      }
    }

    case 'auth_domain': {
      if (d.slug == null) return { kind: 'invalid', detail: 'auth_domain requires slug.' }
      const res = await composeAdminGet(ctx, `/api/auth-domains/${d.slug}`, {
        omitOrgContext: true,
        audit,
      })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectAuthDomain(isRecord(res.result.body) ? res.result.body : {}),
        audit,
      }
    }

    case 'operator_doc': {
      if (d.docSlug == null) return { kind: 'invalid', detail: 'operator_doc requires docSlug.' }
      const res = await composeAdminGet(ctx, `/api/operator-docs/${d.docSlug}`, {
        omitOrgContext: true,
        audit,
      })
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectOperatorDocDetail(res.result.body as OperatorDocDetailResponse),
        audit,
      }
    }

    case 'operator_docs_search': {
      if (d.q == null) return { kind: 'invalid', detail: 'operator_docs_search requires q.' }
      const res = await composeAdminGet(
        ctx,
        `/api/operator-docs/search${encodeQuery({ q: d.q })}`,
        { omitOrgContext: true, audit },
      )
      if (!res.ok) return res.outcome
      return {
        kind: 'ok',
        principal: res.result.principal!,
        body: projectOperatorDocsSearch(res.result.body as OperatorDocsSearchResponse),
        audit,
      }
    }
  }
}

// ---------------------------------------------------------------------------
// QVR-176 access visibility tools: get_user_access, list_feature_holders, get_access_history
// ---------------------------------------------------------------------------

export const GET_USER_ACCESS_DESCRIPTION =
  'Read a user’s effective access across all organizations you administer, including memberships, role hats, per-person feature assignments, and not-assigned role-eligible features.'

export const getUserAccessInputSchema = z
  .object({
    userSlug: SLUG,
    orgSlug: SLUG.optional(),
  })
  .strict()

export async function executeGetUserAccess(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = getUserAccessInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'get_user_access requires userSlug.' }
  }
  const slug = parsed.data.userSlug
  const res = await composeAdminGet(ctx, `/api/users/${slug}/access`, {
    audit: { adminResource: 'user_access', targetSlug: slug },
  })
  if (!res.ok) return res.outcome
  return {
    kind: 'ok',
    principal: res.result.principal!,
    body: projectUserAccess(isRecord(res.result.body) ? res.result.body : {}),
    audit: { adminResource: 'user_access', targetSlug: slug },
  }
}

export const LIST_FEATURE_HOLDERS_DESCRIPTION =
  'List who currently holds each feature (or a specific featureKey) in an organization, including role-granted and per-person assigned holders.'

export const listFeatureHoldersInputSchema = z
  .object({
    targetOrgSlug: SLUG,
    featureKey: z.string().trim().min(1).max(64).optional(),
    orgSlug: SLUG.optional(),
  })
  .strict()

export async function executeListFeatureHolders(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = listFeatureHoldersInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'list_feature_holders requires targetOrgSlug.' }
  }
  const slug = parsed.data.targetOrgSlug
  const qs = encodeQuery({ featureKey: parsed.data.featureKey })
  const res = await composeAdminGet(ctx, `/api/orgs/${slug}/feature-holders${qs}`, {
    audit: { adminResource: 'feature_holders', targetSlug: slug },
  })
  if (!res.ok) return res.outcome
  return {
    kind: 'ok',
    principal: res.result.principal!,
    body: projectFeatureHolders(isRecord(res.result.body) ? res.result.body : {}),
    audit: { adminResource: 'feature_holders', targetSlug: slug },
  }
}

export const GET_ACCESS_HISTORY_DESCRIPTION =
  'Read a user’s access-change history (memberships, role flags, feature assignments, and org overrides) filtered to organizations you administer. Note: a null nextCursor may mean either end of history or that the scan window reached its filtered page limit.'

export const getAccessHistoryInputSchema = z
  .object({
    userSlug: SLUG,
    orgSlug: SLUG.optional(),
    action: z.string().trim().min(1).max(64).optional(),
    from: z.string().trim().min(1).max(64).optional(),
    to: z.string().trim().min(1).max(64).optional(),
    cursor: z.string().trim().regex(/^\d+$/).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .strict()

export async function executeGetAccessHistory(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = getAccessHistoryInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid get_access_history arguments.' }
  }
  const d = parsed.data
  const qs = encodeQuery({
    action: d.action,
    from: d.from,
    to: d.to,
    cursor: d.cursor,
    limit: d.limit,
  })
  const res = await composeAdminGet(ctx, `/api/users/${d.userSlug}/access-history${qs}`, {
    audit: { adminResource: 'access_history', targetSlug: d.userSlug },
  })
  if (!res.ok) return res.outcome
  return {
    kind: 'ok',
    principal: res.result.principal!,
    body: projectAccessHistory(isRecord(res.result.body) ? res.result.body : {}),
    audit: { adminResource: 'access_history', targetSlug: d.userSlug },
  }
}
