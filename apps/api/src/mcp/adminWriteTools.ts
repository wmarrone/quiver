import { computeMappingImpact } from '@quiver/definitions'
import {
  formatMembershipRoleLabel,
  orgUsesPracticeRoles,
  projectAdjustmentTypeMapping,
  projectAdminWriteResult,
  projectAppointmentTypeMapping,
  projectAuthDomain,
  projectAuthDomainMembership,
  projectEhrStaffRow,
  projectFeatureAssignment,
  projectFeatureOverrides,
  projectFeeMapping,
  projectMonthlyHoursCell,
  projectOrgDetail,
  projectOrgRelationship,
  projectProviderAssignment,
  projectUserDetail,
  projectVisitDateRecomputeResult,
  type MappingImpactResponse,
} from '@quiver/types'
import { z } from 'zod'
import { Org } from '../entities/Org'
import { runAdminWrite } from './adminMcpHelper'
import { isRecord, type McpToolContext, type McpToolOutcome } from './mcpToolContract'

const SLUG = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{1,24}$/)

const IDEMPOTENCY_KEY = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_.:-]+$/)

function writeEnvelope(
  ctx: McpToolContext,
  opts: {
    resource: string
    action: string
    slug: string | null
    orgSlug?: string | null
    summary: string
    resultRoleLabel?: string | null
    affectedKpis?: MappingImpactResponse['kpis']
    data?: Record<string, unknown>
  },
) {
  return projectAdminWriteResult({
    ok: true,
    resource: opts.resource,
    action: opts.action,
    slug: opts.slug,
    orgSlug:
      opts.orgSlug !== undefined
        ? opts.orgSlug
        : (ctx.xOrgContext ?? ctx.outerPrincipal?.effectiveOrgSlug ?? null),
    actingOrgSource: ctx.actingOrgSource ?? 'default',
    summary: opts.summary,
    ...(opts.resultRoleLabel !== undefined ? { resultRoleLabel: opts.resultRoleLabel } : {}),
    ...(opts.affectedKpis !== undefined ? { affectedKpis: opts.affectedKpis } : {}),
    ...(opts.data !== undefined ? { data: opts.data } : {}),
  })
}

async function roleLabelForOrgMembership(
  ctx: McpToolContext,
  orgSlug: string,
  rawBody: unknown,
): Promise<string | undefined> {
  if (!isRecord(rawBody) || ctx.dataSource == null) return undefined
  const org = await ctx.dataSource.getRepository(Org).findOne({
    where: { slug: orgSlug },
    select: ['id', 'type', 'isPracticeGroup'],
  })
  if (org == null) return undefined
  const isAdmin = rawBody.isAdmin === true
  const isProvider = rawBody.isProvider === true
  return formatMembershipRoleLabel(org.type, org.isPracticeGroup, isAdmin, isProvider)
}

// ---------------------------------------------------------------------------
// create_admin_record (R9, AC9, AC17, AC19)
// ---------------------------------------------------------------------------

export const CREATE_ADMIN_RESOURCES = [
  'org',
  'org_from_scenario',
  'org_relationship',
  'user_invite',
  'user_invite_from_ehr',
  'user_ensure_from_ehr',
  'user_membership',
  'feature_assignment',
  'provider_assignment',
  'auth_domain',
  'auth_domain_membership',
] as const

export const CREATE_ADMIN_RECORD_DESCRIPTION =
  'Create a routine administrative record (org, org_from_scenario, org_relationship, user_invite, user_invite_from_ehr, user_ensure_from_ehr, user_membership, feature_assignment, provider_assignment, auth_domain, or auth_domain_membership). Always pass idempotencyKey to safely retry creates. For user_membership in a practice or practice-group org, explicit boolean isProvider is required.'

export const createAdminRecordInputSchema = z
  .object({
    resource: z.enum(CREATE_ADMIN_RESOURCES),
    orgSlug: SLUG.optional(),
    targetOrgSlug: SLUG.optional(),
    userSlug: SLUG.optional(),
    authDomainSlug: SLUG.optional(),
    idempotencyKey: IDEMPOTENCY_KEY.optional(),
    data: z.record(z.string(), z.unknown()),
  })
  .strict()

