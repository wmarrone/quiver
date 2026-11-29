import type { Request, RequestHandler, Response } from 'express'
import { IsNull, type DataSource } from 'typeorm'
import type { UserOrgMembershipListResponse, UserOrgMembershipResponse } from '@quiver/types'
import {
  createUserOrgMembershipRequestSchema,
  orgUsesNonclinicalGrants,
  orgUsesPracticeRoles,
  patchUserOrgMembershipRequestSchema,
  PLATFORM_ORG_TYPE_CODE,
} from '@quiver/types'
import {
  assertNotLastActivePlatformAdmin,
  assertNotSelfDeactivateOrDemote,
  canAdministerTargetOrg,
  LastPlatformAdminError,
  SelfActionForbiddenError,
} from '../services/authz/userSafetyGuards'
import {
  revokeUserAssistantGrantsInTx,
  type RevokedGrantSummary,
} from '../services/assistant/revokeUserAssistantGrants'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { UserOrgMembership } from '../entities/UserOrgMembership'
import { UserOperatingUnitGrant } from '../entities/UserOperatingUnitGrant'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { problems } from '../middleware/problemFactories'
import { parseBody } from '../util/zodBody'
import { requirePrincipal } from '../util/principal'
import { parseResourceSlugParam, requireSlugParam } from '../util/resourceSlug'
import {
  assertEmailMatchesOrgAuthDomain,
  DomainNotAllowedError,
} from '../services/users/DomainMatchValidator'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import {
  emitPrunedFeatureAssignmentAudits,
  revokeActiveFeatureAssignmentsForMembership,
  type PrunedFeatureAssignmentAudit,
} from '../services/featureAccess/pruneFeatureAssignments'
import { assertOperationalWriteAllowed } from '../services/authz/investorOriginWrite'
import { assertNonclinicalAccess } from '../services/authz/resolveNonclinicalScope'
import {
  forbidGrantWrite,
  loadGrantDisplay,
  prepareGrantWrite,
  replaceMembershipGrants,
  sendGrantPrepareFailure,
  subjectIsReadOnlyForCaller,
  type GrantWriteInput,
  type MembershipGrantDisplay,
} from '../services/authz/nonclinicalGrantService'

class LastMembershipError extends Error {
  override readonly name = 'LastMembershipError'
}

function auditW(req: Request): AuditLogWriter {
  return (req as Request & { audit: AuditLogWriter }).audit
}

function toResponse(
  m: UserOrgMembership,
  org: Org,
  grant: MembershipGrantDisplay,
): UserOrgMembershipResponse {
  return {
    orgId: m.orgId,
    orgSlug: org.slug,
    orgName: org.name,
    orgType: org.type,
    isPracticeGroup: org.isPracticeGroup,
    isAdmin: m.isAdmin,
    isProvider: m.isProvider,
    nonclinicalScope: grant.nonclinicalScope,
    operatingUnitSlugs: grant.operatingUnitSlugs,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
    deactivatedAt: m.deactivatedAt != null ? m.deactivatedAt.toISOString() : null,
  }
}

async function loadUserInEffectiveOrg(
  dataSource: DataSource,
  userSlug: string,
  effectiveOrgId: number,
  res: Response,
): Promise<User | null> {
  const row = await dataSource
    .getRepository(User)
    .createQueryBuilder('u')
    .innerJoin(
      UserOrgMembership,
      'm',
      'm.userId = u.id AND m.orgId = :orgId AND m.deactivatedAt IS NULL',
      { orgId: effectiveOrgId },
    )
    .where('u.slug = :slug', { slug: userSlug })
    .getOne()
  if (row == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
    return null
  }
  return row
}

export type UserOrgMembershipControllerDeps = {
  onGrantsRevoked?: (revoked: readonly RevokedGrantSummary[]) => Promise<void>
}

