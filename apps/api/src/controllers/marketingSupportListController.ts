import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import {
  createMarketingSupportListRequestSchema,
  marketingSupportListActivateRequestSchema,
  marketingSupportListPreviewRequestSchema,
  marketingSupportListBulkActivateRequestSchema,
  marketingSupportListRunRequestSchema,
  marketingSupportListWebhookPreviewRequestSchema,
  marketingSupportListDownloadInviteRequestSchema,
  marketingSupportListWebhookSendRequestSchema,
  patchMarketingSupportListRequestSchema,
  isMarketingSupportListColumnKey,
} from '@quiver/types'
import { MARKETING_AUDIT_ACTIONS } from '../audit/marketingAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseResourceSlugParam, requireSlugParam } from '../util/resourceSlug'
import { parseOffsetListQuery } from '../util/offsetListQuery'
import { marketingCsvDisposition } from '../http/contentDisposition.js'
import { parseBody } from '../util/zodBody'
import { CriteriaNotImplementedError } from '../services/marketing/candidateGraph.js'
import { MarketingHandoffError } from '../services/marketing/marketingHandoff.js'
import {
  MarketingPreviewClosedError,
  MarketingScanCeilingError,
} from '../services/marketing/loadCandidateGraphs.js'
import { WebhookDestinationError } from '../services/marketing/webhookDestination.js'
import { UnknownTemplateTokenError } from '../services/marketing/columnValues.js'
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

/**
 * True once the preview response connection closes before the handler finishes.
 * A close after `res.end` is the normal completion and does not count.
 */
export function previewClientClosed(res: Response): {
  stop: () => boolean
  detach: () => void
} {
  let closed = false
  const onClose = () => {
    if (!res.writableFinished) closed = true
  }
  res.on('close', onClose)
  return {
    stop: () => closed || (res.destroyed && !res.writableFinished),
    detach: () => {
      res.off('close', onClose)
    },
  }
}

