import type { Response } from 'express'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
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

export function assertInvestorOriginReadOnly(principal: Principal, res: Response): boolean {
  if (
    principal.homeOrgType !== INVESTOR_ORG_TYPE ||
    isOperator(principal) ||
    principal.actingAsUserId != null
  ) {
    return true
  }
  sendProblem(res, 403, PROBLEM_TYPES.crossOrgDenied, WRITE_DENIED.title, WRITE_DENIED.detail)
  return false
}

/**
 * A non-investor that sources a stakeholder edge stays read-only on that
 * subtree. Portfolio and holding switches do not set `stakeholderEntry`.
 * Returns false when the response has already been sent.
 */
export function assertStakeholderSubtreeReadOnly(principal: Principal, res: Response): boolean {
  if (
    principal.stakeholderEntry !== true ||
    isOperator(principal) ||
    principal.actingAsUserId != null
  ) {
    return true
  }
  sendProblem(res, 403, PROBLEM_TYPES.crossOrgDenied, WRITE_DENIED.title, WRITE_DENIED.detail)
  return false
}

/** Investor-home read-only, then the stakeholder subtree. */
export function assertOperationalWriteAllowed(principal: Principal, res: Response): boolean {
  return (
    assertInvestorOriginReadOnly(principal, res) && assertStakeholderSubtreeReadOnly(principal, res)
  )
}
