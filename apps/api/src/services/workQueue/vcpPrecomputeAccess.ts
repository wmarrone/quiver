import { IsNull, type DataSource } from 'typeorm'
import { User } from '../../entities/User'
import { buildPrincipalForUser } from '../auth/buildPrincipalForUser'
import { isOperator } from '../authz/operatorAccess'
import type { VcpPrecomputeOrigin } from './scheduledWorkQueue'

export type PrecomputeAccess =
  | { ok: true; actingAsUserId: number | null }
  | { ok: false; reason: string }

/**
 * Run-time check for a queued planner rebuild. The origin column is trusted
 * because only enqueueVcpPrecompute writes it. The user is loaded again.
 */
export async function recheckVcpPrecomputeRequester(
  dataSource: DataSource,
  input: {
    origin: VcpPrecomputeOrigin
    userId: number
    orgId: number
    actingAsUserId: number | null
  },
): Promise<PrecomputeAccess> {
  const user = await dataSource.getRepository(User).findOne({
    where: { id: input.userId, deactivatedAt: IsNull() },
  })
  if (user == null) return { ok: false, reason: 'requester_inactive' }
  const principal = await buildPrincipalForUser(dataSource, user, { activeOrgId: input.orgId })
  if (principal == null || principal.effectiveOrgId !== input.orgId) {
    return { ok: false, reason: 'requester_not_member' }
  }
  if (input.origin === 'operator' || input.origin === 'operator-follow-on') {
    if (input.actingAsUserId != null) return { ok: false, reason: 'impersonating' }
    if (!isOperator(principal)) return { ok: false, reason: 'not_operator' }
    return { ok: true, actingAsUserId: null }
  }
  if (principal.nonclinicalScope.kind !== 'unrestricted') {
    return { ok: false, reason: 'not_unrestricted' }
  }
  return { ok: true, actingAsUserId: input.actingAsUserId }
}
