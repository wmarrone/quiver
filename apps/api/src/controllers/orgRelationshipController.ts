import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { OrgRelationshipResponse } from '@quiver/types'
import { Org } from '../entities/Org'
import { OrgRelationship } from '../entities/OrgRelationship'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  parseCreateOrgRelationshipBody,
  parseOrgRelationshipListQuery,
} from '../schemas/orgRelationships'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import type { Principal } from '../types/principal'

function relToResponse(r: OrgRelationship): OrgRelationshipResponse {
  return {
    id: r.id,
    slug: r.slug,
    sourceOrgId: r.sourceOrgId,
    targetOrgId: r.targetOrgId,
    context: r.context,
    isHipaaBa: r.isHipaaBa,
    metadata: r.metadata,
    deactivatedAt: r.deactivatedAt != null ? r.deactivatedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }
}

export function createOrgRelationshipController(dataSource: DataSource): {
  list: RequestHandler
  create: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const parsed = parseOrgRelationshipListQuery(req.query as Record<string, unknown>)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
        return
      }
      const qb = dataSource
        .getRepository(OrgRelationship)
        .createQueryBuilder('r')
        .orderBy('r.id', 'ASC')
      if (parsed.value.sourceOrgId != null) {
        qb.andWhere('r.sourceOrgId = :s', { s: parsed.value.sourceOrgId })
      }
      if (parsed.value.targetOrgId != null) {
        qb.andWhere('r.targetOrgId = :t', { t: parsed.value.targetOrgId })
      }
      if (parsed.value.context != null) {
        qb.andWhere('r.context = :c', { c: parsed.value.context })
      }
      const rows = await qb.getMany()
      res.json(rows.map(relToResponse))
    },

    create: async (req: Request, res: Response) => {
      const parsed = parseCreateOrgRelationshipBody(req.body)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      if (parsed.value.sourceOrgId === parsed.value.targetOrgId) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid relationship',
          'Source and target organization must differ.',
        )
        return
      }
      const orgRepo = dataSource.getRepository(Org)
      const [src, tgt] = await Promise.all([
        orgRepo.findOne({ where: { id: parsed.value.sourceOrgId } }),
        orgRepo.findOne({ where: { id: parsed.value.targetOrgId } }),
      ])
      if (src == null || tgt == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid reference',
          'sourceOrgId and targetOrgId must refer to existing organizations.',
        )
        return
      }
      const relRepo = dataSource.getRepository(OrgRelationship)
      const duplicate = await relRepo.findOne({
        where: {
          sourceOrgId: parsed.value.sourceOrgId,
          targetOrgId: parsed.value.targetOrgId,
          context: parsed.value.context,
        },
      })
      if (duplicate != null) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Relationship already exists',
          'A relationship with the same source, target, and context already exists.',
        )
        return
      }
      const rel = relRepo.create({
        sourceOrgId: parsed.value.sourceOrgId,
        targetOrgId: parsed.value.targetOrgId,
        context: parsed.value.context,
        isHipaaBa: parsed.value.isHipaaBa ?? false,
        deactivatedAt: null,
        metadata: parsed.value.metadata ?? null,
      })
      try {
        await relRepo.save(rel)
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Relationship already exists',
            'A relationship with the same source, target, and context already exists.',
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
            action: 'RELATIONSHIP_CREATED',
            resourceType: 'org_relationship',
            resourceId: rel.id,
            details: {
              sourceOrgId: rel.sourceOrgId,
              targetOrgId: rel.targetOrgId,
              context: rel.context,
            },
          },
          p,
        )
      }
      res.status(201).json(relToResponse(rel))
    },

    remove: async (req: Request, res: Response) => {
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id < 1) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid id')
        return
      }
      const repo = dataSource.getRepository(OrgRelationship)
      const r = await repo.findOne({ where: { id } })
      if (r == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Relationship not found')
        return
      }
      const snap = { ...relToResponse(r) }
      await repo.remove(r)
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'RELATIONSHIP_DELETED',
            resourceType: 'org_relationship',
            resourceId: id,
            details: snap,
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
