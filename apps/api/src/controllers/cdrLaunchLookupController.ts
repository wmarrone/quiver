import type { RequestHandler } from 'express'
import { LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import {
  PROBLEM_TYPES,
  sendInternalProblem,
  sendProblem,
  sendProblemResult,
} from '../middleware/problemJson'
import { requireAuditLog } from '../services/audit/requireAuditLog'
import type { CareVisitWorkspaceGate } from '../services/careVisitWorkspace/careVisitWorkspaceGate'
import type { CdrLaunchLookupService } from '../services/cdr/launchLookup/cdrLaunchLookupService'
import { slugParamResult } from '../util/resourceSlug'

const APPOINTMENT_ID_RE = new RegExp(`^\\d{1,${LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN}}$`)

export interface CdrLaunchLookupController {
  lookup: RequestHandler
}

/**
 * Narrow read-only Suno sidecar visit lookup (QVR-245).
 * Strict feature + PHI guards live on the router (`noahRead`, `phi`); this handler validates
 * path/query inputs, checks the rollout gate, delegates to the service, and writes fail-closed
 * `requireAuditLog` without ever recording `appointmentId`.
 */
export function createCdrLaunchLookupController(
  service: CdrLaunchLookupService,
  isWorkspaceEnabled: CareVisitWorkspaceGate,
): CdrLaunchLookupController {
  return {
    lookup: async (req, res) => {
      const p = req.principal
      if (p == null) return

      const patientSlugRes = slugParamResult(
        req.params['patientSlug'],
        'Patient',
        'format-or-missing',
      )
      if (patientSlugRes.kind === 'problem') {
        sendProblemResult(res, patientSlugRes)
        return
      }

      const rawAppt = req.query['appointmentId']
      let appointmentId: string | null = null
      if (rawAppt !== undefined) {
        if (typeof rawAppt !== 'string' || !APPOINTMENT_ID_RE.test(rawAppt)) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid appointmentId',
            `appointmentId must be a single digits-only value of at most ${LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN} characters.`,
          )
          return
        }
        appointmentId = rawAppt
      }

      const workspaceAvailable = await isWorkspaceEnabled(p.effectiveOrgId)
      const outcome = await service.lookup({
        orgId: p.effectiveOrgId,
        patientSlug: patientSlugRes.slug,
        appointmentId,
        workspaceAvailable,
      })

      if (outcome.kind === 'not_found') {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient not found')
        return
      }

      const client = req.query['client'] === 'sidecar' ? 'sidecar' : undefined

      try {
        await requireAuditLog(
          req,
          {
            action: CDR_AUDIT_ACTIONS.visit.lookup,
            resourceType: 'cdr_patient',
            resourceId: outcome.patientId,
            details: {
              patientSlug: outcome.patientSlug,
              matched: outcome.response.visit !== null,
              todaysCount: outcome.response.todaysVisits.length,
              ...(client != null ? { client } : {}),
            },
          },
          p,
        )
      } catch {
        sendInternalProblem(res, 'Launch lookup failed.')
        return
      }

      res.json(outcome.response)
    },
  }
}
