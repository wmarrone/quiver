import type { Request, RequestHandler, Response } from 'express'
import { In, type DataSource, type EntityManager } from 'typeorm'
import type {
  AudiologyEquipmentTypeKey,
  BusinessEquipmentTypeKey,
  EquipmentCategoryKey,
  EquipmentConditionKey,
  EquipmentResponse,
} from '@quiver/types'
import {
  AUDIOLOGY_EQUIPMENT_TYPE_BY_CODE,
  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY,
  BUSINESS_EQUIPMENT_TYPE_BY_CODE,
  BUSINESS_EQUIPMENT_TYPE_BY_KEY,
  EQUIPMENT_CATEGORY_BY_CODE,
  EQUIPMENT_CATEGORY_BY_KEY,
  EQUIPMENT_CONDITION_BY_CODE,
  EQUIPMENT_CONDITION_BY_KEY,
  createEquipmentRequestSchema,
  equipmentImportRequestSchema,
  isAudiologyEquipmentTypeKey,
  isBusinessEquipmentTypeKey,
  patchEquipmentRequestSchema,
} from '@quiver/types'
import { Equipment } from '../entities/Equipment'
import { EquipmentLocation } from '../entities/EquipmentLocation'
import { Location } from '../entities/Location'
import { User } from '../entities/User'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { assertOperationalWriteAllowed } from '../services/authz/investorOriginWrite'
import { runEquipmentImport } from '../services/operational/equipmentImportService'
import {
  loadOrgOwnerLabels,
  resolveLocationIdsForOwner,
  resolveLocationIdsInScope,
  resolveOpsWriteTarget,
} from '../services/operational/opsScopeWriteTarget'
import { resolveOpsScopeOrgIds } from '../services/operational/resolveOpsScope'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
  locationInNonclinicalScope,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import {
  equipmentVisibleInNonclinicalScope,
  loadLocationIdsByEquipmentIds,
} from '../services/authz/nonclinicalHostScope'
import {
  equipmentCreateBodyLegacyKeys,
  equipmentPatchBodyLegacyKeys,
  parseBody,
} from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import type { Principal } from '../types/principal'

function categoryKey(code: number): EquipmentCategoryKey {
  const def = EQUIPMENT_CATEGORY_BY_CODE.get(code)
  if (def == null) {
    throw new Error(`Unknown equipment category code ${code}`)
  }
  return def.key as EquipmentCategoryKey
}

