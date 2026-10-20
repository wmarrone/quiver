import { Router } from 'express'
import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { WORKFLOW_AUDIT_ACTIONS } from '../audit/workflowAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { withMinDuration } from '../middleware/withMinDuration'
import {
  createGuestClaimRateLimitByIp,
  createGuestVerifyRateLimitByIp,
} from '../middleware/guestRateLimit'
import { createGuestPrincipalMiddleware, requireGuestPrincipal } from '../middleware/guestPrincipal'
import { getGuestSessionCookieName } from '../config/env'
import { sessionCookieConfig } from '../app'
import { recordGuestAuditEvent, WORKFLOW_AUDIT_RESOURCE_TYPES } from '../services/audit/guestAudit'
import {
  buildPacketResponse,
  loadGuestItemDetail,
  saveItemDraft,
  submitItem,
} from '../services/guest/guestPacketService'
import {
  clearGuestSession,
  marketingGuestFromSession,
  writeGuestSession,
  writeMarketingGuestSession,
} from '../services/guest/guestSession'
import {
  findGrantByRawToken,
  tryIncrementGrantUse,
  checkPacketCompletion,
  expireGrant,
  markAssignmentCompleted,
} from '../services/guest/workflowGrantService'
import {
  clearKnowledgeFailures,
  isFullyVerifiedForPolicy,
  isKnowledgeLockedOut,
  recordKnowledgeFailure,
  startEmailOtpAttempt,
  verificationPolicyNeedsEmailOtp,
  verificationPolicyNeedsKnowledge,
  verifyEmailOtp,
  verifyKnowledgeForGrant,
} from '../services/guest/guestVerificationService'
import { isFeatureEnabledForOrg } from '../services/featureAccess/isFeatureEnabledForOrg'
import { workflowEmailService } from '../services/email/WorkflowEmailService'
import {
  createMarketingHandoff,
  MarketingHandoffError,
  maskMarketingEmail,
} from '../services/marketing/marketingHandoff'
import {
  loadMarketingGrantForSlug,
  sendMarketingEmailOtp,
  startMarketingEmailOtp,
  verifyMarketingEmailOtp,
} from '../services/marketing/marketingGuestOtp'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import {
  insertAppendOnlyAuditLogRow,
  buildAuditLogRowFromHttpRequest,
} from '../services/audit/AuditLogWriter'
import { WorkflowAssignment } from '../entities/WorkflowAssignment'
import { clientIpFromRequest } from '../util/request'
import { marketingCsvDisposition } from '../http/contentDisposition'
import { regenerateSession } from '../http/regenerateSession'

function sendGuestLinkInvalid(res: Parameters<typeof sendProblem>[0]): void {
  sendProblem(
    res,
    400,
    PROBLEM_TYPES.guestLinkInvalid,
    'Link unavailable',
    'This link is invalid, expired, or no longer available.',
  )
}

