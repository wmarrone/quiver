import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { LocationResponse } from '@quiver/types'
import { isLocationType } from '@quiver/types'
import { Location } from '../entities/Location'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseCreateLocationBody, parsePatchLocationBody } from '../schemas/locations'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import type { Principal } from '../types/principal'

function parseBoolQuery(v: unknown): boolean {
  if (v == null) {
    return false
  }
  if (typeof v === 'string') {
    return v === '1' || v.toLowerCase() === 'true'
  }
  return v === true
}

function firstParam(v: string | string[] | undefined): string | undefined {
  if (Array.isArray(v)) {
    return v[0]
  }
  return v
}

function parseLocationIdParam(raw: string | string[] | undefined): number | null | 'invalid' {
  const s = firstParam(raw)
  if (s == null) {
    return null
  }
  const n = Number(s)
  if (!Number.isInteger(n) || n <= 0) {
    return 'invalid'
  }
  return n
}

function assertNoOrgIdInBody(req: Request, res: Response): boolean {
  const body = req.body as Record<string, unknown> | null | undefined
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return true
  }
  if ('orgId' in body || 'org_id' in body) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid request',
      'orgId must not appear in the body; organization is taken from context.',
    )
    return false
  }
  return true
}

function locationToResponse(l: Location): LocationResponse {
  return {
    id: l.id,
    slug: l.slug,
    orgId: l.orgId,
    name: l.name,
    type: l.type as LocationResponse['type'],
    addressLine1: l.addressLine1,
    addressLine2: l.addressLine2,
    city: l.city,
    state: l.state,
    postalCode: l.postalCode,
    country: l.country,
    phone: l.phone,
    deactivatedAt: l.deactivatedAt != null ? l.deactivatedAt.toISOString() : null,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  }
}

export function createLocationController(dataSource: DataSource): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  update: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const qb = dataSource
        .getRepository(Location)
        .createQueryBuilder('l')
        .where('l.orgId = :orgId', { orgId: p.effectiveOrgId })
        .orderBy('l.name', 'ASC')
      if (!includeDeactivated) {
        qb.andWhere('l.deactivatedAt IS NULL')
      }
      if (req.query.type != null && req.query.type !== '') {
        if (typeof req.query.type !== 'string' || !isLocationType(req.query.type)) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid query',
            'type must be physical or virtual',
          )
          return
        }
        qb.andWhere('l.type = :t', { t: req.query.type })
      }
      const rows = await qb.getMany()
      res.json(rows.map(locationToResponse))
    },

    get: async (req: Request, res: Response) => {
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const idParsed = parseLocationIdParam(req.params['id'])
      if (idParsed === 'invalid') {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid id',
          'Location id must be a positive integer',
        )
        return
      }
      if (idParsed == null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid id', 'Location id is required')
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const l = await dataSource
        .getRepository(Location)
        .findOne({ where: { id: idParsed, orgId: p.effectiveOrgId } })
      if (l == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      if (!includeDeactivated && l.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      res.json(locationToResponse(l))
    },

    create: async (req: Request, res: Response) => {
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      if (!assertNoOrgIdInBody(req, res)) {
        return
      }
      const parsed = parseCreateLocationBody(req.body)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const orgId = p.effectiveOrgId
      const repo = dataSource.getRepository(Location)
      const l = repo.create({
        orgId,
        name: parsed.value.name,
        type: parsed.value.type,
        addressLine1: parsed.value.addressLine1,
        addressLine2: parsed.value.addressLine2,
        city: parsed.value.city,
        state: parsed.value.state,
        postalCode: parsed.value.postalCode,
        country: parsed.value.country,
        phone: parsed.value.phone,
        deactivatedAt: null,
      })
      try {
        await repo.save(l)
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
            action: 'LOCATION_CREATED',
            resourceType: 'location',
            resourceId: l.id,
            details: { name: l.name, type: l.type, slug: l.slug },
          },
          p,
        )
      }
      res.status(201).json(locationToResponse(l))
    },

    update: async (req: Request, res: Response) => {
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      if (!assertNoOrgIdInBody(req, res)) {
        return
      }
      const idParsed = parseLocationIdParam(req.params['id'])
      if (idParsed === 'invalid' || idParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid id',
          'Location id must be a positive integer',
        )
        return
      }
      const parsed = parsePatchLocationBody(req.body)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const repo = dataSource.getRepository(Location)
      const l = await repo.findOne({ where: { id: idParsed, orgId: p.effectiveOrgId } })
      if (l == null || l.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      const changed: string[] = []
      if (parsed.value.name != null) {
        l.name = parsed.value.name
        changed.push('name')
      }
      if (parsed.value.type != null) {
        l.type = parsed.value.type
        changed.push('type')
      }
      for (const k of [
        'addressLine1',
        'addressLine2',
        'city',
        'state',
        'postalCode',
        'country',
        'phone',
      ] as const) {
        if (k in parsed.value) {
          ;(l as unknown as Record<string, unknown>)[k] = parsed.value[k]
          changed.push(k)
        }
      }
      try {
        await repo.save(l)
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
            resourceId: l.id,
            details: { changed },
          },
          p,
        )
      }
      res.json(locationToResponse(l))
    },

    remove: async (req: Request, res: Response) => {
      const p = (req as Request & { principal?: Principal }).principal
      if (p == null) {
        return
      }
      const idParsed = parseLocationIdParam(req.params['id'])
      if (idParsed === 'invalid' || idParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid id',
          'Location id must be a positive integer',
        )
        return
      }
      const repo = dataSource.getRepository(Location)
      const l = await repo.findOne({ where: { id: idParsed, orgId: p.effectiveOrgId } })
      if (l == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      if (l.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      l.deactivatedAt = new Date()
      await repo.save(l)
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
