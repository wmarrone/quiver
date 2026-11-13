import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { WORKFLOW_AUDIT_ACTIONS } from '../audit/workflowAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { requireFeature } from '../services/authz/featureGuards'
import { requirePhiAccess } from '../services/authz/withinOrg'
import {
  resolveAttestationReview,
  SignatureRuleError,
} from '../services/signature/attestationService'
import { requirePrincipal } from '../util/principal'

export function createAttestationReviewsRouter(dataSource: DataSource): Router {
  const r = Router()
  r.post(
    '/:slug/resolution',
    requireFeature(dataSource, 'intake.signature'),
    requirePhiAccess(),
    async (req, res) => {
      const principal = requirePrincipal(req)
      const status = (req.body as { status?: unknown } | undefined)?.status
      if (status !== 'verified' && status !== 'not_verified') {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Status must be verified or not verified')
        return
      }
      try {
        const review = await resolveAttestationReview(dataSource, {
          slug: String(req.params.slug),
          ownerOrgId: principal.effectiveOrgId,
          userId: principal.userId,
          status,
        })
        await req.audit!.log({
          action: WORKFLOW_AUDIT_ACTIONS.ATTESTATION_REVIEW_RESOLVED,
          resourceType: 'attestation_review',
          resourceId: review.id,
          details: { reviewSlug: review.slug, status: review.status },
        })
        res.json({ slug: review.slug, status: review.status })
      } catch (error) {
        if (error instanceof SignatureRuleError) {
          sendProblem(
            res,
            error.status,
            error.status === 404 ? PROBLEM_TYPES.notFound : PROBLEM_TYPES.conflict,
            error.message,
          )
          return
        }
        throw error
      }
    },
  )
  return r
}