export function createGuestRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const requireGuest = createGuestPrincipalMiddleware(dataSource)
  const guestClaimRateLimitByIp = createGuestClaimRateLimitByIp(dataSource)
  const guestVerifyRateLimitByIp = createGuestVerifyRateLimitByIp(dataSource)

  // withMinDuration adds a minimum response floor (not constant-time): valid and
  // invalid claim paths both wait at least ~250ms before responding.
  r.post('/claim', withMinDuration(), guestClaimRateLimitByIp, (async (req, res) => {
    const body = req.body as { token?: unknown }
    const rawToken = typeof body.token === 'string' ? body.token.trim() : ''
    if (rawToken.length === 0) {
      sendGuestLinkInvalid(res)
      return
    }

    const lookup = await findGrantByRawToken(dataSource, rawToken)
    if (!lookup.ok) {
      sendGuestLinkInvalid(res)
      return
    }

    const { grant, assignment } = lookup
    if (assignment.status === 'completed') {
      sendGuestLinkInvalid(res)
      return
    }

    const featureOn = await isFeatureEnabledForOrg(
      dataSource,
      assignment.ownerOrgId,
      'guest-workflow-access',
    )
    if (!featureOn) {
      sendGuestLinkInvalid(res)
      return
    }

    const claimed = await tryIncrementGrantUse(dataSource, grant.id, clientIpFromRequest(req))
    if (!claimed) {
      sendGuestLinkInvalid(res)
      return
    }
    // Refresh in-memory grant after atomic increment for audit details.
    grant.useCount += 1
    grant.lastUsedAt = new Date()
    grant.lastUsedIp = clientIpFromRequest(req)

    if (assignment.status === 'draft') {
      assignment.status = 'issued'
    }
    if (assignment.status === 'issued') {
      assignment.status = 'claimed'
    }
    await dataSource.getRepository(WorkflowAssignment).save(assignment)

    await regenerateSession(req)
    writeGuestSession(req.session, {
      grantId: grant.id,
      assignmentId: assignment.id,
      ownerOrgId: assignment.ownerOrgId,
      verifiedAt:
        grant.grantType === 'kiosk' || assignment.isTest || assignment.verificationPolicy === 'none'
          ? new Date()
          : null,
      kiosk: grant.grantType === 'kiosk',
    })

    await new Promise<void>((resolve, reject) => {
      req.session.save((err) => (err != null ? reject(err) : resolve()))
    })

    await recordGuestAuditEvent(dataSource, req, {
      action: WORKFLOW_AUDIT_ACTIONS.GRANT_CLAIMED,
      actorGrantId: grant.id,
      ownerOrgId: assignment.ownerOrgId,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.grant,
      resourceId: grant.id,
      details: { assignmentSlug: assignment.slug, grantType: grant.grantType },
    })

    res.status(200).json({
      assignmentSlug: assignment.slug,
      verificationPolicy: assignment.verificationPolicy,
      kiosk: grant.grantType === 'kiosk',
    })
  }) as RequestHandler)

  r.post('/verify/email/start', requireGuest, guestVerifyRateLimitByIp, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    const assignment = await dataSource.getRepository(WorkflowAssignment).findOne({
      where: { id: principal.assignmentId },
    })
    if (assignment == null || !verificationPolicyNeedsEmailOtp(assignment.verificationPolicy)) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Email verification not required')
      return
    }
    if (assignment.recipientEmail == null || assignment.recipientEmail.length === 0) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'No recipient email on assignment')
      return
    }
    const { attemptId, code } = await startEmailOtpAttempt(
      dataSource,
      principal.grantId,
      principal.assignmentId,
    )
    try {
      await workflowEmailService.sendVerificationOtp({
        to: assignment.recipientEmail,
        recipientName: assignment.recipientName,
        code,
      })
    } catch {
      // Local dev without SES — code still returned in test env only via header? No — never expose OTP in prod response
      if (process.env.QUIVER_ENV === 'dev' || process.env.QUIVER_ENV === 'test') {
        res.status(200).json({ attemptId, devCode: code })
        return
      }
      sendProblem(res, 503, PROBLEM_TYPES.upstreamError, 'Unable to send verification email')
      return
    }
    res.status(200).json({ attemptId })
  }) as RequestHandler)

  r.post('/verify', requireGuest, guestVerifyRateLimitByIp, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    const body = req.body as {
      emailOtpAttemptId?: unknown
      emailOtpCode?: unknown
      dateOfBirth?: unknown
      phoneLastFour?: unknown
    }
    const assignment = await dataSource.getRepository(WorkflowAssignment).findOne({
      where: { id: principal.assignmentId },
    })
    if (assignment == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
      return
    }

    let emailOtpPassed = !verificationPolicyNeedsEmailOtp(assignment.verificationPolicy)
    let knowledgePassed = !verificationPolicyNeedsKnowledge(assignment.verificationPolicy)

    if (verificationPolicyNeedsEmailOtp(assignment.verificationPolicy)) {
      const attemptId = typeof body.emailOtpAttemptId === 'string' ? body.emailOtpAttemptId : ''
      const code = typeof body.emailOtpCode === 'string' ? body.emailOtpCode : ''
      if (attemptId.length === 0 || code.length === 0) {
        sendProblem(res, 403, PROBLEM_TYPES.guestVerificationRequired, 'Verification required')
        return
      }
      emailOtpPassed = await verifyEmailOtp(dataSource, attemptId, principal.grantId, code)
    }

    if (verificationPolicyNeedsKnowledge(assignment.verificationPolicy)) {
      if (await isKnowledgeLockedOut(dataSource, principal.grantId)) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.guestVerificationFailed,
          'Verification failed',
          'The information provided could not be verified.',
        )
        return
      }
      const dob = typeof body.dateOfBirth === 'string' ? body.dateOfBirth : ''
      const phoneLastFour = typeof body.phoneLastFour === 'string' ? body.phoneLastFour : ''
      if (dob.length === 0 || phoneLastFour.length === 0) {
        sendProblem(res, 403, PROBLEM_TYPES.guestVerificationRequired, 'Verification required')
        return
      }
      knowledgePassed = await verifyKnowledgeForGrant(dataSource, assignment, {
        dateOfBirth: dob,
        phoneLastFour,
      })
      if (!knowledgePassed) {
        await recordKnowledgeFailure(dataSource, principal.grantId, principal.assignmentId)
      }
    }

    if (
      !isFullyVerifiedForPolicy(assignment.verificationPolicy, {
        emailOtpPassed,
        knowledgePassed,
      })
    ) {
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.guestVerificationFailed,
        'Verification failed',
        'The information provided could not be verified.',
      )
      return
    }

    if (verificationPolicyNeedsKnowledge(assignment.verificationPolicy)) {
      await clearKnowledgeFailures(dataSource, principal.grantId)
    }

    principal.verifiedAt = new Date()
    writeGuestSession(req.session, principal)
    await new Promise<void>((resolve, reject) => {
      req.session.save((err) => (err != null ? reject(err) : resolve()))
    })

    await recordGuestAuditEvent(dataSource, req, {
      action: WORKFLOW_AUDIT_ACTIONS.GUEST_VERIFIED,
      actorGrantId: principal.grantId,
      ownerOrgId: principal.ownerOrgId,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.assignment,
      resourceId: principal.assignmentId,
    })

    res.status(200).json({ verified: true })
  }) as RequestHandler)

  r.get('/packet', requireGuest, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    const packet = await buildPacketResponse(dataSource, principal.assignmentId, principal)
    await recordGuestAuditEvent(dataSource, req, {
      action: WORKFLOW_AUDIT_ACTIONS.PACKET_READ,
      actorGrantId: principal.grantId,
      ownerOrgId: principal.ownerOrgId,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.assignment,
      resourceId: principal.assignmentId,
      details: {
        assignmentSlug: packet.assignmentSlug,
        isPhi: packet.items.some((i) => i.isPhi),
      },
    })
    res.json(packet)
  }) as RequestHandler)

  r.get('/items/:itemId', requireGuest, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    const itemId = parseInt(String(req.params.itemId), 10)
    if (Number.isNaN(itemId)) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const detail = await loadGuestItemDetail(dataSource, itemId, principal)
    if (detail == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    if (detail.gated) {
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.guestVerificationRequired,
        'Verification required',
        'Complete identity verification before accessing this form.',
      )
      return
    }
    await recordGuestAuditEvent(dataSource, req, {
      action: WORKFLOW_AUDIT_ACTIONS.ITEM_READ,
      actorGrantId: principal.grantId,
      ownerOrgId: principal.ownerOrgId,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.assignmentItem,
      resourceId: itemId,
      details: {
        assignmentSlug: detail.item.workflowAssignment?.slug,
        itemId,
        isPhi: detail.definition.isPhi,
      },
    })
    res.json({
      itemId: detail.item.id,
      status: detail.item.status,
      definition: {
        slug: detail.definition.slug,
        version: detail.definition.version,
        title: detail.definition.title,
        schema: detail.definition.schema,
        isPhi: detail.definition.isPhi,
      },
      answers: detail.response?.answers ?? {},
      responseStatus: detail.response?.status ?? 'in_progress',
      scores:
        detail.response?.status === 'submitted' && detail.response.scores != null
          ? detail.response.scores
          : undefined,
    })
  }) as RequestHandler)

  r.put('/items/:itemId/response', requireGuest, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    const itemId = parseInt(String(req.params.itemId), 10)
    if (Number.isNaN(itemId)) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const body = req.body as { answers?: unknown }
    const answers =
      body.answers != null && typeof body.answers === 'object' && !Array.isArray(body.answers)
        ? (body.answers as Record<string, unknown>)
        : {}
    const result = await saveItemDraft(dataSource, itemId, principal, answers)
    if (!result.ok) {
      if (result.reason === 'verification_required') {
        sendProblem(res, 403, PROBLEM_TYPES.guestVerificationRequired, 'Verification required')
        return
      }
      if (result.reason === 'already_submitted') {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Item already submitted')
        return
      }
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    await recordGuestAuditEvent(dataSource, req, {
      action: WORKFLOW_AUDIT_ACTIONS.ITEM_DRAFT_SAVED,
      actorGrantId: principal.grantId,
      ownerOrgId: principal.ownerOrgId,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.assignmentItem,
      resourceId: itemId,
    })
    res.status(200).json({ saved: true })
  }) as RequestHandler)

  r.post('/items/:itemId/submit', requireGuest, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    const itemId = parseInt(String(req.params.itemId), 10)
    if (Number.isNaN(itemId)) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const body = (req.body ?? {}) as { answers?: unknown }
    const answers =
      body.answers != null && typeof body.answers === 'object' && !Array.isArray(body.answers)
        ? (body.answers as Record<string, unknown>)
        : undefined
    const result = await submitItem(dataSource, itemId, principal, answers)
    if (!result.ok) {
      if (result.reason === 'verification_required') {
        sendProblem(res, 403, PROBLEM_TYPES.guestVerificationRequired, 'Verification required')
        return
      }
      if (result.reason === 'already_submitted') {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Item already submitted')
        return
      }
      if (result.reason === 'prerequisite_incomplete') {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Prerequisite incomplete',
          'Submit the prerequisite form before this one.',
        )
        return
      }
      if (result.reason === 'validation_failed') {
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.validationFailed,
          'Validation failed',
          'One or more answers failed validation.',
          { errors: result.errors },
        )
        return
      }
      if (result.reason === 'scoring_failed') {
        sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Unable to compute scores')
        return
      }
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    await recordGuestAuditEvent(dataSource, req, {
      action: WORKFLOW_AUDIT_ACTIONS.ITEM_SUBMITTED,
      actorGrantId: principal.grantId,
      ownerOrgId: principal.ownerOrgId,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.assignmentItem,
      resourceId: itemId,
    })
    if (result.scores != null && result.scores.length > 0) {
      await recordGuestAuditEvent(dataSource, req, {
        action: WORKFLOW_AUDIT_ACTIONS.RESPONSE_SCORED,
        actorGrantId: principal.grantId,
        ownerOrgId: principal.ownerOrgId,
        resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.response,
        resourceId: result.response.id,
        details: { scoreNames: result.scores.map((s) => s.name) },
      })
    }

    const complete = await checkPacketCompletion(dataSource, principal.assignmentId)
    if (complete) {
      await markAssignmentCompleted(dataSource, principal.assignmentId)
      await expireGrant(dataSource, principal.grantId)
      await recordGuestAuditEvent(dataSource, req, {
        action: WORKFLOW_AUDIT_ACTIONS.GRANT_EXPIRED,
        actorGrantId: principal.grantId,
        ownerOrgId: principal.ownerOrgId,
        resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.grant,
        resourceId: principal.grantId,
        details: { reason: 'packet_completed' },
      })
      await recordGuestAuditEvent(dataSource, req, {
        action: WORKFLOW_AUDIT_ACTIONS.PACKET_COMPLETED,
        actorGrantId: principal.grantId,
        ownerOrgId: principal.ownerOrgId,
        resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.assignment,
        resourceId: principal.assignmentId,
      })
      if (principal.kiosk) {
        await recordGuestAuditEvent(dataSource, req, {
          action: WORKFLOW_AUDIT_ACTIONS.KIOSK_SESSION_ENDED,
          actorGrantId: principal.grantId,
          ownerOrgId: principal.ownerOrgId,
          resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.grant,
          resourceId: principal.grantId,
        })
      }
    }

    res.status(200).json({
      submitted: true,
      packetComplete: complete,
      scores: result.scores ?? [],
    })
  }) as RequestHandler)

  const marketingHandoff = createMarketingHandoff(
    dataSource,
    null as unknown as EncryptedFieldService,
  )

  async function auditMarketingGuest(
    req: Parameters<RequestHandler>[0],
    ownerOrgId: number,
    action: string,
    resourceId: number,
    details: Record<string, unknown>,
  ): Promise<void> {
    const row = buildAuditLogRowFromHttpRequest(req, {
      action,
      actorUserId: null,
      actorOrgId: ownerOrgId,
      actorGrantId: null,
      resourceType: 'marketing_support_list_download',
      resourceId,
      details,
    })
    row.actorGrantId = null
    row.effectiveOrgId = ownerOrgId
    await insertAppendOnlyAuditLogRow(dataSource, row)
  }

  function requireMarketingSession(
    req: Parameters<RequestHandler>[0],
    res: Parameters<RequestHandler>[1],
  ) {
    const session = marketingGuestFromSession(req.session)
    if (session == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
      return null
    }
    return session
  }

  r.post('/marketing/start', withMinDuration(), guestClaimRateLimitByIp, (async (req, res) => {
    const body = req.body as { grantSlug?: unknown }
    const grantSlug = typeof body.grantSlug === 'string' ? body.grantSlug.trim() : ''
    if (grantSlug.length === 0) {
      sendGuestLinkInvalid(res)
      return
    }
    try {
      const { grant, listName } = await loadMarketingGrantForSlug(dataSource, grantSlug)
      await regenerateSession(req)
      writeMarketingGuestSession(req.session, {
        grantId: grant.id,
        grantSlug: grant.slug,
        ownerOrgId: grant.orgId,
        verifiedAt: null,
      })
      await new Promise<void>((resolve, reject) => {
        req.session.save((err) => (err != null ? reject(err) : resolve()))
      })
      res.status(200).json({ grantSlug: grant.slug, listName })
    } catch (err) {
      if (err instanceof MarketingHandoffError) {
        sendGuestLinkInvalid(res)
        return
      }
      throw err
    }
  }) as RequestHandler)

  r.post('/marketing/verify/email/start', guestVerifyRateLimitByIp, (async (req, res) => {
    const session = requireMarketingSession(req, res)
    if (session == null) return
    try {
      const { grant, listName } = await loadMarketingGrantForSlug(dataSource, session.grantSlug)
      if (grant.id !== session.grantId) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
        return
      }
      const { attemptId, code } = await startMarketingEmailOtp(dataSource, grant.id)
      try {
        await sendMarketingEmailOtp(grant.recipientEmail ?? '', code, listName)
      } catch {
        if (process.env.QUIVER_ENV === 'dev' || process.env.QUIVER_ENV === 'test') {
          res.status(200).json({ attemptId, devCode: code })
          return
        }
        sendProblem(res, 503, PROBLEM_TYPES.upstreamError, 'Unable to send verification email')
        return
      }
      res.status(200).json({ attemptId })
    } catch (err) {
      if (err instanceof MarketingHandoffError) {
        sendGuestLinkInvalid(res)
        return
      }
      throw err
    }
  }) as RequestHandler)

  r.post('/marketing/verify', guestVerifyRateLimitByIp, (async (req, res) => {
    const session = requireMarketingSession(req, res)
    if (session == null) return
    const body = req.body as { attemptId?: unknown; code?: unknown }
    const attemptId = typeof body.attemptId === 'string' ? body.attemptId : ''
    const code = typeof body.code === 'string' ? body.code : ''
    try {
      const ok = await verifyMarketingEmailOtp(dataSource, session.grantId, attemptId, code)
      if (!ok) {
        sendGuestLinkInvalid(res)
        return
      }
      writeMarketingGuestSession(req.session, {
        grantId: session.grantId,
        grantSlug: session.grantSlug,
        ownerOrgId: session.ownerOrgId,
        verifiedAt: new Date(),
      })
      await new Promise<void>((resolve, reject) => {
        req.session.save((err) => (err != null ? reject(err) : resolve()))
      })
      const { grant } = await loadMarketingGrantForSlug(dataSource, session.grantSlug)
      await auditMarketingGuest(req, grant.orgId, 'marketing_support_list.otp_verified', grant.id, {
        grantSlug: grant.slug,
        maskedEmail: grant.recipientEmail != null ? maskMarketingEmail(grant.recipientEmail) : null,
      })
      res.status(200).json({ verified: true })
    } catch (err) {
      if (err instanceof MarketingHandoffError) {
        sendGuestLinkInvalid(res)
        return
      }
      throw err
    }
  }) as RequestHandler)

  r.get('/marketing/csv', (async (req, res) => {
    const session = requireMarketingSession(req, res)
    if (session == null) return
    if (session.verifiedAt == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
      return
    }
    try {
      const now = new Date()
      const file = await marketingHandoff.downloadGrantCsv(session.grantId, now)
      if (file.grantSlug !== session.grantSlug) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
        return
      }
      await auditMarketingGuest(req, file.orgId, 'marketing_support_list.download', file.grantId, {
        grantSlug: file.grantSlug,
        maskedEmail: file.maskedEmail,
        rowCount: file.rowCount,
      })
      res.status(200)
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', marketingCsvDisposition(file.filename, now))
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.send(file.csv)
    } catch (err) {
      if (err instanceof MarketingHandoffError) {
        sendGuestLinkInvalid(res)
        return
      }
      throw err
    }
  }) as RequestHandler)

  r.post('/logout', requireGuest, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    if (principal.kiosk) {
      await recordGuestAuditEvent(dataSource, req, {
        action: WORKFLOW_AUDIT_ACTIONS.KIOSK_SESSION_ENDED,
        actorGrantId: principal.grantId,
        ownerOrgId: principal.ownerOrgId,
        resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.grant,
        resourceId: principal.grantId,
      })
    }
    clearGuestSession(req.session)
    await new Promise<void>((resolve, reject) => {
      req.session.destroy((err) => (err != null ? reject(err) : resolve()))
    })
    res.clearCookie(getGuestSessionCookieName(), { ...sessionCookieConfig, path: '/' })
    res.status(204).end()
  }) as RequestHandler)

  return r
}