export function createUserOrgMembershipController(
  dataSource: DataSource,
  deps: UserOrgMembershipControllerDeps = {},
): {
  list: RequestHandler
  create: RequestHandler
  patch: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req, res) => {
      const p = requirePrincipal(req)
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const userSlug = requireSlugParam(req, res, 'User', 'format-only')
      if (userSlug == null) {
        return
      }
      const user = await loadUserInEffectiveOrg(dataSource, userSlug, p.effectiveOrgId, res)
      if (user == null) {
        return
      }
      const rows = await dataSource.getRepository(UserOrgMembership).find({
        where: { userId: user.id },
        order: { deactivatedAt: 'ASC', createdAt: 'ASC' },
      })
      const orgIds = [...new Set(rows.map((r) => r.orgId))]
      const orgs =
        orgIds.length === 0
          ? []
          : await dataSource.getRepository(Org).find({ where: orgIds.map((id) => ({ id })) })
      const orgById = new Map(orgs.map((o) => [o.id, o]))
      const memberships: UserOrgMembershipResponse[] = []
      for (const m of rows) {
        const org = orgById.get(m.orgId)
        if (org == null) continue
        const grant = await loadGrantDisplay(dataSource, m.userId, m.orgId)
        memberships.push(toResponse(m, org, grant))
      }
      const body: UserOrgMembershipListResponse = { memberships }
      res.json(body)
    },

    create: async (req, res) => {
      const p = requirePrincipal(req)
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const userSlug = requireSlugParam(req, res, 'User', 'format-only')
      if (userSlug == null) {
        return
      }
      const parsed = parseBody(req.body, createUserOrgMembershipRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const user = await loadUserInEffectiveOrg(dataSource, userSlug, p.effectiveOrgId, res)
      if (user == null) {
        return
      }
      const org = await dataSource
        .getRepository(Org)
        .findOne({ where: { slug: parsed.value.orgSlug, deactivatedAt: IsNull() } })
      if (org == null) {
        problems.orgNotFound(res)
        return
      }
      if (!(await canAdministerTargetOrg(dataSource, p, org.id))) {
        await auditW(req).log({
          action: 'AUTHZ_FORBIDDEN',
          resourceType: 'org',
          resourceId: org.id,
          effectiveOrgId: org.id,
          details: { reason: 'target_org_users_manage_required', orgSlug: org.slug },
        })
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Forbidden',
          'You do not have permission to manage memberships in the target organization.',
        )
        return
      }
      const existing = await dataSource.getRepository(UserOrgMembership).findOne({
        where: { userId: user.id, orgId: org.id },
      })
      if (existing != null && existing.deactivatedAt == null) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Conflict',
          'User already has an active membership in this organization',
        )
        return
      }
      try {
        if (user.email != null) {
          await assertEmailMatchesOrgAuthDomain(dataSource, org.id, user.email)
        }
      } catch (e) {
        if (e instanceof DomainNotAllowedError) {
          problems.domainNotAllowed(res)
          return
        }
        throw e
      }
      const isAdmin = parsed.value.isAdmin ?? false
      const isProvider = parsed.value.isProvider ?? false
      const orgAllowsProvider = orgUsesPracticeRoles(org.type, org.isPracticeGroup)
      const orgUsesGrants = orgUsesNonclinicalGrants(org.type, org.isPracticeGroup)
      if (isProvider && !orgAllowsProvider) {
        problems.invalidRole(res)
        return
      }
      const grantInput: GrantWriteInput = {
        nonclinicalScope: parsed.value.nonclinicalScope ?? 'none',
        operatingUnitSlugs: parsed.value.operatingUnitSlugs ?? [],
      }
      const prepared = await prepareGrantWrite(dataSource, p, org.id, orgUsesGrants, grantInput)
      if (!prepared.ok) {
        await sendGrantPrepareFailure(req, res, p, prepared)
        return
      }
      const isReactivation = existing != null
      const priorGrant = isReactivation ? await loadGrantDisplay(dataSource, user.id, org.id) : null
      const beforeSnapshot = isReactivation
        ? {
            isAdmin: existing.isAdmin,
            isProvider: existing.isProvider,
            nonclinicalScope: priorGrant!.nonclinicalScope,
            operatingUnitSlugs: priorGrant!.operatingUnitSlugs,
          }
        : null
      const savedResult = await dataSource.transaction(async (em) => {
        const repo = em.getRepository(UserOrgMembership)
        let row = existing
        if (row != null) {
          row.deactivatedAt = null
          row.isAdmin = isAdmin
          row.isProvider = isProvider
        } else {
          row = repo.create({
            userId: user.id,
            orgId: org.id,
            isAdmin,
            isProvider,
            deactivatedAt: null,
          })
        }
        const persisted = await em.save(row)
        await replaceMembershipGrants(em, user.id, org.id, prepared.write, prepared.unitIds)
        let revokedGrants: RevokedGrantSummary[] = []
        if (org.type === PLATFORM_ORG_TYPE_CODE && isAdmin) {
          revokedGrants = await revokeUserAssistantGrantsInTx(em, {
            req,
            principal: p,
            targetUserId: user.id,
            targetUserSlug: user.slug,
            reason: 'platform_admin_granted',
          })
        }
        return { persisted, revokedGrants }
      })
      const saved = savedResult.persisted
      if (savedResult.revokedGrants.length > 0 && deps.onGrantsRevoked != null) {
        await deps.onGrantsRevoked(savedResult.revokedGrants)
      }
      await auditW(req).log({
        action: isReactivation ? 'MEMBERSHIP_UPDATED' : 'MEMBERSHIP_ADDED',
        resourceType: 'user',
        resourceId: user.id,
        effectiveOrgId: org.id,
        details: {
          userSlug: user.slug,
          orgSlug: org.slug,
          isAdmin,
          isProvider,
          nonclinicalScope: prepared.write.nonclinicalScope,
          operatingUnitSlugs: prepared.write.operatingUnitSlugs,
          ...(isReactivation
            ? {
                reactivated: true,
                before: beforeSnapshot,
                after: {
                  isAdmin,
                  isProvider,
                  nonclinicalScope: prepared.write.nonclinicalScope,
                  operatingUnitSlugs: prepared.write.operatingUnitSlugs,
                },
              }
            : {}),
        },
      })
      const grant = await loadGrantDisplay(dataSource, saved.userId, saved.orgId)
      res.status(201).json(toResponse(saved, org, grant))
    },

    patch: async (req, res) => {
      const p = requirePrincipal(req)
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const userSlug = requireSlugParam(req, res, 'User', 'format-only')
      if (userSlug == null) {
        return
      }
      const orgSlugParsed = parseResourceSlugParam(req.params['orgSlug'])
      if (orgSlugParsed === 'invalid' || orgSlugParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Organization slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const orgSlug = orgSlugParsed
      const parsed = parseBody(req.body, patchUserOrgMembershipRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const grantFieldsPresent =
        parsed.value.nonclinicalScope != null || parsed.value.operatingUnitSlugs != null
      if (parsed.value.isAdmin == null && parsed.value.isProvider == null && !grantFieldsPresent) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', 'No fields to update')
        return
      }
      const user = await loadUserInEffectiveOrg(dataSource, userSlug, p.effectiveOrgId, res)
      if (user == null) {
        return
      }
      const org = await dataSource
        .getRepository(Org)
        .findOne({ where: { slug: orgSlug, deactivatedAt: IsNull() } })
      if (org == null) {
        problems.orgNotFound(res)
        return
      }
      if (!(await canAdministerTargetOrg(dataSource, p, org.id))) {
        await auditW(req).log({
          action: 'AUTHZ_FORBIDDEN',
          resourceType: 'org',
          resourceId: org.id,
          effectiveOrgId: org.id,
          details: { reason: 'target_org_users_manage_required', orgSlug: org.slug },
        })
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Forbidden',
          'You do not have permission to manage memberships in the target organization.',
        )
        return
      }
      const row = await dataSource.getRepository(UserOrgMembership).findOne({
        where: { userId: user.id, orgId: org.id, deactivatedAt: IsNull() },
      })
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Membership not found')
        return
      }
      if (parsed.value.isAdmin === false && row.isAdmin === true) {
        try {
          assertNotSelfDeactivateOrDemote(p, user.id, 'demote')
        } catch (e) {
          if (e instanceof SelfActionForbiddenError) {
            sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Forbidden', e.message)
            return
          }
          throw e
        }
      }
      const currentGrant = await loadGrantDisplay(dataSource, user.id, org.id)
      if (subjectIsReadOnlyForCaller(p, currentGrant)) {
        if (parsed.value.isAdmin != null || parsed.value.isProvider != null || grantFieldsPresent) {
          await forbidGrantWrite(
            req,
            res,
            p,
            'You cannot change grants or admin flags for a practice-wide user',
          )
          return
        }
      }
      const orgAllowsProvider = orgUsesPracticeRoles(org.type, org.isPracticeGroup)
      const orgUsesGrants = orgUsesNonclinicalGrants(org.type, org.isPracticeGroup)
      if (parsed.value.isProvider === true && !orgAllowsProvider) {
        problems.invalidRole(res)
        return
      }
      let preparedGrant: { write: GrantWriteInput; unitIds: number[] } | null = null
      if (grantFieldsPresent) {
        const desired: GrantWriteInput = {
          nonclinicalScope: parsed.value.nonclinicalScope ?? currentGrant.nonclinicalScope,
          operatingUnitSlugs: parsed.value.operatingUnitSlugs ?? currentGrant.operatingUnitSlugs,
        }
        const prepared = await prepareGrantWrite(dataSource, p, org.id, orgUsesGrants, desired)
        if (!prepared.ok) {
          await sendGrantPrepareFailure(req, res, p, prepared)
          return
        }
        preparedGrant = { write: prepared.write, unitIds: prepared.unitIds }
      }
      const beforeIsAdmin = row.isAdmin
      const beforeIsProvider = row.isProvider
      const changed: string[] = []
      if (parsed.value.isAdmin != null && parsed.value.isAdmin !== row.isAdmin) {
        row.isAdmin = parsed.value.isAdmin
        changed.push('isAdmin')
      }
      if (parsed.value.isProvider != null && parsed.value.isProvider !== row.isProvider) {
        row.isProvider = parsed.value.isProvider
        changed.push('isProvider')
      }
      if (preparedGrant != null) {
        changed.push('nonclinicalScope')
        if (preparedGrant.write.nonclinicalScope === 'units') {
          changed.push('operatingUnitSlugs')
        }
      }
      if (changed.length === 0) {
        res.json(toResponse(row, org, currentGrant))
        return
      }
      const platformAdminChanged =
        org.type === PLATFORM_ORG_TYPE_CODE && beforeIsAdmin !== row.isAdmin
      let revokedGrants: RevokedGrantSummary[] = []
      try {
        await dataSource.transaction(async (em) => {
          if (platformAdminChanged && !row.isAdmin) {
            await assertNotLastActivePlatformAdmin(em, user.id)
          }
          await em.save(row)
          if (
            org.id === user.orgId &&
            (changed.includes('isAdmin') || changed.includes('isProvider'))
          ) {
            await em.getRepository(User).update(
              { id: user.id },
              {
                isAdmin: row.isAdmin,
                isProvider: row.isProvider,
              },
            )
          }
          if (preparedGrant != null) {
            await replaceMembershipGrants(
              em,
              user.id,
              org.id,
              preparedGrant.write,
              preparedGrant.unitIds,
            )
          }
          if (platformAdminChanged) {
            revokedGrants = await revokeUserAssistantGrantsInTx(em, {
              req,
              principal: p,
              targetUserId: user.id,
              targetUserSlug: user.slug,
              reason: row.isAdmin ? 'platform_admin_granted' : 'platform_admin_revoked',
            })
          }
        })
      } catch (e) {
        if (e instanceof LastPlatformAdminError) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Conflict', e.message)
          return
        }
        throw e
      }
      if (revokedGrants.length > 0 && deps.onGrantsRevoked != null) {
        await deps.onGrantsRevoked(revokedGrants)
      }
      const beforeDiff: Record<string, unknown> = {}
      const afterDiff: Record<string, unknown> = {}
      if (changed.includes('isAdmin')) {
        beforeDiff.isAdmin = beforeIsAdmin
        afterDiff.isAdmin = row.isAdmin
      }
      if (changed.includes('isProvider')) {
        beforeDiff.isProvider = beforeIsProvider
        afterDiff.isProvider = row.isProvider
      }
      if (preparedGrant != null) {
        beforeDiff.nonclinicalScope = currentGrant.nonclinicalScope
        afterDiff.nonclinicalScope = preparedGrant.write.nonclinicalScope
        beforeDiff.operatingUnitSlugs = currentGrant.operatingUnitSlugs
        afterDiff.operatingUnitSlugs = preparedGrant.write.operatingUnitSlugs
      }
      await auditW(req).log({
        action: 'MEMBERSHIP_UPDATED',
        resourceType: 'user',
        resourceId: user.id,
        effectiveOrgId: org.id,
        details: {
          userSlug: user.slug,
          orgSlug: org.slug,
          changed,
          before: beforeDiff,
          after: afterDiff,
          ...(preparedGrant != null
            ? {
                nonclinicalScope: preparedGrant.write.nonclinicalScope,
                operatingUnitSlugs: preparedGrant.write.operatingUnitSlugs,
              }
            : {}),
        },
      })
      const grant = await loadGrantDisplay(dataSource, user.id, org.id)
      res.json(toResponse(row, org, grant))
    },

    remove: async (req, res) => {
      const p = requirePrincipal(req)
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const userSlug = requireSlugParam(req, res, 'User', 'format-only')
      if (userSlug == null) {
        return
      }
      const orgSlugParsed = parseResourceSlugParam(req.params['orgSlug'])
      if (orgSlugParsed === 'invalid' || orgSlugParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Organization slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const orgSlug = orgSlugParsed
      const user = await loadUserInEffectiveOrg(dataSource, userSlug, p.effectiveOrgId, res)
      if (user == null) {
        return
      }
      const org = await dataSource
        .getRepository(Org)
        .findOne({ where: { slug: orgSlug, deactivatedAt: IsNull() } })
      if (org == null) {
        problems.orgNotFound(res)
        return
      }
      if (!(await canAdministerTargetOrg(dataSource, p, org.id))) {
        await auditW(req).log({
          action: 'AUTHZ_FORBIDDEN',
          resourceType: 'org',
          resourceId: org.id,
          effectiveOrgId: org.id,
          details: { reason: 'target_org_users_manage_required', orgSlug: org.slug },
        })
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Forbidden',
          'You do not have permission to manage memberships in the target organization.',
        )
        return
      }
      const row = await dataSource.getRepository(UserOrgMembership).findOne({
        where: { userId: user.id, orgId: org.id, deactivatedAt: IsNull() },
      })
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Membership not found')
        return
      }
      if (org.id === user.orgId) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Conflict',
          'Change the user’s home organization before removing this membership.',
        )
        return
      }
      if (row.isAdmin) {
        try {
          assertNotSelfDeactivateOrDemote(p, user.id, 'remove_membership')
        } catch (e) {
          if (e instanceof SelfActionForbiddenError) {
            sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Forbidden', e.message)
            return
          }
          throw e
        }
      }
      const priorGrant = await loadGrantDisplay(dataSource, user.id, org.id)
      const beforeSnapshot = {
        isAdmin: row.isAdmin,
        isProvider: row.isProvider,
        nonclinicalScope: priorGrant.nonclinicalScope,
        operatingUnitSlugs: priorGrant.operatingUnitSlugs,
      }
      let assignmentAudits: PrunedFeatureAssignmentAudit[] = []
      let revokedGrants: RevokedGrantSummary[] = []
      try {
        assignmentAudits = await dataSource.transaction(async (em) => {
          if (org.type === PLATFORM_ORG_TYPE_CODE && row.isAdmin) {
            await assertNotLastActivePlatformAdmin(em, user.id)
          }
          const activeCount = await em.getRepository(UserOrgMembership).count({
            where: { userId: user.id, deactivatedAt: IsNull() },
          })
          if (activeCount <= 1) {
            throw new LastMembershipError()
          }
          row.deactivatedAt = new Date()
          await em.getRepository(UserOrgMembership).save(row)
          await em.getRepository(UserOperatingUnitGrant).delete({ userId: user.id, orgId: org.id })
          if (org.type === PLATFORM_ORG_TYPE_CODE && row.isAdmin) {
            revokedGrants = await revokeUserAssistantGrantsInTx(em, {
              req,
              principal: p,
              targetUserId: user.id,
              targetUserSlug: user.slug,
              reason: 'platform_admin_revoked',
            })
          }
          const revoked = await revokeActiveFeatureAssignmentsForMembership(
            em,
            user.id,
            org.id,
            'membership_removed',
          )
          return revoked.audits
        })
      } catch (e) {
        if (e instanceof LastPlatformAdminError) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Conflict', e.message)
          return
        }
        if (e instanceof LastMembershipError) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Conflict',
            'Cannot remove the user’s only active organization membership',
          )
          return
        }
        throw e
      }
      if (revokedGrants.length > 0 && deps.onGrantsRevoked != null) {
        await deps.onGrantsRevoked(revokedGrants)
      }
      await auditW(req).log({
        action: 'MEMBERSHIP_REMOVED',
        resourceType: 'user',
        resourceId: user.id,
        effectiveOrgId: org.id,
        details: { userSlug: user.slug, orgSlug: org.slug, before: beforeSnapshot },
      })
      await emitPrunedFeatureAssignmentAudits(auditW(req), p, assignmentAudits)
      res.status(204).send()
    },
  }
}
