import type { Request, RequestHandler, Response } from 'express'
import { In, type DataSource, type EntityManager } from 'typeorm'
import type {
  LicenseStatusKey,
  LicenseTypeKey,
  OpsLicenseResponse,
  OpsScopeKey,
} from '@quiver/types'
import {
  LICENSE_STATUS_BY_CODE,
  LICENSE_STATUS_BY_KEY,
  LICENSE_TYPE_BY_CODE,
  LICENSE_TYPE_BY_KEY,
  OPS_SCOPE_BY_CODE,
  OPS_SCOPE_BY_KEY,
  createOpsLicenseRequestSchema,
  patchOpsLicenseRequestSchema,
} from '@quiver/types'
import { Contact } from '../entities/Contact'
import { Location } from '../entities/Location'
import { OpsLicense } from '../entities/OpsLicense'
import { OpsLicenseLocation } from '../entities/OpsLicenseLocation'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { resolveMasterDataScopeOrgIds } from '../services/masterData/resolveMasterDataScope'
import {
  opsLicenseCreateBodyLegacyKeys,
  opsLicensePatchBodyLegacyKeys,
  parseBody,
} from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import type { Principal } from '../types/principal'

function scopeKey(code: number): OpsScopeKey {
  const def = OPS_SCOPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown ops scope code ${code}`)
  return def.key as OpsScopeKey
}

function licenseTypeKey(code: number): LicenseTypeKey {
  const def = LICENSE_TYPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown license type code ${code}`)
  return def.key as LicenseTypeKey
}

function licenseStatusKey(code: number | null): LicenseStatusKey | null {
  if (code == null) return null
  return (LICENSE_STATUS_BY_CODE.get(code)?.key as LicenseStatusKey | undefined) ?? null
}

function opsLicenseToResponse(
  row: OpsLicense,
  contactSlug: string | null,
  locationSlug: string | null,
  appliesToLocationSlugs: string[],
): OpsLicenseResponse {
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    scope: scopeKey(row.scope),
    locationSlug,
    licenseType: licenseTypeKey(row.licenseType),
    issuingAuthority: row.issuingAuthority,
    licenseNumber: row.licenseNumber,
    issuedDate: row.issuedDate,
    expirationDate: row.expirationDate,
    renewalDate: row.renewalDate,
    status: licenseStatusKey(row.status),
    contactSlug,
    portalUrl: row.portalUrl,
    notes: row.notes,
    appliesToLocationSlugs,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

async function loadAppliesToSlugsByLicenseIds(
  dataSource: DataSource | EntityManager,
  licenseIds: number[],
): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>()
  if (licenseIds.length === 0) return map
  const rows = await dataSource
    .getRepository(OpsLicenseLocation)
    .createQueryBuilder('oll')
    .innerJoin(Location, 'loc', 'loc.id = oll.locationId')
    .select('oll.opsLicenseId', 'opsLicenseId')
    .addSelect('loc.slug', 'slug')
    .where('oll.opsLicenseId IN (:...ids)', { ids: licenseIds })
    .orderBy('loc.slug', 'ASC')
    .getRawMany<{ opsLicenseId: number; slug: string }>()
  for (const row of rows) {
    const list = map.get(row.opsLicenseId) ?? []
    list.push(row.slug)
    map.set(row.opsLicenseId, list)
  }
  return map
}

async function loadSlugMap(
  dataSource: DataSource | EntityManager,
  entity: typeof Contact | typeof Location,
  ids: number[],
): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  if (ids.length === 0) return map
  const rows = await dataSource.getRepository(entity).find({
    where: { id: In(ids) },
    select: ['id', 'slug'],
  })
  for (const r of rows) {
    map.set(r.id, r.slug)
  }
  return map
}

async function replaceAppliesTo(
  em: EntityManager,
  opsLicenseId: number,
  locationIds: number[],
): Promise<void> {
  await em.getRepository(OpsLicenseLocation).delete({ opsLicenseId })
  if (locationIds.length === 0) return
  const repo = em.getRepository(OpsLicenseLocation)
  await repo.save(locationIds.map((locationId) => repo.create({ opsLicenseId, locationId })))
}

async function resolveOrgLocationIds(
  dataSource: DataSource | EntityManager,
  orgId: number,
  slugs: string[],
  res: Response,
): Promise<number[] | null> {
  if (slugs.length === 0) return []
  const unique = [...new Set(slugs)]
  const found = await dataSource.getRepository(Location).find({
    where: { orgId, slug: In(unique) },
  })
  const bySlug = new Map(
    found.filter((l) => l.deactivatedAt == null).map((l) => [l.slug, l.id] as const),
  )
  for (const slug of unique) {
    if (!bySlug.has(slug)) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, `Location not found: ${slug}`)
      return null
    }
  }
  return unique.map((s) => bySlug.get(s)!)
}

