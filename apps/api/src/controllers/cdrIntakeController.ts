import { unmatchedIntakesListQuerySchema } from '@quiver/types'
import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import {
  PROBLEM_TYPES,
  sendInternalProblem,
  sendProblem,
  sendProblemResult,
} from '../middleware/problemJson'
import { AuditUnavailableError, requireAuditLog } from '../services/audit/requireAuditLog'
import {
  getPatientIntakeForChart,
  getPatientIntakeForVisit,
  listUnmatchedIntakesForOrg,
} from '../services/cdr/intake/cdrIntakeReadService'
import {
  createPatientIntakeViewGate,
  type PatientIntakeViewGate,
} from '../services/cdr/intake/patientIntakeViewGate'
import { requireSlugParam, slugParamResult } from '../util/resourceSlug'
import { parseQuery } from '../util/zodBody'

export type CdrIntakeControllerDeps = {
  readonly dataSource: DataSource
  readonly isPatientIntakeViewEnabled?: PatientIntakeViewGate
}

export function createCdrIntakeController(deps: CdrIntakeControllerDeps): {
  readonly getPatientIntake: RequestHandler
  readonly getPatientVisitIntake: RequestHandler
  readonly listUnmatchedIntakes: RequestHandler
} {
  const isViewEnabled =
    deps.isPatientIntakeViewEnabled ?? createPatientIntakeViewGate(deps.dataSource)

  async function ensureViewEnabled(res: Response): Promise<boolean> {
    const enabled = await isViewEnabled()
    if (!enabled) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient intake view is not enabled')
      return false
    }
    return true
  }

  return {
    getPatientIntake: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      if (!(await ensureViewEnabled(res))) return

      const patientSlug = requireSlugParam(req, res, 'Patient', 'format-or-missing')
      if (patientSlug == null) return

      try {
        const result = await getPatientIntakeForChart(deps.dataSource, {
          orgId: principal.effectiveOrgId,
          patientSlug,
        })
        if (result.kind === 'not_found') {
          sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient not found')
          return
        }

        // Fail-closed PHI audit BEFORE sending any response (BH221P-2).
        await requireAuditLog(
          req,
          {
            action: CDR_AUDIT_ACTIONS.intakeSnapshot.read,
            resourceType: 'cdr_patient',
            resourceId: result.patientId,
            details: {
              patientSlug,
              status: result.body.status,
              snapshotCount: result.body.snapshots.length,
            },
          },
          principal,
        )

        res.json(result.body)
      } catch (err) {
        if (err instanceof AuditUnavailableError) {
          sendInternalProblem(res, 'Audit log is unavailable.')
          return
        }
        sendInternalProblem(res, 'Patient intake load failed.')
      }
    },

    getPatientVisitIntake: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      if (!(await ensureViewEnabled(res))) return

      const patientSlug = requireSlugParam(req, res, 'Patient', 'format-or-missing')
      if (patientSlug == null) return
      const visitParsed = slugParamResult(req.params['visitSlug'], 'Visit', 'format-or-missing')
      if (visitParsed.kind === 'problem') {
        sendProblemResult(res, visitParsed)
        return
      }
      const visitSlug = visitParsed.slug

      try {
        const result = await getPatientIntakeForVisit(deps.dataSource, {
          orgId: principal.effectiveOrgId,
          patientSlug,
          visitSlug,
        })
        if (result.kind === 'not_found') {
          sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient or visit not found')
          return
        }

        await requireAuditLog(
          req,
          {
            action: CDR_AUDIT_ACTIONS.intakeSnapshot.read,
            resourceType: 'cdr_patient',
            resourceId: result.patientId,
            details: {
              patientSlug,
              visitSlug,
              status: result.body.status,
              hasSnapshot: result.body.snapshot != null,
            },
          },
          principal,
        )

        res.json(result.body)
      } catch (err) {
        if (err instanceof AuditUnavailableError) {
          sendInternalProblem(res, 'Audit log is unavailable.')
          return
        }
        sendInternalProblem(res, 'Visit intake load failed.')
      }
    },

    listUnmatchedIntakes: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      if (!(await ensureViewEnabled(res))) return

      const parsed = parseQuery(req.query, unmatchedIntakesListQuerySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
        return
      }

      try {
        const body = await listUnmatchedIntakesForOrg(deps.dataSource, {
          orgId: principal.effectiveOrgId,
          query: parsed.value,
        })

        // Unmatched rows carry submitted name & email (PHI) -> fail-closed audit before response.
        await requireAuditLog(
          req,
          {
            action: CDR_AUDIT_ACTIONS.intakeSnapshot.unmatchedList,
            resourceType: 'org',
            resourceId: principal.effectiveOrgId,
            details: {
              page: parsed.value.page,
              limit: parsed.value.limit,
              total: body.total,
              returned: body.items.length,
            },
          },
          principal,
        )

        res.json(body)
      } catch (err) {
        if (err instanceof AuditUnavailableError) {
          sendInternalProblem(res, 'Audit log is unavailable.')
          return
        }
        sendInternalProblem(res, 'Unmatched intake list failed.')
      }
    },
  }
}
