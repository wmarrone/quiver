import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  createAcquisitionDealRequestSchema,
  createAcquisitionRofrRequestSchema,
  patchAcquisitionDdStepRequestSchema,
  patchAcquisitionDealRequestSchema,
  patchAcquisitionRofrRequestSchema,
  setAcquisitionDealStatusRequestSchema,
} from '@quiver/types'
import {
  ACQUISITION_AUDIT_ACTIONS,
  ACQUISITION_AUDIT_RESOURCE,
} from '../audit/acquisitionAuditActions'
import { getGuestApexBaseUrl } from '../config/env'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  AcquisitionDealNotFoundError,
  AcquisitionDealRuleError,
} from '../services/acquisition/acquisitionDealErrors'
import { createAcquisitionDealService } from '../services/acquisition/acquisitionDealService'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import type { Principal } from '../types/principal'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBody } from '../util/zodBody'

function apexBase(): string {
  return getGuestApexBaseUrl()
}

async function audit(
  req: Request,
  p: Principal,
  action: string,
  details: Record<string, unknown>,
): Promise<void> {
  const writer = (req as Request & { audit?: AuditLogWriter }).audit
  if (writer == null) return
  await writer.log(
    {
      action,
      resourceType: ACQUISITION_AUDIT_RESOURCE,
      resourceId: 0,
      details,
    },
    p,
  )
}

function sendDealError(res: Response, err: unknown): boolean {
  if (err instanceof AcquisitionDealNotFoundError) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, err.message)
    return true
  }
  if (err instanceof AcquisitionDealRuleError) {
    sendProblem(res, 422, PROBLEM_TYPES.badRequest, 'Deal rule blocked this change', err.message, {
      code: err.code,
    })
    return true
  }
  return false
}

export function createAcquisitionDealController(dataSource: DataSource): {
  listBoard: RequestHandler
  create: RequestHandler
  get: RequestHandler
  patch: RequestHandler
  advance: RequestHandler
  moveBack: RequestHandler
  setStatus: RequestHandler
  addRofr: RequestHandler
  patchRofr: RequestHandler
  patchDdStep: RequestHandler
  invite: RequestHandler
  revoke: RequestHandler
} {
  const service = createAcquisitionDealService(dataSource)

  return {
    listBoard: async (req, res) => {
      const p = req.principal
      if (p == null) return
      try {
        res.json(await service.listBoard(p.effectiveOrgId))
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    create: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const parsed = parseBody(req.body, createAcquisitionDealRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const deal = await service.createDeal(parsed.value, p.userId, p.effectiveOrgId)
        await audit(req, p, ACQUISITION_AUDIT_ACTIONS.create, { dealSlug: deal.slug })
        res.status(201).json(deal)
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    get: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Deal')
      if (slug == null) return
      try {
        res.json(await service.getDeal(slug, p.effectiveOrgId))
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    patch: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Deal')
      if (slug == null) return
      const parsed = parseBody(req.body, patchAcquisitionDealRequestSchema, {
        legacyKeyMessages: {
          stage: 'Use POST .../advance or .../move-back to change stage',
          status: 'Use POST .../status to change status',
          ownerPracticeSlug: 'Deals are Arrow corporate records and are not owned by a practice',
        },
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const deal = await service.patchDeal(slug, parsed.value, p.effectiveOrgId)
        await audit(req, p, ACQUISITION_AUDIT_ACTIONS.update, { dealSlug: slug })
        res.json(deal)
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    advance: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Deal')
      if (slug == null) return
      try {
        const deal = await service.advance(slug, p.userId, p.effectiveOrgId)
        await audit(req, p, ACQUISITION_AUDIT_ACTIONS.advance, {
          dealSlug: slug,
          stage: deal.stage,
        })
        res.json(deal)
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    moveBack: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Deal')
      if (slug == null) return
      try {
        const deal = await service.moveBack(slug, p.userId, p.effectiveOrgId)
        await audit(req, p, ACQUISITION_AUDIT_ACTIONS.moveBack, {
          dealSlug: slug,
          stage: deal.stage,
        })
        res.json(deal)
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    setStatus: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Deal')
      if (slug == null) return
      const parsed = parseBody(req.body, setAcquisitionDealStatusRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const deal = await service.setStatus(slug, parsed.value, p.effectiveOrgId)
        await audit(req, p, ACQUISITION_AUDIT_ACTIONS.status, {
          dealSlug: slug,
          status: deal.status,
        })
        res.json(deal)
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    addRofr: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Deal')
      if (slug == null) return
      const parsed = parseBody(req.body, createAcquisitionRofrRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const deal = await service.addRofr(slug, parsed.value, p.effectiveOrgId)
        await audit(req, p, ACQUISITION_AUDIT_ACTIONS.rofrCreate, { dealSlug: slug })
        res.status(201).json(deal)
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    patchRofr: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Deal')
      if (slug == null) return
      const rofrSlug = typeof req.params['rofrSlug'] === 'string' ? req.params['rofrSlug'] : ''
      const parsed = parseBody(req.body, patchAcquisitionRofrRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const deal = await service.patchRofr(slug, rofrSlug, parsed.value, p.effectiveOrgId)
        await audit(req, p, ACQUISITION_AUDIT_ACTIONS.rofrUpdate, { dealSlug: slug })
        res.json(deal)
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    patchDdStep: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Deal')
      if (slug == null) return
      const stepSlug = typeof req.params['stepSlug'] === 'string' ? req.params['stepSlug'] : ''
      const parsed = parseBody(req.body, patchAcquisitionDdStepRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const deal = await service.patchDdStep(slug, stepSlug, parsed.value, p.effectiveOrgId)
        await audit(req, p, ACQUISITION_AUDIT_ACTIONS.ddUpdate, { dealSlug: slug })
        res.json(deal)
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    invite: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Deal')
      if (slug == null) return
      try {
        const result = await service.inviteApex(slug, p.userId, apexBase(), p.effectiveOrgId)
        await audit(req, p, ACQUISITION_AUDIT_ACTIONS.invite, { dealSlug: slug })
        res.status(201).json(result)
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },

    revoke: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Deal')
      if (slug == null) return
      try {
        const deal = await service.revokeApex(slug, p.userId, p.effectiveOrgId)
        await audit(req, p, ACQUISITION_AUDIT_ACTIONS.revoke, { dealSlug: slug })
        res.json(deal)
      } catch (err) {
        if (!sendDealError(res, err)) throw err
      }
    },
  }
}