async function resolveOrgLocationId(
  dataSource: DataSource | EntityManager,
  orgId: number,
  slug: string | null | undefined,
  res: Response,
): Promise<{ ok: true; locationId: number | null | undefined } | { ok: false }> {
  if (slug === undefined) return { ok: true, locationId: undefined }
  if (slug === null) return { ok: true, locationId: null }
  const ids = await resolveOrgLocationIds(dataSource, orgId, [slug], res)
  if (ids == null) return { ok: false }
  return { ok: true, locationId: ids[0]! }
}

async function resolveScopedContact(
  dataSource: DataSource,
  scopeOrgIds: number[],
  slug: string | null | undefined,
  currentContactId: number | null,
  res: Response,
): Promise<{ id: number; slug: string } | null | undefined> {
  if (slug === undefined) return undefined
  if (slug === null) return null
  const contact = await dataSource.getRepository(Contact).findOne({
    where: { slug, orgId: In(scopeOrgIds) },
    select: ['id', 'slug', 'deactivatedAt'],
  })
  if (contact == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Contact not found')
    return undefined
  }
  if (contact.deactivatedAt != null && contact.id !== currentContactId) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Contact not found')
    return undefined
  }
  return { id: contact.id, slug: contact.slug }
}

function validateScopeFields(
  scope: OpsScopeKey,
  locationSlug: string | null | undefined,
  appliesTo: string[] | undefined,
  res: Response,
): boolean {
  if (scope === 'location') {
    if (locationSlug == null || locationSlug === '') {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'locationSlug is required when scope is location',
      )
      return false
    }
    if (appliesTo != null && appliesTo.length > 0) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'appliesToLocationSlugs is only allowed when scope is practice',
      )
      return false
    }
  }
  if (scope === 'practice' && locationSlug != null) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid request',
      'locationSlug is only allowed when scope is location',
    )
    return false
  }
  return true
}

