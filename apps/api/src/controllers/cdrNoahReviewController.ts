import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendProblem, sendProblemResult } from '../middleware/problemJson'
import { NoahClinicalReviewService } from '../services/cdr/noahClinicalReviewService'
import { requireSlugParam, slugParamResult } from '../util/resourceSlug'

export function createCdrNoahReviewController(dataSource: DataSource): {
  list: RequestHandler
  detail: RequestHandler
  expand: RequestHandler
  readable: RequestHandler
} {
  const review = new NoahClinicalReviewService(dataSource)
  return {
    list: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) return
      const result = await review.list({ orgId: principal.effectiveOrgId, query: req.query })
      if (!result.ok) {
        sendProblem(res, result.status, PROBLEM_TYPES.badRequest, result.message)
        return
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.noahPatient.list,
            resourceType: 'cdr_patient',
            resourceId: 0,
            details: {
              count: result.body.items.length,
              page: result.body.page,
              pageSize: result.body.pageSize,
              filters: { q: result.searched, includeDeactivated: result.includeDeactivated },
            },
          },
          principal,
        )
      }
      res.json(result.body)
    },
    detail: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) return
      const slug = requireSlugParam(req, res, 'Patient', 'format-or-missing')
      if (slug == null) return
      const result = await review.detail({ orgId: principal.effectiveOrgId, slug })
      if (!result.ok) {
        sendProblem(res, result.status, PROBLEM_TYPES.notFound, result.message)
        return
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.noahPatient.read,
            resourceType: 'cdr_patient',
            resourceId: result.patientId,
            details: {
              slug: result.body.patient.slug,
              actionCount: result.body.sessions.reduce(
                (sum, session) => sum + session.actions.length,
                0,
              ),
              dataTypes: result.dataTypes,
            },
          },
          principal,
        )
      }
      res.json(result.body)
    },
    expand: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) return
      const slug = requireSlugParam(req, res, 'Patient', 'format-or-missing')
      if (slug == null) return
      const captureParsed = slugParamResult(
        req.params['captureSlug'],
        'Capture',
        'format-or-missing',
      )
      if (captureParsed.kind === 'problem') {
        sendProblemResult(res, captureParsed)
        return
      }
      const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null
      const result = await review.expand({
        orgId: principal.effectiveOrgId,
        slug,
        captureSlug: captureParsed.slug,
        cursor,
      })
      if (!result.ok) {
        sendProblem(
          res,
          result.status,
          result.status === 400 ? PROBLEM_TYPES.badRequest : PROBLEM_TYPES.notFound,
          result.message,
        )
        return
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.noahPatient.read,
            resourceType: 'cdr_patient',
            resourceId: result.patientId,
            details: {
              slug: result.patientSlug,
              captureSlug: captureParsed.slug,
              cutoff: result.cutoff,
            },
          },
          principal,
        )
      }
      res.json(result.body)
    },
    readable: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) return
      const slug = requireSlugParam(req, res, 'Patient', 'format-or-missing')
      if (slug == null) return
      const captureParsed = slugParamResult(
        req.params['captureSlug'],
        'Capture',
        'format-or-missing',
      )
      if (captureParsed.kind === 'problem') {
        sendProblemResult(res, captureParsed)
        return
      }
      const result = await review.readable({
        orgId: principal.effectiveOrgId,
        slug,
        captureSlug: captureParsed.slug,
      })
      if (!result.ok) {
        sendProblem(res, result.status, PROBLEM_TYPES.notFound, result.message)
        return
      }
      const { outcome } = result.body
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.noahPatient.read,
            resourceType: 'cdr_patient',
            resourceId: result.patientId,
            details: {
              slug: result.patientSlug,
              captureSlug: result.body.captureSlug,
              family: outcome.kind === 'view' ? outcome.family : null,
              outcome: outcome.kind,
            },
          },
          principal,
        )
      }
      res.json(result.body)
    },
  }
}
