import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  recomputeRptPatientCohortsRequestSchema,
  type PatientCohortRecomputeAccepted,
} from '@quiver/types'
import { PROBLEM_TYPES, sendInternalProblem, sendProblem } from '../middleware/problemJson'
import { assertAuditHook, requireAuditLog } from '../services/audit/requireAuditLog'
import { assertUnrestrictedNonclinical } from '../services/authz/resolveNonclinicalScope'
import { cohortIntentEvent } from '../services/rpt/cohortRecomputeAudit'
import { readCohortRecomputeStatus } from '../services/rpt/cohortRecomputeStatus'
import {
  CohortRecomputeConflictError,
  CohortRecomputeRangeError,
  startCohortRecompute,
} from '../services/rpt/startCohortRecompute'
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

async function startRecompute(dataSource: DataSource, req: Request, res: Response): Promise<void> {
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

  try {
    assertAuditHook(req)
    const accepted = await startCohortRecompute(
      dataSource,
      principal,
      { from: parsed.value.from, to: parsed.value.to },
      (orgId, details) => requireAuditLog(req, cohortIntentEvent(orgId, details), principal),
    )
    const body: PatientCohortRecomputeAccepted = { slug: accepted.slug }
    res.status(202).json(body)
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
    if (err instanceof CohortRecomputeRangeError) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', err.message)
      return
    }
    sendInternalProblem(res, 'Patient cohort recompute failed.')
  }
}

async function readStatus(dataSource: DataSource, req: Request, res: Response): Promise<void> {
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
  try {
    // Org is the session principal. The slug is the only value taken from the request.
    const body = await readCohortRecomputeStatus(dataSource, principal.effectiveOrgId, slug)
    if (body == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Recompute not found')
      return
    }
    res.json(body)
  } catch {
    sendInternalProblem(res, 'Patient cohort recompute status failed.')
  }
}

export function createRptCohortRecomputeController(dataSource: DataSource): {
  start: RequestHandler
  status: RequestHandler
} {
  return {
    start: (req, res) => startRecompute(dataSource, req, res),
    status: (req, res) => readStatus(dataSource, req, res),
  }
}
