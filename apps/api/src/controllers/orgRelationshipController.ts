import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { OrgRelationshipResponse } from '@quiver/types'
import {
  createOrgRelationshipRequestSchema,
  orgRelationshipListQuerySchema,
  patchOrgRelationshipRequestSchema,
} from '@quiver/types'
import { Org } from '../entities/Org'
import { OrgRelationship } from '../entities/OrgRelationship'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBody, parseQuery } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { parseResourceSlugParam } from '../util/resourceSlug'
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
  listByOrgSlug: RequestHandler
  getBySlug: RequestHandler
  patchBySlug: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const parsed = parseQuery(req.query, orgRelationshipListQuerySchema)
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
      const parsed = parseBody(req.body, createOrgRelationshipRequestSchema)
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

    listByOrgSlug: async (req: Request, res: Response) => {
      const orgSlug = req.params.slug as string
      const o = await dataSource.getRepository(Org).findOne({ where: { slug: orgSlug } })
      if (o == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const rows = await dataSource
        .getRepository(OrgRelationship)
        .createQueryBuilder('r')
        .where('(r.sourceOrgId = :oid OR r.targetOrgId = :oid)', { oid: o.id })
        .orderBy('r.id', 'ASC')
        .getMany()
      res.json(rows.map(relToResponse))
    },

    getBySlug: async (req: Request, res: Response) => {
      const slugParsed = parseResourceSlugParam(req.params['slug'])
      if (slugParsed === 'invalid' || slugParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Relationship slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const r = await dataSource
        .getRepository(OrgRelationship)
        .findOne({ where: { slug: slugParsed } })
      if (r == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Relationship not found')
        return
      }
      res.json(relToResponse(r))
    },

    patchBySlug: async (req: Request, res: Response) => {
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const slugParsed = parseResourceSlugParam(req.params['slug'])
      if (slugParsed === 'invalid' || slugParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Relationship slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const parsed = parseBody(req.body, patchOrgRelationshipRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const repo = dataSource.getRepository(OrgRelationship)
      const r = await repo.findOne({ where: { slug: slugParsed } })
      if (r == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Relationship not found')
        return
      }
      if (parsed.value.isHipaaBa != null) {
        r.isHipaaBa = parsed.value.isHipaaBa
      }
      if (parsed.value.metadata !== undefined) {
        r.metadata = parsed.value.metadata
      }
      await repo.save(r)
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'RELATIONSHIP_UPDATED',
            resourceType: 'org_relationship',
            resourceId: r.id,
            details: { slug: r.slug, patch: parsed.value },
          },
          p,
        )
      }
      res.json(relToResponse(r))
    },

    remove: async (req: Request, res: Response) => {
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const slugParsed = parseResourceSlugParam(req.params['slug'])
      if (slugParsed === 'invalid' || slugParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Relationship slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const repo = dataSource.getRepository(OrgRelationship)
      const r = await repo.findOne({ where: { slug: slugParsed } })
      if (r == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Relationship not found')
        return
      }
      const relId = r.id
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
            resourceId: relId,
            details: snap,
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
