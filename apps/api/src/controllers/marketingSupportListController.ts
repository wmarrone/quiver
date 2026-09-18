import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  createMarketingSupportListRequestSchema,
  marketingSupportListActivateRequestSchema,
  marketingSupportListPreviewRequestSchema,
  marketingSupportListRunRequestSchema,
  patchMarketingSupportListRequestSchema,
} from '@quiver/types'
import { MARKETING_AUDIT_ACTIONS } from '../audit/marketingAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseResourceSlugParam, requireSlugParam } from '../util/resourceSlug'
import { parseOffsetListQuery } from '../util/offsetListQuery'
import { parseBody } from '../util/zodBody'
import { CriteriaNotImplementedError } from '../services/marketing/candidateGraph.js'
import {
  MarketingListNotFoundError,
  MarketingListNotRunnableError,
  MembershipNotFoundError,
  createMarketingSupportListService,
} from '../services/marketing/marketingSupportListService.js'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import type { Principal } from '../types/principal'

async function audit(
  req: Request,
  p: Principal,
  action: string,
  resourceId: number,
  details: Record<string, unknown>,
): Promise<void> {
  const writer = (req as Request & { audit?: AuditLogWriter }).audit
  if (writer == null) return
  await writer.log(
    {
      action,
      resourceType: 'marketing_support_list',
      resourceId,
      details,
    },
    p,
  )
}

function handleServiceError(res: Response, err: unknown): boolean {
  if (err instanceof MarketingListNotFoundError || err instanceof MembershipNotFoundError) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, err.message)
    return true
  }
  if (err instanceof MarketingListNotRunnableError) {
    sendProblem(res, 400, PROBLEM_TYPES.badRequest, err.message)
    return true
  }
  if (err instanceof CriteriaNotImplementedError) {
    sendProblem(res, 422, PROBLEM_TYPES.validationFailed, 'Criteria not implemented', err.message, {
      code: err.code,
      event: err.eventKey,
    })
    return true
  }
  return false
}

export function createMarketingSupportListController(dataSource: DataSource): {
  list: RequestHandler
  create: RequestHandler
  get: RequestHandler
  patch: RequestHandler
  previewDraft: RequestHandler
  previewSaved: RequestHandler
  run: RequestHandler
  listMemberships: RequestHandler
  downloadCsv: RequestHandler
  activate: RequestHandler
  listRuns: RequestHandler
  columns: RequestHandler
} {
  const service = createMarketingSupportListService(dataSource)

  return {
    list: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const result = await service.list(p.effectiveOrgId)
      await audit(req, p, MARKETING_AUDIT_ACTIONS.list, 0, { count: result.items.length })
      res.json(result)
    },

    create: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const parsed = parseBody(req.body, createMarketingSupportListRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const created = await service.create(p.effectiveOrgId, p.userId, parsed.value)
      await audit(req, p, MARKETING_AUDIT_ACTIONS.create, 0, { listSlug: created.slug })
      res.status(201).json(created)
    },

    get: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      try {
        const detail = await service.get(p.effectiveOrgId, slug)
        await audit(req, p, MARKETING_AUDIT_ACTIONS.read, 0, { listSlug: slug })
        res.json(detail)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    patch: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body, patchMarketingSupportListRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const updated = await service.update(p.effectiveOrgId, slug, parsed.value)
        await audit(req, p, MARKETING_AUDIT_ACTIONS.update, 0, { listSlug: slug })
        res.json(updated)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    previewDraft: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const parsed = parseBody(req.body, marketingSupportListPreviewRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const result = await service.preview({
          orgId: p.effectiveOrgId,
          criteria: parsed.value.criteria,
          streamDedupe: parsed.value.streamDedupe ?? true,
          sampleSize: parsed.value.sampleSize,
          evaluationAt:
            parsed.value.evaluationAt != null ? new Date(parsed.value.evaluationAt) : undefined,
        })
        await audit(req, p, MARKETING_AUDIT_ACTIONS.preview, 0, {
          count: result.count,
          countStatus: result.countStatus,
        })
        res.json(result)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    previewSaved: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body, marketingSupportListPreviewRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const result = await service.preview({
          orgId: p.effectiveOrgId,
          listSlug: slug,
          criteria: parsed.value.criteria,
          streamDedupe: parsed.value.streamDedupe ?? true,
          sampleSize: parsed.value.sampleSize,
          evaluationAt:
            parsed.value.evaluationAt != null ? new Date(parsed.value.evaluationAt) : undefined,
        })
        await audit(req, p, MARKETING_AUDIT_ACTIONS.preview, 0, {
          listSlug: slug,
          count: result.count,
          countStatus: result.countStatus,
        })
        res.json(result)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    run: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body ?? {}, marketingSupportListRunRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const result = await service.run(
          p.effectiveOrgId,
          slug,
          p.userId,
          parsed.value.evaluationAt != null ? new Date(parsed.value.evaluationAt) : undefined,
        )
        await audit(req, p, MARKETING_AUDIT_ACTIONS.run, 0, {
          listSlug: slug,
          runSlug: result.run.slug,
          matchCount: result.run.matchCount,
          newHitCount: result.run.newHitCount,
        })
        res.status(201).json(result)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    listMemberships: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      const paging = parseOffsetListQuery(req.query as Record<string, unknown>, ['hitAt'], {
        sort: 'hitAt',
        order: 'DESC',
      })
      if (!paging.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, paging.message)
        return
      }
      try {
        const result = await service.listMemberships(
          p.effectiveOrgId,
          slug,
          paging.value.page,
          paging.value.pageSize,
        )
        await audit(req, p, MARKETING_AUDIT_ACTIONS.membershipList, 0, {
          listSlug: slug,
          count: result.items.length,
          page: result.page,
        })
        res.json(result)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    downloadCsv: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      try {
        const file = await service.buildMembershipCsv(p.effectiveOrgId, slug)
        await audit(req, p, MARKETING_AUDIT_ACTIONS.csvDownload, 0, {
          listSlug: slug,
          rowCount: file.rowCount,
          columnKeys: file.columnKeys,
        })
        res.status(200)
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`)
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.send(file.body)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    activate: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      const memberParsed = parseResourceSlugParam(req.params['memberSlug'])
      if (memberParsed == null || memberParsed === 'invalid') {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Membership slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const parsed = parseBody(req.body, marketingSupportListActivateRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const result = await service.activate(
          p.effectiveOrgId,
          slug,
          memberParsed,
          parsed.value.channel,
        )
        await audit(req, p, MARKETING_AUDIT_ACTIONS.activate, 0, {
          listSlug: slug,
          memberSlug: memberParsed,
          channel: parsed.value.channel,
        })
        res.json(result)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    listRuns: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      try {
        const result = await service.listRuns(p.effectiveOrgId, slug)
        await audit(req, p, MARKETING_AUDIT_ACTIONS.runList, 0, {
          listSlug: slug,
          count: result.items.length,
        })
        res.json(result)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    columns: async (req, res) => {
      const p = req.principal
      if (p == null) return
      res.json(service.columns())
    },
  }
}
