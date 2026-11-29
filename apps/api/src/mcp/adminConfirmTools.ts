import {
  NONCLINICAL_SCOPE_BY_CODE,
  PLATFORM_ORG_TYPE_CODE,
  applyFeatureDefaultPatches,
  createOrgFromScenarioRequestSchema,
  projectAdminPreviewResult,
  projectAdminWriteResult,
  projectApplyAdminChangeData,
  projectApplyTemplatePreview,
  projectOrgFromScenarioPreview,
  type FeatureAccessDefaultsPayload,
  type FeatureDefaultCellPatch,
  type FeatureKey,
} from '@quiver/types'
import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import { z } from 'zod'
import { AuthDomain } from '../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../entities/AuthDomainOrgMembership'
import { FeatureDefault } from '../entities/FeatureDefault'
import { Location } from '../entities/Location'
import { LocationEhrLink } from '../entities/LocationEhrLink'
import { OperatingUnit } from '../entities/OperatingUnit'
import { Org } from '../entities/Org'
import { OrgEhrConnection } from '../entities/OrgEhrConnection'
import { OrgRelationship } from '../entities/OrgRelationship'
import { User } from '../entities/User'
import { UserFeatureAssignment } from '../entities/UserFeatureAssignment'
import { UserOrgMembership } from '../entities/UserOrgMembership'
import { canonicalSha256 } from '../services/assistant/assistantConfirmToken'
import { buildPrincipalForUser } from '../services/auth/buildPrincipalForUser'
import { isOperator } from '../services/authz/operatorAccess'
import type { Principal } from '../types/principal'
import { visibleOrgIdsForAccessAdmin } from '../services/featureAccess/accessVisibilityScope'
import { previewFeatureAssignmentsPrunedByRelationshipRemoval } from '../services/featureAccess/pruneFeatureAssignments'
import { previewOrgPracticeGroupOrTypeChange } from '../services/featureAccess/rekeyPracticeGroupGrants'
import { previewGroupMembershipsPrunedByRelationshipRemoval } from '../services/operational/groupMembershipCascade'
import {
  isGrantedInAccess,
  resolveEffectiveFeatures,
} from '../services/featureAccess/resolveEffectiveFeatures'
import {
  OrgFromScenarioError,
  previewOrgFromScenario,
} from '../services/orgs/createOrgFromScenario'
import { composeAdminGet, encodeQuery, runAdminWrite } from './adminMcpHelper'
import { chargeDeactivateHour, chargeMcpWrite } from './mcpRateCharge'
import {
  CROSS_ORG_DENIED_TOOL_BODY,
  INTERNAL_TOOL_BODY,
  isRecord,
  type McpToolContext,
  type McpToolOutcome,
} from './mcpToolContract'
import { WRITE_REFUSED } from './iwmsWriteTool'

const SLUG = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{1,24}$/)

export const CONFIRM_CHANGE_KINDS = [
  'org_type_change',
  'org_practice_group_flip',
  'org_ehr_binding',
  'org_deactivate',
  'org_relationship_delete',
  'user_deactivate',
  'user_home_org_change',
  'user_grant_practice_wide',
  'user_membership_remove',
  'feature_defaults_save',
  'feature_apply_template',
  'location_deactivate',
  'operating_unit_deactivate',
  'rpt_suggestions_apply',
  'rpt_monthly_hours_recompute',
  'ehr_full_resync',
  'vcp_precompute',
  'location_ehr_link_attach',
  'location_ehr_link_set_primary',
  'auth_domain_membership_remove',
] as const

export const PREVIEW_ONLY_KINDS = ['org_from_scenario', 'org_reactivate'] as const

export const ALL_PREVIEW_KINDS = [...CONFIRM_CHANGE_KINDS, ...PREVIEW_ONLY_KINDS] as const

export type ConfirmChangeKind = (typeof CONFIRM_CHANGE_KINDS)[number]
export type PreviewChangeKind = (typeof ALL_PREVIEW_KINDS)[number]

const CONFIRM_REJECTED_BODY = {
  error:
    'Confirmation token was rejected (expired, reused, mismatched, or target state/payload changed). Run preview_admin_change again.',
} as const

function emOf(dataSource: DataSource, em?: EntityManager): EntityManager {
  return em ?? dataSource.manager
}

async function countOtherActiveAdminsInOrg(
  em: EntityManager,
  orgId: number,
  excludeUserId: number,
): Promise<number> {
  const rows = await em
    .getRepository(UserOrgMembership)
    .createQueryBuilder('m')
    .innerJoin(User, 'u', 'u.id = m.userId')
    .where('m.orgId = :orgId', { orgId })
    .andWhere('m.isAdmin = 1')
    .andWhere('m.deactivatedAt IS NULL')
    .andWhere('u.deactivatedAt IS NULL')
    .andWhere('m.userId != :excludeUserId', { excludeUserId })
    .getCount()
  return rows
}

const OPERATOR_ONLY_PREVIEW_KINDS = new Set<string>([
  'org_from_scenario',
  'org_reactivate',
  'org_type_change',
  'org_practice_group_flip',
  'org_ehr_binding',
  'org_deactivate',
  'org_relationship_delete',
  'user_home_org_change',
  'user_grant_practice_wide',
  'feature_defaults_save',
  'feature_apply_template',
  'ehr_full_resync',
  'vcp_precompute',
  'location_ehr_link_attach',
  'location_ehr_link_set_primary',
  'auth_domain_membership_remove',
])

async function resolveActingPrincipal(ctx: McpToolContext): Promise<Principal | null> {
  if (ctx.dataSource == null || ctx.outerPrincipal == null) return null
  let principal: Principal = ctx.outerPrincipal
  if (ctx.actingOrgId != null && ctx.actingOrgId !== ctx.outerPrincipal.orgId) {
    const user = await ctx.dataSource.getRepository(User).findOne({
      where: { id: ctx.outerPrincipal.homeUserId, deactivatedAt: IsNull() },
      relations: ['org'],
    })
    if (user == null) return null
    const built = await buildPrincipalForUser(ctx.dataSource, user, {
      activeOrgId: ctx.actingOrgId,
      strict: true,
    })
    if (built.kind !== 'ok') return null
    principal = built.principal
  }
  if (ctx.effectiveActingOrgId !== principal.effectiveOrgId) {
    return {
      ...principal,
      effectiveOrgId: ctx.effectiveActingOrgId,
      isCrossOrg: ctx.effectiveActingOrgId !== principal.orgId,
    }
  }
  return principal
}

async function callerHasEffectiveFeature(
  ctx: McpToolContext,
  featureKey: FeatureKey,
): Promise<boolean> {
  if (ctx.dataSource == null || ctx.outerPrincipal == null) return false
  if (isOperator(ctx.outerPrincipal)) return true
  const actingPrincipal = await resolveActingPrincipal(ctx)
  if (actingPrincipal == null) return false
  const access = await resolveEffectiveFeatures(ctx.dataSource, actingPrincipal)
  return isGrantedInAccess(access, featureKey)
}

