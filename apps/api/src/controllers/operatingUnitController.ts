import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { In, IsNull } from 'typeorm'
import {
  createOperatingUnitRequestSchema,
  patchOperatingUnitRequestSchema,
  putOperatingUnitMembersRequestSchema,
} from '@quiver/types'
import { Location } from '../entities/Location'
import { OperatingUnit } from '../entities/OperatingUnit'
import { OperatingUnitMemberLocation } from '../entities/OperatingUnitMemberLocation'
import { OperatingUnitMemberUnit } from '../entities/OperatingUnitMemberUnit'
import { Org } from '../entities/Org'
import { VcpPlanUnit } from '../entities/VcpPlanUnit'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { deleteGrantsForOperatingUnit } from '../services/authz/nonclinicalGrantService'
import {
  getOperatingUnit,
  listOperatingUnits,
  operatingUnitsToResponses,
} from '../services/iwmsReads/operatingUnits'
import {
  loadOrgOwnerLabels,
  resolveOpsWriteTarget,
} from '../services/operational/opsScopeWriteTarget'
import { resolveReadableOpsScopeOrgIds } from '../services/operational/readableOpsScope'
import { assertUnrestrictedNonclinical } from '../services/authz/resolveNonclinicalScope'
import type { Principal } from '../types/principal'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { applyPatchFields } from '../util/patch'
import { parseBoolQuery } from '../util/requestQuery'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBody } from '../util/zodBody'
import {
  assertExclusiveGroupMembership,
  deleteGroupMembershipsForGroupUnit,
  deleteGroupMembershipsForLeafUnit,
  isGroupOperatingUnit,
  ownerCanHaveOperatingUnit,
  replaceGroupUnitMembers,
} from '../services/operational/expandOperatingUnit'
import { sendIwmsRead } from './sendIwmsRead'

class GroupMembershipValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GroupMembershipValidationError'
  }
}

function sendOperatingUnitDuplicateConflict(res: Response, err: unknown): boolean {
  if (!isMysqlDuplicateKeyError(err)) return false
  const message = err instanceof Error ? err.message : String(err)
  if (message.includes('UQ_operating_unit_org_code')) {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.conflict,
      'Duplicate code',
      'An operating unit with this code already exists in the practice.',
    )
    return true
  }
  if (
    message.includes('UQ_operating_unit_member_unit_leaf') ||
    message.includes('UQ_operating_unit_member_location_loc')
  ) {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.conflict,
      'Member already assigned',
      'A leaf operating unit or location can belong to at most one group unit.',
    )
    return true
  }
  sendProblem(
    res,
    409,
    PROBLEM_TYPES.conflict,
    'Duplicate slug',
    'Could not allocate a unique slug; retry the request.',
  )
  return true
}

