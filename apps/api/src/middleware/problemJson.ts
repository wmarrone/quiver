import type { Response } from 'express'
import { ACTIVE_ORG_UNAVAILABLE } from '@quiver/types'

export const PROBLEM_TYPES = {
  authRequired: '/problems/auth-required',
  forbidden: '/problems/forbidden',
  crossOrgDenied: '/problems/cross-org-denied',
  activeOrgUnavailable: ACTIVE_ORG_UNAVAILABLE,
  phiRestrictedContext: '/problems/phi-restricted-context',
  operatingUnitScopeRequired: '/problems/operating-unit-scope-required',
  badRequest: '/problems/bad-request',
  conflict: '/problems/conflict',
  notFound: '/problems/not-found',
  upstreamError: '/problems/upstream-error',
  domainNotAllowed: '/problems/domain-not-allowed',
  invalidRole: '/problems/invalid-role',
  cdrOrgNotEligible: '/problems/cdr-org-not-eligible',
  holdingCycle: '/problems/holding-cycle',
  guestLinkInvalid: '/problems/guest-link-invalid',
  guestVerificationRequired: '/problems/guest-verification-required',
  guestVerificationFailed: '/problems/guest-verification-failed',
  validationFailed: '/problems/validation-failed',
  consentVersionChanged: '/problems/consent-version-changed',
  internalError: '/problems/internal-error',
  rateLimited: '/problems/rate-limited',
  idempotencyInProgress: '/problems/idempotency-in-progress',
  idempotencyMismatch: '/problems/idempotency-mismatch',
} as const

/**
 * RFC 7807 Problem Details (JSON). `type` is a stable path-style URI
 * (see docs/identity-and-auth-architecture.md §11).
 */
/** One owner for an audit or internal failure that must be problem+json, not HTML. */
export function sendInternalProblem(res: Response, title: string): void {
  sendProblem(res, 500, PROBLEM_TYPES.internalError, title)
}

/**
 * A problem a service returns instead of writing to `res`. `scopeDenial` is set
 * when the web app logs `AUTHZ_FORBIDDEN` for this denial; the controller logs it.
 */
export type ProblemResult = {
  kind: 'problem'
  status: number
  type: string
  title: string
  detail?: string
  extensions?: Record<string, unknown>
  scopeDenial?: true
}

export function problemResult(
  status: number,
  type: string,
  title: string,
  detail?: string,
  extensions?: Record<string, unknown>,
): ProblemResult {
  return {
    kind: 'problem',
    status,
    type,
    title,
    ...(detail != null ? { detail } : {}),
    ...(extensions != null ? { extensions } : {}),
  }
}

export function sendProblemResult(res: Response, problem: ProblemResult): void {
  sendProblem(res, problem.status, problem.type, problem.title, problem.detail, problem.extensions)
}

export function sendProblem(
  res: Response,
  status: number,
  type: string,
  title: string,
  detail?: string,
  extensions?: Record<string, unknown>,
): void {
  res
    .status(status)
    .type('application/problem+json')
    .json({
      type,
      title,
      status,
      ...(detail != null ? { detail } : {}),
      ...(extensions ?? {}),
    })
}
