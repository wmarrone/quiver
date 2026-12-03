import type { Request, RequestHandler, Response } from 'express'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import {
  PROBLEM_TYPES,
  sendInternalProblem,
  sendProblem,
  sendProblemResult,
} from '../middleware/problemJson'
import { requireAuditLog } from '../services/audit/requireAuditLog'
import type { CareVisitWorkspaceGate } from '../services/careVisitWorkspace/careVisitWorkspaceGate'
import type { UnaidedResultsService } from '../services/unaidedResults/unaidedResultsService'
import { slugParamResult } from '../util/resourceSlug'

export interface UnaidedResultsController {
  get: RequestHandler
}

function parseRouteSlugs(
  req: Request,
  res: Response,
): { patientSlug: string; visitSlug: string } | null {
  const patient = slugParamResult(req.params['patientSlug'], 'Patient', 'format-or-missing')
  if (patient.kind === 'problem') {
    sendProblemResult(res, patient)
    return null
  }
  const visit = slugParamResult(req.params['visitSlug'], 'Visit', 'format-or-missing')
  if (visit.kind === 'problem') {
    sendProblemResult(res, visit)
    return null
  }
  return { patientSlug: patient.slug, visitSlug: visit.slug }
}

/**
 * Read-only HTTP handler for `GET /api/cdr/patients/:patientSlug/visits/:visitSlug/unaided-results`
 * (QVR-224). Authz guards (`cdr.clinical-review.read` + `requirePhiAccess`) run on the router first;
 * the DB rollout gate returns 404 before any DB PHI read or audit row when off; audit is fail-closed
 * on `resourceType: 'cdr_patient'` with slugs-only `details`.
 */
export function createUnaidedResultsController(
  service: UnaidedResultsService,
  isEnabled: CareVisitWorkspaceGate,
): UnaidedResultsController {
  return {
    get: async (req, res) => {
      const p = req.principal
      if (p == null) return
      if (!(await isEnabled(p.effectiveOrgId))) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
        return
      }
      const slugs = parseRouteSlugs(req, res)
      if (slugs == null) return

      const outcome = await service.getUnaidedResults({
        orgId: p.effectiveOrgId,
        patientSlug: slugs.patientSlug,
        visitSlug: slugs.visitSlug,
      })
      if (outcome.kind === 'not_found') {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient or visit not found')
        return
      }

      try {
        await requireAuditLog(
          req,
          {
            action: CDR_AUDIT_ACTIONS.patientMeasure.unaidedResultsRead,
            resourceType: 'cdr_patient',
            resourceId: outcome.patientId,
            details: {
              patientSlug: slugs.patientSlug,
              visitSlug: slugs.visitSlug,
              ...(outcome.measureSlug != null ? { measureSlug: outcome.measureSlug } : {}),
            },
          },
          p,
        )
      } catch {
        sendInternalProblem(res, 'Unaided results load failed.')
        return
      }

      res.json(outcome.dto)
    },
  }
}
