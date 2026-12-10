import type { Request, RequestHandler, Response } from 'express'
import {
  CARE_VISIT_WORKSPACE_MAX_PAYLOAD_BYTES,
  patchCareVisitWorkspaceRequestSchema,
} from '@quiver/types'
import {
  CARE_VISIT_WORKSPACE_AUDIT_ACTIONS,
  CARE_VISIT_WORKSPACE_AUDIT_RESOURCE,
} from '../audit/careVisitWorkspaceAuditActions'
import {
  PROBLEM_TYPES,
  sendInternalProblem,
  sendProblem,
  sendProblemResult,
} from '../middleware/problemJson'
import { AuditUnavailableError, requireAuditLog } from '../services/audit/requireAuditLog'
import type { CareVisitWorkspaceGate } from '../services/careVisitWorkspace/careVisitWorkspaceGate'
import type { CareVisitWorkspaceService } from '../services/careVisitWorkspace/careVisitWorkspaceService'
import { slugParamResult } from '../util/resourceSlug'
import { parseBody } from '../util/zodBody'

export interface CareVisitWorkspaceController {
  get: RequestHandler
  patch: RequestHandler
}

function parseWorkspaceSlugs(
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

function exceedsPayloadByteLimit(req: Request): boolean {
  const rawLength = req.headers['content-length']
  const parsedLength = typeof rawLength === 'string' ? Number.parseInt(rawLength, 10) : Number.NaN
  if (Number.isFinite(parsedLength) && parsedLength > CARE_VISIT_WORKSPACE_MAX_PAYLOAD_BYTES) {
    return true
  }
  const serialized = JSON.stringify(req.body ?? null)
  return Buffer.byteLength(serialized, 'utf8') > CARE_VISIT_WORKSPACE_MAX_PAYLOAD_BYTES
}

function sendPatchOutcome(
  res: Response,
  outcome: Awaited<ReturnType<CareVisitWorkspaceService['patchSection']>>,
): void {
  if (outcome.kind === 'not_found') {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient or visit not found')
    return
  }
  if (outcome.kind === 'bad_request') {
    sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid section update', outcome.message, {
      code: outcome.code,
    })
    return
  }
  if (outcome.kind === 'forbidden') {
    sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Forbidden', outcome.message, {
      code: outcome.code,
    })
    return
  }
  if (outcome.kind === 'version_conflict') {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.conflict,
      'Section version conflict',
      'This section was updated elsewhere. Refresh and try again.',
      {
        code: 'VERSION_CONFLICT',
        sectionKey: outcome.sectionKey,
        currentVersion: outcome.currentVersion,
      },
    )
    return
  }
  res.json(outcome.result)
}

/**
 * Arrow Care visit workspace HTTP handlers (QVR-268).
 * Thin layer: check DB-only gate, validate slugs & 64 KiB cap, delegate to the single-writer
 * service, and write fail-closed `requireAuditLog` with non-PHI details only.
 */
export function createCareVisitWorkspaceController(
  service: CareVisitWorkspaceService,
  isEnabled: CareVisitWorkspaceGate,
): CareVisitWorkspaceController {
  return {
    get: async (req, res) => {
      const p = req.principal
      if (p == null) return
      if (!(await isEnabled(p.effectiveOrgId))) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
        return
      }
      const slugs = parseWorkspaceSlugs(req, res)
      if (slugs == null) return

      const outcome = await service.getWorkspace({
        orgId: p.effectiveOrgId,
        patientSlug: slugs.patientSlug,
        visitSlug: slugs.visitSlug,
        actor: {
          homeUserId: p.homeUserId,
          homeRoleKeys: p.homeRoleKeys,
          actingAsUserId: p.actingAsUserId,
        },
      })
      if (outcome.kind === 'not_found') {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient or visit not found')
        return
      }

      try {
        await requireAuditLog(
          req,
          {
            action: CARE_VISIT_WORKSPACE_AUDIT_ACTIONS.read,
            resourceType: CARE_VISIT_WORKSPACE_AUDIT_RESOURCE,
            resourceId: outcome.workspaceId,
            details: {
              patientSlug: slugs.patientSlug,
              visitSlug: slugs.visitSlug,
              ...(outcome.priorEvaluationVisitSlug != null
                ? { priorEvaluationVisitSlug: outcome.priorEvaluationVisitSlug }
                : {}),
              ...(outcome.priorReferralHoldVisitSlug != null
                ? { priorReferralHoldVisitSlug: outcome.priorReferralHoldVisitSlug }
                : {}),
            },
          },
          p,
        )
      } catch {
        sendInternalProblem(res, 'Visit workspace load failed.')
        return
      }

      res.json(outcome.workspace)
    },

    patch: async (req, res) => {
      const p = req.principal
      if (p == null) return
      if (!(await isEnabled(p.effectiveOrgId))) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
        return
      }
      const slugs = parseWorkspaceSlugs(req, res)
      if (slugs == null) return

      if (exceedsPayloadByteLimit(req)) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Payload too large',
          `Workspace section request exceeds the ${CARE_VISIT_WORKSPACE_MAX_PAYLOAD_BYTES}-byte limit.`,
          { code: 'PAYLOAD_TOO_LARGE' },
        )
        return
      }

      const parsed = parseBody(req.body, patchCareVisitWorkspaceRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      try {
        const outcome = await service.patchSection(
          {
            orgId: p.effectiveOrgId,
            actorUserId: p.homeUserId,
            actorRoleKeys: p.homeRoleKeys,
            actingAsUserId: p.actingAsUserId,
            patientSlug: slugs.patientSlug,
            visitSlug: slugs.visitSlug,
            sectionKey: parsed.value.sectionKey,
            expectedVersion: parsed.value.expectedVersion,
            payload: parsed.value.payload,
          },
          async ({ workspaceId, version, referralTransition, clearedPriorHoldVisitSlug }) => {
            await requireAuditLog(
              req,
              {
                action: CARE_VISIT_WORKSPACE_AUDIT_ACTIONS.sectionUpdated,
                resourceType: CARE_VISIT_WORKSPACE_AUDIT_RESOURCE,
                resourceId: workspaceId,
                details: {
                  patientSlug: slugs.patientSlug,
                  visitSlug: slugs.visitSlug,
                  sectionKey: parsed.value.sectionKey,
                  version,
                  ...(referralTransition != null ? { referralTransition } : {}),
                  ...(clearedPriorHoldVisitSlug != null ? { clearedPriorHoldVisitSlug } : {}),
                },
              },
              p,
            )
          },
        )

        sendPatchOutcome(res, outcome)
      } catch (err) {
        if (err instanceof AuditUnavailableError) {
          sendInternalProblem(res, 'Visit workspace save failed.')
          return
        }
        throw err
      }
    },
  }
}
