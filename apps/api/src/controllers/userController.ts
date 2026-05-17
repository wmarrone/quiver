import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import type { AuthDomainEligibleOrgsResponse, UserResponse } from '@quiver/types'
import {
  createUserRequestSchema,
  isPracticeOrgTypeCode,
  patchUserRequestSchema,
} from '@quiver/types'
import { Location } from '../entities/Location'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { UserLocation } from '../entities/UserLocation'
import { UserOrgMembership } from '../entities/UserOrgMembership'
import {
  seedMembershipForUser,
  syncMembershipFlagsForOrg,
} from '../services/users/UserOrgMembershipService'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBody, userCreateBodyLegacyKeys, userPatchBodyLegacyKeys } from '../util/zodBody'
import {
  assertEmailMatchesOrgAuthDomain,
  DomainNotAllowedError,
} from '../services/users/DomainMatchValidator'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import { applyPatchFields } from '../util/patch'
import { problems } from '../middleware/problemFactories'
import type { Principal } from '../types/principal'
import { listEligibleOrgsForInviteEmail } from '../services/authDomains/AuthDomainMembershipService'

function parseOptionalBool(v: unknown): boolean | null | 'invalid' {
  if (v == null || v === '') {
    return null
  }
  if (v === 'true' || v === true || v === '1') {
    return true
  }
  if (v === 'false' || v === false || v === '0') {
    return false
  }
  return 'invalid'
}

function parsePositiveInt(v: unknown): number | null | 'invalid' {
  if (v == null || v === '') {
    return null
  }
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) {
    return 'invalid'
  }
  return n
}

async function loadActiveLocationIds(dataSource: DataSource, userId: number): Promise<number[]> {
  const rows = await dataSource
    .getRepository(UserLocation)
    .createQueryBuilder('ul')
    .innerJoin(Location, 'l', 'l.id = ul.locationId AND l.deactivatedAt IS NULL')
    .select('ul.locationId', 'locationId')
    .where('ul.userId = :uid', { uid: userId })
    .getRawMany<{ locationId: number }>()
  return rows.map((r) => r.locationId)
}

async function validateLocationIdsBelongToOrg(
  dataSource: DataSource,
  orgId: number,
  locationIds: readonly number[],
): Promise<boolean> {
  const unique = [...new Set(locationIds)]
  if (unique.length === 0) {
    return true
  }
  const rows = await dataSource.getRepository(Location).find({
    where: { orgId, deactivatedAt: IsNull(), id: In(unique) },
  })
  return rows.length === unique.length
}

async function replaceUserLocations(
  dataSource: DataSource,
  userId: number,
  locationIds: readonly number[],
): Promise<void> {
  await dataSource.transaction(async (em) => {
    await em.delete(UserLocation, { userId })
    for (const locationId of locationIds) {
      await em.insert(UserLocation, { userId, locationId })
    }
  })
}

function userToResponse(u: User, locationIds: number[]): UserResponse {
  return {
    id: u.id,
    slug: u.slug,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    orgId: u.orgId,
    isAdmin: u.isAdmin,
    isProvider: u.isProvider,
    cognitoSub: u.cognitoSub,
    deactivatedAt: u.deactivatedAt != null ? u.deactivatedAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
    locationIds,
  }
}

