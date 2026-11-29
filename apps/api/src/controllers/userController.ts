import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import type {
  AuthDomainEligibleOrgsResponse,
  InviteAuthDomainsResponse,
  UserResponse,
  UserWorkLocationOption,
} from '@quiver/types'
import {
  createUserRequestSchema,
  ensureUserFromEhrUserRequestSchema,
  orgUsesNonclinicalGrants,
  orgUsesPracticeRoles,
  patchUserRequestSchema,
  PLATFORM_ORG_TYPE_CODE,
  setUserHomeOrgRequestSchema,
  USER_PROVISIONING_STATUS_BY_KEY,
} from '@quiver/types'
import {
  assertNotLastActivePlatformAdmin,
  assertNotSelfDeactivateOrDemote,
  LastPlatformAdminError,
  SelfActionForbiddenError,
} from '../services/authz/userSafetyGuards'
import {
  revokeUserAssistantGrantsInTx,
  type RevokedGrantSummary,
} from '../services/assistant/revokeUserAssistantGrants'
import { CdrEhrUser } from '../entities/CdrEhrUser'
import { Location } from '../entities/Location'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { UserLocation } from '../entities/UserLocation'
import { UserOrgMembership } from '../entities/UserOrgMembership'
import {
  ensurePlatformUserForEhrUser,
  userToResponseWithMeta,
} from '../services/cdr/ensurePlatformUserForEhrUser'
import {
  seedMembershipForUser,
  syncMembershipFlagsForOrg,
} from '../services/users/UserOrgMembershipService'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { assertOperationalWriteAllowed } from '../services/authz/investorOriginWrite'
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
import {
  listEligibleOrgsForInviteEmail,
  listInviteDomainsForOrg,
} from '../services/authDomains/AuthDomainMembershipService'
import {
  assertNonclinicalAccess,
  inScopeLocationIds,
} from '../services/authz/resolveNonclinicalScope'
import {
  forbidGrantWrite,
  loadGrantDisplay,
  loadGrantDisplayMap,
  prepareGrantWrite,
  replaceMembershipGrants,
  sendGrantPrepareFailure,
  subjectIsReadOnlyForCaller,
  subjectIsVisibleToCaller,
  type GrantWriteInput,
} from '../services/authz/nonclinicalGrantService'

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

async function loadActiveLocationIds(
  dataSource: DataSource,
  userId: number,
  orgId: number,
): Promise<number[]> {
  const rows = await dataSource
    .getRepository(UserLocation)
    .createQueryBuilder('ul')
    .innerJoin(
      Location,
      'l',
      'l.id = ul.locationId AND l.deactivatedAt IS NULL AND l.orgId = :orgId',
      { orgId },
    )
    .select('ul.locationId', 'locationId')
    .where('ul.userId = :uid', { uid: userId })
    .getRawMany<{ locationId: number }>()
  return rows.map((r) => r.locationId)
}