type BuiltConfirmPlan = {
  targetSlug: string
  stateFingerprint: string
  payloadHash: string
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  body?: unknown
  omitOrgContext?: boolean
  summary: Record<string, unknown>
  warnings: string[]
  /** Optional dry-run extra payload echoed back in preview (e.g. `receiptSlug`). */
  applyHint?: Record<string, unknown>
}

async function buildConfirmPlan(
  ctx: McpToolContext,
  em: EntityManager,
  kind: ConfirmChangeKind,
  args: {
    targetSlug?: string
    targetOrgSlug?: string
    userSlug?: string
    locationSlug?: string
    linkSlug?: string
    authDomainSlug?: string
    data?: Record<string, unknown>
  },
  isPreviewPhase: boolean,
): Promise<
  { ok: true; plan: BuiltConfirmPlan } | { ok: false; detail: string; forbidden?: boolean }
> {
  const data = args.data ?? {}

  switch (kind) {
    case 'org_type_change':
    case 'org_practice_group_flip': {
      const slug = args.targetSlug ?? args.targetOrgSlug
      if (slug == null) return { ok: false, detail: `${kind} requires targetSlug.` }
      const org = await em.getRepository(Org).findOne({ where: { slug } })
      if (org == null) return { ok: false, detail: 'Organization not found.' }
      const nextType =
        kind === 'org_type_change' && typeof data.type === 'number' ? data.type : org.type
      const nextIsPracticeGroup =
        typeof data.isPracticeGroup === 'boolean' ? data.isPracticeGroup : org.isPracticeGroup
      const preview = await previewOrgPracticeGroupOrTypeChange(
        em,
        org,
        nextType,
        nextIsPracticeGroup,
      )
      const body: Record<string, unknown> = {}
      if (kind === 'org_type_change') {
        body.type = nextType
        if (typeof data.isPracticeGroup === 'boolean') body.isPracticeGroup = nextIsPracticeGroup
      } else {
        body.isPracticeGroup = nextIsPracticeGroup
      }
      const warnings: string[] = []
      if (preview.prunedFeatureAssignments.length > 0) {
        const reasonNote =
          preview.nextIsPracticeGroup && !preview.previousIsPracticeGroup
            ? ' because practice groups do not use per-person assignments'
            : ''
        warnings.push(
          `${preview.prunedFeatureAssignments.length} per-person feature assignment(s) will be revoked${reasonNote}.`,
        )
      }
      if (preview.providerFlagChanges.length > 0) {
        warnings.push(
          `${preview.providerFlagChanges.length} membership Provider flag(s) will change (including deactivated memberships).`,
        )
      }
      return {
        ok: true,
        plan: {
          targetSlug: org.slug,
          stateFingerprint: preview.stateFingerprint,
          payloadHash: canonicalSha256(body),
          method: 'PATCH',
          path: `/api/orgs/${org.slug}`,
          body,
          omitOrgContext: true,
          summary: {
            transition: preview.transition,
            previousType: preview.previousType,
            nextType: preview.nextType,
            previousIsPracticeGroup: preview.previousIsPracticeGroup,
            nextIsPracticeGroup: preview.nextIsPracticeGroup,
            featureChangeCount:
              preview.featureChanges.added.length +
              preview.featureChanges.changed.length +
              preview.featureChanges.removed.length,
            featureChanges: preview.featureChanges,
            providerFlagChanges: preview.providerFlagChanges,
            userMirrorProviderChanges: preview.userMirrorProviderChanges,
            nonclinicalScopeChanges: preview.nonclinicalScopeChanges,
            prunedFeatureAssignments: preview.prunedFeatureAssignments,
          },
          warnings,
        },
      }
    }

    case 'org_ehr_binding': {
      const slug = args.targetSlug ?? args.targetOrgSlug
      if (slug == null) return { ok: false, detail: 'org_ehr_binding requires targetSlug.' }
      const org = await em.getRepository(Org).findOne({ where: { slug } })
      if (org == null) return { ok: false, detail: 'Organization not found.' }
      const body: Record<string, unknown> = {}
      if ('ehrSystem' in data) body.ehrSystem = data.ehrSystem
      if ('ehrPracticeId' in data) body.ehrPracticeId = data.ehrPracticeId
      const fp = canonicalSha256({
        slug: org.slug,
        ehrSystem: org.ehrSystem,
        ehrPracticeId: org.ehrPracticeId,
        updatedAt: org.updatedAt.toISOString(),
      })
      return {
        ok: true,
        plan: {
          targetSlug: org.slug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256(body),
          method: 'PATCH',
          path: `/api/orgs/${org.slug}`,
          body,
          omitOrgContext: true,
          summary: {
            before: { ehrSystem: org.ehrSystem, ehrPracticeId: org.ehrPracticeId },
            after: body,
          },
          warnings: [
            'Changing EHR system or practice ID affects nightly file-feed routing and EHR harvest binding.',
          ],
        },
      }
    }

    case 'org_deactivate': {
      const slug = args.targetSlug ?? args.targetOrgSlug
      if (slug == null) return { ok: false, detail: 'org_deactivate requires targetSlug.' }
      const org = await em.getRepository(Org).findOne({ where: { slug } })
      if (org == null) return { ok: false, detail: 'Organization not found.' }
      const [edges, assignments] = await Promise.all([
        em.getRepository(OrgRelationship).find({
          where: [
            { sourceOrgId: org.id, deactivatedAt: IsNull() },
            { targetOrgId: org.id, deactivatedAt: IsNull() },
          ],
          order: { id: 'ASC' },
        }),
        em.getRepository(UserFeatureAssignment).find({
          where: { orgId: org.id, revokedAt: IsNull() },
          relations: ['user'],
          order: { id: 'ASC' },
        }),
      ])
      const fp = canonicalSha256({
        slug: org.slug,
        deactivatedAt: org.deactivatedAt?.toISOString() ?? null,
        updatedAt: org.updatedAt.toISOString(),
        edgeSlugs: edges.map((e) => e.slug),
        assignmentSlugs: assignments.map((a) => a.slug),
      })
      return {
        ok: true,
        plan: {
          targetSlug: org.slug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256({ deactivate: org.slug }),
          method: 'DELETE',
          path: `/api/orgs/${org.slug}`,
          omitOrgContext: true,
          summary: {
            orgSlug: org.slug,
            orgName: org.name,
            activeRelationshipsToDeactivate: edges.length,
            prunedFeatureAssignments: assignments.map((a) => ({
              assignmentSlug: a.slug,
              userSlug: a.user?.slug ?? '',
              featureKey: a.featureKey,
            })),
          },
          warnings: [
            'Deactivating an organization deactivates its active relationship edges and revokes its per-person feature assignments. Reactivating later does not restore pruned edges or assignments.',
          ],
        },
      }
    }

    case 'org_relationship_delete': {
      const slug = args.targetSlug
      if (slug == null) return { ok: false, detail: 'org_relationship_delete requires targetSlug.' }
      const rel = await em.getRepository(OrgRelationship).findOne({
        where: { slug },
        relations: ['sourceOrg', 'targetOrg'],
      })
      if (rel == null) return { ok: false, detail: 'Relationship not found.' }
      const [groupPreview, assignmentPreview] = await Promise.all([
        previewGroupMembershipsPrunedByRelationshipRemoval(em, rel),
        previewFeatureAssignmentsPrunedByRelationshipRemoval(em, rel),
      ])
      const fp = canonicalSha256({
        slug: rel.slug,
        sourceOrgId: rel.sourceOrgId,
        targetOrgId: rel.targetOrgId,
        context: rel.context,
        isHipaaBa: rel.isHipaaBa,
        deactivatedAt: rel.deactivatedAt?.toISOString() ?? null,
        updatedAt: rel.updatedAt.toISOString(),
        prunedGroupMemberships: groupPreview,
        narrowedFeatureAssignments: assignmentPreview.narrowedAssignments,
        revokedFeatureAssignments: assignmentPreview.revokedAssignments,
      })
      const warnings: string[] = []
      if (rel.isHipaaBa) {
        warnings.push(
          'This edge carries a HIPAA BA flag; removal may be refused if it is the last active BA edge supporting clinical features.',
        )
      }
      const totalGroupPruned =
        groupPreview.removedUnits.length + groupPreview.removedLocations.length
      if (totalGroupPruned > 0) {
        warnings.push(
          `${groupPreview.removedUnits.length} practice-group operating-unit membership(s) and ${groupPreview.removedLocations.length} practice-group location membership(s) will be pruned.`,
        )
      }
      if (assignmentPreview.narrowedAssignments.length > 0) {
        warnings.push(
          `${assignmentPreview.narrowedAssignments.length} per-person feature assignment(s) will be narrowed to remaining practices.`,
        )
      }
      if (assignmentPreview.revokedAssignments.length > 0) {
        warnings.push(
          `${assignmentPreview.revokedAssignments.length} per-person feature assignment(s) will be revoked because no assigned practices remain in scope.`,
        )
      }
      return {
        ok: true,
        plan: {
          targetSlug: rel.slug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256({ deleteRelationship: rel.slug }),
          method: 'DELETE',
          path: `/api/org-relationships/${rel.slug}`,
          omitOrgContext: true,
          summary: {
            relationshipSlug: rel.slug,
            sourceOrgSlug: rel.sourceOrg?.slug ?? '',
            targetOrgSlug: rel.targetOrg?.slug ?? '',
            context: rel.context,
            isHipaaBa: rel.isHipaaBa,
            prunedGroupMemberships: groupPreview,
            narrowedFeatureAssignments: assignmentPreview.narrowedAssignments,
            revokedFeatureAssignments: assignmentPreview.revokedAssignments,
          },
          warnings,
        },
      }
    }

    case 'user_deactivate': {
      const slug = args.userSlug ?? args.targetSlug
      if (slug == null)
        return { ok: false, detail: 'user_deactivate requires targetSlug/userSlug.' }
      if (ctx.outerPrincipal == null || ctx.dataSource == null) {
        return { ok: false, detail: 'Access denied.', forbidden: true }
      }
      const callerIsOp = isOperator(ctx.outerPrincipal)
      const actingPrincipal = callerIsOp ? ctx.outerPrincipal : await resolveActingPrincipal(ctx)
      if (actingPrincipal == null) {
        return { ok: false, detail: 'Access denied.', forbidden: true }
      }
      const visibleOrgIds = callerIsOp
        ? null
        : await visibleOrgIdsForAccessAdmin(ctx.dataSource, actingPrincipal)
      if (!callerIsOp && !(await callerHasEffectiveFeature(ctx, 'org-admin.users.manage'))) {
        return { ok: false, detail: 'Access denied.', forbidden: true }
      }
      const user = await em.getRepository(User).findOne({
        where: { slug },
        relations: ['org'],
      })
      if (user == null) return { ok: false, detail: 'User not found.' }
      const allMemberships = await em.getRepository(UserOrgMembership).find({
        where: { userId: user.id, deactivatedAt: IsNull() },
        relations: ['org'],
        order: { orgId: 'ASC' },
      })
      if (visibleOrgIds != null) {
        const inActingOrg =
          user.orgId === ctx.effectiveActingOrgId ||
          allMemberships.some((m) => m.orgId === ctx.effectiveActingOrgId)
        const administersActing = visibleOrgIds.includes(ctx.effectiveActingOrgId)
        if (!inActingOrg || !administersActing) {
          return { ok: false, detail: 'Access denied.', forbidden: true }
        }
      }
      const memberships =
        visibleOrgIds == null
          ? allMemberships
          : allMemberships.filter((m) => visibleOrgIds.includes(m.orgId))
      const allAssignments = await em.getRepository(UserFeatureAssignment).find({
        where: { userId: user.id, revokedAt: IsNull() },
        order: { id: 'ASC' },
      })
      const assignments =
        visibleOrgIds == null
          ? allAssignments
          : allAssignments.filter((a) => visibleOrgIds.includes(a.orgId))
      const orgsLeftWithoutAdmin: string[] = []
      for (const m of memberships) {
        if (m.isAdmin && m.org != null && m.org.type !== PLATFORM_ORG_TYPE_CODE) {
          const others = await countOtherActiveAdminsInOrg(em, m.orgId, user.id)
          if (others === 0) orgsLeftWithoutAdmin.push(m.org.slug)
        }
      }
      const warnings: string[] = []
      if (orgsLeftWithoutAdmin.length > 0) {
        warnings.push(
          `Deactivating this user leaves customer org(s) with no active admin: ${orgsLeftWithoutAdmin.join(', ')}.`,
        )
      }
      const fp = canonicalSha256({
        slug: user.slug,
        deactivatedAt: user.deactivatedAt?.toISOString() ?? null,
        updatedAt: user.updatedAt.toISOString(),
        membershipOrgIds: allMemberships.map((m) => m.orgId),
      })
      const visibleHomeOrgSlug =
        visibleOrgIds == null || (user.org != null && visibleOrgIds.includes(user.org.id))
          ? (user.org?.slug ?? '')
          : ''
      return {
        ok: true,
        plan: {
          targetSlug: user.slug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256({ deactivateUser: user.slug }),
          method: 'DELETE',
          path: `/api/users/${user.slug}`,
          summary: {
            userSlug: user.slug,
            homeOrgSlug: visibleHomeOrgSlug,
            activeMembershipCount: memberships.length,
            activeFeatureAssignmentCount: assignments.length,
            orgsLeftWithoutAdmin,
          },
          warnings,
        },
      }
    }

    case 'user_home_org_change': {
      const slug = args.userSlug ?? args.targetSlug
      const targetHomeOrgSlug =
        typeof data.orgSlug === 'string'
          ? data.orgSlug
          : typeof data.homeOrgSlug === 'string'
            ? data.homeOrgSlug
            : args.targetOrgSlug
      if (slug == null || targetHomeOrgSlug == null) {
        return {
          ok: false,
          detail: 'user_home_org_change requires userSlug/targetSlug and data.orgSlug.',
        }
      }
      const user = await em.getRepository(User).findOne({
        where: { slug },
        relations: ['org'],
      })
      if (user == null) return { ok: false, detail: 'User not found.' }
      const orgsLeftWithoutAdmin: string[] = []
      if (user.isAdmin && user.org != null && user.org.type !== PLATFORM_ORG_TYPE_CODE) {
        const others = await countOtherActiveAdminsInOrg(em, user.orgId, user.id)
        if (others === 0) orgsLeftWithoutAdmin.push(user.org.slug)
      }
      const warnings: string[] = []
      if (orgsLeftWithoutAdmin.length > 0) {
        warnings.push(
          `Moving this user's home org leaves ${orgsLeftWithoutAdmin.join(', ')} with no active admin.`,
        )
      }
      const body = { ...data, orgSlug: targetHomeOrgSlug }
      const fp = canonicalSha256({
        slug: user.slug,
        orgId: user.orgId,
        isAdmin: user.isAdmin,
        isProvider: user.isProvider,
        updatedAt: user.updatedAt.toISOString(),
      })
      return {
        ok: true,
        plan: {
          targetSlug: user.slug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256(body),
          method: 'PUT',
          path: `/api/users/${user.slug}/home-org`,
          body,
          omitOrgContext: true,
          summary: {
            userSlug: user.slug,
            fromOrgSlug: user.org?.slug ?? '',
            toOrgSlug: targetHomeOrgSlug,
            orgsLeftWithoutAdmin,
          },
          warnings,
        },
      }
    }

    case 'user_grant_practice_wide': {
      const targetOrgSlug = args.targetOrgSlug ?? args.targetSlug ?? ctx.xOrgContext ?? ''
      if (targetOrgSlug.length === 0) {
        return { ok: false, detail: 'user_grant_practice_wide requires targetOrgSlug.' }
      }
      const org = await em.getRepository(Org).findOne({ where: { slug: targetOrgSlug } })
      if (org == null) return { ok: false, detail: 'Organization not found.' }
      const restricted = await em.getRepository(UserOrgMembership).find({
        where: { orgId: org.id, deactivatedAt: IsNull() },
        relations: ['user'],
        order: { userId: 'ASC' },
      })
      const toUpgrade = restricted.filter((m) => m.nonclinicalScope !== 1)
      const fp = canonicalSha256({
        orgSlug: org.slug,
        memberships: toUpgrade.map((m) => ({ userId: m.userId, scope: m.nonclinicalScope })),
      })
      return {
        ok: true,
        plan: {
          targetSlug: org.slug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256({ grantPracticeWide: org.slug }),
          method: 'POST',
          path: '/api/users/grant-practice-wide',
          body: {},
          summary: {
            orgSlug: org.slug,
            membershipsToUpgradeCount: toUpgrade.length,
            membershipsToUpgrade: toUpgrade.map((m) => ({
              userSlug: m.user?.slug ?? '',
              beforeScope: NONCLINICAL_SCOPE_BY_CODE.get(m.nonclinicalScope)?.key ?? 'none',
              afterScope: 'practice',
            })),
          },
          warnings: [
            `Grants practice-wide non-clinical access to ${toUpgrade.length} membership(s) in ${org.slug}.`,
          ],
        },
      }
    }

    case 'user_membership_remove': {
      const userSlug = args.userSlug ?? args.targetSlug
      const targetOrgSlug = args.targetOrgSlug
      if (userSlug == null || targetOrgSlug == null) {
        return {
          ok: false,
          detail: 'user_membership_remove requires userSlug and targetOrgSlug.',
        }
      }
      if (ctx.outerPrincipal == null || ctx.dataSource == null) {
        return { ok: false, detail: 'Access denied.', forbidden: true }
      }
      const callerIsOp = isOperator(ctx.outerPrincipal)
      const actingPrincipal = callerIsOp ? ctx.outerPrincipal : await resolveActingPrincipal(ctx)
      if (actingPrincipal == null) {
        return { ok: false, detail: 'Access denied.', forbidden: true }
      }
      const visibleOrgIds = callerIsOp
        ? null
        : await visibleOrgIdsForAccessAdmin(ctx.dataSource, actingPrincipal)
      if (
        visibleOrgIds != null &&
        !(await callerHasEffectiveFeature(ctx, 'org-admin.users.manage'))
      ) {
        return { ok: false, detail: 'Access denied.', forbidden: true }
      }
      const [user, org] = await Promise.all([
        em.getRepository(User).findOne({ where: { slug: userSlug } }),
        em.getRepository(Org).findOne({ where: { slug: targetOrgSlug } }),
      ])
      if (user == null || org == null) {
        return { ok: false, detail: 'User or organization not found.' }
      }
      if (visibleOrgIds != null && !visibleOrgIds.includes(org.id)) {
        return { ok: false, detail: 'Access denied.', forbidden: true }
      }
      const membership = await em.getRepository(UserOrgMembership).findOne({
        where: { userId: user.id, orgId: org.id, deactivatedAt: IsNull() },
      })
      if (membership == null) return { ok: false, detail: 'Active membership not found.' }
      const assignments = await em.getRepository(UserFeatureAssignment).find({
        where: { userId: user.id, orgId: org.id, revokedAt: IsNull() },
        order: { id: 'ASC' },
      })
      const warnings: string[] = [
        'If this organization is the user’s active session org, strict active-org enforcement (QVR-166) will block requests in that org until they switch.',
      ]
      let leavesCustomerOrgWithoutAdmin = false
      if (membership.isAdmin && org.type !== PLATFORM_ORG_TYPE_CODE) {
        const others = await countOtherActiveAdminsInOrg(em, org.id, user.id)
        if (others === 0) {
          leavesCustomerOrgWithoutAdmin = true
          warnings.push(
            `Removing this membership leaves customer org ${org.slug} with no active admin.`,
          )
        }
      }
      const fp = canonicalSha256({
        userSlug: user.slug,
        orgSlug: org.slug,
        userId: membership.userId,
        orgId: membership.orgId,
        isAdmin: membership.isAdmin,
        isProvider: membership.isProvider,
        nonclinicalScope: membership.nonclinicalScope,
        assignments: assignments.map((a) => a.slug),
      })
      return {
        ok: true,
        plan: {
          targetSlug: `${user.slug}:${org.slug}`.slice(0, 24),
          stateFingerprint: fp,
          payloadHash: canonicalSha256({
            removeMembership: { userSlug: user.slug, orgSlug: org.slug },
          }),
          method: 'DELETE',
          path: `/api/users/${user.slug}/memberships/${org.slug}`,
          summary: {
            userSlug: user.slug,
            orgSlug: org.slug,
            leavesCustomerOrgWithoutAdmin,
            prunedFeatureAssignments: assignments.map((a) => ({
              assignmentSlug: a.slug,
              featureKey: a.featureKey,
            })),
          },
          warnings,
        },
      }
    }

    case 'feature_defaults_save': {
      // AC18: Read full current defaults and apply targeted patches via shared `@quiver/types` builder
      // so both Network and practice-group role sets AND unchanged Platform rows are preserved.
      const dbRows = await em.getRepository(FeatureDefault).find({
        order: { orgType: 'ASC', roleKey: 'ASC', featureKey: 'ASC' },
      })
      const existingPayload: FeatureAccessDefaultsPayload = {
        featureDefaults: dbRows.map((r) => ({
          orgType: r.orgType,
          roleKey: r.roleKey,
          featureKey: r.featureKey,
          enabled: r.enabled,
        })),
      }
      const rawUpdates = Array.isArray(data.updates)
        ? data.updates
        : Array.isArray(data.featureDefaults)
          ? data.featureDefaults
          : null
      if (rawUpdates == null || rawUpdates.length === 0) {
        return {
          ok: false,
          detail:
            'feature_defaults_save requires data.updates (array of { orgType, roleKey, featureKey, enabled }).',
        }
      }
      const patches: FeatureDefaultCellPatch[] = []
      for (const item of rawUpdates) {
        if (!isRecord(item)) return { ok: false, detail: 'Invalid feature default update entry.' }
        if (
          typeof item.orgType !== 'number' ||
          typeof item.roleKey !== 'string' ||
          typeof item.featureKey !== 'string' ||
          typeof item.enabled !== 'boolean'
        ) {
          return {
            ok: false,
            detail:
              'Each update must specify orgType (number), roleKey, featureKey, and enabled (boolean).',
          }
        }
        patches.push({
          orgType: item.orgType,
          roleKey: item.roleKey,
          featureKey: item.featureKey,
          enabled: item.enabled,
        })
      }
      const fullPayload = applyFeatureDefaultPatches(existingPayload, patches)
      const fp = canonicalSha256(existingPayload.featureDefaults)
      return {
        ok: true,
        plan: {
          targetSlug: 'defaults',
          stateFingerprint: fp,
          payloadHash: canonicalSha256(fullPayload),
          method: 'PUT',
          path: '/api/internal/feature-access/defaults',
          body: fullPayload,
          omitOrgContext: true,
          summary: {
            patchedCellsCount: patches.length,
            patchedCells: patches,
            totalRowsInSave: fullPayload.featureDefaults.length,
          },
          warnings: [
            'Preserves untouched Network, practice-group, and Platform default rows. Platform defaults cannot be modified by an assistant.',
          ],
        },
      }
    }

    case 'feature_apply_template': {
      const rawOrgSlugs = Array.isArray(data.orgSlugs)
        ? data.orgSlugs.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : []
      const orgSlugs = [...new Set(rawOrgSlugs.map((s) => s.trim()))]
      if (orgSlugs.length === 0) {
        return {
          ok: false,
          detail: 'feature_apply_template requires data.orgSlugs (non-empty array of org slugs).',
        }
      }
      const qs = encodeQuery({ orgSlugs: orgSlugs.join(',') })
      const previewGet = await composeAdminGet(
        ctx,
        `/api/internal/feature-access/apply-template${qs}`,
        { omitOrgContext: true },
      )
      if (!previewGet.ok) {
        return { ok: false, detail: 'Unable to load apply-template preview.' }
      }
      const body = { orgSlugs }
      const fp = canonicalSha256(previewGet.result.body)
      const targetSlug =
        orgSlugs.length === 1 ? orgSlugs[0]! : canonicalSha256(orgSlugs).slice(0, 24)
      return {
        ok: true,
        plan: {
          targetSlug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256(body),
          method: 'POST',
          path: '/api/internal/feature-access/apply-template',
          body,
          omitOrgContext: true,
          summary: isRecord(previewGet.result.body)
            ? (projectApplyTemplatePreview(previewGet.result.body) as unknown as Record<
                string,
                unknown
              >)
            : {},
          warnings: [
            'Applies the current role-feature template to every matching organization, replacing per-org overrides.',
          ],
        },
      }
    }

    case 'location_deactivate': {
      const slug = args.locationSlug ?? args.targetSlug
      if (slug == null) return { ok: false, detail: 'location_deactivate requires targetSlug.' }
      if (!(await callerHasEffectiveFeature(ctx, 'org-admin.locations.manage'))) {
        return { ok: false, detail: 'Access denied.', forbidden: true }
      }
      const loc = await em.getRepository(Location).findOne({
        where: { slug, orgId: ctx.effectiveActingOrgId },
      })
      if (loc == null) return { ok: false, detail: 'Location not found.' }
      const fp = canonicalSha256({
        slug: loc.slug,
        updatedAt: loc.updatedAt.toISOString(),
        deactivatedAt: loc.deactivatedAt?.toISOString() ?? null,
      })
      return {
        ok: true,
        plan: {
          targetSlug: loc.slug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256({ deactivateLocation: loc.slug }),
          method: 'DELETE',
          path: `/api/locations/${loc.slug}`,
          summary: { locationSlug: loc.slug, name: loc.name },
          warnings: ['Soft-deletes the location and removes it from active operational rosters.'],
        },
      }
    }

    case 'operating_unit_deactivate': {
      const slug = args.targetSlug
      if (slug == null) {
        return { ok: false, detail: 'operating_unit_deactivate requires targetSlug.' }
      }
      if (!(await callerHasEffectiveFeature(ctx, 'operational.facilities.manage'))) {
        return { ok: false, detail: 'Access denied.', forbidden: true }
      }
      const unit = await em.getRepository(OperatingUnit).findOne({
        where: { slug, orgId: ctx.effectiveActingOrgId },
      })
      if (unit == null) return { ok: false, detail: 'Operating unit not found.' }
      const fp = canonicalSha256({
        slug: unit.slug,
        updatedAt: unit.updatedAt.toISOString(),
        deactivatedAt: unit.deactivatedAt?.toISOString() ?? null,
      })
      return {
        ok: true,
        plan: {
          targetSlug: unit.slug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256({ deactivateOperatingUnit: unit.slug }),
          method: 'DELETE',
          path: `/api/operating-units/${unit.slug}`,
          summary: { operatingUnitSlug: unit.slug, name: unit.name },
          warnings: ['Soft-deletes the operating unit.'],
        },
      }
    }

    case 'rpt_suggestions_apply': {
      const suggestionsGet = await composeAdminGet(ctx, '/api/rpt/provider-assignments/suggestions')
      if (!suggestionsGet.ok) {
        return { ok: false, detail: 'Unable to load provider assignment suggestions.' }
      }
      const rawBody = isRecord(suggestionsGet.result.body) ? suggestionsGet.result.body : {}
      const rawList = Array.isArray(rawBody.suggestions) ? rawBody.suggestions : []
      const fp = canonicalSha256(suggestionsGet.result.body)
      return {
        ok: true,
        plan: {
          targetSlug: ctx.xOrgContext ?? 'default',
          stateFingerprint: fp,
          payloadHash: canonicalSha256(data),
          method: 'POST',
          path: '/api/rpt/provider-assignments/suggestions/apply',
          body: data,
          summary: {
            suggestionCount: rawList.length,
          },
          warnings: ['Applies suggested provider-location assignments for the organization.'],
        },
      }
    }

    case 'rpt_monthly_hours_recompute': {
      if (!(await callerHasEffectiveFeature(ctx, 'org-admin.locations.manage'))) {
        return { ok: false, detail: 'Access denied.', forbidden: true }
      }
      const fp = canonicalSha256({ orgId: ctx.effectiveActingOrgId, recompute: true })
      return {
        ok: true,
        plan: {
          targetSlug: ctx.xOrgContext ?? 'default',
          stateFingerprint: fp,
          payloadHash: canonicalSha256(data),
          method: 'POST',
          path: '/api/rpt/location-monthly-hours/recompute',
          body: data,
          summary: { scope: data },
          warnings: ['Recomputes location monthly provider hours from active assignments.'],
        },
      }
    }

    case 'ehr_full_resync': {
      const slug = args.targetOrgSlug ?? args.targetSlug
      if (slug == null) return { ok: false, detail: 'ehr_full_resync requires targetOrgSlug.' }
      const org = await em.getRepository(Org).findOne({ where: { slug } })
      if (org == null) return { ok: false, detail: 'Organization not found.' }
      const conn = await em.getRepository(OrgEhrConnection).findOne({ where: { orgId: org.id } })
      const fp = canonicalSha256({
        orgSlug: org.slug,
        pendingFullResyncAt: conn?.pendingFullResyncAt?.toISOString() ?? null,
        updatedAt: conn?.updatedAt?.toISOString() ?? null,
      })
      return {
        ok: true,
        plan: {
          targetSlug: org.slug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256(data),
          method: 'PATCH',
          path: `/api/orgs/${org.slug}/ehr-connection/full-resync`,
          body: data,
          omitOrgContext: true,
          summary: {
            orgSlug: org.slug,
            beforePendingFullResync: conn?.pendingFullResyncAt != null,
            after: data,
          },
          warnings: ['Queues or clears a full historical EHR resync on the next harvest run.'],
        },
      }
    }

    case 'vcp_precompute': {
      if (isPreviewPhase) {
        const dryRes = await runAdminWrite(ctx, {
          tool: 'preview_admin_change',
          resource: 'vcp_precompute',
          writeOp: 'action',
          method: 'POST',
          path: '/api/operator/background-work/vcp-precompute',
          body: { ...data, dryRun: true },
          omitOrgContext: true,
        })
        if (
          dryRes.outcome.kind !== 'result' ||
          dryRes.outcome.isError ||
          !isRecord(dryRes.rawBody)
        ) {
          return { ok: false, detail: 'VCP precompute dry-run preview failed.' }
        }
        const receiptSlug =
          typeof dryRes.rawBody.receiptSlug === 'string' ? dryRes.rawBody.receiptSlug : ''
        if (receiptSlug.length === 0) {
          return { ok: false, detail: 'VCP precompute dry-run did not return a receiptSlug.' }
        }
        const applyBody = { ...data, dryRun: false, receiptSlug }
        return {
          ok: true,
          plan: {
            targetSlug: receiptSlug,
            stateFingerprint: canonicalSha256({ receiptSlug }),
            payloadHash: canonicalSha256(applyBody),
            method: 'POST',
            path: '/api/operator/background-work/vcp-precompute',
            body: applyBody,
            omitOrgContext: true,
            summary: dryRes.rawBody,
            warnings: ['Enqueues a VCP precompute snapshot using the dry-run receiptSlug.'],
            applyHint: { receiptSlug },
          },
        }
      }
      const receiptSlug = typeof data.receiptSlug === 'string' ? data.receiptSlug : args.targetSlug
      if (receiptSlug == null || receiptSlug.length === 0) {
        return { ok: false, detail: 'vcp_precompute apply requires data.receiptSlug.' }
      }
      const applyBody = { ...data, dryRun: false, receiptSlug }
      return {
        ok: true,
        plan: {
          targetSlug: receiptSlug,
          stateFingerprint: canonicalSha256({ receiptSlug }),
          payloadHash: canonicalSha256(applyBody),
          method: 'POST',
          path: '/api/operator/background-work/vcp-precompute',
          body: applyBody,
          omitOrgContext: true,
          summary: { receiptSlug },
          warnings: [],
        },
      }
    }

    case 'location_ehr_link_attach': {
      const orgSlug = args.targetOrgSlug ?? args.targetSlug
      const locSlug = args.locationSlug
      if (orgSlug == null || locSlug == null) {
        return {
          ok: false,
          detail: 'location_ehr_link_attach requires targetOrgSlug and locationSlug.',
        }
      }
      const loc = await em.getRepository(Location).findOne({ where: { slug: locSlug } })
      if (loc == null) return { ok: false, detail: 'Location not found.' }
      const existingLinks = await em.getRepository(LocationEhrLink).find({
        where: { locationId: loc.id },
        order: { id: 'ASC' },
      })
      const fp = canonicalSha256({
        locSlug: loc.slug,
        links: existingLinks.map((l) => ({ slug: l.slug, isCdrPrimary: l.isCdrPrimary })),
      })
      return {
        ok: true,
        plan: {
          targetSlug: loc.slug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256(data),
          method: 'POST',
          path: `/api/orgs/${orgSlug}/locations/${locSlug}/ehr-links`,
          body: data,
          omitOrgContext: true,
          summary: { orgSlug, locationSlug: locSlug, existingLinkCount: existingLinks.length },
          warnings: ['Attaches an EHR clinic link to this Quiver location.'],
        },
      }
    }

    case 'location_ehr_link_set_primary': {
      const orgSlug = args.targetOrgSlug ?? args.targetSlug
      const locSlug = args.locationSlug
      const linkSlug = args.linkSlug
      if (orgSlug == null || locSlug == null || linkSlug == null) {
        return {
          ok: false,
          detail:
            'location_ehr_link_set_primary requires targetOrgSlug, locationSlug, and linkSlug.',
        }
      }
      const loc = await em.getRepository(Location).findOne({ where: { slug: locSlug } })
      if (loc == null) return { ok: false, detail: 'Location not found.' }
      const existingLinks = await em.getRepository(LocationEhrLink).find({
        where: { locationId: loc.id },
        order: { id: 'ASC' },
      })
      const currentPrimary = existingLinks.find((l) => l.isCdrPrimary)?.slug ?? null
      const fp = canonicalSha256({
        locSlug: loc.slug,
        currentPrimary,
        links: existingLinks.map((l) => l.slug),
      })
      return {
        ok: true,
        plan: {
          targetSlug: linkSlug,
          stateFingerprint: fp,
          payloadHash: canonicalSha256({ setPrimary: linkSlug }),
          method: 'PATCH',
          path: `/api/orgs/${orgSlug}/locations/${locSlug}/ehr-links/${linkSlug}/cdr-primary`,
          body: data,
          omitOrgContext: true,
          summary: {
            orgSlug,
            locationSlug: locSlug,
            previousPrimaryLinkSlug: currentPrimary,
            nextPrimaryLinkSlug: linkSlug,
          },
          warnings: ['Changes the primary CDR clinic link for this location.'],
        },
      }
    }

    case 'auth_domain_membership_remove': {
      const adSlug = args.authDomainSlug ?? args.targetSlug
      const orgSlug = args.targetOrgSlug
      if (adSlug == null || orgSlug == null) {
        return {
          ok: false,
          detail: 'auth_domain_membership_remove requires authDomainSlug and targetOrgSlug.',
        }
      }
      const [ad, org] = await Promise.all([
        em.getRepository(AuthDomain).findOne({ where: { slug: adSlug } }),
        em.getRepository(Org).findOne({ where: { slug: orgSlug } }),
      ])
      if (ad == null || org == null) {
        return { ok: false, detail: 'Auth domain or organization not found.' }
      }
      const link = await em.getRepository(AuthDomainOrgMembership).findOne({
        where: { authDomainId: ad.id, orgId: org.id },
      })
      if (link == null) return { ok: false, detail: 'Auth domain membership not found.' }
      const fp = canonicalSha256({
        adSlug: ad.slug,
        orgSlug: org.slug,
        jitEnabled: link.jitEnabled,
        isPrimaryForJit: link.isPrimaryForJit,
      })
      return {
        ok: true,
        plan: {
          targetSlug: `${ad.slug}:${org.slug}`.slice(0, 24),
          stateFingerprint: fp,
          payloadHash: canonicalSha256({ removeAuthDomainMembership: { adSlug, orgSlug } }),
          method: 'DELETE',
          path: `/api/auth-domains/${ad.slug}/memberships/${org.slug}`,
          omitOrgContext: true,
          summary: {
            authDomainSlug: ad.slug,
            domain: ad.domain,
            orgSlug: org.slug,
            wasJitEnabled: link.jitEnabled,
            wasPrimaryForJit: link.isPrimaryForJit,
          },
          warnings: [
            'Removes the organization from this auth domain. Users at that domain can no longer JIT-provision into this organization.',
          ],
        },
      }
    }
  }
}

