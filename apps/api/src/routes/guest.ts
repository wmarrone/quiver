import { Router } from 'express'
import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { WORKFLOW_AUDIT_ACTIONS } from '../audit/workflowAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { withMinDuration } from '../middleware/withMinDuration'
import {
  createGuestAttestRateLimitByIp,
  createGuestClaimRateLimitByIp,
  createGuestMarketingReadRateLimitByIp,
  createGuestVerifyRateLimitByIp,
} from '../middleware/guestRateLimit'
import { createGuestPrincipalMiddleware, requireGuestPrincipal } from '../middleware/guestPrincipal'
import { getGuestSessionCookieName } from '../config/env'
import { sessionCookieConfig } from '../app'
import { recordGuestAuditEvent, WORKFLOW_AUDIT_RESOURCE_TYPES } from '../services/audit/guestAudit'
import {
  buildPacketResponse,
  ensureGuestItemResponse,
  loadGuestItemDetail,
  saveItemDraft,
  storedGuestAnswers,
  submitGuestItem,
} from '../services/guest/guestPacketService'
import { consentQuestions } from '../services/consent/consentDocumentService'
import {
  assertConsentSeen,
  consentCopyForResponse,
  parseConsentSeen,
  presentConsent,
} from '../services/consent/consentResponseService'
import { ConsentRuleError } from '../services/consent/consentText'
import { isFeatureEnabledForOrg } from '../services/featureAccess/isFeatureEnabledForOrg'
import {
  attestByQuestion,
  insertSignatureAttestations,
  lockResponse,
  presentSignatures,
  signatureQuestions,
  SignatureRuleError,
  type AttestContext,
} from '../services/signature/attestationService'
import { isGuestVerified } from '../services/guest/guestSession'
import { clearGuestSession, writeGuestSession } from '../services/guest/guestSession'
import {
  findGrantByRawToken,
  tryIncrementGrantUse,
  checkPacketCompletion,
  expireGrant,
  markAssignmentCompleted,
  nextKioskExpiresAt,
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
import { workflowEmailService } from '../services/email/WorkflowEmailService'
import { WorkflowAccessGrant } from '../entities/WorkflowAccessGrant'
import { WorkflowAssignment } from '../entities/WorkflowAssignment'
import { clientIpFromRequest } from '../util/request'
import { validateResponseForSubmit } from '../services/questionnaires/scoring'
import { regenerateSession } from '../http/regenerateSession'
import { createMarketingGuestHandlers } from './marketingGuestHandlers'

function sendGuestLinkInvalid(res: Parameters<typeof sendProblem>[0]): void {
  sendProblem(
    res,
    400,
    PROBLEM_TYPES.guestLinkInvalid,
    'Link unavailable',
    'This link is invalid, expired, or no longer available.',
  )
}

function signatureProblemType(error: SignatureRuleError): string {
  if (error.problem === 'resign-required') return PROBLEM_TYPES.resignRequired
  if (error.problem === 'consent-version-changed') return PROBLEM_TYPES.consentVersionChanged
  if (error.status === 403) return PROBLEM_TYPES.guestVerificationRequired
  if (error.status === 422) return PROBLEM_TYPES.validationFailed
  if (error.status === 429) return PROBLEM_TYPES.rateLimited
  return PROBLEM_TYPES.conflict
}

export function createGuestRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  async function intakeConsentEnabled(orgId: number): Promise<boolean> {
    return isFeatureEnabledForOrg(dataSource, orgId, 'intake.consent')
  }
  const requireGuest = createGuestPrincipalMiddleware(dataSource)
  const guestClaimRateLimitByIp = createGuestClaimRateLimitByIp(dataSource)
  const guestVerifyRateLimitByIp = createGuestVerifyRateLimitByIp(dataSource)
  const guestAttestRateLimitByIp = createGuestAttestRateLimitByIp(dataSource)
  const guestMarketingReadRateLimitByIp = createGuestMarketingReadRateLimitByIp(dataSource)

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
    if (grant.grantType === 'kiosk') {
      grant.expiresAt = await nextKioskExpiresAt(dataSource, grant.createdAt)
      await dataSource.getRepository(WorkflowAccessGrant).save(grant)
    }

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
    const assignment = detail.item.workflowAssignment
    const packetOpen = assignment != null && assignment.status !== 'completed'
    const consentItems = consentQuestions(detail.definition.schema)
    const signatureItems = signatureQuestions(detail.definition.schema)
    if (signatureItems.length > 0) {
      const enabled = await isFeatureEnabledForOrg(
        dataSource,
        principal.ownerOrgId,
        'intake.signature',
      )
      if (!enabled) {
        sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Signature is not available')
        return
      }
    }
    if (consentItems.length > 0) {
      const enabled = await intakeConsentEnabled(principal.ownerOrgId)
      if (!enabled) {
        sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Consent is not available')
        return
      }
    }
    let consent: Record<string, unknown> | undefined
    let signaturePresentations: Record<string, Record<string, unknown>> | undefined
    let openedResponse = detail.response
    if (
      packetOpen &&
      (consentItems.length > 0 || signatureItems.length > 0) &&
      assignment != null
    ) {
      openedResponse = await ensureGuestItemResponse(dataSource, detail.item, assignment.isTest)
    }
    if (consentItems.length > 0) {
      try {
        consent = await presentConsent(dataSource, {
          orgId: principal.ownerOrgId,
          schema: detail.definition.schema,
          response: openedResponse,
          recordServed:
            packetOpen && openedResponse != null && openedResponse.status === 'in_progress',
        })
      } catch (error) {
        if (error instanceof ConsentRuleError) {
          sendProblem(res, error.status, PROBLEM_TYPES.conflict, error.message)
          return
        }
        throw error
      }
    }
    if (signatureItems.length > 0 && packetOpen) {
      try {
        signaturePresentations = await presentSignatures(dataSource, {
          orgId: principal.ownerOrgId,
          schema: detail.definition.schema,
          response: openedResponse,
          recordServed: openedResponse != null && openedResponse.status === 'in_progress',
        })
      } catch (error) {
        if (error instanceof ConsentRuleError) {
          sendProblem(res, error.status, PROBLEM_TYPES.conflict, error.message)
          return
        }
        throw error
      }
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
      answers: openedResponse?.answers ?? {},
      responseStatus: openedResponse?.status ?? 'in_progress',
      kiosk: principal.kiosk,
      consent,
      signaturePresentations,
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

  r.post('/items/:itemId/attest', requireGuest, guestAttestRateLimitByIp, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    const itemId = parseInt(String(req.params.itemId), 10)
    if (Number.isNaN(itemId)) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    if (!isGuestVerified(principal)) {
      sendProblem(res, 403, PROBLEM_TYPES.guestVerificationRequired, 'Verification required')
      return
    }
    const enabled = await isFeatureEnabledForOrg(
      dataSource,
      principal.ownerOrgId,
      'intake.signature',
    )
    if (!enabled) {
      sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Signature is not available')
      return
    }
    const detail = await loadGuestItemDetail(dataSource, itemId, principal)
    if (detail == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    if (signatureQuestions(detail.definition.schema).length === 0) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const assignment = detail.item.workflowAssignment
    if (assignment == null) {
      sendProblem(res, 409, PROBLEM_TYPES.conflict, 'This form is closed')
      return
    }
    const body = (req.body ?? {}) as { answers?: unknown; signatureSeen?: unknown }
    const rawAnswers =
      body.answers != null && typeof body.answers === 'object' && !Array.isArray(body.answers)
        ? (body.answers as Record<string, unknown>)
        : {}
    const response = await ensureGuestItemResponse(dataSource, detail.item, assignment.isTest)
    try {
      const slugs = await dataSource.transaction(async (manager) => {
        const locked = await lockResponse(manager, response.id)
        if (locked == null || locked.status !== 'in_progress') {
          throw new SignatureRuleError(409, 'conflict', 'This form is closed')
        }
        const fresh = await manager.getRepository(WorkflowAssignment).findOne({
          where: { id: assignment.id },
        })
        if (
          fresh == null ||
          fresh.status === 'completed' ||
          fresh.status === 'revoked' ||
          fresh.expiresAt <= new Date()
        ) {
          throw new SignatureRuleError(409, 'conflict', 'This form is closed')
        }
        return insertSignatureAttestations(manager, {
          orgId: principal.ownerOrgId,
          schema: detail.definition.schema,
          responseId: locked.id,
          definitionVersion: detail.item.definitionVersion,
          answers: storedGuestAnswers(detail.definition.schema, rawAnswers),
          rawAnswers,
          seen: body.signatureSeen,
          proxyByQuestion: attestByQuestion(rawAnswers, detail.definition.schema),
          patientId: assignment.subjectPatientId,
          grantId: principal.grantId,
          policy: assignment.verificationPolicy,
          verifiedAt: principal.verifiedAt,
          kiosk: principal.kiosk,
          isTest: assignment.isTest,
          verified: true,
          deliveryApp: assignment.deliveryApp,
          ip: clientIpFromRequest(req),
          userAgent: req.get('user-agent') ?? null,
          now: new Date(),
        })
      })
      await recordGuestAuditEvent(dataSource, req, {
        action: WORKFLOW_AUDIT_ACTIONS.GUEST_ATTESTATION_RECORDED,
        actorGrantId: principal.grantId,
        ownerOrgId: principal.ownerOrgId,
        resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.response,
        resourceId: response.id,
        details: { attestationSlugs: slugs },
      })
      res.status(200).json({ attested: true })
    } catch (error) {
      if (error instanceof SignatureRuleError) {
        sendProblem(res, error.status, signatureProblemType(error), error.message)
        return
      }
      if (error instanceof ConsentRuleError) {
        sendProblem(res, 409, PROBLEM_TYPES.consentVersionChanged, 'Consent text changed')
        return
      }
      throw error
    }
  }) as RequestHandler)

  r.post('/items/:itemId/submit', requireGuest, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    const itemId = parseInt(String(req.params.itemId), 10)
    if (Number.isNaN(itemId)) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const body = (req.body ?? {}) as {
      answers?: unknown
      consentSeen?: unknown
      signatureSeen?: unknown
    }
    const answers =
      body.answers != null && typeof body.answers === 'object' && !Array.isArray(body.answers)
        ? (body.answers as Record<string, unknown>)
        : undefined
    const opened = await loadGuestItemDetail(dataSource, itemId, principal)
    const hasConsent =
      opened != null && !opened.gated && consentQuestions(opened.definition.schema).length > 0
    const hasSignature = opened != null && signatureQuestions(opened.definition.schema).length > 0
    if (hasSignature) {
      const signatureEnabled = await isFeatureEnabledForOrg(
        dataSource,
        principal.ownerOrgId,
        'intake.signature',
      )
      if (!signatureEnabled) {
        sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Signature is not available')
        return
      }
    }
    if (hasConsent) {
      const enabled = await intakeConsentEnabled(principal.ownerOrgId)
      if (!enabled) {
        sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Consent is not available')
        return
      }
    }
    const signatureFeature =
      hasSignature ||
      (hasConsent &&
        (await isFeatureEnabledForOrg(dataSource, principal.ownerOrgId, 'intake.signature')))
    let verified: Awaited<ReturnType<typeof assertConsentSeen>> = []
    let evidenceResponseId: number | null = null
    if ((hasConsent || hasSignature) && opened != null) {
      const response = await ensureGuestItemResponse(
        dataSource,
        opened.item,
        opened.item.workflowAssignment?.isTest ?? false,
      )
      evidenceResponseId = response.id
    }
    if (hasConsent && opened != null && evidenceResponseId != null) {
      try {
        verified = await assertConsentSeen(dataSource, {
          orgId: principal.ownerOrgId,
          schema: opened.definition.schema,
          responseId: evidenceResponseId,
          seen: parseConsentSeen(body.consentSeen),
          requireServedRow: true,
        })
      } catch (error) {
        if (error instanceof ConsentRuleError) {
          sendProblem(res, 409, PROBLEM_TYPES.consentVersionChanged, error.message)
          return
        }
        throw error
      }
    }
    const assignment = opened?.item.workflowAssignment
    const validatedAnswers =
      opened != null && answers != null
        ? validateResponseForSubmit(opened.definition.schema, answers)
        : null
    const prunedAnswers =
      validatedAnswers != null && validatedAnswers.ok ? validatedAnswers.answers : (answers ?? {})
    const agreedQuestionIds =
      opened == null
        ? []
        : consentQuestions(opened.definition.schema)
            .filter((question) => answers?.[question.id] === 'agree')
            .map((question) => question.id)
    const signatureContext: AttestContext | null =
      opened != null && assignment != null && evidenceResponseId != null && signatureFeature
        ? {
            orgId: principal.ownerOrgId,
            schema: opened.definition.schema,
            responseId: evidenceResponseId,
            definitionVersion: opened.item.definitionVersion,
            answers: prunedAnswers,
            rawAnswers: answers ?? {},
            seen: body.signatureSeen,
            proxyByQuestion: attestByQuestion(answers ?? {}, opened.definition.schema),
            patientId: assignment.subjectPatientId,
            grantId: principal.grantId,
            policy: assignment.verificationPolicy,
            verifiedAt: principal.verifiedAt,
            kiosk: principal.kiosk,
            isTest: assignment.isTest,
            verified: isGuestVerified(principal),
            deliveryApp: assignment.deliveryApp,
            ip: clientIpFromRequest(req),
            userAgent: req.get('user-agent') ?? null,
            now: new Date(),
          }
        : null
    let result: Awaited<ReturnType<typeof submitGuestItem>>
    try {
      result = await submitGuestItem(
        dataSource,
        itemId,
        principal,
        answers,
        hasConsent && opened != null
          ? {
              schema: opened.definition.schema,
              verified,
              ip: clientIpFromRequest(req),
              userAgent: req.get('user-agent') ?? null,
              agreedQuestionIds,
            }
          : null,
        signatureContext,
      )
    } catch (error) {
      if (error instanceof SignatureRuleError) {
        sendProblem(res, error.status, signatureProblemType(error), error.message)
        return
      }
      if (error instanceof ConsentRuleError) {
        sendProblem(res, 409, PROBLEM_TYPES.consentVersionChanged, error.message)
        return
      }
      throw error
    }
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

    let consentCopy: string | undefined
    if (opened != null && !opened.gated && consentQuestions(opened.definition.schema).length > 0) {
      if (principal.kiosk) {
        const copy = await consentCopyForResponse(dataSource, result.response.id)
        if (copy != null) {
          consentCopy = copy.text
          await recordGuestAuditEvent(dataSource, req, {
            action: 'CONSENT_COPY_READ',
            actorGrantId: principal.grantId,
            ownerOrgId: principal.ownerOrgId,
            resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.response,
            resourceId: result.response.id,
            details: { versionIds: copy.versionIds },
          })
        }
      }
    }
    if (complete && principal.kiosk) {
      clearGuestSession(req.session)
    }
    res.status(200).json({
      submitted: true,
      packetComplete: complete,
      scores: result.scores ?? [],
      consentCopy,
    })
  }) as RequestHandler)

  r.get('/items/:itemId/consent-copy', requireGuest, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    if (principal.kiosk) {
      sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Consent copy is not available on a kiosk')
      return
    }
    const itemId = parseInt(String(req.params.itemId), 10)
    const detail = Number.isNaN(itemId)
      ? null
      : await loadGuestItemDetail(dataSource, itemId, principal)
    if (detail == null || detail.response == null || detail.response.status !== 'submitted') {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const copy = await consentCopyForResponse(dataSource, detail.response.id)
    if (copy == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'No consent copy')
      return
    }
    await recordGuestAuditEvent(dataSource, req, {
      action: 'CONSENT_COPY_READ',
      actorGrantId: principal.grantId,
      ownerOrgId: principal.ownerOrgId,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.response,
      resourceId: detail.response.id,
      details: { versionIds: copy.versionIds },
    })
    res.type('text/plain').set('Content-Disposition', 'attachment').send(copy.text)
  }) as RequestHandler)

  const marketingGuest = createMarketingGuestHandlers(dataSource)
  r.post('/marketing/start', withMinDuration(), guestClaimRateLimitByIp, marketingGuest.start)
  r.post('/marketing/verify/email/start', guestVerifyRateLimitByIp, marketingGuest.startEmail)
  r.post('/marketing/verify', guestVerifyRateLimitByIp, marketingGuest.verify)
  r.get('/marketing/runs', guestMarketingReadRateLimitByIp, marketingGuest.readRuns)
  r.get('/marketing/csv', guestMarketingReadRateLimitByIp, marketingGuest.downloadCsv)

  r.post('/kiosk-activity', requireGuest, (_req, res) => {
    res.status(204).end()
  })

  r.post('/logout', requireGuest, (async (req, res) => {
    const principal = requireGuestPrincipal(req)
    if (principal.kiosk) {
      await expireGrant(dataSource, principal.grantId)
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
