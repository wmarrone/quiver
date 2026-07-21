import type { Request, RequestHandler, Response } from 'express'
import { IsNull, type DataSource } from 'typeorm'
import type { UserOrgMembershipListResponse, UserOrgMembershipResponse } from '@quiver/types'
import {
  createUserOrgMembershipRequestSchema,
  isPracticeOrgTypeCode,
  patchUserOrgMembershipRequestSchema,
} from '@quiver/types'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { UserOrgMembership } from '../entities/UserOrgMembership'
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

class LastMembershipError extends Error {
  override readonly name = 'LastMembershipError'
}

function auditW(req: Request): AuditLogWriter {
  return (req as Request & { audit: AuditLogWriter }).audit
}

function toResponse(m: UserOrgMembership, org: Org): UserOrgMembershipResponse {
  return {
    orgId: m.orgId,
    orgSlug: org.slug,
    orgName: org.name,
    orgType: org.type,
    isAdmin: m.isAdmin,
    isProvider: m.isProvider,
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

export function createUserOrgMembershipController(dataSource: DataSource): {
  list: RequestHandler
  create: RequestHandler
  patch: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req, res) => {
      const p = requirePrincipal(req)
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
      const memberships = rows
        .map((m) => {
          const org = orgById.get(m.orgId)
          return org != null ? toResponse(m, org) : null
        })
        .filter((r): r is UserOrgMembershipResponse => r != null)
      const body: UserOrgMembershipListResponse = { memberships }
      res.json(body)
    },

    create: async (req, res) => {
      const p = requirePrincipal(req)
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
      if (isProvider && !isPracticeOrgTypeCode(org.type)) {
        problems.invalidRole(res)
        return
      }
      const isReactivation = existing != null
      const saved = await dataSource.transaction(async (em) => {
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
        return em.save(row)
      })
      await auditW(req).log({
        action: isReactivation ? 'MEMBERSHIP_UPDATED' : 'MEMBERSHIP_ADDED',
        resourceType: 'user',
        resourceId: user.id,
        details: {
          userSlug: user.slug,
          orgSlug: org.slug,
          isAdmin,
          isProvider,
          ...(isReactivation ? { reactivated: true } : {}),
        },
      })
      res.status(201).json(toResponse(saved, org))
    },

    patch: async (req, res) => {
      const p = requirePrincipal(req)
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
      if (parsed.value.isAdmin == null && parsed.value.isProvider == null) {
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
      const row = await dataSource.getRepository(UserOrgMembership).findOne({
        where: { userId: user.id, orgId: org.id, deactivatedAt: IsNull() },
      })
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Membership not found')
        return
      }
      if (parsed.value.isProvider === true && !isPracticeOrgTypeCode(org.type)) {
        problems.invalidRole(res)
        return
      }
      const changed: string[] = []
      if (parsed.value.isAdmin != null && parsed.value.isAdmin !== row.isAdmin) {
        row.isAdmin = parsed.value.isAdmin
        changed.push('isAdmin')
      }
      if (parsed.value.isProvider != null && parsed.value.isProvider !== row.isProvider) {
        row.isProvider = parsed.value.isProvider
        changed.push('isProvider')
      }
      if (changed.length === 0) {
        res.json(toResponse(row, org))
        return
      }
      await dataSource.transaction(async (em) => {
        await em.save(row)
        if (org.id === user.orgId) {
          await em.getRepository(User).update(
            { id: user.id },
            {
              isAdmin: row.isAdmin,
              isProvider: row.isProvider,
            },
          )
        }
      })
      await auditW(req).log({
        action: 'MEMBERSHIP_UPDATED',
        resourceType: 'user',
        resourceId: user.id,
        details: { userSlug: user.slug, orgSlug: org.slug, changed },
      })
      res.json(toResponse(row, org))
    },

    remove: async (req, res) => {
      const p = requirePrincipal(req)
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
      const row = await dataSource.getRepository(UserOrgMembership).findOne({
        where: { userId: user.id, orgId: org.id, deactivatedAt: IsNull() },
      })
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Membership not found')
        return
      }
      try {
        await dataSource.transaction(async (em) => {
          const activeCount = await em.getRepository(UserOrgMembership).count({
            where: { userId: user.id, deactivatedAt: IsNull() },
          })
          if (activeCount <= 1) {
            throw new LastMembershipError()
          }
          row.deactivatedAt = new Date()
          await em.getRepository(UserOrgMembership).save(row)
        })
      } catch (e) {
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
      await auditW(req).log({
        action: 'MEMBERSHIP_REMOVED',
        resourceType: 'user',
        resourceId: user.id,
        details: { userSlug: user.slug, orgSlug: org.slug },
      })
      res.status(204).send()
    },
  }
}
