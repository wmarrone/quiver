import type { Request, RequestHandler, Response } from 'express'
import type { DataSource, EntityManager } from 'typeorm'
import { In } from 'typeorm'
import type { LocationHoursEntry, LocationResponse } from '@quiver/types'
import {
  CLINIC_TYPE_BY_KEY,
  createLocationRequestSchema,
  LOCATION_TENURE_BY_KEY,
  locationImportRequestSchema,
  OPERATING_SCHEDULE_BY_KEY,
  OPERATIONAL_STATUS_BY_KEY,
  patchLocationRequestSchema,
  PHONE_TYPE_BY_KEY,
} from '@quiver/types'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import { runLocationImport } from '../services/operational/locationImportService'
import { Location } from '../entities/Location'
import { enqueueLocationTimeZoneChange } from '../services/workQueue/scheduledWorkQueue'
import { LocationHours } from '../entities/LocationHours'
import { LocationTag } from '../entities/LocationTag'
import { LocationTagAssignment } from '../entities/LocationTagAssignment'
import { OperatingUnit } from '../entities/OperatingUnit'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { assertOperationalWriteAllowed } from '../services/authz/investorOriginWrite'
import {
  getLocation,
  hoursToEntries,
  listLocations,
  loadHoursByLocationIds,
  loadOperatingUnitSlugByIds,
  loadTagSlugsByLocationIds,
  locationToResponse,
} from '../services/iwmsReads/locations'
import { storedBoolean } from '../services/iwmsReads/storedBoolean'
import {
  loadOrgOwnerLabels,
  resolveOpsWriteTarget,
} from '../services/operational/opsScopeWriteTarget'
import { deleteDirectGroupMembershipsForLocations } from '../services/operational/expandOperatingUnit'
import {
  locationUnitMoveFields,
  type LocationUnitMoveFields,
} from '../services/operational/locationUnitMoveAudit'
import { resolveReadableOpsScopeOrgIds } from '../services/operational/readableOpsScope'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
  locationInNonclinicalScope,
  operatingUnitInNonclinicalScope,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import {
  locationCreateBodyLegacyKeys,
  locationPatchBodyLegacyKeys,
  parseBody,
} from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import { applyPatchFields } from '../util/patch'
import type { Principal } from '../types/principal'
import { sendIwmsRead } from './sendIwmsRead'

function hhMmToMysqlTime(value: string | null): string | null {
  if (value == null) return null
  return `${value}:00`
}

/**
 * Resolve an operating unit slug to an id owned by `ownerOrgId`.
 * Returns null when slug is null (clear). Sends 400 and returns undefined on miss/mismatch.
 */
async function resolveOperatingUnitIdForOwner(
  dataSource: DataSource | EntityManager,
  ownerOrgId: number,
  operatingUnitSlug: string | null | undefined,
  res: Response,
): Promise<number | null | undefined> {
  if (operatingUnitSlug === undefined) return undefined
  if (operatingUnitSlug === null) return null
  const unit = await dataSource
    .getRepository(OperatingUnit)
    .createQueryBuilder('ou')
    .where('ou.slug = :slug', { slug: operatingUnitSlug })
    .andWhere('ou.orgId = :orgId', { orgId: ownerOrgId })
    .andWhere('ou.deactivatedAt IS NULL')
    .getOne()
  if (unit == null) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid request',
      'operatingUnitSlug must refer to an active operating unit owned by the location practice',
    )
    return undefined
  }
  return unit.id
}

/**
 * Resolve tag slugs to ids owned by `ownerOrgId`. Sends 400 and returns null on miss.
 */
async function resolveTagIdsForOwner(
  dataSource: DataSource | EntityManager,
  ownerOrgId: number,
  tagSlugs: string[],
  res: Response,
): Promise<number[] | null> {
  if (tagSlugs.length === 0) return []
  const unique = [...new Set(tagSlugs)]
  const tags = await dataSource
    .getRepository(LocationTag)
    .createQueryBuilder('t')
    .where('t.slug IN (:...slugs)', { slugs: unique })
    .andWhere('t.orgId = :orgId', { orgId: ownerOrgId })
    .andWhere('t.deactivatedAt IS NULL')
    .getMany()
  if (tags.length !== unique.length) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid request',
      'tagSlugs must refer to active location tags owned by the location practice',
    )
    return null
  }
  return tags.map((t) => t.id)
}

