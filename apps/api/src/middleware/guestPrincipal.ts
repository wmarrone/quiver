import type { NextFunction, Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { WorkflowAccessGrant } from '../entities/WorkflowAccessGrant'
import { clearGuestSession, guestPrincipalFromSession } from '../services/guest/guestSession'
import { expireGrant, nextKioskExpiresAt } from '../services/guest/workflowGrantService'

export function createGuestPrincipalMiddleware(dataSource: DataSource) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (req.session.guestPurpose === 'marketing_support_list') {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
      return
    }

    const sessionPrincipal = guestPrincipalFromSession(req.session)
    if (sessionPrincipal == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
      return
    }

    const grantRepo = dataSource.getRepository(WorkflowAccessGrant)
    const grant = await grantRepo.findOne({
      where: { id: sessionPrincipal.grantId },
      relations: { workflowAssignment: true },
    })
    if (grant == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
      return
    }
    const now = new Date()
    if (grant.grantType === 'kiosk' && grant.revokedAt == null && grant.expiresAt <= now) {
      await expireGrant(dataSource, grant.id)
      clearGuestSession(req.session)
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
      return
    }
    if (grant.grantType === 'kiosk' && req.get('x-quiver-kiosk-activity') === '1') {
      grant.expiresAt = await nextKioskExpiresAt(dataSource, grant.createdAt, now)
      await grantRepo.save(grant)
    }
    if (grant.grantType === 'kiosk' && req.session.cookie != null) {
      req.session.cookie.maxAge = Math.max(grant.expiresAt.getTime() - now.getTime(), 1_000)
    }
    const assignment = grant.workflowAssignment

    // When a packet completes, its grant is revoked to kill the emailed magic
    // link (a bearer token over a weak channel). We still let the *already-
    // authenticated* session read (GET only) the completed packet so the
    // recipient sees a friendly confirmation instead of a raw 401. Writes and
    // fresh claims of the link stay blocked; this window is bounded by the
    // guest session idle TTL.
    const completedReadOnly =
      req.method === 'GET' &&
      assignment != null &&
      assignment.status === 'completed' &&
      assignment.id === sessionPrincipal.assignmentId &&
      assignment.ownerOrgId === sessionPrincipal.ownerOrgId &&
      assignment.deactivatedAt == null

    if (!completedReadOnly) {
      if (grant.revokedAt != null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
        return
      }
      if (grant.expiresAt <= now) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
        return
      }
    }

    if (
      assignment == null ||
      assignment.id !== sessionPrincipal.assignmentId ||
      assignment.ownerOrgId !== sessionPrincipal.ownerOrgId ||
      assignment.deactivatedAt != null ||
      (assignment.status === 'completed' && !sessionPrincipal.kiosk && !completedReadOnly) ||
      assignment.status === 'revoked' ||
      (assignment.expiresAt <= now && assignment.status !== 'completed')
    ) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
      return
    }

    req.guestPrincipal = sessionPrincipal
    next()
  }
}

export function requireGuestPrincipal(req: Request): NonNullable<Request['guestPrincipal']> {
  const p = req.guestPrincipal
  if (p == null) {
    throw new Error('Guest principal required')
  }
  return p
}