// ---------------------------------------------------------------------------
// preview_admin_change (R9, R10, AC10)
// ---------------------------------------------------------------------------

export const PREVIEW_ADMIN_CHANGE_DESCRIPTION =
  'Preview a high-impact administrative change and issue a 5-minute single-use confirmToken bound to live state and payload. Also supports informational non-token previews for org_from_scenario and org_reactivate.'

export const previewAdminChangeInputSchema = z
  .object({
    kind: z.enum(ALL_PREVIEW_KINDS),
    orgSlug: SLUG.optional(),
    targetSlug: SLUG.optional(),
    targetOrgSlug: SLUG.optional(),
    userSlug: SLUG.optional(),
    locationSlug: SLUG.optional(),
    linkSlug: SLUG.optional(),
    authDomainSlug: SLUG.optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()

export async function executePreviewAdminChange(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = previewAdminChangeInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid preview_admin_change arguments.' }
  }
  if (ctx.writeAllowed !== true) {
    return { kind: 'result', body: WRITE_REFUSED, isError: true }
  }
  const d = parsed.data
  if (ctx.dataSource == null || ctx.outerPrincipal == null) return { kind: 'internal' }

  if (OPERATOR_ONLY_PREVIEW_KINDS.has(d.kind) && !isOperator(ctx.outerPrincipal)) {
    return { kind: 'result', body: CROSS_ORG_DENIED_TOOL_BODY, isError: true }
  }

  // Informational non-token preview kinds (R9)
  if (d.kind === 'org_from_scenario') {
    const validated = createOrgFromScenarioRequestSchema.safeParse(d.data ?? {})
    if (!validated.success) {
      return { kind: 'invalid', detail: 'Invalid org_from_scenario data.' }
    }
    try {
      const preview = await previewOrgFromScenario(ctx.dataSource, validated.data)
      return {
        kind: 'result',
        isError: false,
        body: projectAdminPreviewResult({
          kind: 'org_from_scenario',
          targetSlug: validated.data.org.name,
          orgSlug: null,
          confirmRequired: false,
          confirmToken: null,
          expiresAt: null,
          summary: `Previewed scenario ${preview.scenarioId} for ${preview.primary.name}.`,
          warnings: [],
          effects: projectOrgFromScenarioPreview(preview as unknown as Record<string, unknown>),
        }),
      }
    } catch (err) {
      if (err instanceof OrgFromScenarioError) {
        return { kind: 'invalid', detail: err.detail }
      }
      throw err
    }
  }

  if (d.kind === 'org_reactivate') {
    const slug = d.targetSlug ?? d.targetOrgSlug
    if (slug == null) return { kind: 'invalid', detail: 'org_reactivate requires targetSlug.' }
    const org = await ctx.dataSource.getRepository(Org).findOne({ where: { slug } })
    if (org == null) return { kind: 'invalid', detail: 'Organization not found.' }
    return {
      kind: 'result',
      isError: false,
      body: projectAdminPreviewResult({
        kind: 'org_reactivate',
        targetSlug: org.slug,
        orgSlug: org.slug,
        confirmRequired: false,
        confirmToken: null,
        expiresAt: null,
        summary: `Previewed reactivation for ${org.name} (${org.slug}).`,
        warnings: [
          'Reactivating restores the organization record only. Previously pruned relationship edges, group memberships, and per-person feature assignments do not return automatically.',
        ],
        effects: {
          orgSlug: org.slug,
          orgName: org.name,
          currentlyDeactivated: org.deactivatedAt != null,
          deactivatedAt: org.deactivatedAt?.toISOString() ?? null,
        },
      }),
    }
  }

  // Confirm-tier preview kinds
  if (ctx.confirmTokens == null || ctx.homeUserId == null || ctx.grantId == null) {
    return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
  }
  const built = await buildConfirmPlan(ctx, ctx.dataSource.manager, d.kind, d, true)
  if (!built.ok) {
    if (built.forbidden === true) {
      return { kind: 'result', body: CROSS_ORG_DENIED_TOOL_BODY, isError: true }
    }
    return { kind: 'invalid', detail: built.detail }
  }
  const { plan } = built
  const issued = await ctx.confirmTokens.issue({
    userId: ctx.homeUserId,
    grantId: ctx.grantId,
    actingOrgId: ctx.effectiveActingOrgId,
    kind: d.kind,
    targetSlug: plan.targetSlug,
    stateFingerprint: plan.stateFingerprint,
    payloadHash: plan.payloadHash,
  })
  if (issued.kind !== 'issued') {
    return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
  }
  await ctx.audit?.({
    mcpTool: 'preview_admin_change',
    confirmKind: d.kind,
    targetSlug: plan.targetSlug,
  })
  const expiresAt = new Date(Date.now() + 300_000).toISOString()
  return {
    kind: 'result',
    isError: false,
    body: projectAdminPreviewResult({
      kind: d.kind,
      targetSlug: plan.targetSlug,
      orgSlug: ctx.xOrgContext ?? ctx.outerPrincipal?.effectiveOrgSlug ?? null,
      confirmRequired: true,
      confirmToken: issued.token,
      expiresAt,
      summary: `Previewed ${d.kind} on ${plan.targetSlug}.`,
      warnings: plan.warnings,
      effects: {
        ...plan.summary,
        ...(plan.applyHint != null ? { applyHint: plan.applyHint } : {}),
      },
    }),
  }
}

// ---------------------------------------------------------------------------
// apply_admin_change (R9, R10, R14, R15, AC10, AC11, AC18)
// ---------------------------------------------------------------------------

export const APPLY_ADMIN_CHANGE_DESCRIPTION =
  'Apply a confirmed high-impact administrative change using the single-use confirmToken issued by preview_admin_change. Charges 1 slot on the shared hourly confirmed-change cap and 1 write-bucket slot.'

export const applyAdminChangeInputSchema = z
  .object({
    kind: z.enum(CONFIRM_CHANGE_KINDS),
    confirmToken: z.string().trim().min(16).max(128),
    orgSlug: SLUG.optional(),
    targetSlug: SLUG.optional(),
    targetOrgSlug: SLUG.optional(),
    userSlug: SLUG.optional(),
    locationSlug: SLUG.optional(),
    linkSlug: SLUG.optional(),
    authDomainSlug: SLUG.optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()

export async function executeApplyAdminChange(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = applyAdminChangeInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: 'Invalid apply_admin_change arguments.' }
  }
  if (ctx.writeAllowed !== true) {
    return { kind: 'result', body: WRITE_REFUSED, isError: true }
  }
  if (
    ctx.dataSource == null ||
    ctx.outerPrincipal == null ||
    ctx.confirmTokens == null ||
    ctx.limiter == null ||
    ctx.homeUserId == null ||
    ctx.grantId == null ||
    ctx.deactivateHourMax == null
  ) {
    return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
  }
  const d = parsed.data
  if (OPERATOR_ONLY_PREVIEW_KINDS.has(d.kind) && !isOperator(ctx.outerPrincipal)) {
    return { kind: 'result', body: CROSS_ORG_DENIED_TOOL_BODY, isError: true }
  }
  const prePlan = await buildConfirmPlan(ctx, ctx.dataSource.manager, d.kind, d, false)
  if (!prePlan.ok) {
    if (prePlan.forbidden === true) {
      return { kind: 'result', body: CROSS_ORG_DENIED_TOOL_BODY, isError: true }
    }
    return { kind: 'invalid', detail: prePlan.detail }
  }

  let claimedPlan = prePlan.plan
  const claim = await ctx.confirmTokens.claim({
    userId: ctx.homeUserId,
    grantId: ctx.grantId,
    actingOrgId: ctx.effectiveActingOrgId,
    token: d.confirmToken,
    kind: d.kind,
    targetSlug: prePlan.plan.targetSlug,
    payloadHash: prePlan.plan.payloadHash,
    computeLiveFingerprint: async (em) => {
      const live = await buildConfirmPlan(ctx, emOf(ctx.dataSource!, em), d.kind, d, false)
      if (!live.ok) return null
      claimedPlan = live.plan
      return live.plan.stateFingerprint
    },
  })

  // Charge shared hourly cap regardless of valid vs failed claim (matching deactivate_iwms_record).
  const hourAllowed = await chargeDeactivateHour(ctx.limiter, ctx.homeUserId, ctx.deactivateHourMax)
  if (!hourAllowed) return { kind: 'rate_limited' }

  if (claim.kind !== 'claimed') {
    return {
      kind: 'result',
      isError: true,
      body: { ...CONFIRM_REJECTED_BODY, reason: claim.kind },
    }
  }

  const wrote = await chargeMcpWrite(
    ctx.limiter,
    ctx.homeUserId,
    ctx.writePerMinute ?? -1,
    ctx.writePerDay ?? -1,
  )
  if (!wrote) return { kind: 'rate_limited' }

  const { outcome } = await runAdminWrite(ctx, {
    tool: 'apply_admin_change',
    resource: d.kind,
    writeOp: 'confirm',
    method: claimedPlan.method,
    path: claimedPlan.path,
    ...(claimedPlan.body !== undefined ? { body: claimedPlan.body } : {}),
    targetSlug: claimedPlan.targetSlug,
    ...(claimedPlan.omitOrgContext === true ? { omitOrgContext: true } : {}),
    confirmed: {
      stateFingerprint: claim.stateFingerprint,
      payloadHash: claim.payloadHash,
    },
    projectSuccess: (raw) =>
      projectAdminWriteResult({
        ok: true,
        resource: d.kind,
        action: 'apply',
        slug: claimedPlan.targetSlug,
        orgSlug: ctx.xOrgContext ?? ctx.outerPrincipal?.effectiveOrgSlug ?? null,
        actingOrgSource: ctx.actingOrgSource ?? 'default',
        summary: `Applied confirmed ${d.kind} on ${claimedPlan.targetSlug}.`,
        ...(isRecord(raw) ? { data: projectApplyAdminChangeData(raw) } : {}),
      }),
  })
  return outcome
}
