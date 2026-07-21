import type { Request, RequestHandler, Response } from 'express'
import { In, type DataSource, type EntityManager } from 'typeorm'
import type {
  BillingFrequencyKey,
  ContractStatusKey,
  ContractTypeKey,
  InsuranceTypeKey,
  OpsScopeKey,
  VendorContractResponse,
} from '@quiver/types'
import {
  BILLING_FREQUENCY_BY_CODE,
  BILLING_FREQUENCY_BY_KEY,
  CONTRACT_STATUS_BY_CODE,
  CONTRACT_STATUS_BY_KEY,
  CONTRACT_TYPE_BY_CODE,
  CONTRACT_TYPE_BY_KEY,
  INSURANCE_TYPE_BY_CODE,
  INSURANCE_TYPE_BY_KEY,
  OPS_SCOPE_BY_CODE,
  OPS_SCOPE_BY_KEY,
  createVendorContractRequestSchema,
  patchVendorContractRequestSchema,
} from '@quiver/types'
import { Contact } from '../entities/Contact'
import { Location } from '../entities/Location'
import { Vendor } from '../entities/Vendor'
import { VendorContract } from '../entities/VendorContract'
import { VendorContractLocation } from '../entities/VendorContractLocation'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { resolveMasterDataScopeOrgIds } from '../services/masterData/resolveMasterDataScope'
import {
  parseBody,
  vendorContractCreateBodyLegacyKeys,
  vendorContractPatchBodyLegacyKeys,
} from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import type { Principal } from '../types/principal'

function moneyToNumber(value: string | null): number | null {
  if (value == null) return null
  const n = parseFloat(value)
  return Number.isFinite(n) ? n : null
}

function moneyToString(value: number | null | undefined): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  return value.toFixed(2)
}

function scopeKey(code: number): OpsScopeKey {
  const def = OPS_SCOPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown ops scope code ${code}`)
  return def.key as OpsScopeKey
}

function contractTypeKey(code: number): ContractTypeKey {
  const def = CONTRACT_TYPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown contract type code ${code}`)
  return def.key as ContractTypeKey
}

function insuranceTypeKey(code: number | null): InsuranceTypeKey | null {
  if (code == null) return null
  return (INSURANCE_TYPE_BY_CODE.get(code)?.key as InsuranceTypeKey | undefined) ?? null
}

function billingFrequencyKey(code: number | null): BillingFrequencyKey | null {
  if (code == null) return null
  return (BILLING_FREQUENCY_BY_CODE.get(code)?.key as BillingFrequencyKey | undefined) ?? null
}

function contractStatusKey(code: number | null): ContractStatusKey | null {
  if (code == null) return null
  return (CONTRACT_STATUS_BY_CODE.get(code)?.key as ContractStatusKey | undefined) ?? null
}

function vendorContractToResponse(
  row: VendorContract,
  vendorSlug: string,
  contactSlug: string | null,
  locationSlug: string | null,
  appliesToLocationSlugs: string[],
): VendorContractResponse {
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    scope: scopeKey(row.scope),
    locationSlug,
    vendorSlug,
    contractType: contractTypeKey(row.contractType),
    insuranceType: insuranceTypeKey(row.insuranceType),
    description: row.description,
    amount: moneyToNumber(row.amount),
    billingFrequency: billingFrequencyKey(row.billingFrequency),
    startDate: row.startDate,
    endDate: row.endDate,
    renewalDate: row.renewalDate,
    autoRenew: row.autoRenew === true,
    cancellationNoticeDays: row.cancellationNoticeDays,
    accountNumber: row.accountNumber,
    contactSlug,
    portalUrl: row.portalUrl,
    status: contractStatusKey(row.status),
    notes: row.notes,
    appliesToLocationSlugs,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

async function loadAppliesToSlugsByContractIds(
  dataSource: DataSource | EntityManager,
  contractIds: number[],
): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>()
  if (contractIds.length === 0) return map
  const rows = await dataSource
    .getRepository(VendorContractLocation)
    .createQueryBuilder('vcl')
    .innerJoin(Location, 'loc', 'loc.id = vcl.locationId')
    .select('vcl.vendorContractId', 'vendorContractId')
    .addSelect('loc.slug', 'slug')
    .where('vcl.vendorContractId IN (:...ids)', { ids: contractIds })
    .orderBy('loc.slug', 'ASC')
    .getRawMany<{ vendorContractId: number; slug: string }>()
  for (const row of rows) {
    const list = map.get(row.vendorContractId) ?? []
    list.push(row.slug)
    map.set(row.vendorContractId, list)
  }
  return map
}