async function validateLocationIdsBelongToOrg(
  dataSource: DataSource,
  orgId: number,
  locationIds: readonly number[],
  allowedLocationIds: number[] | null,
): Promise<boolean> {
  const unique = [...new Set(locationIds)]
  if (unique.length === 0) {
    return true
  }
  if (allowedLocationIds != null && unique.some((id) => !allowedLocationIds.includes(id))) {
    return false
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

async function loadEhrUserSlugMap(
  dataSource: DataSource,
  orgId: number,
  userIds: readonly number[],
): Promise<Map<number, string>> {
  const unique = [...new Set(userIds)]
  if (unique.length === 0) {
    return new Map()
  }
  const rows = await dataSource
    .getRepository(UserOrgMembership)
    .createQueryBuilder('m')
    .innerJoin(CdrEhrUser, 'e', 'e.id = m.cdrEhrUserId AND e.deactivatedAt IS NULL')
    .select('m.userId', 'userId')
    .addSelect('e.slug', 'ehrUserSlug')
    .where('m.orgId = :orgId', { orgId })
    .andWhere('m.userId IN (:...userIds)', { userIds: unique })
    .andWhere('m.deactivatedAt IS NULL')
    .andWhere('m.cdrEhrUserId IS NOT NULL')
    .getRawMany<{ userId: number; ehrUserSlug: string }>()
  return new Map(rows.map((r) => [r.userId, r.ehrUserSlug]))
}

async function findExistingPlatformUserForEhrUser(
  dataSource: DataSource,
  orgId: number,
  ehrUserSlug: string,
): Promise<User | null> {
  const ehr = await dataSource.getRepository(CdrEhrUser).findOne({
    where: { orgId, slug: ehrUserSlug, deactivatedAt: IsNull() },
  })
  if (ehr == null) {
    return null
  }

  const linkedMembership = await dataSource.getRepository(UserOrgMembership).findOne({
    where: { orgId, cdrEhrUserId: ehr.id, deactivatedAt: IsNull() },
  })
  if (linkedMembership != null) {
    const linkedUser = await dataSource.getRepository(User).findOne({
      where: { id: linkedMembership.userId, deactivatedAt: IsNull() },
    })
    if (linkedUser != null) {
      return linkedUser
    }
  }

  const email = ehr.email?.trim().toLowerCase() ?? null
  if (email != null && email.length > 0) {
    const byEmail = await dataSource
      .getRepository(User)
      .createQueryBuilder('u')
      .innerJoin(
        UserOrgMembership,
        'm',
        'm.userId = u.id AND m.orgId = :orgId AND m.deactivatedAt IS NULL',
        { orgId },
      )
      .where('LOWER(u.email) = :email', { email })
      .andWhere('u.deactivatedAt IS NULL')
      .getOne()
    if (byEmail != null) {
      return byEmail
    }
  }

  return null
}

export type UserControllerDeps = {
  onGrantsRevoked?: (revoked: readonly RevokedGrantSummary[]) => Promise<void>
}

export function createUserController(
  dataSource: DataSource,
  deps: UserControllerDeps = {},
): {
  list: RequestHandler
  inviteEligibleOrgs: RequestHandler
  inviteDomains: RequestHandler
  locationOptions: RequestHandler
  get: RequestHandler
  create: RequestHandler
  update: RequestHandler
  remove: RequestHandler
  ensureFromEhrUser: RequestHandler
  inviteFromEhrUser: RequestHandler
  grantPracticeWide: RequestHandler
  setHomeOrg: RequestHandler
} {
  return {
    inviteEligibleOrgs: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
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

    inviteDomains: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const domains = await listInviteDomainsForOrg(dataSource, p.effectiveOrgId)
      const body: InviteAuthDomainsResponse = { domains }
      res.json(body)
    },

    locationOptions: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const allowedIds = inScopeLocationIds(p.nonclinicalScope)
      if (allowedIds != null && allowedIds.length === 0) {
        res.json([])
        return
      }
      const qb = dataSource
        .getRepository(Location)
        .createQueryBuilder('l')
        .select(['l.id', 'l.slug', 'l.name', 'l.deactivatedAt'])
        .where('l.orgId = :orgId', { orgId: p.effectiveOrgId })
        .orderBy('l.name', 'ASC')
        .addOrderBy('l.id', 'ASC')
      if (!includeDeactivated) {
        qb.andWhere('l.deactivatedAt IS NULL')
      }
      if (allowedIds != null) {
        qb.andWhere('l.id IN (:...allowedIds)', { allowedIds })
      }
      const rows = await qb.getMany()
      const body: UserWorkLocationOption[] = rows.map((l) => ({
        id: l.id,
        slug: l.slug,
        name: l.name,
        deactivatedAt: l.deactivatedAt ? l.deactivatedAt.toISOString() : null,
      }))
      res.json(body)
    },

    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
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
      const ehrSlugByUserId = await loadEhrUserSlugMap(
        dataSource,
        orgId,
        users.map((u) => u.id),
      )
      const grants = await loadGrantDisplayMap(
        dataSource,
        orgId,
        users.map((u) => u.id),
      )
      const out: UserResponse[] = []
      for (const u of users) {
        const grant = grants.get(u.id) ?? {
          nonclinicalScope: 'none' as const,
          operatingUnitSlugs: [],
        }
        if (!subjectIsVisibleToCaller(p, grant)) continue
        const lids = await loadActiveLocationIds(dataSource, u.id, orgId)
        out.push(userToResponseWithMeta(u, lids, ehrSlugByUserId.get(u.id) ?? null, grant))
      }
      res.json(out)
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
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
      const lids = await loadActiveLocationIds(dataSource, u.id, p.effectiveOrgId)
      const grant = await loadGrantDisplay(dataSource, u.id, p.effectiveOrgId)
      if (!subjectIsVisibleToCaller(p, grant)) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      const ehrSlugByUserId = await loadEhrUserSlugMap(dataSource, p.effectiveOrgId, [u.id])
      res.json(userToResponseWithMeta(u, lids, ehrSlugByUserId.get(u.id) ?? null, grant))
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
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
      const owningOrg = await dataSource.getRepository(Org).findOne({ where: { id: orgId } })
      if (owningOrg == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const orgAllowsProvider = orgUsesPracticeRoles(owningOrg.type, owningOrg.isPracticeGroup)
      const orgUsesGrants = orgUsesNonclinicalGrants(owningOrg.type, owningOrg.isPracticeGroup)
      const grantInput: GrantWriteInput = {
        nonclinicalScope: parsed.value.nonclinicalScope,
        operatingUnitSlugs: parsed.value.operatingUnitSlugs,
      }
      const prepared = await prepareGrantWrite(dataSource, p, orgId, orgUsesGrants, grantInput)
      if (!prepared.ok) {
        await sendGrantPrepareFailure(req, res, p, prepared)
        return
      }
      if (
        !(await validateLocationIdsBelongToOrg(
          dataSource,
          orgId,
          parsed.value.locationIds,
          inScopeLocationIds(p.nonclinicalScope),
        ))
      ) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid locations',
          'Each locationId must refer to an active location in this organization.',
        )
        return
      }

      if (parsed.value.isProvider && !orgAllowsProvider) {
        problems.invalidRole(res)
        return
      }

      const invitedCode = USER_PROVISIONING_STATUS_BY_KEY.get('invited')!.code
      const userRepo = dataSource.getRepository(User)
      const u = userRepo.create({
        email: parsed.value.email,
        firstName: 'Pending',
        lastName: 'User',
        orgId,
        isAdmin: parsed.value.isAdmin,
        isProvider: parsed.value.isProvider,
        cognitoSub: null,
        provisioningStatus: invitedCode,
        deactivatedAt: null,
        lastLoginAt: null,
      })
      try {
        await dataSource.transaction(async (em) => {
          await em.save(u)
          await seedMembershipForUser(em, u)
          await replaceMembershipGrants(em, u.id, orgId, prepared.write, prepared.unitIds)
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
              nonclinicalScope: prepared.write.nonclinicalScope,
              operatingUnitSlugs: prepared.write.operatingUnitSlugs,
            },
          },
          p,
        )
      }
      const lids = await loadActiveLocationIds(dataSource, u.id, orgId)
      const grant = await loadGrantDisplay(dataSource, u.id, orgId)
      res.status(201).json(userToResponseWithMeta(u, lids, null, grant))
    },

    update: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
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

      const currentGrant = await loadGrantDisplay(dataSource, u.id, orgId)
      if (!subjectIsVisibleToCaller(p, currentGrant)) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      const grantFieldsPresent =
        parsed.value.nonclinicalScope != null || parsed.value.operatingUnitSlugs != null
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

      const owningOrg = await dataSource.getRepository(Org).findOne({ where: { id: orgId } })
      if (owningOrg == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const orgAllowsProvider = orgUsesPracticeRoles(owningOrg.type, owningOrg.isPracticeGroup)
      const orgUsesGrants = orgUsesNonclinicalGrants(owningOrg.type, owningOrg.isPracticeGroup)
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
        const prepared = await prepareGrantWrite(dataSource, p, orgId, orgUsesGrants, desired)
        if (!prepared.ok) {
          await sendGrantPrepareFailure(req, res, p, prepared)
          return
        }
        preparedGrant = { write: prepared.write, unitIds: prepared.unitIds }
      }

      const ehrImportedCode = USER_PROVISIONING_STATUS_BY_KEY.get('ehr_imported')!.code
      const invitedCode = USER_PROVISIONING_STATUS_BY_KEY.get('invited')!.code
      const changed: string[] = []
      const beforeFirstName = u.firstName
      const beforeLastName = u.lastName
      const beforeEmail = u.email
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
        if (u.provisioningStatus === ehrImportedCode) {
          u.provisioningStatus = invitedCode
          changed.push('provisioningStatus')
        }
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
      const beforeIsAdmin = u.isAdmin
      const beforeIsProvider = u.isProvider
      if (parsed.value.isAdmin === false && beforeIsAdmin === true) {
        try {
          assertNotSelfDeactivateOrDemote(p, u.id, 'demote')
        } catch (e) {
          if (e instanceof SelfActionForbiddenError) {
            sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Forbidden', e.message)
            return
          }
          throw e
        }
      }
      applyPatchFields(
        u,
        parsed.value,
        ['firstName', 'lastName', 'isAdmin', 'isProvider'],
        'ifValueChanged',
        changed,
      )
      let beforeLocationSlugs: string[] | null = null
      let afterLocationSlugs: string[] | null = null
      if (parsed.value.locationIds != null) {
        if (
          !(await validateLocationIdsBelongToOrg(
            dataSource,
            orgId,
            parsed.value.locationIds,
            inScopeLocationIds(p.nonclinicalScope),
          ))
        ) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid locations',
            'Each locationId must refer to an active location in this organization.',
          )
          return
        }
        const priorLocIds = await loadActiveLocationIds(dataSource, u.id, orgId)
        const allLocIds = [...new Set([...priorLocIds, ...parsed.value.locationIds])]
        const locRows =
          allLocIds.length === 0
            ? []
            : await dataSource
                .getRepository(Location)
                .find({ where: { id: In(allLocIds) }, select: ['id', 'slug'] })
        const slugById = new Map(locRows.map((l) => [l.id, l.slug]))
        beforeLocationSlugs = priorLocIds
          .map((id) => slugById.get(id))
          .filter((s): s is string => s != null)
          .sort()
        afterLocationSlugs = parsed.value.locationIds
          .map((id) => slugById.get(id))
          .filter((s): s is string => s != null)
          .sort()
        await replaceUserLocations(dataSource, u.id, parsed.value.locationIds)
        changed.push('locationIds')
      }
      if (preparedGrant != null) {
        changed.push('nonclinicalScope')
        if (preparedGrant.write.nonclinicalScope === 'units') {
          changed.push('operatingUnitSlugs')
        }
      }

      const roleFieldsChanged = changed.includes('isAdmin') || changed.includes('isProvider')
      const platformAdminChanged =
        owningOrg.type === PLATFORM_ORG_TYPE_CODE && beforeIsAdmin !== u.isAdmin
      let revokedGrants: RevokedGrantSummary[] = []
      try {
        await dataSource.transaction(async (em) => {
          if (platformAdminChanged && !u.isAdmin) {
            await assertNotLastActivePlatformAdmin(em, u.id)
          }
          await em.save(u)
          if (roleFieldsChanged) {
            await syncMembershipFlagsForOrg(em, u.id, orgId, u.isAdmin, u.isProvider, u.orgId)
          }
          if (preparedGrant != null) {
            await replaceMembershipGrants(
              em,
              u.id,
              orgId,
              preparedGrant.write,
              preparedGrant.unitIds,
            )
          }
          if (platformAdminChanged) {
            revokedGrants = await revokeUserAssistantGrantsInTx(em, {
              req,
              principal: p,
              targetUserId: u.id,
              targetUserSlug: u.slug,
              reason: u.isAdmin ? 'platform_admin_granted' : 'platform_admin_revoked',
            })
          }
        })
      } catch (e) {
        if (e instanceof LastPlatformAdminError) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Conflict', e.message)
          return
        }
        if (isMysqlDuplicateKeyError(e)) {
          problems.duplicateEmail(res)
          return
        }
        throw e
      }
      if (revokedGrants.length > 0 && deps.onGrantsRevoked != null) {
        await deps.onGrantsRevoked(revokedGrants)
      }

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit && changed.length > 0) {
        const beforeDiff: Record<string, unknown> = {}
        const afterDiff: Record<string, unknown> = {}
        if (changed.includes('firstName')) {
          beforeDiff.firstName = beforeFirstName
          afterDiff.firstName = u.firstName
        }
        if (changed.includes('lastName')) {
          beforeDiff.lastName = beforeLastName
          afterDiff.lastName = u.lastName
        }
        if (changed.includes('email')) {
          beforeDiff.email = beforeEmail
          afterDiff.email = u.email
        }
        if (beforeLocationSlugs != null && afterLocationSlugs != null) {
          beforeDiff.locationSlugs = beforeLocationSlugs
          afterDiff.locationSlugs = afterLocationSlugs
        }
        if (changed.includes('isAdmin')) {
          beforeDiff.isAdmin = beforeIsAdmin
          afterDiff.isAdmin = u.isAdmin
        }
        if (changed.includes('isProvider')) {
          beforeDiff.isProvider = beforeIsProvider
          afterDiff.isProvider = u.isProvider
        }
        if (preparedGrant != null) {
          beforeDiff.nonclinicalScope = currentGrant.nonclinicalScope
          afterDiff.nonclinicalScope = preparedGrant.write.nonclinicalScope
          beforeDiff.operatingUnitSlugs = currentGrant.operatingUnitSlugs
          afterDiff.operatingUnitSlugs = preparedGrant.write.operatingUnitSlugs
        }
        const hasDiff = Object.keys(beforeDiff).length > 0
        await audit.log(
          {
            action: 'USER_UPDATED',
            resourceType: 'user',
            resourceId: u.id,
            details: {
              orgSlug: owningOrg.slug,
              changed,
              ...(hasDiff ? { before: beforeDiff, after: afterDiff } : {}),
              ...(preparedGrant != null
                ? {
                    nonclinicalScope: preparedGrant.write.nonclinicalScope,
                    operatingUnitSlugs: preparedGrant.write.operatingUnitSlugs,
                  }
                : {}),
            },
          },
          p,
        )
      }
      const lids = await loadActiveLocationIds(dataSource, u.id, orgId)
      const ehrSlugByUserId = await loadEhrUserSlugMap(dataSource, orgId, [u.id])
      const grant = await loadGrantDisplay(dataSource, u.id, orgId)
      res.json(userToResponseWithMeta(u, lids, ehrSlugByUserId.get(u.id) ?? null, grant))
    },

    ensureFromEhrUser: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const orgId = p.effectiveOrgId
      const parsed = parseBody(req.body, ensureUserFromEhrUserRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const ehrUserSlug = parsed.value.ehrUserSlug
      const existingBefore = await findExistingPlatformUserForEhrUser(
        dataSource,
        orgId,
        ehrUserSlug,
      )
      const result = await dataSource.transaction(async (em) =>
        ensurePlatformUserForEhrUser(em, orgId, ehrUserSlug),
      )
      if ('error' in result) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'EHR user not found')
        return
      }

      const { user: u } = result
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'USER_ENSURED_FROM_EHR',
            resourceType: 'user',
            resourceId: u.id,
            details: { ehrUserSlug, created: existingBefore == null },
          },
          p,
        )
      }

      const lids = await loadActiveLocationIds(dataSource, u.id, orgId)
      const ehrSlugByUserId = await loadEhrUserSlugMap(dataSource, orgId, [u.id])
      const grant = await loadGrantDisplay(dataSource, u.id, orgId)
      const body = userToResponseWithMeta(u, lids, ehrSlugByUserId.get(u.id) ?? ehrUserSlug, grant)
      if (existingBefore == null) {
        res.status(201).json(body)
      } else {
        res.status(200).json(body)
      }
    },

    inviteFromEhrUser: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const orgId = p.effectiveOrgId
      const parsed = parseBody(req.body, ensureUserFromEhrUserRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const ehrUserSlug = parsed.value.ehrUserSlug
      const ehr = await dataSource.getRepository(CdrEhrUser).findOne({
        where: { orgId, slug: ehrUserSlug, deactivatedAt: IsNull() },
      })
      if (ehr == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'EHR user not found')
        return
      }
      const email = ehr.email?.trim().toLowerCase() ?? ''
      if (email.length === 0) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', 'EHR user has no email')
        return
      }
      try {
        await assertEmailMatchesOrgAuthDomain(dataSource, orgId, email)
      } catch (e) {
        if (e instanceof DomainNotAllowedError) {
          problems.domainNotAllowed(res)
          return
        }
        throw e
      }

      const existingBefore = await findExistingPlatformUserForEhrUser(
        dataSource,
        orgId,
        ehrUserSlug,
      )
      let result: Awaited<ReturnType<typeof ensurePlatformUserForEhrUser>>
      try {
        result = await dataSource.transaction(async (em) =>
          ensurePlatformUserForEhrUser(em, orgId, ehrUserSlug, { invite: true }),
        )
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          problems.duplicateEmail(res)
          return
        }
        throw e
      }
      if ('error' in result) {
        if (result.error === 'no_email') {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'EHR user has no email',
          )
          return
        }
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'EHR user not found')
        return
      }

      const { user: u } = result
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: existingBefore == null ? 'USER_CREATED' : 'USER_ENSURED_FROM_EHR',
            resourceType: 'user',
            resourceId: u.id,
            details: { ehrUserSlug, created: existingBefore == null, invited: true },
          },
          p,
        )
      }

      const lids = await loadActiveLocationIds(dataSource, u.id, orgId)
      const ehrSlugByUserId = await loadEhrUserSlugMap(dataSource, orgId, [u.id])
      const grant = await loadGrantDisplay(dataSource, u.id, orgId)
      const body = userToResponseWithMeta(u, lids, ehrSlugByUserId.get(u.id) ?? ehrUserSlug, grant)
      if (existingBefore == null) {
        res.status(201).json(body)
      } else {
        res.status(200).json(body)
      }
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const orgId = p.effectiveOrgId
      const slugParsed = requireSlugParam(req, res, 'User', 'format-only')
      if (slugParsed == null) {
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
      if (u == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      if (u.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      const grant = await loadGrantDisplay(dataSource, u.id, orgId)
      if (!subjectIsVisibleToCaller(p, grant)) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      if (subjectIsReadOnlyForCaller(p, grant)) {
        await forbidGrantWrite(req, res, p, 'You cannot deactivate a practice-wide user')
        return
      }
      try {
        assertNotSelfDeactivateOrDemote(p, u.id, 'deactivate')
      } catch (e) {
        if (e instanceof SelfActionForbiddenError) {
          sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Forbidden', e.message)
          return
        }
        throw e
      }
      let revokedGrants: RevokedGrantSummary[] = []
      try {
        await dataSource.transaction(async (em) => {
          await assertNotLastActivePlatformAdmin(em, u.id)
          u.deactivatedAt = new Date()
          await em.getRepository(User).save(u)
          revokedGrants = await revokeUserAssistantGrantsInTx(em, {
            req,
            principal: p,
            targetUserId: u.id,
            targetUserSlug: u.slug,
            reason: 'user_deactivated',
          })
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

    setHomeOrg: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const userSlug = requireSlugParam(req, res, 'User', 'format-only')
      if (userSlug == null) {
        return
      }
      const parsed = parseBody(req.body, setUserHomeOrgRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const user = await dataSource.getRepository(User).findOne({ where: { slug: userSlug } })
      if (user == null || user.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      const target = await dataSource.getRepository(Org).findOne({
        where: { slug: parsed.value.orgSlug, deactivatedAt: IsNull() },
      })
      if (target == null) {
        problems.orgNotFound(res)
        return
      }
      if (user.email != null) {
        try {
          await assertEmailMatchesOrgAuthDomain(dataSource, target.id, user.email)
        } catch (e) {
          if (e instanceof DomainNotAllowedError) {
            problems.domainNotAllowed(res)
            return
          }
          throw e
        }
      }
      const fromOrg = await dataSource.getRepository(Org).findOne({ where: { id: user.orgId } })
      const beforeSnap = {
        homeOrgSlug: fromOrg?.slug ?? null,
        isAdmin: user.isAdmin,
        isProvider: user.isProvider,
      }
      const leavingPlatform =
        fromOrg?.type === PLATFORM_ORG_TYPE_CODE && target.type !== PLATFORM_ORG_TYPE_CODE
      const enteringPlatform =
        fromOrg?.type !== PLATFORM_ORG_TYPE_CODE && target.type === PLATFORM_ORG_TYPE_CODE
      if (target.id !== user.orgId) {
        let revokedGrants: RevokedGrantSummary[] = []
        try {
          await dataSource.transaction(async (em) => {
            if (leavingPlatform) {
              await assertNotLastActivePlatformAdmin(em, user.id)
            }
            const repo = em.getRepository(UserOrgMembership)
            // A move must not quietly demote. Carry the user's current role into a hat that does
            // not exist yet (or was retired), the way seedMembershipForUser does on create. An
            // already-active hat keeps the flags someone set for that org deliberately. Clinical
            // provider applies only to practices and practice groups, so it cannot survive a move
            // to another org type.
            const carriedIsProvider =
              user.isProvider && orgUsesPracticeRoles(target.type, target.isPracticeGroup)
            let row = await repo.findOne({ where: { userId: user.id, orgId: target.id } })
            if (row == null) {
              row = repo.create({
                userId: user.id,
                orgId: target.id,
                isAdmin: user.isAdmin,
                isProvider: carriedIsProvider,
                deactivatedAt: null,
              })
            } else if (row.deactivatedAt != null) {
              row.deactivatedAt = null
              row.isAdmin = user.isAdmin
              row.isProvider = carriedIsProvider
            }
            const saved = await em.save(row)
            user.orgId = target.id
            user.isAdmin = saved.isAdmin
            user.isProvider = saved.isProvider
            await em.save(user)
            if (enteringPlatform || leavingPlatform) {
              revokedGrants = await revokeUserAssistantGrantsInTx(em, {
                req,
                principal: p,
                targetUserId: user.id,
                targetUserSlug: user.slug,
                reason: enteringPlatform ? 'home_org_to_platform' : 'home_org_from_platform',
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
      }
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'USER_HOME_ORG_CHANGED',
            resourceType: 'user',
            resourceId: user.id,
            details: {
              userSlug: user.slug,
              fromOrgSlug: fromOrg?.slug ?? null,
              toOrgSlug: target.slug,
              before: beforeSnap,
              after: {
                homeOrgSlug: target.slug,
                isAdmin: user.isAdmin,
                isProvider: user.isProvider,
              },
            },
          },
          p,
        )
      }
      const lids = await loadActiveLocationIds(dataSource, user.id, target.id)
      const grant = await loadGrantDisplay(dataSource, user.id, target.id)
      const ehrSlugByUserId = await loadEhrUserSlugMap(dataSource, target.id, [user.id])
      res.json(userToResponseWithMeta(user, lids, ehrSlugByUserId.get(user.id) ?? null, grant))
    },

    grantPracticeWide: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const orgId = p.effectiveOrgId
      const org = await dataSource.getRepository(Org).findOne({ where: { id: orgId } })
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      if (!orgUsesNonclinicalGrants(org.type, org.isPracticeGroup)) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid organization',
          'Practice-wide grants apply only to practice or practice-group organizations.',
        )
        return
      }
      const memberships = await dataSource.getRepository(UserOrgMembership).find({
        where: { orgId, deactivatedAt: IsNull() },
      })
      const userIds = memberships.map((m) => m.userId)
      const users =
        userIds.length === 0
          ? []
          : await dataSource
              .getRepository(User)
              .find({ where: { id: In(userIds) }, select: ['id', 'slug'] })
      const userSlugById = new Map(users.map((u) => [u.id, u.slug]))
      const membershipSnapshots: Array<{
        userSlug: string
        before: { nonclinicalScope: string; operatingUnitSlugs: string[] }
      }> = []
      for (const m of memberships) {
        const prior = await loadGrantDisplay(dataSource, m.userId, orgId)
        membershipSnapshots.push({
          userSlug: userSlugById.get(m.userId) ?? '',
          before: {
            nonclinicalScope: prior.nonclinicalScope,
            operatingUnitSlugs: prior.operatingUnitSlugs,
          },
        })
      }
      await dataSource.transaction(async (em) => {
        for (const m of memberships) {
          await replaceMembershipGrants(
            em,
            m.userId,
            orgId,
            { nonclinicalScope: 'practice', operatingUnitSlugs: [] },
            [],
          )
        }
      })
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'USER_UPDATED',
            resourceType: 'org',
            resourceId: orgId,
            details: {
              grantPracticeWide: true,
              orgSlug: org.slug,
              updatedMemberships: memberships.length,
              memberships: membershipSnapshots,
              after: { nonclinicalScope: 'practice', operatingUnitSlugs: [] },
            },
          },
          p,
        )
      }
      res.json({ updated: memberships.length })
    },
  }
}
