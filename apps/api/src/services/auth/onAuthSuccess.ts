import type { DataSource } from 'typeorm'
import type { VerifiedCognitoIdToken } from '../cognito/types'
import { User } from '../../entities/User'
import { getAuthSystemAuditOrgId } from '../../config/env'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import type { AuthAuditEvent } from '../audit/writeAuthAudit'
import { writeAuthAudit } from '../audit/writeAuthAudit'

function clampName(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max)
}

/**
 * Sync `firstName` / `lastName` from OIDC `given_name` / `family_name` on the ID token.
 * Placeholder rows (`Pending` / `User`) are filled from any non-empty claims; otherwise
 * each field updates independently when the claim differs.
 */
function applyNameFromIdTokenClaims(user: User, claims: Readonly<Record<string, unknown>>): void {
  const gnRaw = typeof claims['given_name'] === 'string' ? claims['given_name'].trim() : ''
  const fnRaw = typeof claims['family_name'] === 'string' ? claims['family_name'].trim() : ''
  const isPlaceholder = user.firstName === 'Pending' && user.lastName === 'User'
  if (gnRaw.length > 0) {
    const next = clampName(gnRaw, 100)
    if (isPlaceholder || next !== user.firstName) {
      user.firstName = next
    }
  }
  if (fnRaw.length > 0) {
    const next = clampName(fnRaw, 100)
    if (isPlaceholder || next !== user.lastName) {
      user.lastName = next
    }
  }
}

function pickCognitoUsername(claims: Readonly<Record<string, unknown>>): string {
  const u =
    (typeof claims['cognito:username'] === 'string' ? claims['cognito:username'] : null) ||
    (typeof claims['username'] === 'string' ? claims['username'] : null)
  if (u == null || u.length === 0) {
    throw new Error('ID token is missing a Cognito username claim')
  }
  return u
}

export type OnAuthSuccessContext = {
  dataSource: DataSource
  ipAddress: string
  /** When set (e.g. `/auth/callback`), login audit rows include request_path / method / user_agent. */
  audit?: AuditLogWriter | null
}

async function authAudit(
  ctx: OnAuthSuccessContext,
  event: Omit<AuthAuditEvent, 'ipAddress'>,
): Promise<void> {
  if (ctx.audit != null) {
    await ctx.audit.log(
      {
        action: event.action,
        actorUserId: event.actorUserId,
        actorOrgId: event.actorOrgId,
        resourceType: event.resourceType,
        resourceId: event.resourceId,
        details: event.details,
      },
      null,
    )
    return
  }
  await writeAuthAudit(ctx.dataSource, { ...event, ipAddress: ctx.ipAddress })
}

export type OnAuthSuccessResult = {
  user: User
  /** For `REFRESH_TOKEN_AUTH` + `SECRET_HASH` when the app client has a secret. */
  cognitoUsername: string
  linkedSub: boolean
}

class CognitoSubConflictError extends Error {
  override readonly name = 'CognitoSubConflictError'
  constructor() {
    super('cognito_sub is already bound to a different user')
  }
}

class UserNotProvisionedError extends Error {
  override readonly name = 'UserNotProvisionedError'
  constructor() {
    super('User is not provisioned in Quiver (no local row for email)')
  }
}

class UserDeactivatedError extends Error {
  override readonly name = 'UserDeactivatedError'
  constructor() {
    super('User is deactivated')
  }
}

/**
 * After ID token verification: resolve local `user`, link `cognito_sub`, and emit audit.
 */
export async function onAuthSuccess(
  token: VerifiedCognitoIdToken,
  ctx: OnAuthSuccessContext,
): Promise<OnAuthSuccessResult> {
  const email =
    token.email == null || token.email.length === 0 ? null : token.email.trim().toLowerCase()
  if (email == null) {
    await authAudit(ctx, {
      action: 'LOGIN_FAILURE',
      actorUserId: null,
      actorOrgId: getAuthSystemAuditOrgId(),
      resourceType: 'user',
      resourceId: 0,
      details: { reason: 'id_token_missing_email' },
    })
    throw new Error('id token missing email claim (required for user lookup)')
  }

  const repo = ctx.dataSource.getRepository(User)
  const user = await repo.findOne({ where: { email } })
  if (user == null) {
    await authAudit(ctx, {
      action: 'LOGIN_FAILURE',
      actorUserId: null,
      actorOrgId: getAuthSystemAuditOrgId(),
      resourceType: 'user',
      resourceId: 0,
      details: { reason: 'user_not_provisioned', email },
    })
    throw new UserNotProvisionedError()
  }

  if (user.deactivatedAt != null) {
    await authAudit(ctx, {
      action: 'LOGIN_REJECTED_DEACTIVATED',
      actorUserId: user.id,
      actorOrgId: user.orgId,
      resourceType: 'user',
      resourceId: user.id,
      details: {},
    })
    throw new UserDeactivatedError()
  }

  if (user.cognitoSub != null && user.cognitoSub !== token.cognitoSub) {
    await authAudit(ctx, {
      action: 'LOGIN_FAILURE',
      actorUserId: user.id,
      actorOrgId: user.orgId,
      resourceType: 'user',
      resourceId: user.id,
      details: { reason: 'cognito_sub_conflict' },
    })
    throw new CognitoSubConflictError()
  }

  const cognitoUsername = pickCognitoUsername(token.claims as Readonly<Record<string, unknown>>)
  let linkedSub = false
  if (user.cognitoSub == null) {
    user.cognitoSub = token.cognitoSub
    await authAudit(ctx, {
      action: 'COGNITO_SUB_LINKED',
      actorUserId: user.id,
      actorOrgId: user.orgId,
      resourceType: 'user',
      resourceId: user.id,
      details: { cognitoSub: token.cognitoSub },
    })
    linkedSub = true
  }

  applyNameFromIdTokenClaims(user, token.claims as Readonly<Record<string, unknown>>)

  user.lastLoginAt = new Date()
  await repo.save(user)

  await authAudit(ctx, {
    action: 'LOGIN_SUCCESS',
    actorUserId: user.id,
    actorOrgId: user.orgId,
    resourceType: 'user',
    resourceId: user.id,
    details: { linkedSub },
  })

  return { user, cognitoUsername, linkedSub }
}

export { UserDeactivatedError, UserNotProvisionedError, CognitoSubConflictError }
