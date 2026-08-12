import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import type { VendorResponse } from '@quiver/types'
import { createVendorRequestSchema, patchVendorRequestSchema } from '@quiver/types'
import { Contact } from '../entities/Contact'
import { Vendor } from '../entities/Vendor'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { resolveMasterDataScopeOrgIds } from '../services/masterData/resolveMasterDataScope'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
} from '../services/authz/resolveNonclinicalScope'
import { parseBody, vendorCreateBodyLegacyKeys, vendorPatchBodyLegacyKeys } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import { applyPatchFields } from '../util/patch'
import type { Principal } from '../types/principal'

function vendorToResponse(v: Vendor, defaultContactSlug: string | null): VendorResponse {
  return {
    id: v.id,
    slug: v.slug,
    orgId: v.orgId,
    name: v.name,
    website: v.website,
    phone: v.phone,
    phoneExt: v.phoneExt,
    addressLine1: v.addressLine1,
    addressLine2: v.addressLine2,
    city: v.city,
    state: v.state,
    postalCode: v.postalCode,
    country: v.country ?? 'US',
    notes: v.notes,
    defaultContactSlug,
    deactivatedAt: v.deactivatedAt != null ? v.deactivatedAt.toISOString() : null,
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
  }
}

async function loadDefaultContactSlugs(
  dataSource: DataSource,
  vendors: readonly Vendor[],
): Promise<Map<number, string>> {
  const ids = [
    ...new Set(vendors.map((v) => v.defaultContactId).filter((id): id is number => id != null)),
  ]
  if (ids.length === 0) {
    return new Map()
  }
  const contacts = await dataSource.getRepository(Contact).find({
    where: { id: In(ids) },
    select: ['id', 'slug'],
  })
  return new Map(contacts.map((c) => [c.id, c.slug]))
}

async function slugForDefaultContact(
  dataSource: DataSource,
  defaultContactId: number | null,
  knownSlug?: string | null,
): Promise<string | null> {
  if (knownSlug !== undefined) {
    return knownSlug
  }
  if (defaultContactId == null) {
    return null
  }
  const map = await loadDefaultContactSlugs(dataSource, [{ defaultContactId } as Vendor])
  return map.get(defaultContactId) ?? null
}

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
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, p.effectiveOrgId)
      const qb = dataSource
        .getRepository(Vendor)
        .createQueryBuilder('v')
        .where('v.orgId IN (:...scopeOrgIds)', { scopeOrgIds })
        .orderBy('v.name', 'ASC')
      if (!includeDeactivated) {
        qb.andWhere('v.deactivatedAt IS NULL')
      }
      const rows = await qb.getMany()
      const slugByContactId = await loadDefaultContactSlugs(dataSource, rows)
      res.json(
        rows.map((v) =>
          vendorToResponse(
            v,
            v.defaultContactId != null ? (slugByContactId.get(v.defaultContactId) ?? null) : null,
          ),
        ),
      )
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Vendor', 'format-or-missing')
      if (slugParsed == null) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, p.effectiveOrgId)
      const v = await dataSource.getRepository(Vendor).findOne({
        where: { slug: slugParsed, orgId: In(scopeOrgIds) },
      })
      if (v == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor not found')
        return
      }
      if (!includeDeactivated && v.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor not found')
        return
      }
      res.json(vendorToResponse(v, await slugForDefaultContact(dataSource, v.defaultContactId)))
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
      if (
        !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
      ) {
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
      if (
        !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
      ) {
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
