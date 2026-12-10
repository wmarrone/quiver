import type { Request } from 'express'
import { IsNull, type DataSource } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { SessionImpersonation, SessionPrincipal, SessionResponse } from '@quiver/types'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { resolveMergedOrgAdmission } from '../authz/mergedOrgAdmission'
import {
  computeNeedsOrgSelection,
  resolveHomeOrgForUser,
  sessionActiveOrgId,
} from '../users/UserOrgMembershipService'
import { readableOpsScope } from '../operational/readableOpsScope'
import type { Principal } from '../../types/principal'
import {
  intersectNonclinicalScopeWithOrg,
  resolveNonclinicalScopeForIdentity,
  sessionFieldsFromNonclinicalScope,
} from '../authz/resolveNonclinicalScope'
import { isCareVisitWorkspaceEnabled } from '../careVisitWorkspace/careVisitWorkspaceGate'
import { isPatientIntakeViewEnabled } from '../cdr/intake/patientIntakeViewGate'

function sessionActingAs(req: Request): number | undefined {
  const s = req.session as { actingAsUserId?: number } | null | undefined
  const v = s?.actingAsUserId
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

export type SessionResponseBuild =
  | { kind: 'ok'; body: SessionResponse }
  | { kind: 'none' }
  | { kind: 'revoked'; activeOrgId: number; user: User }

/**
 * Builds the SPA `SessionResponse` from Passport `req.user`, optional impersonation session,
 * optional `X-Org-Context` (mirrors API principal org-context PHI rules), and active-org membership.
 * A revoked hat is reported once, from the same membership lookup the response uses.
 */
export async function buildSessionResponseForRequest(
  req: Request,
  dataSource: DataSource,
): Promise<SessionResponseBuild> {
  if (typeof req.isAuthenticated !== 'function' || !req.isAuthenticated() || !req.user) {
    return { kind: 'none' }
  }
  const actor = req.user
  const actorRow = await dataSource.getRepository(User).findOne({
    where: { id: actor.id },
    relations: ['org'],
  })
  if (actorRow == null || actorRow.org == null || actorRow.org.deactivatedAt != null) {
    return { kind: 'none' }
  }
  const aid = sessionActingAs(req)
  const hat = aid != null ? undefined : sessionActiveOrgId(req)
  // While impersonating, session.activeOrgId is the target's hat — resolve the actor
  // against their default org so home* stays the operator platform identity.
  const actorResolved = await resolveHomeOrgForUser(
    dataSource,
    actorRow,
    hat,
    aid == null && hat != null ? { strict: true } : undefined,
  )
  if (actorResolved.kind === 'miss' && hat != null) {
    return { kind: 'revoked', activeOrgId: hat, user: actorRow }
  }
  if (actorResolved.kind !== 'ok') {
    return { kind: 'none' }
  }
  const actorHome = actorResolved.home

  const actorIsPlatformAdmin =
    actorHome.isAdmin === true && actorHome.orgType === PLATFORM_ORG_TYPE_CODE

  let effective = actorRow
  let effectiveHome = actorHome
  let impersonation: SessionImpersonation | null = null

  if (aid != null && actorIsPlatformAdmin) {
    const target = await dataSource.getRepository(User).findOne({
      where: { id: aid },
      relations: ['org'],
    })
    if (
      target != null &&
      target.deactivatedAt == null &&
      target.org != null &&
      target.org.deactivatedAt == null &&
      !(target.org.type === PLATFORM_ORG_TYPE_CODE && target.isAdmin)
    ) {
      const targetResolved = await resolveHomeOrgForUser(
        dataSource,
        target,
        sessionActiveOrgId(req),
      )
      if (targetResolved.kind === 'ok') {
        const targetHome = targetResolved.home
        effective = target
        effectiveHome = targetHome
        impersonation = {
          actorUserId: actorRow.id,
          actorEmail: actorRow.email ?? '',
          actingAsUserId: target.id,
          actingAsEmail: target.email ?? '',
        }
      }
    }
  }

  let canAccessPhi = true
  let isCrossOrgSession = false
  let crossOrgTargetId: number | null = null
  const rawOrgCtx = req.headers['x-org-context']
  const orgCtxSlug = typeof rawOrgCtx === 'string' ? rawOrgCtx.trim() : ''
  if (orgCtxSlug.length > 0 && orgCtxSlug !== effectiveHome.orgSlug) {
    const targetCtx = await dataSource.getRepository(Org).findOne({
      where: { slug: orgCtxSlug, deactivatedAt: IsNull() },
    })
    if (targetCtx == null) {
      canAccessPhi = false
    } else {
      const isPlat = actorIsPlatformAdmin && impersonation == null
      const resolved = await resolveMergedOrgAdmission(dataSource, {
        sourceOrgId: effectiveHome.orgId,
        targetOrgId: targetCtx.id,
        isAdmin: effectiveHome.isAdmin,
        isPlatformAdmin: isPlat,
      })
      canAccessPhi = resolved.admission?.canAccessPhi ?? false
      isCrossOrgSession = resolved.admission != null
      if (isCrossOrgSession) {
        crossOrgTargetId = targetCtx.id
      }
    }
  }

  const needsOrgSelection =
    impersonation == null
      ? await computeNeedsOrgSelection(dataSource, effective.id, sessionActiveOrgId(req))
      : false

  const opsScope = await readableOpsScope(dataSource, {
    userId: effective.id,
    orgId: effectiveHome.orgId,
    effectiveOrgId: effectiveHome.orgId,
    isAdmin: effectiveHome.isAdmin,
    homeIsAdmin: actorHome.isAdmin,
    homeOrgType: actorHome.orgType,
    actingAsUserId: impersonation?.actingAsUserId ?? null,
  } as Principal)
  const operationalScopeOrgCount = opsScope?.operationalScopeOrgCount ?? 0

  const effectiveOrg = await dataSource.getRepository(Org).findOne({
    where: { id: effectiveHome.orgId, deactivatedAt: IsNull() },
    select: ['id', 'isPracticeGroup'],
  })
  const isPracticeGroup = effectiveOrg?.isPracticeGroup === true

  let nonclinical = await resolveNonclinicalScopeForIdentity(dataSource, {
    userId: effective.id,
    orgId: effectiveHome.orgId,
    orgType: effectiveHome.orgType,
    isCrossOrg: isCrossOrgSession,
    operatorNotImpersonating: actorIsPlatformAdmin && impersonation == null,
  })
  if (
    isCrossOrgSession &&
    crossOrgTargetId != null &&
    !(actorIsPlatformAdmin && impersonation == null) &&
    nonclinical.kind === 'units'
  ) {
    nonclinical = await intersectNonclinicalScopeWithOrg(dataSource, nonclinical, crossOrgTargetId)
  }

  const principal: SessionPrincipal = {
    id: effective.id,
    slug: effective.slug,
    email: effective.email ?? '',
    firstName: effective.firstName,
    lastName: effective.lastName,
    orgId: effectiveHome.orgId,
    orgType: effectiveHome.orgType,
    orgSlug: effectiveHome.orgSlug,
    isAdmin: effectiveHome.isAdmin,
    isProvider: effectiveHome.isProvider,
    cognitoSub: effective.cognitoSub,
    canAccessPhi,
    homeUserId: actorRow.id,
    homeOrgId: actorHome.orgId,
    homeOrgType: actorHome.orgType,
    homeIsAdmin: actorHome.isAdmin,
    needsOrgSelection,
    operationalScopeOrgCount,
    isPracticeGroup,
    phiElevated:
      impersonation != null || (actorIsPlatformAdmin && impersonation == null && isCrossOrgSession),
    ...sessionFieldsFromNonclinicalScope(nonclinical),
  }

  const effectiveOrgId = crossOrgTargetId ?? effectiveHome.orgId
  const careVisitWorkspaceEnabled = await isCareVisitWorkspaceEnabled(dataSource, effectiveOrgId)
  const patientIntakeViewEnabled = await isPatientIntakeViewEnabled(dataSource)

  return {
    kind: 'ok',
    body: { principal, impersonation, careVisitWorkspaceEnabled, patientIntakeViewEnabled },
  }
}
