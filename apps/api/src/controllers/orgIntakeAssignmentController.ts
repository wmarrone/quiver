import {
  proposeIntakeAssignmentRequestSchema,
  upsertIntakeAssignmentRequestSchema,
  type IntakeRenderTemplateRegistry,
} from '@quiver/types'
import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { SunoAuthError, SunoClientError, SunoError } from '../cdr/adapters/suno/SunoClient'
import { Org } from '../entities/Org'
import { problems } from '../middleware/problemFactories'
import { PROBLEM_TYPES, sendInternalProblem, sendProblem } from '../middleware/problemJson'
import { AuditUnavailableError, requireAuditLog } from '../services/audit/requireAuditLog'
import { assertOrgEligibleForCdrWrite, CdrOrgNotEligibleError } from '../services/cdrAccess'
import {
  deactivateOrgIntakeAssignment,
  getOrgIntakeAssignment,
  proposeOrgIntakeAssignment,
  upsertOrgIntakeAssignment,
  type IntakeAssignmentSunoClient,
} from '../services/cdr/intake/orgIntakeAssignmentService'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBody } from '../util/zodBody'

export type OrgIntakeAssignmentControllerDeps = {
  readonly dataSource: DataSource
  readonly encryptedFields: EncryptedFieldService
  readonly renderTemplates?: IntakeRenderTemplateRegistry
  readonly createSunoClient?: (token: string) => IntakeAssignmentSunoClient
}

export function createOrgIntakeAssignmentController(deps: OrgIntakeAssignmentControllerDeps): {
  readonly get: RequestHandler
  readonly propose: RequestHandler
  readonly upsert: RequestHandler
  readonly remove: RequestHandler
} {
  async function loadEligibleOrg(slug: string, res: Response): Promise<Org | null> {
    const org = await deps.dataSource.getRepository(Org).findOne({ where: { slug } })
    if (org == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
      return null
    }
    // BH221C-3: enforce active HIPAA CE practice eligibility on all intake-assignment routes.
    try {
      await assertOrgEligibleForCdrWrite(deps.dataSource, org.id)
    } catch (err) {
      if (err instanceof CdrOrgNotEligibleError) {
        problems.cdrOrgNotEligible(res)
        return null
      }
      throw err
    }
    return org
  }

  return {
    get: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadEligibleOrg(slug, res)
      if (org == null) return

      try {
        const body = await getOrgIntakeAssignment(deps.dataSource, org.id)
        await requireAuditLog(
          req,
          {
            action: CDR_AUDIT_ACTIONS.intakeAssignment.read,
            resourceType: 'cdr_intake_form_assignment',
            resourceId: org.id,
            details: { orgSlug: org.slug, status: body.status },
          },
          principal,
        )
        res.json(body)
      } catch (err) {
        if (err instanceof AuditUnavailableError) {
          sendInternalProblem(res, 'Audit log is unavailable.')
          return
        }
        sendInternalProblem(res, 'Intake assignment load failed.')
      }
    },

    propose: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return

      // BH221P-1: validate sunoFormId strictly -> 400 before any Suno call.
      const parsed = parseBody(req.body, proposeIntakeAssignmentRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const org = await loadEligibleOrg(slug, res)
      if (org == null) return

      try {
        await requireAuditLog(
          req,
          {
            action: CDR_AUDIT_ACTIONS.intakeAssignment.propose,
            resourceType: 'cdr_intake_form_assignment',
            resourceId: org.id,
            details: { orgSlug: org.slug, sunoFormId: parsed.value.sunoFormId },
          },
          principal,
        )

        const result = await proposeOrgIntakeAssignment(deps, {
          org,
          sunoFormId: parsed.value.sunoFormId,
        })
        if (result.kind === 'no_ehr_connection') {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Suno EHR connection is not configured for this organization',
          )
          return
        }
        res.json(result.body)
      } catch (err) {
        if (err instanceof AuditUnavailableError) {
          sendInternalProblem(res, 'Audit log is unavailable.')
          return
        }
        if (
          err instanceof SunoAuthError ||
          err instanceof SunoClientError ||
          err instanceof SunoError
        ) {
          sendProblem(res, 502, PROBLEM_TYPES.upstreamError, 'Failed to fetch Suno form details')
          return
        }
        sendInternalProblem(res, 'Intake mapping proposal failed.')
      }
    },

    upsert: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return

      const parsed = parseBody(req.body, upsertIntakeAssignmentRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const org = await loadEligibleOrg(slug, res)
      if (org == null) return

      try {
        // Fail-closed audit BEFORE mutating (BH221P-2).
        await requireAuditLog(
          req,
          {
            action: CDR_AUDIT_ACTIONS.intakeAssignment.upsert,
            resourceType: 'cdr_intake_form_assignment',
            resourceId: org.id,
            details: {
              orgSlug: org.slug,
              sunoFormId: parsed.value.sunoFormId,
              definitionSlug: parsed.value.definitionSlug,
              definitionVersion: parsed.value.definitionVersion,
            },
          },
          principal,
        )

        const result = await upsertOrgIntakeAssignment(deps, {
          orgId: org.id,
          actorUserId: principal.homeUserId,
          payload: parsed.value,
        })
        if (result.kind === 'invalid_definition') {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid intake definition',
            result.detail,
          )
          return
        }
        res.json(result.body)
      } catch (err) {
        if (err instanceof AuditUnavailableError) {
          sendInternalProblem(res, 'Audit log is unavailable.')
          return
        }
        sendInternalProblem(res, 'Intake assignment save failed.')
      }
    },

    remove: async (req: Request, res: Response) => {
      const principal = req.principal
      if (principal == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return

      const org = await loadEligibleOrg(slug, res)
      if (org == null) return

      try {
        await requireAuditLog(
          req,
          {
            action: CDR_AUDIT_ACTIONS.intakeAssignment.deactivate,
            resourceType: 'cdr_intake_form_assignment',
            resourceId: org.id,
            details: { orgSlug: org.slug },
          },
          principal,
        )

        await deactivateOrgIntakeAssignment(deps.dataSource, {
          orgId: org.id,
          actorUserId: principal.homeUserId,
        })
        res.status(204).end()
      } catch (err) {
        if (err instanceof AuditUnavailableError) {
          sendInternalProblem(res, 'Audit log is unavailable.')
          return
        }
        sendInternalProblem(res, 'Intake assignment deactivation failed.')
      }
    },
  }
}