async function finishPreview<T>(
  res: Response,
  run: (stop: () => boolean) => Promise<T>,
  publish: (value: T, stop: () => boolean) => Promise<void>,
): Promise<void> {
  const watch = previewClientClosed(res)
  try {
    const value = await run(watch.stop)
    if (watch.stop()) return
    await publish(value, watch.stop)
  } catch (err) {
    if (err instanceof MarketingPreviewClosedError || watch.stop()) return
    throw err
  } finally {
    watch.detach()
  }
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
  if (err instanceof MarketingHandoffError || err instanceof WebhookDestinationError) {
    const status = err.code === 'not_found' ? 404 : 422
    sendProblem(
      res,
      status,
      status === 404 ? PROBLEM_TYPES.notFound : PROBLEM_TYPES.validationFailed,
      err.code,
    )
    return true
  }
  if (err instanceof UnknownTemplateTokenError) {
    sendProblem(res, 422, PROBLEM_TYPES.validationFailed, 'Unknown template token', err.token)
    return true
  }
  if (err instanceof MarketingScanCeilingError) {
    sendProblem(
      res,
      422,
      PROBLEM_TYPES.validationFailed,
      'Patient scan ceiling exceeded',
      err.message,
      {
        code: err.code,
      },
    )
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

export function createMarketingSupportListController(
  dataSource: DataSource,
  encryptedFields: EncryptedFieldService,
): {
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
  duplicate: RequestHandler
  bulkActivate: RequestHandler
  sendWebhook: RequestHandler
  previewWebhook: RequestHandler
  listDeliveries: RequestHandler
  issueDownload: RequestHandler
  listDownloads: RequestHandler
  revokeDownload: RequestHandler
} {
  const service = createMarketingSupportListService(dataSource, encryptedFields)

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
      try {
        const created = await service.create(p.effectiveOrgId, p.userId, parsed.value)
        await audit(req, p, MARKETING_AUDIT_ACTIONS.create, 0, { listSlug: created.slug })
        res.status(201).json(created)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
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
        await finishPreview(
          res,
          (stop) =>
            service.preview({
              orgId: p.effectiveOrgId,
              criteria: parsed.value.criteria,
              streamDedupe: parsed.value.streamDedupe ?? true,
              columnKeys: parsed.value.columnKeys,
              sampleSize: parsed.value.sampleSize,
              evaluationAt:
                parsed.value.evaluationAt != null ? new Date(parsed.value.evaluationAt) : undefined,
              stop,
            }),
          async (result, stop) => {
            if (stop()) return
            await audit(req, p, MARKETING_AUDIT_ACTIONS.preview, 0, {
              count: result.count,
            })
            if (stop()) return
            res.json(result)
          },
        )
      } catch (err) {
        if (res.destroyed || res.writableFinished) return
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
        await finishPreview(
          res,
          (stop) =>
            service.preview({
              orgId: p.effectiveOrgId,
              listSlug: slug,
              criteria: parsed.value.criteria,
              streamDedupe: parsed.value.streamDedupe ?? true,
              columnKeys: parsed.value.columnKeys,
              sampleSize: parsed.value.sampleSize,
              evaluationAt:
                parsed.value.evaluationAt != null ? new Date(parsed.value.evaluationAt) : undefined,
              stop,
            }),
          async (result, stop) => {
            if (stop()) return
            await audit(req, p, MARKETING_AUDIT_ACTIONS.preview, 0, {
              listSlug: slug,
              count: result.count,
            })
            if (stop()) return
            res.json(result)
          },
        )
      } catch (err) {
        if (res.destroyed || res.writableFinished) return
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
          typeof req.query['q'] === 'string' ? req.query['q'] : undefined,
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
        const now = new Date()
        const file = await service.buildMembershipCsv(p.effectiveOrgId, slug, now)
        await service.handoff.recordCsvDownload(p.effectiveOrgId, slug, file.rowCount)
        await audit(req, p, MARKETING_AUDIT_ACTIONS.csvDownload, 0, {
          listSlug: slug,
          rowCount: file.rowCount,
          columnKeys: file.columnKeys,
        })
        res.status(200)
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', marketingCsvDisposition(file.filename, now))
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

    duplicate: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      try {
        const created = await service.duplicate(p.effectiveOrgId, slug, p.userId)
        await audit(req, p, MARKETING_AUDIT_ACTIONS.duplicate, 0, {
          listSlug: slug,
          copySlug: created.slug,
        })
        res.status(201).json(created)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    bulkActivate: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body, marketingSupportListBulkActivateRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const result = await service.bulkActivate(
          p.effectiveOrgId,
          slug,
          parsed.value.memberSlugs,
          parsed.value.channel,
        )
        await audit(req, p, MARKETING_AUDIT_ACTIONS.activate, 0, {
          listSlug: slug,
          count: result.updated,
          channel: parsed.value.channel,
        })
        res.json(result)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    sendWebhook: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body ?? {}, marketingSupportListWebhookSendRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const result = await service.handoff.sendWebhook({
          orgId: p.effectiveOrgId,
          slug,
          memberSlugs: parsed.value.memberSlugs,
        })
        for (const outcome of result.outcomes) {
          await audit(req, p, MARKETING_AUDIT_ACTIONS.webhookSend, 0, {
            listSlug: slug,
            memberSlug: outcome.memberSlug,
            statusCode: outcome.statusCode,
          })
        }
        res.json({ sent: result.sent, failed: result.failed, remaining: result.remaining })
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    previewWebhook: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const parsed = parseBody(req.body, marketingSupportListWebhookPreviewRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        await finishPreview(
          res,
          (stop) =>
            service.firstMatch(
              p.effectiveOrgId,
              parsed.value.criteria,
              parsed.value.streamDedupe ?? true,
              parsed.value.listSlug,
              stop,
            ),
          async (match, stop) => {
            if (stop()) return
            if (match == null) {
              res.json({ body: '' })
              return
            }
            const body = await service.handoff.previewPayload({
              orgId: p.effectiveOrgId,
              template: parsed.value.template,
              columnKeys: parsed.value.columnKeys.filter(isMarketingSupportListColumnKey),
              graph: match.graph,
              trigger: match.trigger,
            })
            if (stop()) return
            await audit(req, p, MARKETING_AUDIT_ACTIONS.preview, 0, { listSlug: 'webhook-preview' })
            if (stop()) return
            res.json({ body })
          },
        )
      } catch (err) {
        if (res.destroyed || res.writableFinished) return
        if (!handleServiceError(res, err)) throw err
      }
    },

    listDeliveries: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      try {
        const result = await service.handoff.listDeliveries(p.effectiveOrgId, slug)
        res.json(result)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    issueDownload: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body, marketingSupportListDownloadInviteRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const issued = await service.handoff.issueDownload({
          orgId: p.effectiveOrgId,
          slug,
          userId: p.userId,
          emails: parsed.value.emails,
          onIssued: async (item) => {
            await audit(req, p, MARKETING_AUDIT_ACTIONS.downloadIssue, 0, {
              grantSlug: item.slug,
              maskedEmail: item.maskedEmail,
            })
          },
        })
        res.status(201).json(issued)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    listDownloads: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      try {
        res.json(await service.handoff.listDownloads(p.effectiveOrgId, slug))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    revokeDownload: async (req, res) => {
      const p = req.principal
      if (p == null) return
      const slug = requireSlugParam(req, res, 'List', 'format-or-missing')
      if (slug == null) return
      const grantParsed = parseResourceSlugParam(req.params['grantSlug'])
      if (grantParsed == null || grantParsed === 'invalid') {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid slug')
        return
      }
      try {
        const revoked = await service.handoff.revokeDownload(p.effectiveOrgId, slug, grantParsed)
        await audit(req, p, MARKETING_AUDIT_ACTIONS.downloadRevoke, 0, {
          grantSlug: grantParsed,
          maskedEmail: revoked.maskedEmail,
        })
        res.status(204).end()
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },
  }
}