export async function executeCreateAdminRecord(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = createAdminRecordInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid create_admin_record arguments.' }
  }
  const d = parsed.data
  const data = d.data

  switch (d.resource) {
    case 'org': {
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'org',
        writeOp: 'create',
        method: 'POST',
        path: '/api/orgs',
        body: data,
        omitOrgContext: true,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectOrgDetail(raw) : null
          return writeEnvelope(ctx, {
            resource: 'org',
            action: 'create',
            slug: rec?.slug ?? null,
            orgSlug: rec?.slug ?? null,
            summary:
              rec != null
                ? `Created organization ${rec.name} (${rec.slug}).`
                : 'Created organization.',
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'org_from_scenario': {
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'org_from_scenario',
        writeOp: 'create',
        method: 'POST',
        path: '/api/orgs/from-scenario',
        body: data,
        omitOrgContext: true,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? raw : {}
          const primary = isRecord(rec.org) ? projectOrgDetail(rec.org) : null
          const relatedOrgs = Array.isArray(rec.relatedOrgs)
            ? rec.relatedOrgs.filter(isRecord).map(projectOrgDetail)
            : []
          return writeEnvelope(ctx, {
            resource: 'org_from_scenario',
            action: 'create',
            slug: primary?.slug ?? null,
            orgSlug: primary?.slug ?? null,
            summary:
              primary != null
                ? `Created organization ${primary.name} (${primary.slug}) with ${relatedOrgs.length} related org(s).`
                : 'Created organization from scenario.',
            data: { org: primary, relatedOrgs },
          })
        },
      })
      return outcome
    }

    case 'org_relationship': {
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'org_relationship',
        writeOp: 'create',
        method: 'POST',
        path: '/api/org-relationships',
        body: data,
        omitOrgContext: true,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectOrgRelationship(raw) : null
          return writeEnvelope(ctx, {
            resource: 'org_relationship',
            action: 'create',
            slug: rec?.slug ?? null,
            summary:
              rec != null ? `Created relationship ${rec.slug}.` : 'Created org relationship.',
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'user_invite': {
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'user_invite',
        writeOp: 'create',
        method: 'POST',
        path: '/api/users',
        body: data,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectUserDetail(raw) : null
          return writeEnvelope(ctx, {
            resource: 'user_invite',
            action: 'create',
            slug: rec?.slug ?? null,
            summary: rec != null ? `Invited user ${rec.slug}.` : 'Invited user.',
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'user_invite_from_ehr': {
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'user_invite_from_ehr',
        writeOp: 'create',
        method: 'POST',
        path: '/api/users/invite-from-ehr',
        body: data,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectUserDetail(raw) : null
          return writeEnvelope(ctx, {
            resource: 'user_invite_from_ehr',
            action: 'create',
            slug: rec?.slug ?? null,
            summary: rec != null ? `Invited EHR user ${rec.slug}.` : 'Invited EHR user.',
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'user_ensure_from_ehr': {
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'user_ensure_from_ehr',
        writeOp: 'create',
        method: 'POST',
        path: '/api/users/from-ehr-user',
        body: data,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectUserDetail(raw) : null
          return writeEnvelope(ctx, {
            resource: 'user_ensure_from_ehr',
            action: 'create',
            slug: rec?.slug ?? null,
            summary: rec != null ? `Ensured EHR user ${rec.slug}.` : 'Ensured EHR user.',
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'user_membership': {
      if (d.userSlug == null) {
        return { kind: 'invalid', detail: 'user_membership requires userSlug.' }
      }
      const targetOrgSlug =
        typeof data.orgSlug === 'string' ? data.orgSlug : (d.targetOrgSlug ?? '')
      if (targetOrgSlug.length === 0) {
        return { kind: 'invalid', detail: 'user_membership requires data.orgSlug.' }
      }
      // AC17: On practice or practice-group orgs, require explicit boolean isProvider (including re-add).
      if (ctx.dataSource != null) {
        const targetOrg = await ctx.dataSource.getRepository(Org).findOne({
          where: { slug: targetOrgSlug },
          select: ['id', 'type', 'isPracticeGroup'],
        })
        if (
          targetOrg != null &&
          orgUsesPracticeRoles(targetOrg.type, targetOrg.isPracticeGroup) &&
          typeof data.isProvider !== 'boolean'
        ) {
          return {
            kind: 'invalid',
            detail:
              'Explicit boolean isProvider is required when adding or re-adding a membership in a practice or practice-group organization.',
          }
        }
      }
      const payload = { ...data, orgSlug: targetOrgSlug }
      const { outcome, status, rawBody } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'user_membership',
        writeOp: 'create',
        method: 'POST',
        path: `/api/users/${d.userSlug}/memberships`,
        body: payload,
        targetSlug: d.userSlug,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
      })
      if (outcome.kind === 'result' && !outcome.isError && status != null && status < 300) {
        const computedRoleLabel = await roleLabelForOrgMembership(ctx, targetOrgSlug, rawBody)
        const rec = isRecord(rawBody) ? rawBody : {}
        const role = computedRoleLabel ?? (typeof rec.roleLabel === 'string' ? rec.roleLabel : null)
        return {
          kind: 'result',
          isError: false,
          body: writeEnvelope(ctx, {
            resource: 'user_membership',
            action: 'create',
            slug: d.userSlug,
            orgSlug: targetOrgSlug,
            resultRoleLabel: role,
            summary: `Added membership for ${d.userSlug} in ${targetOrgSlug}${role != null ? ` (${role})` : ''}.`,
            data: {
              orgSlug: targetOrgSlug,
              isAdmin: rec.isAdmin === true,
              isProvider: rec.isProvider === true,
              nonclinicalScope: rec.nonclinicalScope ?? 'none',
            },
          }),
        }
      }
      return outcome
    }

    case 'feature_assignment': {
      if (d.userSlug == null || d.targetOrgSlug == null) {
        return {
          kind: 'invalid',
          detail: 'feature_assignment requires userSlug and targetOrgSlug.',
        }
      }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'feature_assignment',
        writeOp: 'create',
        method: 'POST',
        path: `/api/users/${d.userSlug}/memberships/${d.targetOrgSlug}/feature-assignments`,
        body: data,
        targetSlug: d.userSlug,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectFeatureAssignment(raw) : null
          return writeEnvelope(ctx, {
            resource: 'feature_assignment',
            action: 'create',
            slug: rec?.slug ?? null,
            orgSlug: d.targetOrgSlug ?? null,
            summary: `Created feature assignment ${rec?.slug ?? ''} for ${d.userSlug}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'provider_assignment': {
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'provider_assignment',
        writeOp: 'create',
        method: 'POST',
        path: '/api/rpt/provider-assignments',
        body: data,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectProviderAssignment(raw) : null
          return writeEnvelope(ctx, {
            resource: 'provider_assignment',
            action: 'create',
            slug: rec?.slug ?? null,
            summary: `Created provider assignment ${rec?.slug ?? ''}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'auth_domain': {
      if (d.targetOrgSlug == null) {
        return { kind: 'invalid', detail: 'auth_domain requires targetOrgSlug.' }
      }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'auth_domain',
        writeOp: 'create',
        method: 'POST',
        path: `/api/orgs/${d.targetOrgSlug}/auth-domains`,
        body: data,
        targetSlug: d.targetOrgSlug,
        omitOrgContext: true,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectAuthDomain(raw) : null
          return writeEnvelope(ctx, {
            resource: 'auth_domain',
            action: 'create',
            slug: rec?.slug ?? null,
            orgSlug: d.targetOrgSlug ?? null,
            summary: `Created auth domain ${rec?.domain ?? ''}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'auth_domain_membership': {
      if (d.authDomainSlug == null) {
        return { kind: 'invalid', detail: 'auth_domain_membership requires authDomainSlug.' }
      }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'create_admin_record',
        resource: 'auth_domain_membership',
        writeOp: 'create',
        method: 'POST',
        path: `/api/auth-domains/${d.authDomainSlug}/memberships`,
        body: data,
        targetSlug: d.authDomainSlug,
        omitOrgContext: true,
        ...(d.idempotencyKey != null ? { idempotencyKey: d.idempotencyKey } : {}),
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectAuthDomainMembership(raw) : null
          return writeEnvelope(ctx, {
            resource: 'auth_domain_membership',
            action: 'create',
            slug: d.authDomainSlug ?? null,
            summary: `Added org membership on auth domain ${d.authDomainSlug}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }
  }
}

// ---------------------------------------------------------------------------
// update_admin_record (R9, R11, AC9, AC10, AC16, AC17)
// ---------------------------------------------------------------------------

export const UPDATE_ADMIN_RESOURCES = [
  'org',
  'org_relationship',
  'user',
  'user_membership',
  'feature_overrides',
  'feature_assignment',
  'feature_assignment_revoke',
  'provider_assignment',
  'monthly_hours_cell',
  'adjustment_type_mapping',
  'fee_mapping',
  'appointment_type_mapping',
  'ehr_staff_provider',
  'auth_domain',
  'auth_domain_verify',
  'auth_domain_membership',
  'auth_domain_reconcile',
] as const

export const UPDATE_ADMIN_RECORD_DESCRIPTION =
  'Update a routine administrative record (org routine fields only, org_relationship, user, user_membership, feature_overrides, feature_assignment, feature_assignment_revoke, provider_assignment, monthly_hours_cell, adjustment_type_mapping, fee_mapping, appointment_type_mapping, ehr_staff_provider, auth_domain JIT/OTP toggles, auth_domain_verify, auth_domain_membership, or auth_domain_reconcile). Mapping updates include affected KPIs.'

export const updateAdminRecordInputSchema = z
  .object({
    resource: z.enum(UPDATE_ADMIN_RESOURCES),
    orgSlug: SLUG.optional(),
    slug: SLUG.optional(),
    targetOrgSlug: SLUG.optional(),
    userSlug: SLUG.optional(),
    authDomainSlug: SLUG.optional(),
    locationSlug: SLUG.optional(),
    year: z.number().int().min(2000).max(2100).optional(),
    month: z.number().int().min(1).max(12).optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()

export async function executeUpdateAdminRecord(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = updateAdminRecordInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid update_admin_record arguments.' }
  }
  const d = parsed.data
  const data = d.data ?? {}

  switch (d.resource) {
    case 'org': {
      const target = d.slug ?? d.targetOrgSlug
      if (target == null) return { kind: 'invalid', detail: 'org update requires slug.' }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'org',
        writeOp: 'update',
        method: 'PATCH',
        path: `/api/orgs/${target}`,
        body: data,
        targetSlug: target,
        omitOrgContext: true,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectOrgDetail(raw) : null
          return writeEnvelope(ctx, {
            resource: 'org',
            action: 'update',
            slug: target,
            orgSlug: target,
            summary: `Updated organization ${target}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'org_relationship': {
      if (d.slug == null) {
        return { kind: 'invalid', detail: 'org_relationship update requires slug.' }
      }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'org_relationship',
        writeOp: 'update',
        method: 'PATCH',
        path: `/api/org-relationships/${d.slug}`,
        body: data,
        targetSlug: d.slug,
        omitOrgContext: true,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectOrgRelationship(raw) : null
          return writeEnvelope(ctx, {
            resource: 'org_relationship',
            action: 'update',
            slug: d.slug ?? null,
            summary: `Updated relationship ${d.slug}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'user': {
      const userSlug = d.slug ?? d.userSlug
      if (userSlug == null) return { kind: 'invalid', detail: 'user update requires slug.' }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'user',
        writeOp: 'update',
        method: 'PATCH',
        path: `/api/users/${userSlug}`,
        body: data,
        targetSlug: userSlug,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectUserDetail(raw) : null
          return writeEnvelope(ctx, {
            resource: 'user',
            action: 'update',
            slug: userSlug,
            summary: `Updated user ${userSlug}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'user_membership': {
      const userSlug = d.userSlug ?? d.slug
      if (userSlug == null || d.targetOrgSlug == null) {
        return {
          kind: 'invalid',
          detail: 'user_membership update requires userSlug and targetOrgSlug.',
        }
      }
      const { outcome, status, rawBody } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'user_membership',
        writeOp: 'update',
        method: 'PATCH',
        path: `/api/users/${userSlug}/memberships/${d.targetOrgSlug}`,
        body: data,
        targetSlug: userSlug,
      })
      if (outcome.kind === 'result' && !outcome.isError && status != null && status < 300) {
        const computedRoleLabel = await roleLabelForOrgMembership(ctx, d.targetOrgSlug, rawBody)
        const rec = isRecord(rawBody) ? rawBody : {}
        const role = computedRoleLabel ?? (typeof rec.roleLabel === 'string' ? rec.roleLabel : null)
        return {
          kind: 'result',
          isError: false,
          body: writeEnvelope(ctx, {
            resource: 'user_membership',
            action: 'update',
            slug: userSlug,
            orgSlug: d.targetOrgSlug,
            resultRoleLabel: role,
            summary: `Updated membership for ${userSlug} in ${d.targetOrgSlug}${role != null ? ` (${role})` : ''}.`,
            data: {
              orgSlug: d.targetOrgSlug,
              isAdmin: rec.isAdmin === true,
              isProvider: rec.isProvider === true,
              nonclinicalScope: rec.nonclinicalScope ?? 'none',
            },
          }),
        }
      }
      return outcome
    }

    case 'feature_overrides': {
      const target = d.targetOrgSlug ?? d.slug
      if (target == null) {
        return { kind: 'invalid', detail: 'feature_overrides requires targetOrgSlug.' }
      }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'feature_overrides',
        writeOp: 'update',
        method: 'PUT',
        path: `/api/orgs/${target}/feature-access/overrides`,
        body: data,
        targetSlug: target,
        omitOrgContext: true,
        projectSuccess: (raw) =>
          writeEnvelope(ctx, {
            resource: 'feature_overrides',
            action: 'update',
            slug: target,
            orgSlug: target,
            summary: `Updated feature overrides for ${target}.`,
            ...(isRecord(raw)
              ? { data: projectFeatureOverrides(raw) as unknown as Record<string, unknown> }
              : {}),
          }),
      })
      return outcome
    }

    case 'feature_assignment': {
      if (d.slug == null) {
        return { kind: 'invalid', detail: 'feature_assignment update requires slug.' }
      }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'feature_assignment',
        writeOp: 'update',
        method: 'PATCH',
        path: `/api/feature-assignments/${d.slug}`,
        body: data,
        targetSlug: d.slug,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectFeatureAssignment(raw) : null
          return writeEnvelope(ctx, {
            resource: 'feature_assignment',
            action: 'update',
            slug: d.slug ?? null,
            summary: `Updated feature assignment ${d.slug}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'feature_assignment_revoke': {
      if (d.slug == null) {
        return { kind: 'invalid', detail: 'feature_assignment_revoke requires slug.' }
      }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'feature_assignment_revoke',
        writeOp: 'update',
        method: 'POST',
        path: `/api/feature-assignments/${d.slug}/revoke`,
        body: data,
        targetSlug: d.slug,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectFeatureAssignment(raw) : null
          return writeEnvelope(ctx, {
            resource: 'feature_assignment_revoke',
            action: 'revoke',
            slug: d.slug ?? null,
            summary: `Revoked feature assignment ${d.slug}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'provider_assignment': {
      if (d.slug == null) {
        return { kind: 'invalid', detail: 'provider_assignment update requires slug.' }
      }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'provider_assignment',
        writeOp: 'update',
        method: 'PATCH',
        path: `/api/rpt/provider-assignments/${d.slug}`,
        body: data,
        targetSlug: d.slug,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectProviderAssignment(raw) : null
          return writeEnvelope(ctx, {
            resource: 'provider_assignment',
            action: 'update',
            slug: d.slug ?? null,
            summary: `Updated provider assignment ${d.slug}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'monthly_hours_cell': {
      if (d.locationSlug == null || d.year == null || d.month == null) {
        return {
          kind: 'invalid',
          detail: 'monthly_hours_cell requires locationSlug, year, and month.',
        }
      }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'monthly_hours_cell',
        writeOp: 'update',
        method: 'PUT',
        path: `/api/rpt/location-monthly-hours/${d.locationSlug}/${d.year}/${d.month}`,
        body: data,
        targetSlug: d.locationSlug,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectMonthlyHoursCell(raw) : null
          return writeEnvelope(ctx, {
            resource: 'monthly_hours_cell',
            action: 'update',
            slug: d.locationSlug ?? null,
            summary: `Updated monthly hours for ${d.locationSlug} (${d.year}-${d.month}).`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'adjustment_type_mapping': {
      const impact = computeMappingImpact('adjustment_type')
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'adjustment_type_mapping',
        writeOp: 'update',
        method: 'PUT',
        path: '/api/cdr/adjustment-type-mappings',
        body: data,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectAdjustmentTypeMapping(raw) : null
          return writeEnvelope(ctx, {
            resource: 'adjustment_type_mapping',
            action: 'update',
            slug: rec?.slug ?? null,
            summary: 'Updated adjustment type mapping.',
            affectedKpis: impact.kpis,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'fee_mapping': {
      const impact = computeMappingImpact('fee')
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'fee_mapping',
        writeOp: 'update',
        method: 'PUT',
        path: '/api/cdr/fee-mappings',
        body: data,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectFeeMapping(raw) : null
          return writeEnvelope(ctx, {
            resource: 'fee_mapping',
            action: 'update',
            slug: rec?.slug ?? null,
            summary: 'Updated fee mapping.',
            affectedKpis: impact.kpis,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'appointment_type_mapping': {
      if (d.slug == null) {
        return { kind: 'invalid', detail: 'appointment_type_mapping requires slug.' }
      }
      const impact = computeMappingImpact('appointment_type')
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'appointment_type_mapping',
        writeOp: 'update',
        method: 'PATCH',
        path: `/api/cdr/appointment-types/${d.slug}`,
        body: data,
        targetSlug: d.slug,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectAppointmentTypeMapping(raw) : null
          return writeEnvelope(ctx, {
            resource: 'appointment_type_mapping',
            action: 'update',
            slug: d.slug ?? null,
            summary: `Updated appointment type mapping ${d.slug}.`,
            affectedKpis: impact.kpis,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'ehr_staff_provider': {
      if (d.slug == null) {
        return { kind: 'invalid', detail: 'ehr_staff_provider requires slug.' }
      }
      const impact = computeMappingImpact('ehr_staff_provider')
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'ehr_staff_provider',
        writeOp: 'update',
        method: 'PATCH',
        path: `/api/cdr/ehr-users/${d.slug}`,
        body: data,
        targetSlug: d.slug,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectEhrStaffRow(raw) : null
          return writeEnvelope(ctx, {
            resource: 'ehr_staff_provider',
            action: 'update',
            slug: d.slug ?? null,
            summary: `Updated EHR staff provider flag for ${d.slug}.`,
            affectedKpis: impact.kpis,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'auth_domain': {
      const slug = d.authDomainSlug ?? d.slug
      if (slug == null) return { kind: 'invalid', detail: 'auth_domain update requires slug.' }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'auth_domain',
        writeOp: 'update',
        method: 'PATCH',
        path: `/api/auth-domains/${slug}`,
        body: data,
        targetSlug: slug,
        omitOrgContext: true,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectAuthDomain(raw) : null
          return writeEnvelope(ctx, {
            resource: 'auth_domain',
            action: 'update',
            slug,
            summary: `Updated auth domain ${slug}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'auth_domain_verify': {
      const slug = d.authDomainSlug ?? d.slug
      if (slug == null) return { kind: 'invalid', detail: 'auth_domain_verify requires slug.' }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'auth_domain_verify',
        writeOp: 'update',
        method: 'POST',
        path: `/api/auth-domains/${slug}/verify`,
        body: data,
        targetSlug: slug,
        omitOrgContext: true,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectAuthDomain(raw) : null
          return writeEnvelope(ctx, {
            resource: 'auth_domain_verify',
            action: 'verify',
            slug,
            summary: `Triggered verification for auth domain ${slug}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'auth_domain_membership': {
      const adSlug = d.authDomainSlug ?? d.slug
      if (adSlug == null || d.targetOrgSlug == null) {
        return {
          kind: 'invalid',
          detail: 'auth_domain_membership update requires authDomainSlug and targetOrgSlug.',
        }
      }
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'auth_domain_membership',
        writeOp: 'update',
        method: 'PATCH',
        path: `/api/auth-domains/${adSlug}/memberships/${d.targetOrgSlug}`,
        body: data,
        targetSlug: adSlug,
        omitOrgContext: true,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? projectAuthDomainMembership(raw) : null
          return writeEnvelope(ctx, {
            resource: 'auth_domain_membership',
            action: 'update',
            slug: adSlug,
            orgSlug: d.targetOrgSlug ?? null,
            summary: `Updated auth domain membership for ${d.targetOrgSlug} on ${adSlug}.`,
            ...(rec != null ? { data: rec as unknown as Record<string, unknown> } : {}),
          })
        },
      })
      return outcome
    }

    case 'auth_domain_reconcile': {
      const { outcome } = await runAdminWrite(ctx, {
        tool: 'update_admin_record',
        resource: 'auth_domain_reconcile',
        writeOp: 'update',
        method: 'POST',
        path: '/api/internal/auth-domains/reconcile',
        body: data,
        omitOrgContext: true,
        projectSuccess: (raw) => {
          const rec = isRecord(raw) ? raw : {}
          const repaired = typeof rec.repaired === 'number' ? rec.repaired : 0
          const drift = typeof rec.drift === 'number' ? rec.drift : 0
          return writeEnvelope(ctx, {
            resource: 'auth_domain_reconcile',
            action: 'reconcile',
            slug: null,
            summary: `Reconciled auth domains (repaired: ${repaired}, drift: ${drift}).`,
            data: { repaired, drift },
          })
        },
      })
      return outcome
    }
  }
}

// ---------------------------------------------------------------------------
// delete_admin_record (R9 routine deletes)
// ---------------------------------------------------------------------------

export const DELETE_ADMIN_RESOURCES = ['provider_assignment', 'adjustment_type_mapping'] as const

export const DELETE_ADMIN_RECORD_DESCRIPTION =
  'Delete a routine administrative record (provider_assignment or adjustment_type_mapping). Destructive deactivations and relationship/membership removals require preview_admin_change and apply_admin_change.'

export const deleteAdminRecordInputSchema = z
  .object({
    resource: z.enum(DELETE_ADMIN_RESOURCES),
    slug: SLUG,
    orgSlug: SLUG.optional(),
  })
  .strict()

export async function executeDeleteAdminRecord(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = deleteAdminRecordInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid delete_admin_record arguments.' }
  }
  const d = parsed.data
  if (d.resource === 'provider_assignment') {
    const { outcome } = await runAdminWrite(ctx, {
      tool: 'delete_admin_record',
      resource: 'provider_assignment',
      writeOp: 'delete',
      method: 'DELETE',
      path: `/api/rpt/provider-assignments/${d.slug}`,
      targetSlug: d.slug,
      projectSuccess: () =>
        writeEnvelope(ctx, {
          resource: 'provider_assignment',
          action: 'delete',
          slug: d.slug,
          summary: `Deleted provider assignment ${d.slug}.`,
        }),
    })
    return outcome
  }
  const impact = computeMappingImpact('adjustment_type')
  const { outcome } = await runAdminWrite(ctx, {
    tool: 'delete_admin_record',
    resource: 'adjustment_type_mapping',
    writeOp: 'delete',
    method: 'DELETE',
    path: `/api/cdr/adjustment-type-mappings/${d.slug}`,
    targetSlug: d.slug,
    projectSuccess: () =>
      writeEnvelope(ctx, {
        resource: 'adjustment_type_mapping',
        action: 'delete',
        slug: d.slug,
        summary: `Deleted adjustment type mapping ${d.slug}.`,
        affectedKpis: impact.kpis,
      }),
  })
  return outcome
}

// ---------------------------------------------------------------------------
// run_operator_action (R9 routine integration triggers)
// ---------------------------------------------------------------------------

export const OPERATOR_ACTIONS = [
  'ehr_test',
  'ehr_hydrate_metadata',
  'ehr_sync_incremental',
  'ehr_sync_appointments',
  'ehr_toggle_auto_sync',
  'ehr_toggle_pending_file_import',
  'visit_date_recompute',
] as const

export const RUN_OPERATOR_ACTION_DESCRIPTION =
  'Run a routine platform operator integration action: ehr_test, ehr_hydrate_metadata, ehr_sync_incremental, ehr_sync_appointments, ehr_toggle_auto_sync, ehr_toggle_pending_file_import, or visit_date_recompute. Platform operators only.'

export const runOperatorActionInputSchema = z
  .object({
    action: z.enum(OPERATOR_ACTIONS),
    targetOrgSlug: SLUG.optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()

export async function executeRunOperatorAction(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = runOperatorActionInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid run_operator_action arguments.' }
  }
  const d = parsed.data
  const data = d.data ?? {}

  if (d.action === 'visit_date_recompute') {
    const { outcome } = await runAdminWrite(ctx, {
      tool: 'run_operator_action',
      resource: 'visit_date_recompute',
      writeOp: 'action',
      method: 'POST',
      path: '/api/operator/background-work/vcp-recompute-visit-dates',
      body: data,
      omitOrgContext: true,
      projectSuccess: (raw) =>
        writeEnvelope(ctx, {
          resource: 'visit_date_recompute',
          action: 'enqueue',
          slug: null,
          summary: 'Enqueued visit-date recompute job.',
          ...(isRecord(raw) ? { data: projectVisitDateRecomputeResult(raw) } : {}),
        }),
    })
    return outcome
  }

  if (d.targetOrgSlug == null) {
    return { kind: 'invalid', detail: `${d.action} requires targetOrgSlug.` }
  }
  const slug = d.targetOrgSlug
  const routeByAction: Record<
    Exclude<(typeof OPERATOR_ACTIONS)[number], 'visit_date_recompute'>,
    { method: 'POST' | 'PATCH'; suffix: string }
  > = {
    ehr_test: { method: 'POST', suffix: 'test' },
    ehr_hydrate_metadata: { method: 'POST', suffix: 'hydrate-metadata' },
    ehr_sync_incremental: { method: 'POST', suffix: 'sync' },
    ehr_sync_appointments: { method: 'POST', suffix: 'sync-appointments' },
    ehr_toggle_auto_sync: { method: 'PATCH', suffix: 'auto-sync' },
    ehr_toggle_pending_file_import: { method: 'PATCH', suffix: 'pending-file-import' },
  }
  const spec = routeByAction[d.action]
  const { outcome } = await runAdminWrite(ctx, {
    tool: 'run_operator_action',
    resource: d.action,
    writeOp: 'action',
    method: spec.method,
    path: `/api/orgs/${slug}/ehr-connection/${spec.suffix}`,
    body: data,
    targetSlug: slug,
    omitOrgContext: true,
    projectSuccess: (raw) => {
      const rec = isRecord(raw) ? raw : {}
      const safeRecord: Record<string, unknown> = {}
      for (const k of [
        'ok',
        'status',
        'runSlug',
        'autoSyncEnabled',
        'pendingFileImport',
        'queued',
        'mode',
      ]) {
        if (k in rec) safeRecord[k] = rec[k]
      }
      return writeEnvelope(ctx, {
        resource: d.action,
        action: d.action,
        slug,
        orgSlug: slug,
        summary: `Completed ${d.action} for ${slug}.`,
        data: safeRecord,
      })
    },
  })
  return outcome
}
