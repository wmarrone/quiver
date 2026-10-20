import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { recomputeRptPatientCohortsRequestSchema } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { assertUnrestrictedNonclinical } from '../services/authz/resolveNonclinicalScope'
import { AuditUnavailableError } from '../services/audit/requireAuditLog'
import { readCohortRecomputeStatus } from '../services/rpt/cohortRecomputeStatus'
import {
  CohortRecomputeConflictError,
  startCohortRecompute,
} from '../services/rpt/startCohortRecompute'
import {
  compareCalendarMonths,
  createRptPatientCohortsService,
} from '../services/rpt/rptPatientCohortsService'
import { parseCalendarMonth } from '../services/rpt/rptProviderHoursService'
import type { Principal } from '../types/principal'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBody } from '../util/zodBody'

function assertSessionPrincipal(principal: Principal, res: Response): boolean {
  if (principal.authn == null || principal.authn.method === 'session') return true
  sendProblem(
    res,
    403,
    PROBLEM_TYPES.forbidden,
    'Access denied',
    'This action requires a signed-in session.',
  )
  return false
}

export function createRptCohortRecomputeController(dataSource: DataSource): {
  start: RequestHandler
  status: RequestHandler
} {
  const cohorts = createRptPatientCohortsService(dataSource)

  return {
    start: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) return
      if (!assertSessionPrincipal(principal, res)) return
      if (
        !(await assertUnrestrictedNonclinical(principal.nonclinicalScope, res, {
          req,
          principal,
        }))
      ) {
        return
      }

      const parsed = parseBody(req.body, recomputeRptPatientCohortsRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const fromOverride =
        parsed.value.from != null ? (parseCalendarMonth(parsed.value.from) ?? undefined) : undefined
      const toOverride =
        parsed.value.to != null ? (parseCalendarMonth(parsed.value.to) ?? undefined) : undefined
      if (
        (parsed.value.from != null && fromOverride == null) ||
        (parsed.value.to != null && toOverride == null)
      ) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'from/to must be YYYY-MM',
        )
        return
      }

      const { from, to } = await cohorts.resolveRecomputeMonths(principal.effectiveOrgId, {
        from: fromOverride,
        to: toOverride,
      })
      if (compareCalendarMonths(from, to) > 0) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'from must be on or before to',
        )
        return
      }

      try {
        const accepted = await startCohortRecompute(dataSource, req, principal, from, to)
        res.status(202).json({ slug: accepted.slug })
      } catch (err) {
        if (err instanceof CohortRecomputeConflictError) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Conflict',
            'A recompute is already running for this org.',
          )
          return
        }
        if (err instanceof AuditUnavailableError) {
          sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Patient cohort recompute failed.')
          return
        }
        throw err
      }
    },

    status: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) return
      if (!assertSessionPrincipal(principal, res)) return
      if (
        !(await assertUnrestrictedNonclinical(principal.nonclinicalScope, res, {
          req,
          principal,
        }))
      ) {
        return
      }
      const slug = requireSlugParam(req, res, 'Recompute')
      if (slug == null) return
      const body = await readCohortRecomputeStatus(dataSource, principal.effectiveOrgId, slug)
      if (body == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Recompute not found')
        return
      }
      res.json(body)
    },
  }
}