async function loadSlugMap(
  dataSource: DataSource | EntityManager,
  entity: typeof Vendor | typeof Contact | typeof Location,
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
  vendorContractId: number,
  locationIds: number[],
): Promise<void> {
  await em.getRepository(VendorContractLocation).delete({ vendorContractId })
  if (locationIds.length === 0) return
  const repo = em.getRepository(VendorContractLocation)
  await repo.save(locationIds.map((locationId) => repo.create({ vendorContractId, locationId })))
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

/**
 * Resolves a vendor/contact slug within visible master-data scope.
 * Deactivated rows are only accepted when they match `currentId` (unchanged assignment).
 */
async function resolveScopedMasterSlug(
  dataSource: DataSource,
  entity: typeof Vendor | typeof Contact,
  scopeOrgIds: number[],
  slug: string | null | undefined,
  currentId: number | null,
  res: Response,
  notFoundLabel: string,
): Promise<{ id: number; slug: string } | null | undefined> {
  if (slug === undefined) {
    // Distinguishes "not in patch" from "clear" for callers that check === undefined.
    return undefined
  }
  if (slug === null) {
    return null
  }
  const row = await dataSource.getRepository(entity).findOne({
    where: { slug, orgId: In(scopeOrgIds) },
    select: ['id', 'slug', 'deactivatedAt'],
  })
  if (row == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, notFoundLabel)
    return undefined
  }
  if (row.deactivatedAt != null && row.id !== currentId) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, notFoundLabel)
    return undefined
  }
  return { id: row.id, slug: row.slug }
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

