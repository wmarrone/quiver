import type { Request, RequestHandler, Response } from 'express'
import {
  CARE_PRESENTER_SCREEN_GATE_DISABLED,
  CARE_PRESENTER_SESSION_NOT_FOUND,
  changeCarePresenterVisitRequestSchema,
  endCarePresenterSessionRequestSchema,
  isKnownCarePresenterTestScreenKey,
  recordCarePresenterScreenRequestSchema,
  startCarePresenterSessionRequestSchema,
  type CarePresenterEndReason,
} from '@quiver/types'
import {
  CARE_PRESENTER_AUDIT_ACTIONS,
  CARE_PRESENTER_AUDIT_RESOURCE,
} from '../audit/carePresenterAuditActions'
import { PROBLEM_TYPES, sendInternalProblem, sendProblem } from '../middleware/problemJson'
import type {
  CarePresenterService,
  FinalizedSession,
} from '../services/carePresenter/carePresenterService'
import type { CareVisitWorkspaceGate } from '../services/careVisitWorkspace/careVisitWorkspaceGate'
import { requireAuditLog } from '../services/audit/requireAuditLog'
import type { Principal } from '../types/principal'
import { requireSlugParam, parseResourceSlugParam } from '../util/resourceSlug'
import { parseBody } from '../util/zodBody'

export interface CarePresenterSessionController {
  start: RequestHandler
  active: RequestHandler
  resume: RequestHandler
  heartbeat: RequestHandler
  recordScreen: RequestHandler
  changeVisit: RequestHandler
  suspend: RequestHandler
  end: RequestHandler
  listForPatient: RequestHandler
}

/**
 * Presenter-mode sessions (QVR-213). Thin: parse, guard, call the service, write the audit row.
 * Every handler sweeps first so a session nobody is tending is closed and audited before the
 * caller sees it (R0: no record is left looking live).
 */
