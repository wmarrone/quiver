import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import { createVendorRequestSchema, patchVendorRequestSchema } from '@quiver/types'
import { Contact } from '../entities/Contact'
import { Vendor } from '../entities/Vendor'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { resolveMasterDataScopeOrgIds } from '../services/masterData/resolveMasterDataScope'
import { assertUnrestrictedNonclinical } from '../services/authz/resolveNonclinicalScope'
import { assertEffectiveOrgWriteAccess } from '../services/operational/opsScopeWriteTarget'
import {
  getVendor,
  listVendors,
  slugForDefaultContact,
  vendorToResponse,
} from '../services/iwmsReads/vendors'
import { parseBody, vendorCreateBodyLegacyKeys, vendorPatchBodyLegacyKeys } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import { applyPatchFields } from '../util/patch'
import type { Principal } from '../types/principal'
import { sendIwmsRead } from './sendIwmsRead'

/**
 * Resolves a contact slug within the caller's visible master-data scope.
 * Returns `{ id, slug }` when found, `null` when clearing, or `undefined` after sending 404.
 */
async function resolveDefaultContact(
  dataSource: DataSource,
  scopeOrgIds: number[],
  slug: string | null | undefined,
  res: Response,
): Promise<{ id: number; slug: string } | null | undefined> {
  if (slug == null) {
    return null
  }
  const contact = await dataSource.getRepository(Contact).findOne({
    where: { slug, orgId: In(scopeOrgIds), deactivatedAt: IsNull() },
    select: ['id', 'slug'],
  })
  if (contact == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Contact not found')
    return undefined
  }
  return { id: contact.id, slug: contact.slug }
}

export function createVendorController(dataSource: DataSource): {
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
      const result = await listVendors(dataSource, p, {
        includeDeactivated: parseBoolQuery(req.query.includeDeactivated),
      })
      await sendIwmsRead(req, res, p, result)
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const result = await getVendor(dataSource, p, {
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
      const parsed = parseBody(req.body, createVendorRequestSchema, {
        baseLegacyKeys: vendorCreateBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, p.effectiveOrgId)
      let defaultContactId: number | null = null
      let defaultContactSlug: string | null = null
      if ('defaultContactSlug' in parsed.value) {
        const resolved = await resolveDefaultContact(
          dataSource,
          scopeOrgIds,
          parsed.value.defaultContactSlug,
          res,
        )
        if (resolved === undefined) {
          return
        }
        if (resolved != null) {
          defaultContactId = resolved.id
          defaultContactSlug = resolved.slug
        }
      }
      const orgId = p.effectiveOrgId
      const repo = dataSource.getRepository(Vendor)
      const v = repo.create({
        orgId,
        name: parsed.value.name,
        website: parsed.value.website,
        phone: parsed.value.phone,
        phoneExt: parsed.value.phoneExt ?? null,
        addressLine1: parsed.value.addressLine1,
        addressLine2: parsed.value.addressLine2,
        city: parsed.value.city,
        state: parsed.value.state,
        postalCode: parsed.value.postalCode,
        country: parsed.value.country,
        notes: parsed.value.notes ?? null,
        defaultContactId,
        deactivatedAt: null,
      })
      try {
        await repo.save(v)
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
            action: 'VENDOR_CREATED',
            resourceType: 'vendor',
            resourceId: v.id,
            details: { name: v.name, slug: v.slug },
          },
          p,
        )
      }
      res.status(201).json(vendorToResponse(v, defaultContactSlug))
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
      const slugParsed = requireSlugParam(req, res, 'Vendor', 'format-only')
      if (slugParsed == null) {
        return
      }
      const parsed = parseBody(req.body, patchVendorRequestSchema, {
        baseLegacyKeys: vendorPatchBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const repo = dataSource.getRepository(Vendor)
      const v = await repo.findOne({ where: { slug: slugParsed, orgId: p.effectiveOrgId } })
      if (v == null || v.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor not found')
        return
      }
      const changed: string[] = []
      if (parsed.value.name != null) {
        v.name = parsed.value.name
        changed.push('name')
      }
      applyPatchFields(
        v,
        parsed.value,
        [
          'website',
          'phone',
          'phoneExt',
          'addressLine1',
          'addressLine2',
          'city',
          'state',
          'postalCode',
          'country',
          'notes',
        ],
        'ifKeyInSource',
        changed,
      )
      let knownDefaultSlug: string | null | undefined
      if ('defaultContactSlug' in parsed.value) {
        const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, p.effectiveOrgId)
        const resolved = await resolveDefaultContact(
          dataSource,
          scopeOrgIds,
          parsed.value.defaultContactSlug,
          res,
        )
        if (resolved === undefined) {
          return
        }
        v.defaultContactId = resolved?.id ?? null
        knownDefaultSlug = resolved?.slug ?? null
        changed.push('defaultContactSlug')
      }
      try {
        await repo.save(v)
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
            action: 'VENDOR_UPDATED',
            resourceType: 'vendor',
            resourceId: v.id,
            details: { changed },
          },
          p,
        )
      }
      res.json(
        vendorToResponse(
          v,
          await slugForDefaultContact(dataSource, v.defaultContactId, knownDefaultSlug),
        ),
      )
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
      const slugParsed = requireSlugParam(req, res, 'Vendor', 'format-only')
      if (slugParsed == null) {
        return
      }
      const repo = dataSource.getRepository(Vendor)
      const v = await repo.findOne({ where: { slug: slugParsed, orgId: p.effectiveOrgId } })
      if (v == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor not found')
        return
      }
      if (v.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor not found')
        return
      }
      v.deactivatedAt = new Date()
      await repo.save(v)
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'VENDOR_DEACTIVATED',
            resourceType: 'vendor',
            resourceId: v.id,
            details: { slug: v.slug },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
