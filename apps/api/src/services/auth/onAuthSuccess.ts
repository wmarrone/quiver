import type { DataSource } from 'typeorm'
import { USER_PROVISIONING_STATUS_BY_KEY } from '@quiver/types'
import type { VerifiedCognitoIdToken } from '../cognito/types'
import { User } from '../../entities/User'
import { seedMembershipForUser } from '../users/UserOrgMembershipService'
import {
  findActiveAuthDomainByEmailDomain,
  resolveJitTargetOrg,
} from '../authDomains/AuthDomainMembershipService'
import { getAuthSystemAuditOrgId } from '../../config/env'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import { recordAuditEvent } from '../audit/recordAuditEvent'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'

function clampName(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max)
}

/** Extract local-part from email (before @). */
function emailLocalPart(email: string): string {
  const at = email.indexOf('@')
  return at > 0 ? email.slice(0, at) : email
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

/**
 * Derive initial names for a JIT-provisioned user from the ID token claims.
 * Falls back to the email local part as lastName if the IdP omits family_name.
 */
function deriveNamesForJitUser(
  claims: Readonly<Record<string, unknown>>,
  email: string,
): { firstName: string; lastName: string } {
  const given = typeof claims['given_name'] === 'string' ? claims['given_name'].trim() : ''
  const family = typeof claims['family_name'] === 'string' ? claims['family_name'].trim() : ''
  return {
    firstName: clampName(given, 100),
    lastName: family.length > 0 ? clampName(family, 100) : clampName(emailLocalPart(email), 100),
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
 * After ID token verification: resolve local `user` (creating it via JIT when the auth domain
 * has `allow_jit_provisioning` enabled), link `cognito_sub`, and emit audit.
 */
export async function onAuthSuccess(
  token: VerifiedCognitoIdToken,
  ctx: OnAuthSuccessContext,
): Promise<OnAuthSuccessResult> {
  const auditDeps = {
    dataSource: ctx.dataSource,
    boundWriter: ctx.audit ?? null,
    ipAddress: ctx.ipAddress,
  }
  const email =
    token.email == null || token.email.length === 0 ? null : token.email.trim().toLowerCase()
  if (email == null) {
    await recordAuditEvent(auditDeps, {
      action: 'LOGIN_FAILURE',
      actorUserId: null,
      actorOrgId: getAuthSystemAuditOrgId(),
      resourceType: 'user',
      resourceId: 0,
      details: { reason: 'id_token_missing_email' },
    })
    throw new Error('id token missing email claim (required for user lookup)')
  }

  const userRepo = ctx.dataSource.getRepository(User)
  let user = await userRepo.findOne({ where: { email } })

  if (user == null) {
    // Attempt JIT provisioning if the email domain has an active auth domain that opts in.
    const domain = email.slice(email.indexOf('@') + 1)
    const authDomain = await findActiveAuthDomainByEmailDomain(ctx.dataSource, domain)

    const canJit =
      authDomain != null &&
      authDomain.allowJitProvisioning === true &&
      authDomain.providerType !== 'cognito_native'

    if (!canJit) {
      await recordAuditEvent(auditDeps, {
        action: 'LOGIN_FAILURE',
        actorUserId: null,
        actorOrgId: getAuthSystemAuditOrgId(),
        resourceType: 'user',
        resourceId: 0,
        details: { reason: 'user_not_provisioned', email },
      })
      throw new UserNotProvisionedError()
    }

    const jitTarget = await resolveJitTargetOrg(ctx.dataSource, authDomain)
    if (!jitTarget.ok) {
      const reason = jitTarget.reason === 'jit_ambiguous' ? 'jit_ambiguous' : 'user_not_provisioned'
      await recordAuditEvent(auditDeps, {
        action: 'LOGIN_FAILURE',
        actorUserId: null,
        actorOrgId: getAuthSystemAuditOrgId(),
        resourceType: 'user',
        resourceId: 0,
        details: {
          reason,
          email,
          authDomainSlug: authDomain.slug,
          jitResolution: jitTarget.reason,
        },
      })
      throw new UserNotProvisionedError()
    }

    const { firstName, lastName } = deriveNamesForJitUser(
      token.claims as Readonly<Record<string, unknown>>,
      email,
    )

    const newUser = userRepo.create({
      email,
      firstName,
      lastName,
      orgId: jitTarget.orgId,
      isAdmin: false,
      isProvider: false,
      cognitoSub: null,
      deactivatedAt: null,
      lastLoginAt: null,
    })

    try {
      await ctx.dataSource.transaction(async (em) => {
        await em.save(newUser)
        await seedMembershipForUser(em, newUser)
      })
    } catch (e) {
      if (isMysqlDuplicateKeyError(e)) {
        // Race: another concurrent callback created this user first — re-fetch and continue.
        const raced = await userRepo.findOne({ where: { email } })
        if (raced == null) {
          throw e
        }
        user = raced
      } else {
        throw e
      }
    }

    if (user == null) {
      // Successful insert path.
      user = newUser
      await recordAuditEvent(auditDeps, {
        action: 'USER_CREATED',
        actorUserId: user.id,
        actorOrgId: user.orgId,
        resourceType: 'user',
        resourceId: user.id,
        details: {
          email: user.email,
          provisionedVia: 'jit',
          authDomainSlug: authDomain.slug,
          providerType: authDomain.providerType,
          targetOrgSlug: jitTarget.orgSlug,
        },
      })
    }
  }

  if (user.deactivatedAt != null) {
    await recordAuditEvent(auditDeps, {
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
    await recordAuditEvent(auditDeps, {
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
  const activeProvisioningCode = USER_PROVISIONING_STATUS_BY_KEY.get('active')!.code
  let linkedSub = false
  if (user.cognitoSub == null) {
    user.cognitoSub = token.cognitoSub
    if (user.provisioningStatus !== activeProvisioningCode) {
      user.provisioningStatus = activeProvisioningCode
    }
    await recordAuditEvent(auditDeps, {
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
  await userRepo.save(user)

  await recordAuditEvent(auditDeps, {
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
