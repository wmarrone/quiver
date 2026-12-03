import type { Response } from 'express'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import {
  PROBLEM_TYPES,
  problemResult,
  sendProblemResult,
  type ProblemResult,
} from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { isOperator } from './operatorAccess'

const INVESTOR_ORG_TYPE = ORG_TYPE_BY_KEY.get('investor')!.code

/**
 * Investor-origin sessions stay read-only. The check reads `homeOrgType`,
 * not the org the caller has switched into.
 * Returns false when the response has already been sent.
 */
const WRITE_DENIED = {
  title: 'Cross-organization access denied',
  detail:
    'Full access to the target practice is required to create or update operational records there',
} as const

/** True when this principal may create or update operational records. */
export function investorOriginWriteAllowed(principal: Principal): boolean {
  return (
    principal.homeOrgType !== INVESTOR_ORG_TYPE ||
    isOperator(principal) ||
    principal.actingAsUserId != null
  )
}

export function investorOriginReadOnlyProblem(principal: Principal): ProblemResult | null {
  if (investorOriginWriteAllowed(principal)) return null
  return problemResult(403, PROBLEM_TYPES.crossOrgDenied, WRITE_DENIED.title, WRITE_DENIED.detail)
}

export function assertInvestorOriginReadOnly(principal: Principal, res: Response): boolean {
  const denied = investorOriginReadOnlyProblem(principal)
  if (denied == null) return true
  sendProblemResult(res, denied)
  return false
}

/**
 * A non-investor that sources a stakeholder edge stays read-only on that
 * subtree. Portfolio and holding switches do not set `stakeholderEntry`.
 * Returns false when the response has already been sent.
 */
/** True when a stakeholder-subtree session may still write. */
export function stakeholderSubtreeWriteAllowed(principal: Principal): boolean {
  return (
    principal.stakeholderEntry !== true || isOperator(principal) || principal.actingAsUserId != null
  )
}

export function stakeholderSubtreeReadOnlyProblem(principal: Principal): ProblemResult | null {
  if (stakeholderSubtreeWriteAllowed(principal)) return null
  return problemResult(403, PROBLEM_TYPES.crossOrgDenied, WRITE_DENIED.title, WRITE_DENIED.detail)
}

export function assertStakeholderSubtreeReadOnly(principal: Principal, res: Response): boolean {
  const denied = stakeholderSubtreeReadOnlyProblem(principal)
  if (denied == null) return true
  sendProblemResult(res, denied)
  return false
}

/**
 * Same predicate as the write asserts, without sending a response.
 * A false result only removes access. It does not grant PHI.
 */
export function operationalWriteAllowed(principal: Principal): boolean {
  return investorOriginWriteAllowed(principal) && stakeholderSubtreeWriteAllowed(principal)
}

/** Investor-home read-only, then the stakeholder subtree. */
export function assertOperationalWriteAllowed(principal: Principal, res: Response): boolean {
  return (
    assertInvestorOriginReadOnly(principal, res) && assertStakeholderSubtreeReadOnly(principal, res)
  )
}