async function replaceTagAssignments(
  em: EntityManager,
  locationId: number,
  tagIds: number[],
): Promise<void> {
  await em.getRepository(LocationTagAssignment).delete({ locationId })
  if (tagIds.length === 0) return
  const repo = em.getRepository(LocationTagAssignment)
  await repo.save(tagIds.map((locationTagId) => repo.create({ locationTagId, locationId })))
}

async function replaceHours(
  em: EntityManager,
  locationId: number,
  hours: LocationHoursEntry[],
): Promise<void> {
  await em.getRepository(LocationHours).delete({ locationId })
  if (hours.length === 0) return
  const repo = em.getRepository(LocationHours)
  const entities = hours.map((h) =>
    repo.create({
      locationId,
      dayOfWeek: h.dayOfWeek,
      opensAt: h.isClosed ? null : hhMmToMysqlTime(h.opensAt),
      closesAt: h.isClosed ? null : hhMmToMysqlTime(h.closesAt),
      isClosed: h.isClosed,
    }),
  )
  await repo.save(entities)
}

/** Stable fingerprint for order-insensitive hours comparison. */
function hoursFingerprint(entries: LocationHoursEntry[]): string {
  return entries
    .map((h) =>
      [
        h.dayOfWeek,
        h.isClosed ? 1 : 0,
        h.isClosed ? '' : (h.opensAt ?? ''),
        h.isClosed ? '' : (h.closesAt ?? ''),
      ].join('|'),
    )
    .sort()
    .join(';')
}

function hoursEntriesEqual(a: LocationHoursEntry[], b: LocationHoursEntry[]): boolean {
  return hoursFingerprint(a) === hoursFingerprint(b)
}

function enumKeyToCode(
  key: string | null | undefined,
  byKey: ReadonlyMap<string, { code: number }>,
): number | null | undefined {
  if (key === undefined) return undefined
  if (key === null) return null
  return byKey.get(key)?.code ?? null
}

const STRING_PATCH_FIELDS = [
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'country',
  'phone',
  'phoneExt',
  'email',
  'fax',
  'website',
  'taxId',
  'internalCode',
  'timeZone',
] as const

