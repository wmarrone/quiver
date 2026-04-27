import type { Request, RequestHandler, Response } from 'express'
import { IsNull, type DataSource, type FindOptionsWhere } from 'typeorm'
import type { OrgResponse } from '@quiver/types'
import { createOrgRequestSchema, patchOrgRequestSchema } from '@quiver/types'
import { ORG_TYPE_BY_CODE } from '@quiver/types'
import { Org } from '../entities/Org'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBody } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import type { Principal } from '../types/principal'

function orgToResponse(o: Org): OrgResponse {
  return {
    id: o.id,
    slug: o.slug,
    name: o.name,
    type: o.type,
    isHipaaCe: o.isHipaaCe,
    deactivatedAt: o.deactivatedAt != null ? o.deactivatedAt.toISOString() : null,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  }
}

function parseBoolQuery(v: unknown): boolean {
  if (v == null) {
    return false
  }
  if (typeof v === 'string') {
    return v === '1' || v.toLowerCase() === 'true'
  }
  return v === true
}

/**
 * @returns `undefined` = param absent; `null` = invalid; `number` = valid code
 */
function parseTypeFilter(v: unknown): { ok: true; value: number | null } | { ok: false } {
  if (v == null || v === '') {
    return { ok: true, value: null }
  }
  const n = Number(v)
  if (!Number.isInteger(n)) {
    return { ok: false }
  }
  return { ok: true, value: n }
}

export function createOrgController(dataSource: DataSource): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  update: RequestHandler
  deactivate: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const typeParsed = parseTypeFilter(req.query.type)
      if (!typeParsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', 'type must be an integer')
        return
      }
      const typeFilter = typeParsed.value
      if (typeFilter != null && !ORG_TYPE_BY_CODE.has(typeFilter)) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid query',
          'type is not a valid organization type',
        )
        return
      }
      const where: FindOptionsWhere<Org> = {}
      if (typeFilter != null) {
        where.type = typeFilter
      }
      if (!includeDeactivated) {
        where.deactivatedAt = IsNull()
      }
      const rows = await dataSource.getRepository(Org).find({
        where,
        order: { name: 'ASC' },
      })
      res.json(rows.map(orgToResponse))
    },

    get: async (req: Request, res: Response) => {
      const slug = req.params.slug as string
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const o = await dataSource.getRepository(Org).findOne({ where: { slug } })
      if (o == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      if (!includeDeactivated && o.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      res.json(orgToResponse(o))
    },

    create: async (req: Request, res: Response) => {
      const parsed = parseBody(req.body, createOrgRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const repo = dataSource.getRepository(Org)
      if (parsed.value.slug != null) {
        const taken = await repo.findOne({ where: { slug: parsed.value.slug } })
        if (taken != null) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'An organization with this slug already exists.',
          )
          return
        }
      }
      const o = repo.create({
        name: parsed.value.name,
        type: parsed.value.type,
        isHipaaCe: parsed.value.isHipaaCe ?? false,
        deactivatedAt: null,
        ...(parsed.value.slug != null ? { slug: parsed.value.slug } : {}),
      })
      try {
        await repo.save(o)
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'An organization with this slug already exists.',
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
            action: 'ORG_CREATED',
            resourceType: 'org',
            resourceId: o.id,
            details: { slug: o.slug, name: o.name, type: o.type },
          },
          p,
        )
      }
      res.status(201).json(orgToResponse(o))
    },

    update: async (req: Request, res: Response) => {
      const slug = req.params.slug as string
      const parsed = parseBody(req.body, patchOrgRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const repo = dataSource.getRepository(Org)
      const o = await repo.findOne({ where: { slug } })
      if (o == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      if (parsed.value.name != null) {
        o.name = parsed.value.name
      }
      if (parsed.value.type != null) {
        o.type = parsed.value.type
      }
      if (parsed.value.isHipaaCe != null) {
        o.isHipaaCe = parsed.value.isHipaaCe
      }
      if (parsed.value.deactivatedAt === null) {
        o.deactivatedAt = null
      }
      if (parsed.value.slug != null) {
        if (parsed.value.slug !== o.slug) {
          const taken = await repo.findOne({ where: { slug: parsed.value.slug } })
          if (taken != null) {
            sendProblem(
              res,
              409,
              PROBLEM_TYPES.conflict,
              'Duplicate slug',
              'An organization with this slug already exists.',
            )
            return
          }
        }
        o.slug = parsed.value.slug
      }
      try {
        await repo.save(o)
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'An organization with this slug already exists.',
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
            action: 'ORG_UPDATED',
            resourceType: 'org',
            resourceId: o.id,
            details: { slug: o.slug, patch: parsed.value },
          },
          p,
        )
      }
      res.json(orgToResponse(o))
    },

    deactivate: async (req: Request, res: Response) => {
      const slug = req.params.slug as string
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const repo = dataSource.getRepository(Org)
      const o = await repo.findOne({ where: { slug } })
      if (o == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      o.deactivatedAt = new Date()
      await repo.save(o)
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'ORG_DEACTIVATED',
            resourceType: 'org',
            resourceId: o.id,
            details: { slug: o.slug },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
