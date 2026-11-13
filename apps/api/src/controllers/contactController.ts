import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  createContactRequestSchema,
  formatContactName,
  patchContactRequestSchema,
} from '@quiver/types'
import { Contact } from '../entities/Contact'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { assertUnrestrictedNonclinical } from '../services/authz/resolveNonclinicalScope'
import { contactToResponse, getContact, listContacts } from '../services/iwmsReads/contacts'
import { assertEffectiveOrgWriteAccess } from '../services/operational/opsScopeWriteTarget'
import { contactCreateBodyLegacyKeys, contactPatchBodyLegacyKeys, parseBody } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import { applyPatchFields } from '../util/patch'
import type { Principal } from '../types/principal'
import { sendIwmsRead } from './sendIwmsRead'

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
      const result = await listContacts(dataSource, p, {
        includeDeactivated: parseBoolQuery(req.query.includeDeactivated),
      })
      await sendIwmsRead(req, res, p, result)
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const result = await getContact(dataSource, p, {
        slug: req.params['slug'],
        includeDeactivated: parseBoolQuery(req.query.includeDeactivated),
      })
      await sendIwmsRead(req, res, p, result)
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      if (!(await assertEffectiveOrgWriteAccess(dataSource, p, res))) {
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
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      if (!(await assertEffectiveOrgWriteAccess(dataSource, p, res))) {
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
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      if (!(await assertEffectiveOrgWriteAccess(dataSource, p, res))) {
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