export function createLocationController(dataSource: DataSource): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  importBulk: RequestHandler
  update: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const result = await listLocations(dataSource, p, {
        includeDeactivated: parseBoolQuery(req.query.includeDeactivated),
        type: req.query.type,
      })
      await sendIwmsRead(req, res, p, result)
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const result = await getLocation(dataSource, p, {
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
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const parsed = parseBody(req.body, createLocationRequestSchema, {
        baseLegacyKeys: locationCreateBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: v.ownerPracticeSlug,
        featureKeys: ['org-admin.locations.manage', 'operational.facilities.manage'],
        res,
      })
      if (target == null) return
      if (!target.isPractice) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'Locations must be owned by a practice (set ownerPracticeSlug when operating as a Network)',
        )
        return
      }
      const operatingUnitId = await resolveOperatingUnitIdForOwner(
        dataSource,
        target.ownerOrgId,
        v.operatingUnitSlug,
        res,
      )
      if (operatingUnitId === undefined) return
      if (p.nonclinicalScope.kind === 'units') {
        if (operatingUnitId == null) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'New locations must be assigned to one of your operating units.',
          )
          return
        }
        if (!operatingUnitInNonclinicalScope(p.nonclinicalScope, operatingUnitId)) {
          sendOutOfUnitScopeNotFound(res, 'Location not found')
          return
        }
      }
      const tagIds =
        v.tagSlugs != null
          ? await resolveTagIdsForOwner(dataSource, target.ownerOrgId, v.tagSlugs, res)
          : []
      if (tagIds == null) return
      let saved: Location
      try {
        saved = await dataSource.transaction(async (em) => {
          const repo = em.getRepository(Location)
          const l = repo.create({
            orgId: target.ownerOrgId,
            operatingUnitId: operatingUnitId ?? null,
            name: v.name,
            type: v.type,
            addressLine1: v.addressLine1,
            addressLine2: v.addressLine2,
            city: v.city,
            state: v.state,
            postalCode: v.postalCode,
            country: v.country,
            phone: v.phone,
            phoneExt: v.phoneExt ?? null,
            phoneType: enumKeyToCode(v.phoneType, PHONE_TYPE_BY_KEY) ?? null,
            email: v.email ?? null,
            clinicType: enumKeyToCode(v.clinicType, CLINIC_TYPE_BY_KEY) ?? null,
            fax: v.fax ?? null,
            website: v.website ?? null,
            taxId: v.taxId ?? null,
            squareFootage: v.squareFootage ?? null,
            treatmentRoomCount: v.treatmentRoomCount ?? null,
            internalCode: v.internalCode ?? null,
            timeZone: v.timeZone ?? null,
            tenure: enumKeyToCode(v.tenure, LOCATION_TENURE_BY_KEY) ?? null,
            hasMortgage: v.hasMortgage ?? null,
            occupiedSince: v.occupiedSince ?? null,
            operatingSchedule:
              enumKeyToCode(v.operatingSchedule, OPERATING_SCHEDULE_BY_KEY) ?? null,
            operationalStatus:
              enumKeyToCode(v.operationalStatus, OPERATIONAL_STATUS_BY_KEY) ?? null,
            acquiredDate: v.acquiredDate ?? null,
            openedOn: v.openedOn ?? null,
            deactivatedAt: null,
          })
          const row = await repo.save(l)
          if (v.hours != null) {
            await replaceHours(em, row.id, v.hours)
          }
          if (v.tagSlugs != null) {
            await replaceTagAssignments(em, row.id, tagIds)
          }
          return row
        })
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
      const move =
        saved.operatingUnitId != null
          ? await locationUnitMoveFields(dataSource.manager, {
              locationIds: [saved.id],
              previousUnitId: null,
              nextUnitId: saved.operatingUnitId,
            })
          : undefined
      if (audit) {
        await audit.log(
          {
            action: 'LOCATION_CREATED',
            resourceType: 'location',
            resourceId: saved.id,
            details: {
              name: saved.name,
              type: saved.type,
              slug: saved.slug,
              ownerOrgSlug: target.ownerOrgSlug,
              targetPracticeSlug: v.ownerPracticeSlug ?? null,
              operatingUnitSlug: v.operatingUnitSlug ?? null,
              tagSlugs: v.tagSlugs ?? [],
              ...(move != null
                ? {
                    operatingUnit: move.operatingUnit,
                    removedGroupUnitSlugs: move.removedGroupUnitSlugs,
                  }
                : {}),
            },
          },
          p,
        )
      }
      const hoursMap = await loadHoursByLocationIds(dataSource, [saved.id])
      const ouSlugMap = await loadOperatingUnitSlugByIds(
        dataSource,
        saved.operatingUnitId != null ? [saved.operatingUnitId] : [],
      )
      const tagSlugMap = await loadTagSlugsByLocationIds(dataSource, [saved.id])
      res
        .status(201)
        .json(
          locationToResponse(
            saved,
            hoursToEntries(hoursMap.get(saved.id) ?? []),
            target.ownerOrgSlug,
            target.ownerName,
            target.ownerEhrSystem,
            target.ownerEhrPracticeId,
            saved.operatingUnitId != null ? (ouSlugMap.get(saved.operatingUnitId) ?? null) : null,
            tagSlugMap.get(saved.id) ?? [],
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
      const parsed = parseBody(req.body, locationImportRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const audit = (req as Request & { audit?: AuditLogWriter }).audit
      const result = await runLocationImport(dataSource, p, res, parsed.value, audit)
      if (result == null) {
        return
      }
      res.status(200).json(result)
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
      const slugParsed = requireSlugParam(req, res, 'Location', 'format-only')
      if (slugParsed == null) {
        return
      }
      const parsed = parseBody(req.body, patchLocationRequestSchema, {
        baseLegacyKeys: locationPatchBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, p, {
        featureKeys: ['org-admin.locations.manage', 'operational.facilities.manage'],
      })
      const existing =
        scopeOrgIds.length === 0
          ? null
          : await dataSource.getRepository(Location).findOne({
              where: { slug: slugParsed, orgId: In(scopeOrgIds) },
            })
      if (existing == null || existing.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      if (!locationInNonclinicalScope(p.nonclinicalScope, existing.id)) {
        sendOutOfUnitScopeNotFound(res, 'Location not found')
        return
      }
      const existingOwnerLabels = await loadOrgOwnerLabels(dataSource, [existing.orgId])
      const existingOwnerSlug = existingOwnerLabels.get(existing.orgId)?.slug ?? null
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: existing.orgId === p.effectiveOrgId ? null : existingOwnerSlug,
        featureKeys: ['org-admin.locations.manage', 'operational.facilities.manage'],
        res,
      })
      if (target == null) return
      if (!target.isPractice) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'Locations must be owned by a practice',
        )
        return
      }
      const nextOperatingUnitId = await resolveOperatingUnitIdForOwner(
        dataSource,
        target.ownerOrgId,
        v.operatingUnitSlug,
        res,
      )
      // Omitted operatingUnitSlug yields undefined (skip). Invalid slug already sent 400.
      if (v.operatingUnitSlug !== undefined && nextOperatingUnitId === undefined) return
      if (p.nonclinicalScope.kind === 'units' && v.operatingUnitSlug !== undefined) {
        if (nextOperatingUnitId == null) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'Locations must stay assigned to one of your operating units.',
          )
          return
        }
        if (!operatingUnitInNonclinicalScope(p.nonclinicalScope, nextOperatingUnitId)) {
          sendOutOfUnitScopeNotFound(res, 'Location not found')
          return
        }
      }
      const nextTagIds =
        v.tagSlugs != null
          ? await resolveTagIdsForOwner(dataSource, target.ownerOrgId, v.tagSlugs, res)
          : undefined
      if (nextTagIds === null) return
      let saved: Location
      let changed: string[] = []
      let flagChanges: { hasMortgage?: { from: boolean | null; to: boolean | null } } = {}
      let queuedWork: LocationResponse['backgroundWork'] = null
      let move: LocationUnitMoveFields | undefined
      try {
        const result = await dataSource.transaction(async (em) => {
          const repo = em.getRepository(Location)
          const l = await repo.findOne({ where: { id: existing.id } })
          if (l == null || l.deactivatedAt != null) {
            return null
          }
          const ch: string[] = []
          const mortgageChanges: { hasMortgage?: { from: boolean | null; to: boolean | null } } = {}
          const previousTimeZone = l.timeZone
          if (v.name != null) {
            l.name = v.name
            ch.push('name')
          }
          if (v.type != null) {
            l.type = v.type
            ch.push('type')
          }
          applyPatchFields(l, v, STRING_PATCH_FIELDS, 'ifKeyInSource', ch)
          if ('openedOn' in v) {
            l.openedOn = v.openedOn ?? null
            ch.push('openedOn')
          }
          if ('clinicType' in v) {
            l.clinicType = enumKeyToCode(v.clinicType, CLINIC_TYPE_BY_KEY) ?? null
            ch.push('clinicType')
          }
          if ('phoneType' in v) {
            l.phoneType = enumKeyToCode(v.phoneType, PHONE_TYPE_BY_KEY) ?? null
            ch.push('phoneType')
          }
          if ('squareFootage' in v) {
            l.squareFootage = v.squareFootage ?? null
            ch.push('squareFootage')
          }
          if ('treatmentRoomCount' in v) {
            l.treatmentRoomCount = v.treatmentRoomCount ?? null
            ch.push('treatmentRoomCount')
          }
          if ('tenure' in v) {
            l.tenure = enumKeyToCode(v.tenure, LOCATION_TENURE_BY_KEY) ?? null
            ch.push('tenure')
          }
          if ('hasMortgage' in v) {
            const next = v.hasMortgage ?? null
            const stored = storedBoolean(l.hasMortgage)
            if (next !== stored) {
              l.hasMortgage = next
              ch.push('hasMortgage')
              mortgageChanges.hasMortgage = { from: stored, to: next }
            }
          }
          if ('occupiedSince' in v) {
            l.occupiedSince = v.occupiedSince ?? null
            ch.push('occupiedSince')
          }
          if ('operatingSchedule' in v) {
            l.operatingSchedule =
              enumKeyToCode(v.operatingSchedule, OPERATING_SCHEDULE_BY_KEY) ?? null
            ch.push('operatingSchedule')
          }
          if ('operationalStatus' in v) {
            l.operationalStatus =
              enumKeyToCode(v.operationalStatus, OPERATIONAL_STATUS_BY_KEY) ?? null
            ch.push('operationalStatus')
          }
          if ('acquiredDate' in v) {
            l.acquiredDate = v.acquiredDate ?? null
            ch.push('acquiredDate')
          }
          let unitMove: LocationUnitMoveFields | undefined
          if (nextOperatingUnitId !== undefined && nextOperatingUnitId !== l.operatingUnitId) {
            unitMove = await locationUnitMoveFields(em, {
              locationIds: [l.id],
              previousUnitId: l.operatingUnitId,
              nextUnitId: nextOperatingUnitId,
            })
            l.operatingUnitId = nextOperatingUnitId
            ch.push('operatingUnitSlug')
            if (nextOperatingUnitId != null) {
              await deleteDirectGroupMembershipsForLocations(em, [l.id])
            }
          }
          const row = await repo.save(l)
          if (v.hours != null) {
            const existingMap = await loadHoursByLocationIds(em, [row.id])
            const existingHours = hoursToEntries(existingMap.get(row.id) ?? [])
            if (!hoursEntriesEqual(existingHours, v.hours)) {
              await replaceHours(em, row.id, v.hours)
              ch.push('hours')
            }
          }
          if (nextTagIds != null) {
            const existingTags = (await loadTagSlugsByLocationIds(em, [row.id])).get(row.id) ?? []
            const nextSorted = [...v.tagSlugs!].slice().sort()
            const existingSorted = existingTags.slice().sort()
            const same =
              nextSorted.length === existingSorted.length &&
              nextSorted.every((s, i) => s === existingSorted[i])
            if (!same) {
              await replaceTagAssignments(em, row.id, nextTagIds)
              ch.push('tagSlugs')
            }
          }
          const backgroundWork = await enqueueLocationTimeZoneChange(em, {
            orgId: row.orgId,
            locationSlug: row.slug,
            previousTimeZone,
            nextTimeZone: row.timeZone,
            requestedByUserId: p.homeUserId,
            actingAsUserId: p.actingAsUserId,
            recordJobAudit: false,
          })
          return { row, ch, backgroundWork, unitMove, flagChanges: mortgageChanges }
        })
        if (result == null) {
          sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
          return
        }
        saved = result.row
        changed = result.ch
        flagChanges = result.flagChanges
        queuedWork = result.backgroundWork
        move = result.unitMove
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
            action: 'LOCATION_UPDATED',
            resourceType: 'location',
            resourceId: saved.id,
            details: {
              changed,
              ...(Object.keys(flagChanges).length > 0 ? { flagChanges } : {}),
              ...(move != null
                ? {
                    operatingUnit: move.operatingUnit,
                    removedGroupUnitSlugs: move.removedGroupUnitSlugs,
                  }
                : {}),
            },
          },
          p,
        )
      }
      if (queuedWork != null && audit != null) {
        await audit.log(
          {
            action: 'scheduled_work.enqueue',
            resourceType: 'scheduled_work_item',
            resourceId: saved.orgId,
            details: {
              kind: queuedWork.kind,
              slug: queuedWork.slug,
              attempt: queuedWork.attempt,
            },
          },
          p,
        )
      }
      const hoursMap = await loadHoursByLocationIds(dataSource, [saved.id])
      const ouSlugMap = await loadOperatingUnitSlugByIds(
        dataSource,
        saved.operatingUnitId != null ? [saved.operatingUnitId] : [],
      )
      const tagSlugMap = await loadTagSlugsByLocationIds(dataSource, [saved.id])
      res.json({
        ...locationToResponse(
          saved,
          hoursToEntries(hoursMap.get(saved.id) ?? []),
          target.ownerOrgSlug,
          target.ownerName,
          target.ownerEhrSystem,
          target.ownerEhrPracticeId,
          saved.operatingUnitId != null ? (ouSlugMap.get(saved.operatingUnitId) ?? null) : null,
          tagSlugMap.get(saved.id) ?? [],
        ),
        backgroundWork: queuedWork,
      })
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Location', 'format-only')
      if (slugParsed == null) {
        return
      }
      const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, p, {
        featureKeys: ['org-admin.locations.manage', 'operational.facilities.manage'],
      })
      const repo = dataSource.getRepository(Location)
      const l =
        scopeOrgIds.length === 0
          ? null
          : await repo.findOne({ where: { slug: slugParsed, orgId: In(scopeOrgIds) } })
      if (l == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      if (l.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      if (!locationInNonclinicalScope(p.nonclinicalScope, l.id)) {
        sendOutOfUnitScopeNotFound(res, 'Location not found')
        return
      }
      const ownerLabels = await loadOrgOwnerLabels(dataSource, [l.orgId])
      const ownerSlug = ownerLabels.get(l.orgId)?.slug ?? null
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: l.orgId === p.effectiveOrgId ? null : ownerSlug,
        featureKeys: ['org-admin.locations.manage', 'operational.facilities.manage'],
        res,
      })
      if (target == null) return
      await dataSource.transaction(async (manager) => {
        l.deactivatedAt = new Date()
        await manager.getRepository(Location).save(l)
        await deleteDirectGroupMembershipsForLocations(manager, [l.id])
      })
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'LOCATION_DEACTIVATED',
            resourceType: 'location',
            resourceId: l.id,
            details: { slug: l.slug },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