export function createOperatingUnitController(dataSource: DataSource): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  update: RequestHandler
  replaceMembers: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const result = await listOperatingUnits(dataSource, p, {
        includeDeactivated: parseBoolQuery(req.query.includeDeactivated),
      })
      await sendIwmsRead(req, res, p, result)
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const result = await getOperatingUnit(dataSource, p, {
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
      const parsed = parseBody(req.body, createOperatingUnitRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: v.ownerPracticeSlug,
        featureKeys: ['operational.facilities.manage'],
        res,
      })
      if (target == null) return
      const ownerOrg = await dataSource.getRepository(Org).findOne({
        where: { id: target.ownerOrgId },
        select: ['id', 'type', 'isPracticeGroup'],
      })
      if (ownerOrg == null || !ownerCanHaveOperatingUnit(ownerOrg)) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'Operating units must be owned by a practice, or by a practice-group Network (omit ownerPracticeSlug)',
        )
        return
      }
      let saved: OperatingUnit
      try {
        const repo = dataSource.getRepository(OperatingUnit)
        const row = repo.create({
          orgId: target.ownerOrgId,
          name: v.name,
          code: v.code ?? null,
          deactivatedAt: null,
        })
        saved = await repo.save(row)
      } catch (e) {
        if (sendOperatingUnitDuplicateConflict(res, e)) return
        throw e
      }
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'OPERATING_UNIT_CREATED',
            resourceType: 'operating_unit',
            resourceId: saved.id,
            details: {
              name: saved.name,
              code: saved.code,
              slug: saved.slug,
              ownerOrgSlug: target.ownerOrgSlug,
              targetPracticeSlug: v.ownerPracticeSlug ?? null,
            },
          },
          p,
        )
      }
      const [created] = await operatingUnitsToResponses(dataSource, [saved])
      res.status(201).json(created)
    },

    update: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Operating unit', 'format-only')
      if (slugParsed == null) return
      const parsed = parseBody(req.body, patchOperatingUnitRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, p, {
        featureKeys: ['operational.facilities.manage'],
      })
      const repo = dataSource.getRepository(OperatingUnit)
      const existing =
        scopeOrgIds.length === 0
          ? null
          : await repo.findOne({
              where: { slug: slugParsed, orgId: In(scopeOrgIds) },
            })
      if (existing == null || existing.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found', 'Operating unit not found')
        return
      }
      const ownerLabels = await loadOrgOwnerLabels(dataSource, [existing.orgId])
      const existingOwnerSlug = ownerLabels.get(existing.orgId)?.slug ?? null
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: existing.orgId === p.effectiveOrgId ? null : existingOwnerSlug,
        featureKeys: ['operational.facilities.manage'],
        res,
      })
      if (target == null) return

      const changed: string[] = []
      if (v.name !== undefined && v.name !== existing.name) {
        existing.name = v.name
        changed.push('name')
      }
      applyPatchFields(existing, v, ['code'] as const, 'ifKeyInSource', changed)

      try {
        await repo.save(existing)
      } catch (e) {
        if (sendOperatingUnitDuplicateConflict(res, e)) return
        throw e
      }

      if (changed.length > 0) {
        const audit = (
          req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
        ).audit
        if (audit) {
          await audit.log(
            {
              action: 'OPERATING_UNIT_UPDATED',
              resourceType: 'operating_unit',
              resourceId: existing.id,
              details: { changed },
            },
            p,
          )
        }
      }
      const [updated] = await operatingUnitsToResponses(dataSource, [existing])
      res.json(updated)
    },

    replaceMembers: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Operating unit', 'format-or-missing')
      if (slugParsed == null) return
      const parsed = parseBody(req.body, putOperatingUnitMembersRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, p, {
        featureKeys: ['operational.facilities.manage'],
      })
      const repo = dataSource.getRepository(OperatingUnit)
      const row =
        scopeOrgIds.length === 0
          ? null
          : await repo.findOne({
              where: { slug: slugParsed, orgId: In(scopeOrgIds) },
            })
      if (row == null || row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found', 'Operating unit not found')
        return
      }
      if (!(await isGroupOperatingUnit(dataSource, row))) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'Only practice-group operating units have members. Assign locations on the leaf unit or location form.',
        )
        return
      }
      const ownerLabels = await loadOrgOwnerLabels(dataSource, [row.orgId])
      const existingOwnerSlug = ownerLabels.get(row.orgId)?.slug ?? null
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: row.orgId === p.effectiveOrgId ? null : existingOwnerSlug,
        featureKeys: ['operational.facilities.manage'],
        res,
      })
      if (target == null) return

      const leafSlugs = parsed.value.leafUnitSlugs
      const locSlugs = parsed.value.locationSlugs
      const leafUnits =
        leafSlugs.length === 0
          ? []
          : await repo.find({
              where: { slug: In(leafSlugs), orgId: In(scopeOrgIds), deactivatedAt: IsNull() },
            })
      if (leafUnits.length !== new Set(leafSlugs).size) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid members',
          'Each leafUnitSlug must refer to an eligible member.',
        )
        return
      }
      const locations =
        locSlugs.length === 0
          ? []
          : await dataSource.getRepository(Location).find({
              where: { slug: In(locSlugs), orgId: In(scopeOrgIds), deactivatedAt: IsNull() },
            })
      if (locations.length !== new Set(locSlugs).size) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid members',
          'Each locationSlug must refer to an eligible member.',
        )
        return
      }
      let previousLeafUnitSlugs: string[] = []
      let previousLocationSlugs: string[] = []
      try {
        const previous = await dataSource.transaction(async (manager) => {
          // Accepted: previous members are read without FOR UPDATE, so two concurrent replaces can log the same previous set. Stored members are last-writer-wins.
          const leafLinks = await manager.getRepository(OperatingUnitMemberUnit).find({
            where: { groupUnitId: row.id },
            select: ['groupUnitId', 'leafUnitId'],
          })
          const locationLinks = await manager.getRepository(OperatingUnitMemberLocation).find({
            where: { groupUnitId: row.id },
            select: ['groupUnitId', 'locationId'],
          })
          const leafIds = leafLinks.map((link) => link.leafUnitId)
          const locationIds = locationLinks.map((link) => link.locationId)
          const [leafRows, locationRows] = await Promise.all([
            leafIds.length === 0
              ? Promise.resolve([])
              : manager.getRepository(OperatingUnit).find({
                  where: { id: In(leafIds) },
                  select: ['id', 'slug'],
                }),
            locationIds.length === 0
              ? Promise.resolve([])
              : manager.getRepository(Location).find({
                  where: { id: In(locationIds) },
                  select: ['id', 'slug'],
                }),
          ])
          const exclusive = await assertExclusiveGroupMembership(manager, row, {
            leafUnitIds: leafUnits.map((u) => u.id),
            locationIds: locations.map((l) => l.id),
          })
          if (!exclusive.ok) {
            throw new GroupMembershipValidationError(exclusive.message)
          }
          await replaceGroupUnitMembers(manager, row.id, {
            leafUnitIds: leafUnits.map((u) => u.id),
            locationIds: locations.map((l) => l.id),
          })
          return {
            previousLeafUnitSlugs: leafRows.map((unit) => unit.slug).sort(),
            previousLocationSlugs: locationRows.map((location) => location.slug).sort(),
          }
        })
        previousLeafUnitSlugs = previous.previousLeafUnitSlugs
        previousLocationSlugs = previous.previousLocationSlugs
      } catch (e) {
        if (e instanceof GroupMembershipValidationError) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid members', e.message)
          return
        }
        if (sendOperatingUnitDuplicateConflict(res, e)) return
        throw e
      }
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'OPERATING_UNIT_UPDATED',
            resourceType: 'operating_unit',
            resourceId: row.id,
            details: {
              changed: ['members'],
              leafUnitSlugs: leafSlugs,
              locationSlugs: locSlugs,
              previousLeafUnitSlugs,
              previousLocationSlugs,
            },
          },
          p,
        )
      }
      const [mapped] = await operatingUnitsToResponses(dataSource, [row])
      res.json(mapped)
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Operating unit', 'format-or-missing')
      if (slugParsed == null) return
      const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, p, {
        featureKeys: ['operational.facilities.manage'],
      })
      const repo = dataSource.getRepository(OperatingUnit)
      const row =
        scopeOrgIds.length === 0
          ? null
          : await repo.findOne({
              where: { slug: slugParsed, orgId: In(scopeOrgIds) },
            })
      if (row == null || row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found', 'Operating unit not found')
        return
      }
      const ownerLabels = await loadOrgOwnerLabels(dataSource, [row.orgId])
      const existingOwnerSlug = ownerLabels.get(row.orgId)?.slug ?? null
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: row.orgId === p.effectiveOrgId ? null : existingOwnerSlug,
        featureKeys: ['operational.facilities.manage'],
        res,
      })
      if (target == null) return

      const isGroup = await isGroupOperatingUnit(dataSource, row)
      const { clearedLocationCount, clearedPlanUnitCount } = await dataSource.transaction(
        async (manager) => {
          const ouRepo = manager.getRepository(OperatingUnit)
          row.deactivatedAt = new Date()
          row.code = null
          await ouRepo.save(row)
          await deleteGrantsForOperatingUnit(manager, row.id)
          await deleteGroupMembershipsForGroupUnit(manager, row.id)
          await deleteGroupMembershipsForLeafUnit(manager, row.id)
          let clearedLocationCount = 0
          if (!isGroup) {
            const clearLocResult = await manager
              .getRepository(Location)
              .createQueryBuilder()
              .update(Location)
              .set({ operatingUnitId: null })
              .where('operating_unit_id = :id', { id: row.id })
              .execute()
            clearedLocationCount = clearLocResult.affected ?? 0
          }
          const clearPlanResult = await manager
            .getRepository(VcpPlanUnit)
            .createQueryBuilder()
            .update(VcpPlanUnit)
            .set({
              operatingUnitId: null,
              targetOrgId: null,
              locationId: null,
              scopeKey: null,
            })
            .where('operating_unit_id = :id', { id: row.id })
            .andWhere('deactivated_at IS NULL')
            .execute()
          return {
            clearedLocationCount,
            clearedPlanUnitCount: clearPlanResult.affected ?? 0,
          }
        },
      )

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'OPERATING_UNIT_DEACTIVATED',
            resourceType: 'operating_unit',
            resourceId: row.id,
            details: {
              slug: row.slug,
              clearedLocationCount,
              clearedPlanUnitCount,
              clearedCode: true,
            },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