function equipmentTypeKey(
  category: EquipmentCategoryKey,
  code: number,
): AudiologyEquipmentTypeKey | BusinessEquipmentTypeKey {
  if (category === 'audiology') {
    const def = AUDIOLOGY_EQUIPMENT_TYPE_BY_CODE.get(code)
    if (def == null) throw new Error(`Unknown audiology equipment type code ${code}`)
    return def.key as AudiologyEquipmentTypeKey
  }
  const def = BUSINESS_EQUIPMENT_TYPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown business equipment type code ${code}`)
  return def.key as BusinessEquipmentTypeKey
}

function equipmentTypeCode(category: EquipmentCategoryKey, key: string): number | null {
  if (category === 'audiology') {
    return AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get(key)?.code ?? null
  }
  return BUSINESS_EQUIPMENT_TYPE_BY_KEY.get(key)?.code ?? null
}

function conditionKey(code: number | null): EquipmentConditionKey | null {
  if (code == null) return null
  return (EQUIPMENT_CONDITION_BY_CODE.get(code)?.key as EquipmentConditionKey | undefined) ?? null
}

function equipmentToResponse(
  e: Equipment,
  locationSlugs: string[],
  assignedToUserSlug: string | null,
  ownerOrgSlug: string,
  ownerName: string,
): EquipmentResponse {
  const category = categoryKey(e.category)
  return {
    id: e.id,
    slug: e.slug,
    orgId: e.orgId,
    ownerOrgSlug,
    ownerName,
    category,
    equipmentType: equipmentTypeKey(category, e.equipmentType),
    make: e.make,
    model: e.model,
    serialNumber: e.serialNumber,
    purchaseCostCents: e.purchaseCostCents,
    currentValueCents: e.currentValueCents,
    purchaseDate: e.purchaseDate,
    warrantyExpiration: e.warrantyExpiration,
    condition: conditionKey(e.condition),
    isSpare: e.isSpare === true,
    notes: e.notes,
    calibrationDate: e.calibrationDate,
    calibrationDueDate: e.calibrationDueDate,
    assignedToUserSlug,
    locationSlugs,
    deactivatedAt: e.deactivatedAt != null ? e.deactivatedAt.toISOString() : null,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  }
}

async function loadLocationSlugsByEquipmentIds(
  dataSource: DataSource | EntityManager,
  equipmentIds: number[],
): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>()
  if (equipmentIds.length === 0) return map
  const rows = await dataSource
    .getRepository(EquipmentLocation)
    .createQueryBuilder('el')
    .innerJoin(Location, 'loc', 'loc.id = el.locationId')
    .select('el.equipmentId', 'equipmentId')
    .addSelect('loc.slug', 'slug')
    .where('el.equipmentId IN (:...ids)', { ids: equipmentIds })
    .orderBy('loc.slug', 'ASC')
    .getRawMany<{ equipmentId: number; slug: string }>()
  for (const row of rows) {
    const list = map.get(row.equipmentId) ?? []
    list.push(row.slug)
    map.set(row.equipmentId, list)
  }
  return map
}

async function loadAssignedUserSlugs(
  dataSource: DataSource | EntityManager,
  userIds: number[],
): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  if (userIds.length === 0) return map
  const users = await dataSource.getRepository(User).find({
    where: { id: In(userIds) },
    select: ['id', 'slug'],
  })
  for (const u of users) {
    map.set(u.id, u.slug)
  }
  return map
}

async function replaceLocations(
  em: EntityManager,
  equipmentId: number,
  locationIds: number[],
): Promise<void> {
  await em.getRepository(EquipmentLocation).delete({ equipmentId })
  if (locationIds.length === 0) return
  const repo = em.getRepository(EquipmentLocation)
  await repo.save(locationIds.map((locationId) => repo.create({ equipmentId, locationId })))
}

async function resolveAssignedUserId(
  dataSource: DataSource | EntityManager,
  orgId: number,
  userSlug: string | null | undefined,
  res: Response,
): Promise<{ ok: true; userId: number | null | undefined } | { ok: false }> {
  if (userSlug === undefined) return { ok: true, userId: undefined }
  if (userSlug === null) return { ok: true, userId: null }
  const u = await dataSource.getRepository(User).findOne({
    where: { slug: userSlug, orgId },
  })
  if (u == null || u.deactivatedAt != null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Assigned user not found')
    return { ok: false }
  }
  return { ok: true, userId: u.id }
}

function typeMatchesCategory(category: EquipmentCategoryKey, typeKey: string): boolean {
  if (category === 'audiology') return isAudiologyEquipmentTypeKey(typeKey)
  return isBusinessEquipmentTypeKey(typeKey)
}

export function createEquipmentController(dataSource: DataSource): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  update: RequestHandler
  remove: RequestHandler
  importBulk: RequestHandler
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
      const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const qb = dataSource
        .getRepository(Equipment)
        .createQueryBuilder('e')
        .where('e.orgId IN (:...orgIds)', { orgIds: scopeOrgIds })
        .orderBy('e.updatedAt', 'DESC')
      if (!includeDeactivated) {
        qb.andWhere('e.deactivatedAt IS NULL')
      }
      if (req.query.category != null && req.query.category !== '') {
        const cat = EQUIPMENT_CATEGORY_BY_KEY.get(String(req.query.category))
        if (cat != null) {
          qb.andWhere('e.category = :cat', { cat: cat.code })
        }
      }
      const rows = await qb.getMany()
      const ids = rows.map((r) => r.id)
      const locIdMap = await loadLocationIdsByEquipmentIds(dataSource, ids)
      const visible = rows.filter((e) =>
        equipmentVisibleInNonclinicalScope(p.nonclinicalScope, locIdMap.get(e.id) ?? []),
      )
      const visibleIds = visible.map((r) => r.id)
      const locMap = await loadLocationSlugsByEquipmentIds(dataSource, visibleIds)
      const ownerLabels = await loadOrgOwnerLabels(
        dataSource,
        visible.map((r) => r.orgId),
      )
      const userIds = visible
        .map((r) => r.assignedToUserId)
        .filter((id): id is number => id != null)
      const userMap = await loadAssignedUserSlugs(dataSource, userIds)
      res.json(
        visible.map((e) => {
          const owner = ownerLabels.get(e.orgId)
          return equipmentToResponse(
            e,
            locMap.get(e.id) ?? [],
            e.assignedToUserId != null ? (userMap.get(e.assignedToUserId) ?? null) : null,
            owner?.slug ?? '',
            owner?.name ?? '',
          )
        }),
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
      const slugParsed = requireSlugParam(req, res, 'Equipment', 'format-or-missing')
      if (slugParsed == null) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const e = await dataSource.getRepository(Equipment).findOne({
        where: { slug: slugParsed, orgId: In(scopeOrgIds) },
      })
      if (e == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Equipment not found')
        return
      }
      if (!includeDeactivated && e.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Equipment not found')
        return
      }
      const locIds = (await loadLocationIdsByEquipmentIds(dataSource, [e.id])).get(e.id) ?? []
      if (!equipmentVisibleInNonclinicalScope(p.nonclinicalScope, locIds)) {
        sendOutOfUnitScopeNotFound(res, 'Equipment not found')
        return
      }
      const locMap = await loadLocationSlugsByEquipmentIds(dataSource, [e.id])
      const ownerLabels = await loadOrgOwnerLabels(dataSource, [e.orgId])
      const owner = ownerLabels.get(e.orgId)
      const userMap = await loadAssignedUserSlugs(
        dataSource,
        e.assignedToUserId != null ? [e.assignedToUserId] : [],
      )
      res.json(
        equipmentToResponse(
          e,
          locMap.get(e.id) ?? [],
          e.assignedToUserId != null ? (userMap.get(e.assignedToUserId) ?? null) : null,
          owner?.slug ?? '',
          owner?.name ?? '',
        ),
      )
    },

    importBulk: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const parsed = parseBody(req.body, equipmentImportRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      const result = await runEquipmentImport(dataSource, p, res, parsed.value, audit)
      if (result == null) return
      res.status(200).json(result)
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
      const parsed = parseBody(req.body, createEquipmentRequestSchema, {
        baseLegacyKeys: equipmentCreateBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const categoryDef = EQUIPMENT_CATEGORY_BY_KEY.get(v.category)
      const typeCode = equipmentTypeCode(v.category, v.equipmentType)
      if (categoryDef == null || typeCode == null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid category or equipment type')
        return
      }

      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: v.ownerPracticeSlug,
        res,
      })
      if (target == null) return

      const locationIds = target.isPractice
        ? await resolveLocationIdsForOwner(
            dataSource,
            target.ownerOrgId,
            v.locationSlugs ?? [],
            res,
          )
        : await resolveLocationIdsInScope(
            dataSource,
            target.scope.scopeOrgIds,
            v.locationSlugs ?? [],
            res,
          )
      if (locationIds == null) return
      if (p.nonclinicalScope.kind === 'units') {
        if (locationIds.length === 0) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'Equipment must be assigned to a location in your operating units.',
          )
          return
        }
        if (!locationIds.every((id) => locationInNonclinicalScope(p.nonclinicalScope, id))) {
          sendOutOfUnitScopeNotFound(res, 'Equipment not found')
          return
        }
      }
      const assigned = await resolveAssignedUserId(
        dataSource,
        target.ownerOrgId,
        v.assignedToUserSlug,
        res,
      )
      if (!assigned.ok) return

      const conditionCode =
        v.condition != null ? (EQUIPMENT_CONDITION_BY_KEY.get(v.condition)?.code ?? null) : null

      let saved: Equipment
      try {
        saved = await dataSource.transaction(async (em) => {
          const repo = em.getRepository(Equipment)
          const row = repo.create({
            orgId: target.ownerOrgId,
            category: categoryDef.code,
            equipmentType: typeCode,
            make: v.make ?? null,
            model: v.model ?? null,
            serialNumber: v.serialNumber ?? null,
            purchaseCostCents: v.purchaseCostCents ?? null,
            currentValueCents: v.currentValueCents ?? null,
            purchaseDate: v.purchaseDate ?? null,
            warrantyExpiration: v.warrantyExpiration ?? null,
            condition: conditionCode,
            isSpare: v.isSpare ?? false,
            notes: v.notes ?? null,
            calibrationDate: v.category === 'audiology' ? (v.calibrationDate ?? null) : null,
            calibrationDueDate: v.category === 'audiology' ? (v.calibrationDueDate ?? null) : null,
            assignedToUserId: assigned.userId ?? null,
            deactivatedAt: null,
          })
          const created = await repo.save(row)
          await replaceLocations(em, created.id, locationIds)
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
            action: 'EQUIPMENT_CREATED',
            resourceType: 'equipment',
            resourceId: saved.id,
            details: {
              slug: saved.slug,
              category: v.category,
              equipmentType: v.equipmentType,
              ownerOrgSlug: target.ownerOrgSlug,
              targetPracticeSlug: v.ownerPracticeSlug ?? null,
            },
          },
          p,
        )
      }

      const locMap = await loadLocationSlugsByEquipmentIds(dataSource, [saved.id])
      const userMap = await loadAssignedUserSlugs(
        dataSource,
        saved.assignedToUserId != null ? [saved.assignedToUserId] : [],
      )
      res
        .status(201)
        .json(
          equipmentToResponse(
            saved,
            locMap.get(saved.id) ?? [],
            saved.assignedToUserId != null ? (userMap.get(saved.assignedToUserId) ?? null) : null,
            target.ownerOrgSlug,
            target.ownerName,
          ),
        )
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
      const slugParsed = requireSlugParam(req, res, 'Equipment', 'format-only')
      if (slugParsed == null) {
        return
      }
      const parsed = parseBody(req.body, patchEquipmentRequestSchema, {
        baseLegacyKeys: equipmentPatchBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const opsScopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const repo = dataSource.getRepository(Equipment)
      const existing = await repo.findOne({
        where: { slug: slugParsed, orgId: In(opsScopeOrgIds) },
      })
      if (existing == null || existing.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Equipment not found')
        return
      }
      const existingLocIds =
        (await loadLocationIdsByEquipmentIds(dataSource, [existing.id])).get(existing.id) ?? []
      if (!equipmentVisibleInNonclinicalScope(p.nonclinicalScope, existingLocIds)) {
        sendOutOfUnitScopeNotFound(res, 'Equipment not found')
        return
      }

      const existingOwnerLabels = await loadOrgOwnerLabels(dataSource, [existing.orgId])
      const existingOwnerSlug = existingOwnerLabels.get(existing.orgId)?.slug ?? null

      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug:
          'ownerPracticeSlug' in v
            ? v.ownerPracticeSlug
            : existing.orgId === p.effectiveOrgId
              ? null
              : existingOwnerSlug,
        res,
      })
      if (target == null) return

      const nextCategoryKey = v.category ?? categoryKey(existing.category)
      const nextTypeKey =
        v.equipmentType ?? equipmentTypeKey(categoryKey(existing.category), existing.equipmentType)

      if (!typeMatchesCategory(nextCategoryKey, nextTypeKey)) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          `equipmentType is not valid for category ${nextCategoryKey}`,
        )
        return
      }

      if (nextCategoryKey === 'business') {
        if (v.calibrationDate != null || v.calibrationDueDate != null) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'Calibration fields are only allowed for audiology equipment',
          )
          return
        }
      }

      let locationIds: number[] | undefined
      if (v.locationSlugs != null || 'ownerPracticeSlug' in v) {
        const slugs =
          v.locationSlugs ??
          (await loadLocationSlugsByEquipmentIds(dataSource, [existing.id])).get(existing.id) ??
          []
        const resolved = target.isPractice
          ? await resolveLocationIdsForOwner(dataSource, target.ownerOrgId, slugs, res)
          : await resolveLocationIdsInScope(dataSource, target.scope.scopeOrgIds, slugs, res)
        if (resolved == null) return
        locationIds = resolved
        if (p.nonclinicalScope.kind === 'units') {
          if (locationIds.length === 0) {
            sendProblem(
              res,
              400,
              PROBLEM_TYPES.badRequest,
              'Invalid request',
              'Equipment must be assigned to a location in your operating units.',
            )
            return
          }
          if (!locationIds.every((id) => locationInNonclinicalScope(p.nonclinicalScope, id))) {
            sendOutOfUnitScopeNotFound(res, 'Equipment not found')
            return
          }
        }
      }

      const assigned = await resolveAssignedUserId(
        dataSource,
        target.ownerOrgId,
        v.assignedToUserSlug,
        res,
      )
      if (!assigned.ok) return

      const changed: string[] = []
      let saved: Equipment
      try {
        saved = await dataSource.transaction(async (em) => {
          const eRepo = em.getRepository(Equipment)
          const e = await eRepo.findOne({
            where: { id: existing.id },
          })
          if (e == null) {
            throw new Error('Equipment disappeared during update')
          }

          if (e.orgId !== target.ownerOrgId) {
            e.orgId = target.ownerOrgId
            changed.push('ownerOrgSlug')
          }
          if ('ownerPracticeSlug' in v) {
            changed.push('ownerPracticeSlug')
          }

          if (v.category != null) {
            const cat = EQUIPMENT_CATEGORY_BY_KEY.get(v.category)
            if (cat != null && e.category !== cat.code) {
              e.category = cat.code
              changed.push('category')
            }
          }
          if (v.equipmentType != null || v.category != null) {
            const code = equipmentTypeCode(nextCategoryKey, nextTypeKey)
            if (code != null && e.equipmentType !== code) {
              e.equipmentType = code
              changed.push('equipmentType')
            }
          }
          if ('make' in v) {
            e.make = v.make ?? null
            changed.push('make')
          }
          if ('model' in v) {
            e.model = v.model ?? null
            changed.push('model')
          }
          if ('serialNumber' in v) {
            e.serialNumber = v.serialNumber ?? null
            changed.push('serialNumber')
          }
          if ('purchaseCostCents' in v) {
            e.purchaseCostCents = v.purchaseCostCents ?? null
            changed.push('purchaseCostCents')
          }
          if ('currentValueCents' in v) {
            e.currentValueCents = v.currentValueCents ?? null
            changed.push('currentValueCents')
          }
          if ('purchaseDate' in v) {
            e.purchaseDate = v.purchaseDate ?? null
            changed.push('purchaseDate')
          }
          if ('warrantyExpiration' in v) {
            e.warrantyExpiration = v.warrantyExpiration ?? null
            changed.push('warrantyExpiration')
          }
          if ('condition' in v) {
            e.condition =
              v.condition != null
                ? (EQUIPMENT_CONDITION_BY_KEY.get(v.condition)?.code ?? null)
                : null
            changed.push('condition')
          }
          if (v.isSpare != null) {
            e.isSpare = v.isSpare
            changed.push('isSpare')
          }
          if ('notes' in v) {
            e.notes = v.notes ?? null
            changed.push('notes')
          }

          // Calibration: clear when switching to business; otherwise patch when provided.
          if (nextCategoryKey === 'business') {
            if (e.calibrationDate != null || e.calibrationDueDate != null) {
              e.calibrationDate = null
              e.calibrationDueDate = null
              changed.push('calibrationDate', 'calibrationDueDate')
            }
          } else {
            if ('calibrationDate' in v) {
              e.calibrationDate = v.calibrationDate ?? null
              changed.push('calibrationDate')
            }
            if ('calibrationDueDate' in v) {
              e.calibrationDueDate = v.calibrationDueDate ?? null
              changed.push('calibrationDueDate')
            }
          }

          if (assigned.userId !== undefined) {
            e.assignedToUserId = assigned.userId
            changed.push('assignedToUserSlug')
          }

          const row = await eRepo.save(e)
          if (locationIds != null) {
            await replaceLocations(em, row.id, locationIds)
            if (v.locationSlugs != null) {
              changed.push('locationSlugs')
            }
          }
          return row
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
      if (audit && changed.length > 0) {
        await audit.log(
          {
            action: 'EQUIPMENT_UPDATED',
            resourceType: 'equipment',
            resourceId: saved.id,
            details: {
              changed,
              ownerOrgSlug: target.ownerOrgSlug,
              targetPracticeSlug: v.ownerPracticeSlug ?? null,
            },
          },
          p,
        )
      }

      const locMap = await loadLocationSlugsByEquipmentIds(dataSource, [saved.id])
      const userMap = await loadAssignedUserSlugs(
        dataSource,
        saved.assignedToUserId != null ? [saved.assignedToUserId] : [],
      )
      res.json(
        equipmentToResponse(
          saved,
          locMap.get(saved.id) ?? [],
          saved.assignedToUserId != null ? (userMap.get(saved.assignedToUserId) ?? null) : null,
          target.ownerOrgSlug,
          target.ownerName,
        ),
      )
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Equipment', 'format-only')
      if (slugParsed == null) {
        return
      }
      const opsScopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const repo = dataSource.getRepository(Equipment)
      const e = await repo.findOne({ where: { slug: slugParsed, orgId: In(opsScopeOrgIds) } })
      if (e == null || e.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Equipment not found')
        return
      }
      const locIds = (await loadLocationIdsByEquipmentIds(dataSource, [e.id])).get(e.id) ?? []
      if (!equipmentVisibleInNonclinicalScope(p.nonclinicalScope, locIds)) {
        sendOutOfUnitScopeNotFound(res, 'Equipment not found')
        return
      }

      const ownerLabels = await loadOrgOwnerLabels(dataSource, [e.orgId])
      const ownerSlug = ownerLabels.get(e.orgId)?.slug
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: e.orgId === p.effectiveOrgId ? null : ownerSlug,
        res,
      })
      if (target == null) return

      e.deactivatedAt = new Date()
      await repo.save(e)
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'EQUIPMENT_DEACTIVATED',
            resourceType: 'equipment',
            resourceId: e.id,
            details: { slug: e.slug, ownerOrgSlug: target.ownerOrgSlug },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
