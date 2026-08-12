import type { Request, RequestHandler, Response } from 'express'
import { In, type DataSource } from 'typeorm'
import type { ContactResponse } from '@quiver/types'
import {
  createContactRequestSchema,
  formatContactName,
  patchContactRequestSchema,
} from '@quiver/types'
import { Contact } from '../entities/Contact'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { resolveMasterDataScopeOrgIds } from '../services/masterData/resolveMasterDataScope'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
} from '../services/authz/resolveNonclinicalScope'
import { contactCreateBodyLegacyKeys, contactPatchBodyLegacyKeys, parseBody } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import { applyPatchFields } from '../util/patch'
import type { Principal } from '../types/principal'

function contactToResponse(c: Contact): ContactResponse {
  return {
    id: c.id,
    slug: c.slug,
    orgId: c.orgId,
    prefix: c.prefix,
    firstName: c.firstName,
    lastName: c.lastName,
    suffix: c.suffix,
    displayName: formatContactName(c),
    email: c.email,
    phone: c.phone,
    phoneExt: c.phoneExt,
    title: c.title,
    notes: c.notes,
    deactivatedAt: c.deactivatedAt != null ? c.deactivatedAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }
}

export function createContactController(dataSource: DataSource): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  update: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, p.effectiveOrgId)
      const qb = dataSource
        .getRepository(Contact)
        .createQueryBuilder('c')
        .where('c.orgId IN (:...scopeOrgIds)', { scopeOrgIds })
        .orderBy('c.lastName', 'ASC')
        .addOrderBy('c.firstName', 'ASC')
      if (!includeDeactivated) {
        qb.andWhere('c.deactivatedAt IS NULL')
      }
      const rows = await qb.getMany()
      res.json(rows.map(contactToResponse))
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Contact', 'format-or-missing')
      if (slugParsed == null) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, p.effectiveOrgId)
      const c = await dataSource.getRepository(Contact).findOne({
        where: { slug: slugParsed, orgId: In(scopeOrgIds) },
      })
      if (c == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Contact not found')
        return
      }
      if (!includeDeactivated && c.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Contact not found')
        return
      }
      res.json(contactToResponse(c))
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (
        !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
      ) {
        return
      }
      const parsed = parseBody(req.body, createContactRequestSchema, {
        baseLegacyKeys: contactCreateBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const orgId = p.effectiveOrgId
      const repo = dataSource.getRepository(Contact)
      const c = repo.create({
        orgId,
        prefix: parsed.value.prefix ?? null,
        firstName: parsed.value.firstName,
        lastName: parsed.value.lastName,
        suffix: parsed.value.suffix ?? null,
        email: parsed.value.email ?? null,
        phone: parsed.value.phone,
        phoneExt: parsed.value.phoneExt ?? null,
        title: parsed.value.title,
        notes: parsed.value.notes ?? null,
        deactivatedAt: null,
      })
      try {
        await repo.save(c)
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'Could not allocate a unique slug; retry the request.',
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
            action: 'CONTACT_CREATED',
            resourceType: 'contact',
            resourceId: c.id,
            details: {
              firstName: c.firstName,
              lastName: c.lastName,
              displayName: formatContactName(c),
              slug: c.slug,
            },
          },
          p,
        )
      }
      res.status(201).json(contactToResponse(c))
    },

    update: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (
        !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
      ) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Contact', 'format-only')
      if (slugParsed == null) {
        return
      }
      const parsed = parseBody(req.body, patchContactRequestSchema, {
        baseLegacyKeys: contactPatchBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const repo = dataSource.getRepository(Contact)
      const c = await repo.findOne({ where: { slug: slugParsed, orgId: p.effectiveOrgId } })
      if (c == null || c.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Contact not found')
        return
      }
      const changed: string[] = []
      if (parsed.value.firstName != null) {
        c.firstName = parsed.value.firstName
        changed.push('firstName')
      }
      if (parsed.value.lastName != null) {
        c.lastName = parsed.value.lastName
        changed.push('lastName')
      }
      applyPatchFields(
        c,
        parsed.value,
        ['prefix', 'suffix', 'email', 'phone', 'phoneExt', 'title', 'notes'],
        'ifKeyInSource',
        changed,
      )
      try {
        await repo.save(c)
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'Could not allocate a unique slug; retry the request.',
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
            action: 'CONTACT_UPDATED',
            resourceType: 'contact',
            resourceId: c.id,
            details: { changed },
          },
          p,
        )
      }
      res.json(contactToResponse(c))
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (
        !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
      ) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Contact', 'format-only')
      if (slugParsed == null) {
        return
      }
      const repo = dataSource.getRepository(Contact)
      const c = await repo.findOne({ where: { slug: slugParsed, orgId: p.effectiveOrgId } })
      if (c == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Contact not found')
        return
      }
      if (c.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Contact not found')
        return
      }
      c.deactivatedAt = new Date()
      await repo.save(c)
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'CONTACT_DEACTIVATED',
            resourceType: 'contact',
            resourceId: c.id,
            details: { slug: c.slug },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
