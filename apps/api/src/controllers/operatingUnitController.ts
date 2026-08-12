import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import {
  createOperatingUnitRequestSchema,
  patchOperatingUnitRequestSchema,
  type OperatingUnitResponse,
} from '@quiver/types'
import { Location } from '../entities/Location'
import { OperatingUnit } from '../entities/OperatingUnit'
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

function operatingUnitToResponse(
  row: OperatingUnit,
  ownerOrgSlug: string,
  ownerName: string,
): OperatingUnitResponse {
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    ownerOrgSlug,
    ownerName,
    name: row.name,
    code: row.code,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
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
      const ownerLabels = await loadOrgOwnerLabels(
        dataSource,
        rows.map((r) => r.orgId),
      )
      res.json(
        rows.map((row) => {
          const owner = ownerLabels.get(row.orgId)
          return operatingUnitToResponse(row, owner?.slug ?? '', owner?.name ?? '')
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
      const ownerLabels = await loadOrgOwnerLabels(dataSource, [row.orgId])
      const owner = ownerLabels.get(row.orgId)
      res.json(operatingUnitToResponse(row, owner?.slug ?? '', owner?.name ?? ''))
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
      if (!target.isPractice) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'Operating units must be owned by a practice (set ownerPracticeSlug when operating as a Network)',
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
      res.status(201).json(operatingUnitToResponse(saved, target.ownerOrgSlug, target.ownerName))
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
      res.json(operatingUnitToResponse(existing, target.ownerOrgSlug, target.ownerName))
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

      const { clearedLocationCount, clearedPlanUnitCount } = await dataSource.transaction(
        async (manager) => {
          const ouRepo = manager.getRepository(OperatingUnit)
          row.deactivatedAt = new Date()
          row.code = null
          await ouRepo.save(row)
          await deleteGrantsForOperatingUnit(manager, row.id)
          const clearLocResult = await manager
            .getRepository(Location)
            .createQueryBuilder()
            .update(Location)
            .set({ operatingUnitId: null })
            .where('operating_unit_id = :id', { id: row.id })
            .execute()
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
            clearedLocationCount: clearLocResult.affected ?? 0,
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