export function createUserController(dataSource: DataSource): {
  list: RequestHandler
  inviteEligibleOrgs: RequestHandler
  get: RequestHandler
  create: RequestHandler
  update: RequestHandler
  remove: RequestHandler
} {
  return {
    inviteEligibleOrgs: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const emailRaw = typeof req.query.email === 'string' ? req.query.email.trim() : ''
      if (emailRaw.length === 0 || !emailRaw.includes('@')) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'email query is required',
        )
        return
      }
      const orgs = await listEligibleOrgsForInviteEmail(dataSource, emailRaw, p)
      const body: AuthDomainEligibleOrgsResponse = { orgs }
      res.json(body)
    },

    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const orgId = p.effectiveOrgId
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const isAdminFilter = parseOptionalBool(req.query.isAdmin)
      if (isAdminFilter === 'invalid') {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid query',
          'isAdmin must be true or false',
        )
        return
      }
      const locationIdFilter = parsePositiveInt(req.query.locationId)
      if (locationIdFilter === 'invalid') {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid query',
          'locationId must be a positive integer',
        )
        return
      }

      const qb = dataSource
        .getRepository(User)
        .createQueryBuilder('u')
        .innerJoin(
          UserOrgMembership,
          'm',
          'm.userId = u.id AND m.orgId = :orgId AND m.deactivatedAt IS NULL',
          { orgId },
        )
        .orderBy('u.id', 'ASC')

      if (!includeDeactivated) {
        qb.andWhere('u.deactivatedAt IS NULL')
      }
      if (isAdminFilter != null) {
        qb.andWhere('u.isAdmin = :ia', { ia: isAdminFilter })
      }
      if (locationIdFilter != null) {
        qb.innerJoin(UserLocation, 'ul', 'ul.userId = u.id AND ul.locationId = :lid', {
          lid: locationIdFilter,
        })
        qb.innerJoin(Location, 'lf', 'lf.id = ul.locationId AND lf.deactivatedAt IS NULL')
      }

      const users = await qb.getMany()
      const out: UserResponse[] = []
      for (const u of users) {
        const lids = await loadActiveLocationIds(dataSource, u.id)
        out.push(userToResponse(u, lids))
      }
      res.json(out)
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'User', 'format-or-missing')
      if (slugParsed == null) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const u = await dataSource
        .getRepository(User)
        .createQueryBuilder('u')
        .innerJoin(
          UserOrgMembership,
          'm',
          'm.userId = u.id AND m.orgId = :orgId AND m.deactivatedAt IS NULL',
          { orgId: p.effectiveOrgId },
        )
        .where('u.slug = :slug', { slug: slugParsed })
        .getOne()
      if (u == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      if (!includeDeactivated && u.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      const lids = await loadActiveLocationIds(dataSource, u.id)
      res.json(userToResponse(u, lids))
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const orgId = p.effectiveOrgId
      const parsed = parseBody(req.body, createUserRequestSchema, {
        baseLegacyKeys: userCreateBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        await assertEmailMatchesOrgAuthDomain(dataSource, orgId, parsed.value.email)
      } catch (e) {
        if (e instanceof DomainNotAllowedError) {
          problems.domainNotAllowed(res)
          return
        }
        throw e
      }
      if (!(await validateLocationIdsBelongToOrg(dataSource, orgId, parsed.value.locationIds))) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid locations',
          'Each locationId must refer to an active location in this organization.',
        )
        return
      }

      const owningOrg = await dataSource.getRepository(Org).findOne({ where: { id: orgId } })
      if (owningOrg == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      if (parsed.value.isProvider && !isPracticeOrgTypeCode(owningOrg.type)) {
        problems.invalidRole(res)
        return
      }

      const userRepo = dataSource.getRepository(User)
      const u = userRepo.create({
        email: parsed.value.email,
        firstName: 'Pending',
        lastName: 'User',
        orgId,
        isAdmin: parsed.value.isAdmin,
        isProvider: parsed.value.isProvider,
        cognitoSub: null,
        deactivatedAt: null,
        lastLoginAt: null,
      })
      try {
        await dataSource.transaction(async (em) => {
          await em.save(u)
          await seedMembershipForUser(em, u)
          for (const locationId of parsed.value.locationIds) {
            await em.insert(UserLocation, { userId: u.id, locationId })
          }
        })
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          problems.duplicateEmail(res)
          return
        }
        throw e
      }

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'USER_CREATED',
            resourceType: 'user',
            resourceId: u.id,
            details: {
              email: u.email,
              isAdmin: u.isAdmin,
              isProvider: u.isProvider,
              locationIds: parsed.value.locationIds,
            },
          },
          p,
        )
      }
      const lids = await loadActiveLocationIds(dataSource, u.id)
      res.status(201).json(userToResponse(u, lids))
    },

    update: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const orgId = p.effectiveOrgId
      const slugParsed = requireSlugParam(req, res, 'User', 'format-only')
      if (slugParsed == null) {
        return
      }
      const parsed = parseBody(req.body, patchUserRequestSchema, {
        baseLegacyKeys: userPatchBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const u = await dataSource
        .getRepository(User)
        .createQueryBuilder('u')
        .innerJoin(
          UserOrgMembership,
          'm',
          'm.userId = u.id AND m.orgId = :orgId AND m.deactivatedAt IS NULL',
          { orgId },
        )
        .where('u.slug = :slug', { slug: slugParsed })
        .getOne()
      if (u == null || u.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }

      const owningOrg = await dataSource.getRepository(Org).findOne({ where: { id: orgId } })
      if (owningOrg == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      if (parsed.value.isProvider === true && !isPracticeOrgTypeCode(owningOrg.type)) {
        problems.invalidRole(res)
        return
      }

      const changed: string[] = []
      if (parsed.value.email != null && parsed.value.email !== u.email) {
        try {
          await assertEmailMatchesOrgAuthDomain(dataSource, orgId, parsed.value.email)
        } catch (e) {
          if (e instanceof DomainNotAllowedError) {
            problems.domainNotAllowed(res)
            return
          }
          throw e
        }
        u.email = parsed.value.email
        changed.push('email')
      }
      const isDefaultOrgContext = orgId === u.orgId
      if (
        !isDefaultOrgContext &&
        (parsed.value.isAdmin != null || parsed.value.isProvider != null)
      ) {
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Unprocessable',
          'isAdmin/isProvider edits in a non-default org context must use PATCH /api/users/:slug/memberships/:orgSlug',
        )
        return
      }
      applyPatchFields(
        u,
        parsed.value,
        ['firstName', 'lastName', 'isAdmin', 'isProvider'],
        'ifValueChanged',
        changed,
      )
      if (parsed.value.locationIds != null) {
        if (!(await validateLocationIdsBelongToOrg(dataSource, orgId, parsed.value.locationIds))) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid locations',
            'Each locationId must refer to an active location in this organization.',
          )
          return
        }
        await replaceUserLocations(dataSource, u.id, parsed.value.locationIds)
        changed.push('locationIds')
      }

      const roleFieldsChanged = changed.includes('isAdmin') || changed.includes('isProvider')
      try {
        await dataSource.transaction(async (em) => {
          await em.save(u)
          if (roleFieldsChanged) {
            await syncMembershipFlagsForOrg(em, u.id, orgId, u.isAdmin, u.isProvider, u.orgId)
          }
        })
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          problems.duplicateEmail(res)
          return
        }
        throw e
      }

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit && changed.length > 0) {
        await audit.log(
          {
            action: 'USER_UPDATED',
            resourceType: 'user',
            resourceId: u.id,
            details: { changed },
          },
          p,
        )
      }
      const lids = await loadActiveLocationIds(dataSource, u.id)
      res.json(userToResponse(u, lids))
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const orgId = p.effectiveOrgId
      const slugParsed = requireSlugParam(req, res, 'User', 'format-only')
      if (slugParsed == null) {
        return
      }
      const userRepo = dataSource.getRepository(User)
      const u = await dataSource
        .getRepository(User)
        .createQueryBuilder('u')
        .innerJoin(
          UserOrgMembership,
          'm',
          'm.userId = u.id AND m.orgId = :orgId AND m.deactivatedAt IS NULL',
          { orgId },
        )
        .where('u.slug = :slug', { slug: slugParsed })
        .getOne()
      if (u == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      if (u.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      u.deactivatedAt = new Date()
      await userRepo.save(u)
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'USER_DEACTIVATED',
            resourceType: 'user',
            resourceId: u.id,
            details: { slug: u.slug },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
