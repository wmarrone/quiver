import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import type { UserResponse } from '@quiver/types'
import { Location } from '../entities/Location'
import { User } from '../entities/User'
import { UserLocation } from '../entities/UserLocation'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseCreateUserBody, parsePatchUserBody } from '../schemas/users'
import {
  assertEmailMatchesOrgAuthDomain,
  DomainNotAllowedError,
} from '../services/users/DomainMatchValidator'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { parseResourceSlugParam } from '../util/resourceSlug'
import type { Principal } from '../types/principal'

function parseBoolQuery(v: unknown): boolean {
  if (v == null) {
    return false
  }
  if (typeof v === 'string') {
    return v === '1' || v.toLowerCase() === 'true'
  }
  return v === true
}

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

function assertNoOrgIdInBody(req: Request, res: Response): boolean {
  const body = req.body as Record<string, unknown> | null | undefined
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return true
  }
  if ('orgId' in body || 'org_id' in body) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid request',
      'orgId must not appear in the body; organization is taken from context.',
    )
    return false
  }
  return true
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
    cognitoSub: u.cognitoSub,
    deactivatedAt: u.deactivatedAt != null ? u.deactivatedAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
    locationIds,
  }
}

export function createUserController(dataSource: DataSource): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  update: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const p = (req as Request & { principal?: Principal }).principal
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
        .where('u.orgId = :orgId', { orgId })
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
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const slugParsed = parseResourceSlugParam(req.params['slug'])
      if (slugParsed === 'invalid') {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'User slug must be 1–24 alphanumeric characters',
        )
        return
      }
      if (slugParsed == null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid slug', 'User slug is required')
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const u = await dataSource
        .getRepository(User)
        .findOne({ where: { slug: slugParsed, orgId: p.effectiveOrgId } })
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
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const orgId = p.effectiveOrgId
      if (!assertNoOrgIdInBody(req, res)) {
        return
      }
      const parsed = parseCreateUserBody(req.body)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        await assertEmailMatchesOrgAuthDomain(dataSource, orgId, parsed.value.email)
      } catch (e) {
        if (e instanceof DomainNotAllowedError) {
          sendProblem(
            res,
            422,
            PROBLEM_TYPES.domainNotAllowed,
            'Domain not allowed',
            'The email domain is not registered as an active auth domain for this organization.',
          )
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

      const userRepo = dataSource.getRepository(User)
      const u = userRepo.create({
        email: parsed.value.email,
        firstName: 'Pending',
        lastName: 'User',
        orgId,
        isAdmin: parsed.value.isAdmin,
        cognitoSub: null,
        deactivatedAt: null,
        lastLoginAt: null,
      })
      try {
        await dataSource.transaction(async (em) => {
          await em.save(u)
          for (const locationId of parsed.value.locationIds) {
            await em.insert(UserLocation, { userId: u.id, locationId })
          }
        })
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate email',
            'A user with this email already exists.',
          )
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
            details: { email: u.email, isAdmin: u.isAdmin, locationIds: parsed.value.locationIds },
          },
          p,
        )
      }
      const lids = await loadActiveLocationIds(dataSource, u.id)
      res.status(201).json(userToResponse(u, lids))
    },

    update: async (req: Request, res: Response) => {
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const orgId = p.effectiveOrgId
      if (!assertNoOrgIdInBody(req, res)) {
        return
      }
      const slugParsed = parseResourceSlugParam(req.params['slug'])
      if (slugParsed === 'invalid' || slugParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'User slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const parsed = parsePatchUserBody(req.body)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const userRepo = dataSource.getRepository(User)
      const u = await userRepo.findOne({ where: { slug: slugParsed, orgId } })
      if (u == null || u.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }

      const changed: string[] = []
      if (parsed.value.email != null && parsed.value.email !== u.email) {
        try {
          await assertEmailMatchesOrgAuthDomain(dataSource, orgId, parsed.value.email)
        } catch (e) {
          if (e instanceof DomainNotAllowedError) {
            sendProblem(
              res,
              422,
              PROBLEM_TYPES.domainNotAllowed,
              'Domain not allowed',
              'The email domain is not registered as an active auth domain for this organization.',
            )
            return
          }
          throw e
        }
        u.email = parsed.value.email
        changed.push('email')
      }
      if (parsed.value.firstName != null && parsed.value.firstName !== u.firstName) {
        u.firstName = parsed.value.firstName
        changed.push('firstName')
      }
      if (parsed.value.lastName != null && parsed.value.lastName !== u.lastName) {
        u.lastName = parsed.value.lastName
        changed.push('lastName')
      }
      if (parsed.value.isAdmin != null && parsed.value.isAdmin !== u.isAdmin) {
        u.isAdmin = parsed.value.isAdmin
        changed.push('isAdmin')
      }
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

      try {
        await userRepo.save(u)
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate email',
            'A user with this email already exists.',
          )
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
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const orgId = p.effectiveOrgId
      const slugParsed = parseResourceSlugParam(req.params['slug'])
      if (slugParsed === 'invalid' || slugParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'User slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const userRepo = dataSource.getRepository(User)
      const u = await userRepo.findOne({ where: { slug: slugParsed, orgId } })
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
