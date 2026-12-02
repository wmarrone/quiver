import { IsNull, type DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { buildPrincipalForUser, type BuiltPrincipal } from '../auth/buildPrincipalForUser'
import { isOperator, isPlatformHomeAdmin } from '../authz/operatorAccess'
import {
  isGrantedInAccess,
  resolveEffectiveFeatures,
} from '../featureAccess/resolveEffectiveFeatures'
import type { VcpPrecomputeOrigin } from './scheduledWorkQueue'

export type PrecomputeAccess =
  | { ok: true; actingAsUserId: number | null }
  | { ok: false; reason: string }

function principalOf(built: BuiltPrincipal) {
  return built.kind === 'ok' ? built.principal : null
}

/** resolveHomeOrgForUser needs user.org; it is not eager. */
function loadActiveUser(dataSource: DataSource, id: number): Promise<User | null> {
  return dataSource.getRepository(User).findOne({
    where: { id, deactivatedAt: IsNull() },
    relations: ['org'],
  })
}

async function practiceAccess(
  dataSource: DataSource,
  user: User,
  orgId: number,
): Promise<'ok' | 'not_member' | 'not_unrestricted'> {
  const principal = principalOf(
    await buildPrincipalForUser(dataSource, user, { activeOrgId: orgId, strict: true }),
  )
  if (principal == null || principal.effectiveOrgId !== orgId) return 'not_member'
  if (principal.nonclinicalScope.kind !== 'unrestricted') return 'not_unrestricted'
  return 'ok'
}

/**
 * Run-time check for a queued planner rebuild. The origin column is trusted
 * because only enqueueVcpPrecompute writes it. Users are loaded again.
 * Operators are checked on their platform home org, never as practice members.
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
  const org = await dataSource.getRepository(Org).findOne({
    where: { id: input.orgId, deactivatedAt: IsNull() },
  })
  if (org == null) return { ok: false, reason: 'org_inactive' }
  const user = await loadActiveUser(dataSource, input.userId)
  if (user == null) return { ok: false, reason: 'requester_inactive' }
  const home = principalOf(await buildPrincipalForUser(dataSource, user))

  if (input.origin === 'operator' || input.origin === 'operator-follow-on') {
    if (input.actingAsUserId != null) return { ok: false, reason: 'impersonating' }
    if (home == null || !isOperator(home)) return { ok: false, reason: 'not_operator' }
    return { ok: true, actingAsUserId: null }
  }

  if (input.actingAsUserId != null) {
    if (home == null || !isPlatformHomeAdmin(home)) return { ok: false, reason: 'not_operator' }
    const target = await loadActiveUser(dataSource, input.actingAsUserId)
    if (target == null) return { ok: false, reason: 'acting_as_inactive' }
    const access = await practiceAccess(dataSource, target, input.orgId)
    if (access === 'not_member') return { ok: false, reason: 'acting_as_not_member' }
    if (access === 'not_unrestricted') return { ok: false, reason: 'not_unrestricted' }
    return { ok: true, actingAsUserId: input.actingAsUserId }
  }

  if (input.origin === 'concession-mapping' || input.origin === 'mapping-change') {
    if (home != null && isOperator(home)) {
      const access = await resolveEffectiveFeatures(dataSource, home)
      const granted =
        isGrantedInAccess(access, 'org-admin.users.manage') ||
        isGrantedInAccess(access, 'org-admin.locations.manage')
      if (!granted) return { ok: false, reason: 'not_granted' }
      return { ok: true, actingAsUserId: null }
    }
    const principal = principalOf(
      await buildPrincipalForUser(dataSource, user, { activeOrgId: input.orgId, strict: true }),
    )
    if (principal == null || principal.effectiveOrgId !== input.orgId) {
      return { ok: false, reason: 'requester_not_member' }
    }
    const access = await resolveEffectiveFeatures(dataSource, principal)
    const granted =
      isGrantedInAccess(access, 'org-admin.users.manage') ||
      isGrantedInAccess(access, 'org-admin.locations.manage')
    if (!granted) return { ok: false, reason: 'not_granted' }
    if (principal.nonclinicalScope.kind !== 'unrestricted') {
      return { ok: false, reason: 'not_unrestricted' }
    }
    return { ok: true, actingAsUserId: null }
  }

  if (home != null && isOperator(home)) return { ok: true, actingAsUserId: null }
  const access = await practiceAccess(dataSource, user, input.orgId)
  if (access === 'not_member') return { ok: false, reason: 'requester_not_member' }
  if (access === 'not_unrestricted') return { ok: false, reason: 'not_unrestricted' }
  return { ok: true, actingAsUserId: null }
}