export function createOpsLicenseController(dataSource: DataSource): {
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
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const qb = dataSource
        .getRepository(OpsLicense)
        .createQueryBuilder('ol')
        .where('ol.orgId = :orgId', { orgId: p.effectiveOrgId })
        .orderBy('ol.updatedAt', 'DESC')
      if (!includeDeactivated) {
        qb.andWhere('ol.deactivatedAt IS NULL')
      }
      const rows = await qb.getMany()
      const ids = rows.map((r) => r.id)
      const appliesMap = await loadAppliesToSlugsByLicenseIds(dataSource, ids)
      const contactMap = await loadSlugMap(
        dataSource,
        Contact,
        rows.map((r) => r.contactId).filter((id): id is number => id != null),
      )
      const locationMap = await loadSlugMap(
        dataSource,
        Location,
        rows.map((r) => r.locationId).filter((id): id is number => id != null),
      )
      res.json(
        rows.map((row) =>
          opsLicenseToResponse(
            row,
            row.contactId != null ? (contactMap.get(row.contactId) ?? null) : null,
            row.locationId != null ? (locationMap.get(row.locationId) ?? null) : null,
            appliesMap.get(row.id) ?? [],
          ),
        ),
      )
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Ops license', 'format-or-missing')
      if (slugParsed == null) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const row = await dataSource.getRepository(OpsLicense).findOne({
        where: { slug: slugParsed, orgId: p.effectiveOrgId },
      })
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Ops license not found')
        return
      }
      if (!includeDeactivated && row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Ops license not found')
        return
      }
      const appliesMap = await loadAppliesToSlugsByLicenseIds(dataSource, [row.id])
      const contactMap = await loadSlugMap(
        dataSource,
        Contact,
        row.contactId != null ? [row.contactId] : [],
      )
      const locationMap = await loadSlugMap(
        dataSource,
        Location,
        row.locationId != null ? [row.locationId] : [],
      )
      res.json(
        opsLicenseToResponse(
          row,
          row.contactId != null ? (contactMap.get(row.contactId) ?? null) : null,
          row.locationId != null ? (locationMap.get(row.locationId) ?? null) : null,
          appliesMap.get(row.id) ?? [],
        ),
      )
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const parsed = parseBody(req.body, createOpsLicenseRequestSchema, {
        baseLegacyKeys: opsLicenseCreateBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      if (!validateScopeFields(v.scope, v.locationSlug, v.appliesToLocationSlugs, res)) {
        return
      }

      const scopeDef = OPS_SCOPE_BY_KEY.get(v.scope)
      const typeDef = LICENSE_TYPE_BY_KEY.get(v.licenseType)
      if (scopeDef == null || typeDef == null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid scope or license type')
        return
      }

      const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, p.effectiveOrgId)
      const contactResolved = await resolveScopedContact(
        dataSource,
        scopeOrgIds,
        v.contactSlug ?? null,
        null,
        res,
      )
      if (contactResolved === undefined && v.contactSlug != null) return

      const locationResolved = await resolveOrgLocationId(
        dataSource,
        p.effectiveOrgId,
        v.scope === 'location' ? v.locationSlug : null,
        res,
      )
      if (!locationResolved.ok) return

      const appliesIds =
        v.scope === 'practice'
          ? await resolveOrgLocationIds(
              dataSource,
              p.effectiveOrgId,
              v.appliesToLocationSlugs ?? [],
              res,
            )
          : []
      if (appliesIds == null) return

      const statusCode =
        v.status != null ? (LICENSE_STATUS_BY_KEY.get(v.status)?.code ?? null) : null

      let saved: OpsLicense
      try {
        saved = await dataSource.transaction(async (em) => {
          const repo = em.getRepository(OpsLicense)
          const row = repo.create({
            orgId: p.effectiveOrgId,
            scope: scopeDef.code,
            locationId: v.scope === 'location' ? (locationResolved.locationId ?? null) : null,
            licenseType: typeDef.code,
            issuingAuthority: v.issuingAuthority ?? null,
            licenseNumber: v.licenseNumber,
            issuedDate: v.issuedDate ?? null,
            expirationDate: v.expirationDate ?? null,
            renewalDate: v.renewalDate ?? null,
            status: statusCode,
            contactId: contactResolved?.id ?? null,
            portalUrl: v.portalUrl ?? null,
            notes: v.notes ?? null,
            deactivatedAt: null,
          })
          const created = await repo.save(row)
          await replaceAppliesTo(em, created.id, appliesIds)
          return created
        })
      } catch (err) {
        if (isMysqlDuplicateKeyError(err)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'Could not allocate a unique slug; retry the request.',
          )
          return
        }
        throw err
      }

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'OPS_LICENSE_CREATED',
            resourceType: 'ops_license',
            resourceId: saved.id,
            details: {
              slug: saved.slug,
              scope: v.scope,
              licenseType: v.licenseType,
              licenseNumber: v.licenseNumber,
            },
          },
          p,
        )
      }

      const appliesMap = await loadAppliesToSlugsByLicenseIds(dataSource, [saved.id])
      const locationMap = await loadSlugMap(
        dataSource,
        Location,
        saved.locationId != null ? [saved.locationId] : [],
      )
      res
        .status(201)
        .json(
          opsLicenseToResponse(
            saved,
            contactResolved?.slug ?? null,
            saved.locationId != null ? (locationMap.get(saved.locationId) ?? null) : null,
            appliesMap.get(saved.id) ?? [],
          ),
        )
    },

    update: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Ops license', 'format-only')
      if (slugParsed == null) {
        return
      }
      const parsed = parseBody(req.body, patchOpsLicenseRequestSchema, {
        baseLegacyKeys: opsLicensePatchBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const repo = dataSource.getRepository(OpsLicense)
      const existing = await repo.findOne({
        where: { slug: slugParsed, orgId: p.effectiveOrgId },
      })
      if (existing == null || existing.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Ops license not found')
        return
      }

      const nextScope = (v.scope ?? scopeKey(existing.scope)) as OpsScopeKey
      const nextLocationSlug =
        'locationSlug' in v
          ? v.locationSlug
          : existing.locationId != null
            ? (await loadSlugMap(dataSource, Location, [existing.locationId])).get(
                existing.locationId,
              )
            : null
      const nextApplies =
        'appliesToLocationSlugs' in v
          ? v.appliesToLocationSlugs
          : ((await loadAppliesToSlugsByLicenseIds(dataSource, [existing.id])).get(existing.id) ??
            [])

      if (!validateScopeFields(nextScope, nextLocationSlug ?? null, nextApplies, res)) {
        return
      }

      const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, p.effectiveOrgId)
      const changed: string[] = []

      if (v.scope != null) {
        const def = OPS_SCOPE_BY_KEY.get(v.scope)
        if (def == null) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid scope')
          return
        }
        if (def.code !== existing.scope) {
          existing.scope = def.code
          changed.push('scope')
        }
      }

      if (v.licenseType != null) {
        const def = LICENSE_TYPE_BY_KEY.get(v.licenseType)
        if (def == null) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid license type')
          return
        }
        if (def.code !== existing.licenseType) {
          existing.licenseType = def.code
          changed.push('licenseType')
        }
      }

      if ('contactSlug' in v) {
        const resolved = await resolveScopedContact(
          dataSource,
          scopeOrgIds,
          v.contactSlug,
          existing.contactId,
          res,
        )
        if (resolved === undefined && v.contactSlug != null) return
        const nextId = resolved?.id ?? null
        if (nextId !== existing.contactId) {
          existing.contactId = nextId
          changed.push('contactSlug')
        }
      }

      if (nextScope === 'location') {
        const loc = await resolveOrgLocationId(
          dataSource,
          p.effectiveOrgId,
          nextLocationSlug ?? null,
          res,
        )
        if (!loc.ok) return
        if (loc.locationId !== undefined && loc.locationId !== existing.locationId) {
          existing.locationId = loc.locationId
          changed.push('locationSlug')
        }
      } else if (existing.locationId != null) {
        existing.locationId = null
        changed.push('locationSlug')
      }

      let appliesIds: number[] | undefined
      if (nextScope === 'practice') {
        if ('appliesToLocationSlugs' in v || 'scope' in v) {
          const resolved = await resolveOrgLocationIds(
            dataSource,
            p.effectiveOrgId,
            nextApplies ?? [],
            res,
          )
          if (resolved == null) return
          appliesIds = resolved
          if ('appliesToLocationSlugs' in v) {
            changed.push('appliesToLocationSlugs')
          }
        }
      } else {
        appliesIds = []
        // `nextApplies` already holds the existing applies-to rows (a patch that
        // sent applies-to under a location scope would have failed validation above).
        if (nextApplies != null && nextApplies.length > 0) {
          changed.push('appliesToLocationSlugs')
        }
      }

      if ('issuingAuthority' in v && v.issuingAuthority !== existing.issuingAuthority) {
        existing.issuingAuthority = v.issuingAuthority ?? null
        changed.push('issuingAuthority')
      }
      if (v.licenseNumber != null && v.licenseNumber !== existing.licenseNumber) {
        existing.licenseNumber = v.licenseNumber
        changed.push('licenseNumber')
      }
      if ('issuedDate' in v && v.issuedDate !== existing.issuedDate) {
        existing.issuedDate = v.issuedDate ?? null
        changed.push('issuedDate')
      }
      if ('expirationDate' in v && v.expirationDate !== existing.expirationDate) {
        existing.expirationDate = v.expirationDate ?? null
        changed.push('expirationDate')
      }
      if ('renewalDate' in v && v.renewalDate !== existing.renewalDate) {
        existing.renewalDate = v.renewalDate ?? null
        changed.push('renewalDate')
      }
      if ('status' in v) {
        const next = v.status != null ? (LICENSE_STATUS_BY_KEY.get(v.status)?.code ?? null) : null
        if (next !== existing.status) {
          existing.status = next
          changed.push('status')
        }
      }
      if ('portalUrl' in v && v.portalUrl !== existing.portalUrl) {
        existing.portalUrl = v.portalUrl ?? null
        changed.push('portalUrl')
      }
      if ('notes' in v && v.notes !== existing.notes) {
        existing.notes = v.notes ?? null
        changed.push('notes')
      }

      const saved = await dataSource.transaction(async (em) => {
        const updated = await em.getRepository(OpsLicense).save(existing)
        if (appliesIds != null) {
          await replaceAppliesTo(em, updated.id, appliesIds)
        }
        return updated
      })

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit && changed.length > 0) {
        await audit.log(
          {
            action: 'OPS_LICENSE_UPDATED',
            resourceType: 'ops_license',
            resourceId: saved.id,
            details: { slug: saved.slug, changed },
          },
          p,
        )
      }

      const appliesMap = await loadAppliesToSlugsByLicenseIds(dataSource, [saved.id])
      const contactMap = await loadSlugMap(
        dataSource,
        Contact,
        saved.contactId != null ? [saved.contactId] : [],
      )
      const locationMap = await loadSlugMap(
        dataSource,
        Location,
        saved.locationId != null ? [saved.locationId] : [],
      )
      res.json(
        opsLicenseToResponse(
          saved,
          saved.contactId != null ? (contactMap.get(saved.contactId) ?? null) : null,
          saved.locationId != null ? (locationMap.get(saved.locationId) ?? null) : null,
          appliesMap.get(saved.id) ?? [],
        ),
      )
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Ops license', 'format-or-missing')
      if (slugParsed == null) {
        return
      }
      const repo = dataSource.getRepository(OpsLicense)
      const existing = await repo.findOne({
        where: { slug: slugParsed, orgId: p.effectiveOrgId },
      })
      if (existing == null || existing.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Ops license not found')
        return
      }
      existing.deactivatedAt = new Date()
      await repo.save(existing)

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'OPS_LICENSE_DEACTIVATED',
            resourceType: 'ops_license',
            resourceId: existing.id,
            details: { slug: existing.slug },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
