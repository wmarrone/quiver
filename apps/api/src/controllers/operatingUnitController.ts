import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { In, IsNull } from 'typeorm'
import {
  createOperatingUnitRequestSchema,
  patchOperatingUnitRequestSchema,
  putOperatingUnitMembersRequestSchema,
  type OperatingUnitKind,
  type OperatingUnitResponse,
} from '@quiver/types'
import { Location } from '../entities/Location'
import { OperatingUnit } from '../entities/OperatingUnit'
import { Org } from '../entities/Org'
import { VcpPlanUnit } from '../entities/VcpPlanUnit'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { deleteGrantsForOperatingUnit } from '../services/authz/nonclinicalGrantService'
import {
  loadOrgOwnerLabels,
  resolveOpsWriteTarget,
} from '../services/operational/opsScopeWriteTarget'
import { resolveOpsScopeOrgIds } from '../services/operational/resolveOpsScope'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
  operatingUnitInNonclinicalScope,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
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
  loadGroupUnitMembersFor,
  ownerCanHaveOperatingUnit,
  replaceGroupUnitMembers,
} from '../services/operational/expandOperatingUnit'

class GroupMembershipValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GroupMembershipValidationError'
  }
}

function baseOperatingUnitResponse(
  row: OperatingUnit,
  ownerOrgSlug: string,
  ownerName: string,
  ownerEhrSystem: number | null,
  ownerEhrPracticeId: string | null,
  kind: OperatingUnitKind,
): OperatingUnitResponse {
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    ownerOrgSlug,
    ownerName,
    ownerEhrSystem,
    ownerEhrPracticeId,
    name: row.name,
    code: row.code,
    kind,
    memberLeafUnits: [],
    memberLocations: [],
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

async function operatingUnitsToResponses(
  dataSource: DataSource,
  rows: OperatingUnit[],
): Promise<OperatingUnitResponse[]> {
  const ownerLabels = await loadOrgOwnerLabels(
    dataSource,
    rows.map((r) => r.orgId),
  )
  const ownerOrgs =
    rows.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: { id: In([...new Set(rows.map((r) => r.orgId))]) },
          select: ['id', 'isPracticeGroup'],
        })
  const groupByOrg = new Map(ownerOrgs.map((o) => [o.id, o.isPracticeGroup === true]))
  const groupUnitIds = rows.filter((r) => groupByOrg.get(r.orgId) === true).map((r) => r.id)
  const membersByUnit = await loadGroupUnitMembersFor(dataSource, groupUnitIds)
  const memberOrgIds = [...membersByUnit.values()].flatMap((m) => [
    ...m.leafUnits.map((u) => u.orgId),
    ...m.locations.map((l) => l.orgId),
  ])
  const memberLabels = await loadOrgOwnerLabels(dataSource, memberOrgIds)
  const out: OperatingUnitResponse[] = []
  for (const row of rows) {
    const owner = ownerLabels.get(row.orgId)
    const kind: OperatingUnitKind = groupByOrg.get(row.orgId) === true ? 'group' : 'leaf'
    const base = baseOperatingUnitResponse(
      row,
      owner?.slug ?? '',
      owner?.name ?? '',
      owner?.ehrSystem ?? null,
      owner?.ehrPracticeId ?? null,
      kind,
    )
    if (kind === 'group') {
      const members = membersByUnit.get(row.id) ?? { leafUnits: [], locations: [] }
      base.memberLeafUnits = members.leafUnits.map((u) => {
        const o = memberLabels.get(u.orgId)
        return {
          slug: u.slug,
          name: u.name,
          ownerOrgSlug: o?.slug ?? '',
          ownerName: o?.name ?? '',
        }
      })
      base.memberLocations = members.locations.map((l) => {
        const o = memberLabels.get(l.orgId)
        return {
          slug: l.slug,
          name: l.name,
          ownerOrgSlug: o?.slug ?? '',
          ownerName: o?.name ?? '',
        }
      })
    }
    out.push(base)
  }
  return out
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
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const qb = dataSource
        .getRepository(OperatingUnit)
        .createQueryBuilder('ou')
        .where('ou.orgId IN (:...orgIds)', { orgIds: scopeOrgIds })
        .orderBy('ou.name', 'ASC')
      if (p.nonclinicalScope.kind === 'units') {
        const unitIds = p.nonclinicalScope.operatingUnitIds
        if (unitIds.length === 0) {
          res.json([])
          return
        }
        qb.andWhere('ou.id IN (:...unitIds)', { unitIds })
      }
      if (!includeDeactivated) {
        qb.andWhere('ou.deactivatedAt IS NULL')
      }
      const rows = await qb.getMany()
      res.json(await operatingUnitsToResponses(dataSource, rows))
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Operating unit', 'format-or-missing')
      if (slugParsed == null) return
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const row = await dataSource.getRepository(OperatingUnit).findOne({
        where: { slug: slugParsed, orgId: In(scopeOrgIds) },
      })
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found', 'Operating unit not found')
        return
      }
      if (!includeDeactivated && row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found', 'Operating unit not found')
        return
      }
      if (!operatingUnitInNonclinicalScope(p.nonclinicalScope, row.id)) {
        sendOutOfUnitScopeNotFound(res, 'Operating unit not found')
        return
      }
      const [mapped] = await operatingUnitsToResponses(dataSource, [row])
      res.json(mapped)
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
      const parsed = parseBody(req.body, createOperatingUnitRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: v.ownerPracticeSlug,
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
      if (
        !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
      ) {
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
      const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const repo = dataSource.getRepository(OperatingUnit)
      const existing = await repo.findOne({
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
      if (
        !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
      ) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Operating unit', 'format-or-missing')
      if (slugParsed == null) return
      const parsed = parseBody(req.body, putOperatingUnitMembersRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const repo = dataSource.getRepository(OperatingUnit)
      const row = await repo.findOne({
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
      try {
        await dataSource.transaction(async (manager) => {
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
        })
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
      if (
        !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
      ) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Operating unit', 'format-or-missing')
      if (slugParsed == null) return
      const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const repo = dataSource.getRepository(OperatingUnit)
      const row = await repo.findOne({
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