export function createVendorContractController(dataSource: DataSource): {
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
        .getRepository(VendorContract)
        .createQueryBuilder('vc')
        .where('vc.orgId = :orgId', { orgId: p.effectiveOrgId })
        .orderBy('vc.updatedAt', 'DESC')
      if (!includeDeactivated) {
        qb.andWhere('vc.deactivatedAt IS NULL')
      }
      const rows = await qb.getMany()
      const ids = rows.map((r) => r.id)
      const appliesMap = await loadAppliesToSlugsByContractIds(dataSource, ids)
      const vendorMap = await loadSlugMap(
        dataSource,
        Vendor,
        rows.map((r) => r.vendorId),
      )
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
          vendorContractToResponse(
            row,
            vendorMap.get(row.vendorId) ?? '',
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
      const slugParsed = requireSlugParam(req, res, 'Vendor contract', 'format-or-missing')
      if (slugParsed == null) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const row = await dataSource.getRepository(VendorContract).findOne({
        where: { slug: slugParsed, orgId: p.effectiveOrgId },
      })
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor contract not found')
        return
      }
      if (!includeDeactivated && row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor contract not found')
        return
      }
      const appliesMap = await loadAppliesToSlugsByContractIds(dataSource, [row.id])
      const vendorMap = await loadSlugMap(dataSource, Vendor, [row.vendorId])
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
        vendorContractToResponse(
          row,
          vendorMap.get(row.vendorId) ?? '',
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
      const parsed = parseBody(req.body, createVendorContractRequestSchema, {
        baseLegacyKeys: vendorContractCreateBodyLegacyKeys,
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
      const typeDef = CONTRACT_TYPE_BY_KEY.get(v.contractType)
      if (scopeDef == null || typeDef == null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid scope or contract type')
        return
      }

      const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, p.effectiveOrgId)
      const vendorResolved = await resolveScopedMasterSlug(
        dataSource,
        Vendor,
        scopeOrgIds,
        v.vendorSlug,
        null,
        res,
        'Vendor not found',
      )
      if (vendorResolved === undefined) return
      if (vendorResolved == null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'vendorSlug is required')
        return
      }

      const contactResolved = await resolveScopedMasterSlug(
        dataSource,
        Contact,
        scopeOrgIds,
        v.contactSlug ?? null,
        null,
        res,
        'Contact not found',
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

      const insuranceCode =
        v.contractType === 'insurance' && v.insuranceType != null
          ? (INSURANCE_TYPE_BY_KEY.get(v.insuranceType)?.code ?? null)
          : null
      if (v.contractType === 'insurance' && insuranceCode == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'insuranceType is required when contractType is insurance',
        )
        return
      }
      const billingCode =
        v.billingFrequency != null
          ? (BILLING_FREQUENCY_BY_KEY.get(v.billingFrequency)?.code ?? null)
          : null
      const statusCode =
        v.status != null ? (CONTRACT_STATUS_BY_KEY.get(v.status)?.code ?? null) : null

      let saved: VendorContract
      try {
        saved = await dataSource.transaction(async (em) => {
          const repo = em.getRepository(VendorContract)
          const row = repo.create({
            orgId: p.effectiveOrgId,
            scope: scopeDef.code,
            locationId: v.scope === 'location' ? (locationResolved.locationId ?? null) : null,
            vendorId: vendorResolved.id,
            contractType: typeDef.code,
            insuranceType: insuranceCode,
            description: v.description ?? null,
            amount: moneyToString(v.amount ?? null) ?? null,
            billingFrequency: billingCode,
            startDate: v.startDate ?? null,
            endDate: v.endDate ?? null,
            renewalDate: v.renewalDate ?? null,
            autoRenew: v.autoRenew ?? false,
            cancellationNoticeDays: v.cancellationNoticeDays ?? null,
            accountNumber: v.accountNumber ?? null,
            contactId: contactResolved?.id ?? null,
            portalUrl: v.portalUrl ?? null,
            status: statusCode,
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
            action: 'VENDOR_CONTRACT_CREATED',
            resourceType: 'vendor_contract',
            resourceId: saved.id,
            details: {
              slug: saved.slug,
              scope: v.scope,
              contractType: v.contractType,
              vendorSlug: vendorResolved.slug,
            },
          },
          p,
        )
      }

      const appliesMap = await loadAppliesToSlugsByContractIds(dataSource, [saved.id])
      const locationMap = await loadSlugMap(
        dataSource,
        Location,
        saved.locationId != null ? [saved.locationId] : [],
      )
      res
        .status(201)
        .json(
          vendorContractToResponse(
            saved,
            vendorResolved.slug,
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
      const slugParsed = requireSlugParam(req, res, 'Vendor contract', 'format-only')
      if (slugParsed == null) {
        return
      }
      const parsed = parseBody(req.body, patchVendorContractRequestSchema, {
        baseLegacyKeys: vendorContractPatchBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const repo = dataSource.getRepository(VendorContract)
      const existing = await repo.findOne({
        where: { slug: slugParsed, orgId: p.effectiveOrgId },
      })
      if (existing == null || existing.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor contract not found')
        return
      }

      const nextScope = (v.scope ?? scopeKey(existing.scope)) as OpsScopeKey
      const nextContractType = (v.contractType ??
        contractTypeKey(existing.contractType)) as ContractTypeKey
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
          : ((await loadAppliesToSlugsByContractIds(dataSource, [existing.id])).get(existing.id) ??
            [])

      if (!validateScopeFields(nextScope, nextLocationSlug ?? null, nextApplies, res)) {
        return
      }

      if (nextContractType !== 'insurance' && v.insuranceType != null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'insuranceType is only allowed when contractType is insurance',
        )
        return
      }

      const nextInsuranceForCheck =
        nextContractType === 'insurance'
          ? 'insuranceType' in v
            ? v.insuranceType
            : existing.insuranceType != null
              ? insuranceTypeKey(existing.insuranceType)
              : null
          : null
      if (
        nextContractType === 'insurance' &&
        (nextInsuranceForCheck == null || nextInsuranceForCheck === '')
      ) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'insuranceType is required when contractType is insurance',
        )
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

      if (v.contractType != null) {
        const def = CONTRACT_TYPE_BY_KEY.get(v.contractType)
        if (def == null) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid contract type')
          return
        }
        if (def.code !== existing.contractType) {
          existing.contractType = def.code
          changed.push('contractType')
        }
      }

      if ('vendorSlug' in v && v.vendorSlug != null) {
        const resolved = await resolveScopedMasterSlug(
          dataSource,
          Vendor,
          scopeOrgIds,
          v.vendorSlug,
          existing.vendorId,
          res,
          'Vendor not found',
        )
        if (resolved === undefined) return
        if (resolved != null && resolved.id !== existing.vendorId) {
          existing.vendorId = resolved.id
          changed.push('vendorSlug')
        }
      }

      if ('contactSlug' in v) {
        const resolved = await resolveScopedMasterSlug(
          dataSource,
          Contact,
          scopeOrgIds,
          v.contactSlug,
          existing.contactId,
          res,
          'Contact not found',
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

      if ('insuranceType' in v || nextContractType !== 'insurance') {
        const nextInsurance =
          nextContractType === 'insurance' && v.insuranceType != null
            ? (INSURANCE_TYPE_BY_KEY.get(v.insuranceType)?.code ?? null)
            : nextContractType === 'insurance' && !('insuranceType' in v)
              ? existing.insuranceType
              : null
        if (nextInsurance !== existing.insuranceType) {
          existing.insuranceType = nextInsurance
          changed.push('insuranceType')
        }
      }

      if ('description' in v && v.description !== existing.description) {
        existing.description = v.description ?? null
        changed.push('description')
      }
      if ('amount' in v) {
        const next = moneyToString(v.amount ?? null) ?? null
        if (next !== existing.amount) {
          existing.amount = next
          changed.push('amount')
        }
      }
      if ('billingFrequency' in v) {
        const next =
          v.billingFrequency != null
            ? (BILLING_FREQUENCY_BY_KEY.get(v.billingFrequency)?.code ?? null)
            : null
        if (next !== existing.billingFrequency) {
          existing.billingFrequency = next
          changed.push('billingFrequency')
        }
      }
      if ('startDate' in v && v.startDate !== existing.startDate) {
        existing.startDate = v.startDate ?? null
        changed.push('startDate')
      }
      if ('endDate' in v && v.endDate !== existing.endDate) {
        existing.endDate = v.endDate ?? null
        changed.push('endDate')
      }
      if ('renewalDate' in v && v.renewalDate !== existing.renewalDate) {
        existing.renewalDate = v.renewalDate ?? null
        changed.push('renewalDate')
      }
      if (v.autoRenew != null && v.autoRenew !== existing.autoRenew) {
        existing.autoRenew = v.autoRenew
        changed.push('autoRenew')
      }
      if (
        'cancellationNoticeDays' in v &&
        v.cancellationNoticeDays !== existing.cancellationNoticeDays
      ) {
        existing.cancellationNoticeDays = v.cancellationNoticeDays ?? null
        changed.push('cancellationNoticeDays')
      }
      if ('accountNumber' in v && v.accountNumber !== existing.accountNumber) {
        existing.accountNumber = v.accountNumber ?? null
        changed.push('accountNumber')
      }
      if ('portalUrl' in v && v.portalUrl !== existing.portalUrl) {
        existing.portalUrl = v.portalUrl ?? null
        changed.push('portalUrl')
      }
      if ('status' in v) {
        const next = v.status != null ? (CONTRACT_STATUS_BY_KEY.get(v.status)?.code ?? null) : null
        if (next !== existing.status) {
          existing.status = next
          changed.push('status')
        }
      }
      if ('notes' in v && v.notes !== existing.notes) {
        existing.notes = v.notes ?? null
        changed.push('notes')
      }

      const saved = await dataSource.transaction(async (em) => {
        const updated = await em.getRepository(VendorContract).save(existing)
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
            action: 'VENDOR_CONTRACT_UPDATED',
            resourceType: 'vendor_contract',
            resourceId: saved.id,
            details: { slug: saved.slug, changed },
          },
          p,
        )
      }

      const appliesMap = await loadAppliesToSlugsByContractIds(dataSource, [saved.id])
      const vendorMap = await loadSlugMap(dataSource, Vendor, [saved.vendorId])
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
        vendorContractToResponse(
          saved,
          vendorMap.get(saved.vendorId) ?? '',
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
      const slugParsed = requireSlugParam(req, res, 'Vendor contract', 'format-or-missing')
      if (slugParsed == null) {
        return
      }
      const repo = dataSource.getRepository(VendorContract)
      const existing = await repo.findOne({
        where: { slug: slugParsed, orgId: p.effectiveOrgId },
      })
      if (existing == null || existing.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor contract not found')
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
            action: 'VENDOR_CONTRACT_DEACTIVATED',
            resourceType: 'vendor_contract',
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
