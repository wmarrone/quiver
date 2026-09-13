import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import {
  createLocationTagRequestSchema,
  patchLocationTagRequestSchema,
  type LocationTagResponse,
} from '@quiver/types'
import { LocationTag } from '../entities/LocationTag'
import { LocationTagAssignment } from '../entities/LocationTagAssignment'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  loadOrgOwnerLabels,
  resolveOpsWriteTarget,
} from '../services/operational/opsScopeWriteTarget'
import { resolveOpsScopeOrgIds } from '../services/operational/resolveOpsScope'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
} from '../services/authz/resolveNonclinicalScope'
import type { Principal } from '../types/principal'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { parseBoolQuery } from '../util/requestQuery'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBody } from '../util/zodBody'

function locationTagToResponse(
  row: LocationTag,
  ownerOrgSlug: string,
  ownerName: string,
  ownerEhrSystem: number | null,
  ownerEhrPracticeId: string | null,
): LocationTagResponse {
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    ownerOrgSlug,
    ownerName,
    ownerEhrSystem,
    ownerEhrPracticeId,
    name: row.name,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export function createLocationTagController(dataSource: DataSource): {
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
        .getRepository(LocationTag)
        .createQueryBuilder('t')
        .where('t.orgId IN (:...orgIds)', { orgIds: scopeOrgIds })
        .orderBy('t.name', 'ASC')
      if (!includeDeactivated) {
        qb.andWhere('t.deactivatedAt IS NULL')
      }
      const rows = await qb.getMany()
      const ownerLabels = await loadOrgOwnerLabels(
        dataSource,
        rows.map((r) => r.orgId),
      )
      res.json(
        rows.map((row) => {
          const owner = ownerLabels.get(row.orgId)
          return locationTagToResponse(
            row,
            owner?.slug ?? '',
            owner?.name ?? '',
            owner?.ehrSystem ?? null,
            owner?.ehrPracticeId ?? null,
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
      const slugParsed = requireSlugParam(req, res, 'Location tag', 'format-or-missing')
      if (slugParsed == null) return
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const row = await dataSource.getRepository(LocationTag).findOne({
        where: { slug: slugParsed, orgId: In(scopeOrgIds) },
      })
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found', 'Location tag not found')
        return
      }
      if (!includeDeactivated && row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found', 'Location tag not found')
        return
      }
      const ownerLabels = await loadOrgOwnerLabels(dataSource, [row.orgId])
      const owner = ownerLabels.get(row.orgId)
      res.json(
        locationTagToResponse(
          row,
          owner?.slug ?? '',
          owner?.name ?? '',
          owner?.ehrSystem ?? null,
          owner?.ehrPracticeId ?? null,
        ),
      )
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
      const parsed = parseBody(req.body, createLocationTagRequestSchema)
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
          'Location tags must be owned by a practice (set ownerPracticeSlug when operating as a Network)',
        )
        return
      }
      let saved: LocationTag
      try {
        const repo = dataSource.getRepository(LocationTag)
        const row = repo.create({
          orgId: target.ownerOrgId,
          name: v.name,
          deactivatedAt: null,
        })
        saved = await repo.save(row)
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
            action: 'LOCATION_TAG_CREATED',
            resourceType: 'location_tag',
            resourceId: saved.id,
            details: {
              name: saved.name,
              slug: saved.slug,
              ownerOrgSlug: target.ownerOrgSlug,
              targetPracticeSlug: v.ownerPracticeSlug ?? null,
            },
          },
          p,
        )
      }
      res.status(201).json(
        locationTagToResponse(
          saved,
          target.ownerOrgSlug,
          target.ownerName,
          target.ownerEhrSystem,
          target.ownerEhrPracticeId,
        ),
      )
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
      const slugParsed = requireSlugParam(req, res, 'Location tag', 'format-only')
      if (slugParsed == null) return
      const parsed = parseBody(req.body, patchLocationTagRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const repo = dataSource.getRepository(LocationTag)
      const existing = await repo.findOne({
        where: { slug: slugParsed, orgId: In(scopeOrgIds) },
      })
      if (existing == null || existing.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found', 'Location tag not found')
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

      try {
        await repo.save(existing)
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

      if (changed.length > 0) {
        const audit = (
          req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
        ).audit
        if (audit) {
          await audit.log(
            {
              action: 'LOCATION_TAG_UPDATED',
              resourceType: 'location_tag',
              resourceId: existing.id,
              details: { changed },
            },
            p,
          )
        }
      }
      res.json(
        locationTagToResponse(
          existing,
          target.ownerOrgSlug,
          target.ownerName,
          target.ownerEhrSystem,
          target.ownerEhrPracticeId,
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
      const slugParsed = requireSlugParam(req, res, 'Location tag', 'format-or-missing')
      if (slugParsed == null) return
      const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, p.effectiveOrgId)
      const repo = dataSource.getRepository(LocationTag)
      const row = await repo.findOne({
        where: { slug: slugParsed, orgId: In(scopeOrgIds) },
      })
      if (row == null || row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found', 'Location tag not found')
        return
      }
      const ownerLabels = await loadOrgOwnerLabels(dataSource, [row.orgId])
      const existingOwnerSlug = ownerLabels.get(row.orgId)?.slug ?? null
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: row.orgId === p.effectiveOrgId ? null : existingOwnerSlug,
        res,
      })
      if (target == null) return

      const clearedAssignments = await dataSource.transaction(async (manager) => {
        const tagRepo = manager.getRepository(LocationTag)
        row.deactivatedAt = new Date()
        await tagRepo.save(row)
        const del = await manager
          .getRepository(LocationTagAssignment)
          .delete({ locationTagId: row.id })
        return del.affected ?? 0
      })

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'LOCATION_TAG_DEACTIVATED',
            resourceType: 'location_tag',
            resourceId: row.id,
            details: { slug: row.slug, clearedAssignmentCount: clearedAssignments },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