export function createCarePresenterSessionController(
  service: CarePresenterService,
  isCareVisitWorkspaceEnabled: CareVisitWorkspaceGate = async () => false,
): CarePresenterSessionController {
  /** Audit rows for sessions the server ended on its own. The presenter is the actor. */
  async function auditFinalized(
    req: Request,
    p: Principal,
    finalized: FinalizedSession[],
  ): Promise<void> {
    for (const f of finalized) {
      await requireAuditLog(
        req,
        {
          action: CARE_PRESENTER_AUDIT_ACTIONS.ended,
          resourceType: CARE_PRESENTER_AUDIT_RESOURCE,
          resourceId: f.sessionId,
          // The presenter is the actor, in the org the session belongs to. The caller may be someone
          // else, or acting as someone else, so none of the caller's identity is copied onto the row.
          actorUserId: f.presenterUserId,
          actorOrgId: f.orgId,
          // The row belongs to the session's org, not to the org the caller happens to be in, so each
          // org's audit shows its own session ending and no other org's ids.
          effectiveOrgId: f.orgId,
          // From the session row, never the request that happened to trigger the sweep.
          actingAsUserId: f.actingAsUserId,
          details: {
            patientId: f.patientId,
            visitId: f.visitId,
            reason: f.endReason satisfies CarePresenterEndReason,
            finalizedBy: 'server',
          },
        },
        p,
      )
    }
  }

  /** Common prologue: a principal and a sweep. Act-as is allowed; AC-81a is the route guards. */
  async function begin(req: Request, res: Response): Promise<Principal | null> {
    const p = req.principal
    if (p == null) return null
    try {
      await auditFinalized(
        req,
        p,
        await service.sweep({ orgId: p.effectiveOrgId, userId: p.homeUserId }),
      )
    } catch {
      sendInternalProblem(res, 'Presenter session check failed.')
      return null
    }
    return p
  }

  const notFound = (res: Response) =>
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Presenter session not found', undefined, {
      code: CARE_PRESENTER_SESSION_NOT_FOUND,
    })

  /** Audit only when this request won the compare-and-set end, then 404. */
  async function rejectMismatch(
    req: Request,
    res: Response,
    p: Principal,
    finalized: FinalizedSession | null,
  ): Promise<void> {
    if (finalized != null) {
      try {
        await auditFinalized(req, p, [finalized])
      } catch {
        sendInternalProblem(res, 'Presenter session end failed.')
        return
      }
    }
    notFound(res)
  }

  return {
    start: async (req, res) => {
      const p = await begin(req, res)
      if (p == null) return
      const parsed = parseBody(req.body, startCarePresenterSessionRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const outcome = await service.start({
        orgId: p.effectiveOrgId,
        presenterUserId: p.homeUserId,
        patientSlug: parsed.value.patientSlug,
        visitSlug: parsed.value.visitSlug,
        actingAsUserId: p.actingAsUserId,
      })
      if (outcome.kind === 'not_found') {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient or visit not found')
        return
      }
      if (outcome.kind === 'conflict') {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Presenter session already open',
          'End your open presenter session before starting another.',
          { existingSessionSlug: outcome.existingSessionSlug },
        )
        return
      }
      try {
        await requireAuditLog(
          req,
          {
            action: CARE_PRESENTER_AUDIT_ACTIONS.started,
            resourceType: CARE_PRESENTER_AUDIT_RESOURCE,
            resourceId: outcome.sessionId,
            details: { patientId: outcome.patientId, visitId: outcome.visitId },
          },
          p,
        )
      } catch {
        // Fail closed: an unaudited session must not stay open, or the next start would hit a
        // conflict for a session the user never saw.
        await service
          .discard({
            orgId: p.effectiveOrgId,
            presenterUserId: p.homeUserId,
            slug: outcome.session.slug,
          })
          .catch(() => undefined)
        sendInternalProblem(res, 'Presenter session start failed.')
        return
      }
      res.status(201).json({ session: outcome.session, label: outcome.label })
    },

    active: async (req, res) => {
      const p = await begin(req, res)
      if (p == null) return
      const session = await service.findActive({
        orgId: p.effectiveOrgId,
        presenterUserId: p.homeUserId,
      })
      res.json({ session })
    },

    resume: async (req, res) => {
      const p = await begin(req, res)
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Presenter session')
      if (slug == null) return
      const outcome = await service.resume({
        orgId: p.effectiveOrgId,
        presenterUserId: p.homeUserId,
        slug,
        actingAsUserId: p.actingAsUserId,
      })
      if (outcome.kind === 'acting_as_mismatch') {
        await rejectMismatch(req, res, p, outcome.finalized)
        return
      }
      if (outcome.kind === 'not_found') {
        notFound(res)
        return
      }
      try {
        await requireAuditLog(
          req,
          {
            action: CARE_PRESENTER_AUDIT_ACTIONS.resumed,
            resourceType: CARE_PRESENTER_AUDIT_RESOURCE,
            resourceId: outcome.sessionId,
            details: { patientId: outcome.patientId, visitId: outcome.visitId },
          },
          p,
        )
      } catch {
        sendInternalProblem(res, 'Presenter session resume failed.')
        return
      }
      res.json({ session: outcome.session, label: outcome.label })
    },

    heartbeat: async (req, res) => {
      const p = await begin(req, res)
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Presenter session')
      if (slug == null) return
      const outcome = await service.heartbeat({
        orgId: p.effectiveOrgId,
        presenterUserId: p.homeUserId,
        slug,
        actingAsUserId: p.actingAsUserId,
      })
      if (outcome.kind === 'acting_as_mismatch') {
        await rejectMismatch(req, res, p, outcome.finalized)
        return
      }
      if (outcome.kind === 'not_found') {
        notFound(res)
        return
      }
      res.json({ session: outcome.session })
    },

    recordScreen: async (req, res) => {
      const p = await begin(req, res)
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Presenter session')
      if (slug == null) return
      const parsed = parseBody(req.body, recordCarePresenterScreenRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      if (parsed.value.kind === 'shown') {
        const serverIsTestScreen = isKnownCarePresenterTestScreenKey(parsed.value.screenKey)
        if (!serverIsTestScreen && !(await isCareVisitWorkspaceEnabled(p.effectiveOrgId))) {
          sendProblem(
            res,
            403,
            PROBLEM_TYPES.forbidden,
            'Care presenter screen is disabled',
            'Non-test presenter screens require the Arrow Care workspace rollout to be enabled.',
            { code: CARE_PRESENTER_SCREEN_GATE_DISABLED },
          )
          return
        }
      }
      const screenInput =
        parsed.value.kind === 'shown'
          ? {
              kind: 'shown' as const,
              screenKey: parsed.value.screenKey,
              readiness: parsed.value.readiness,
              isTestScreen: isKnownCarePresenterTestScreenKey(parsed.value.screenKey),
            }
          : { kind: 'hidden' as const }
      const outcome = await service.recordScreen({
        orgId: p.effectiveOrgId,
        presenterUserId: p.homeUserId,
        slug,
        ...screenInput,
        actingAsUserId: p.actingAsUserId,
      })
      if (outcome.kind === 'acting_as_mismatch') {
        await rejectMismatch(req, res, p, outcome.finalized)
        return
      }
      if (outcome.kind === 'not_found') {
        notFound(res)
        return
      }
      if (outcome.kind === 'not_active') {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Presenter session has ended')
        return
      }
      res.json({ screen: outcome.screen, deduped: outcome.deduped })
    },

    changeVisit: async (req, res) => {
      const p = await begin(req, res)
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Presenter session')
      if (slug == null) return
      const parsed = parseBody(req.body, changeCarePresenterVisitRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const outcome = await service.changeVisit({
        orgId: p.effectiveOrgId,
        presenterUserId: p.homeUserId,
        slug,
        visitSlug: parsed.value.visitSlug,
        actingAsUserId: p.actingAsUserId,
      })
      if (outcome.kind === 'acting_as_mismatch') {
        await rejectMismatch(req, res, p, outcome.finalized)
        return
      }
      if (outcome.kind === 'not_found') {
        notFound(res)
        return
      }
      if (outcome.kind === 'visit_not_found') {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Visit not found')
        return
      }
      if (outcome.kind === 'not_active') {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Presenter session has ended')
        return
      }
      if (outcome.kind === 'visit_change_required') {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'End this session to change patient or day',
          'A presenter session continues only across visits on the same day for the same patient.',
          { code: 'visit_change_requires_new_session' },
        )
        return
      }
      res.json({ session: outcome.session })
    },

    suspend: async (req, res) => {
      const p = await begin(req, res)
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Presenter session')
      if (slug == null) return
      const outcome = await service.suspend({
        orgId: p.effectiveOrgId,
        presenterUserId: p.homeUserId,
        slug,
      })
      if (outcome.kind === 'not_found') {
        notFound(res)
        return
      }
      res.json({ session: outcome.session })
    },

    end: async (req, res) => {
      // Ending is always allowed, including under act-as and after act-as has stopped (AC-78).
      const p = await begin(req, res)
      if (p == null) return
      const slug = requireSlugParam(req, res, 'Presenter session')
      if (slug == null) return
      const parsed = parseBody(req.body, endCarePresenterSessionRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const outcome = await service.end({
        orgId: p.effectiveOrgId,
        presenterUserId: p.homeUserId,
        slug,
        reason: parsed.value.reason,
      })
      if (outcome.kind === 'not_found') {
        notFound(res)
        return
      }
      if (outcome.kind === 'ended') {
        try {
          await requireAuditLog(
            req,
            {
              action: CARE_PRESENTER_AUDIT_ACTIONS.ended,
              resourceType: CARE_PRESENTER_AUDIT_RESOURCE,
              resourceId: outcome.sessionId,
              // The row's stored acting-as, not the principal. A reload after act-as
              // stopped in another tab must still name the impersonated user.
              actingAsUserId: outcome.actingAsUserId,
              details: {
                patientId: outcome.patientId,
                visitId: outcome.visitId,
                reason: parsed.value.reason,
              },
            },
            p,
          )
        } catch {
          sendInternalProblem(res, 'Presenter session end failed.')
          return
        }
      }
      res.json({ session: outcome.session })
    },

    listForPatient: async (req, res) => {
      const p = await begin(req, res)
      if (p == null) return
      const patientSlug = requireSlugParam(req, res, 'Patient')
      if (patientSlug == null) return
      const rawVisit = req.query['visit']
      let visitSlug: string | null = null
      if (rawVisit != null) {
        const parsedVisit = parseResourceSlugParam(
          typeof rawVisit === 'string' ? rawVisit : undefined,
        )
        if (parsedVisit === 'invalid' || parsedVisit == null) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid visit', 'visit must be a slug')
          return
        }
        visitSlug = parsedVisit
      }
      const listed = await service.listForPatient({
        orgId: p.effectiveOrgId,
        patientSlug,
        visitSlug,
      })
      if (listed == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient not found')
        return
      }
      try {
        await requireAuditLog(
          req,
          {
            action: CARE_PRESENTER_AUDIT_ACTIONS.list,
            resourceType: 'cdr_patient',
            resourceId: listed.patientId,
            details: { sessionCount: listed.items.length },
          },
          p,
        )
      } catch {
        sendInternalProblem(res, 'Presenter session list failed.')
        return
      }
      res.json({ items: listed.items })
    },
  }
}
