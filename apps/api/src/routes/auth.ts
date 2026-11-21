import { randomUUID } from 'node:crypto'
import type { Request, RequestHandler, Router } from 'express'
import { Router as createRouter } from 'express'
import type { DataSource } from 'typeorm'
import { emailField } from '@quiver/types'
import { quiverOtpEmailClientMetadata } from '@quiver/email-branding'
import { AuthOtpAttempt } from '../entities/AuthOtpAttempt'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import {
  createAuthInitiateRateLimitByEmail,
  createAuthInitiateRateLimitByIp,
} from '../middleware/authRateLimit'
import {
  createAuthOtpStartRateLimitByEmail,
  createAuthOtpStartRateLimitByIp,
  createAuthOtpVerifyRateLimitByIp,
} from '../middleware/authOtpRateLimit'
import { withMinDuration } from '../middleware/withMinDuration'
import {
  AuthDomainResolver,
  findActiveAuthDomainByEmailDomain,
} from '../services/auth/AuthDomainResolver'
import { createSignedOAuthState, parseSignedOAuthState } from '../services/auth/oauthState'
import {
  getDefaultPostLoginPath,
  getSessionCookieDomain,
  getSessionCookieName,
  getAuthSystemAuditOrgId,
} from '../config/env'
import { sessionCookieConfig } from '../app'
import { getSafeNextUrl } from '../services/auth/safeNextUrl'
import type { CognitoIdTokenVerifier } from '../services/cognito/tokenVerifier'
import { verifyCognitoIdToken } from '../services/cognito/tokenVerifier'
import {
  exchangeAuthorizationCode,
  refreshWithRefreshToken,
  CognitoRevokeError,
  revokeRefreshToken,
} from '../services/auth/tokenExchange'
import type { CognitoAppClientCredentials } from '../services/auth/loadCognitoAppClient'
import {
  CognitoSubConflictError,
  onAuthSuccess,
  UserDeactivatedError,
  UserNotProvisionedError,
} from '../services/auth/onAuthSuccess'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import { recordAuditEvent } from '../services/audit/recordAuditEvent'
import { buildSessionResponseForRequest } from '../services/auth/sessionPrincipal'
import { clearRevokedActiveOrg } from '../services/auth/clearRevokedActiveOrg'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  NoActiveMembershipsError,
  resolvePostLoginNextUrl,
} from '../services/users/UserOrgMembershipService'
import { clientIpFromRequest } from '../util/request'
import {
  extractTokensFromAuthResult,
  initiateCustomAuthEmailOtp,
  respondCustomAuthOtp,
} from '../services/cognito/cognitoOtpAuth'
import { decryptRefreshToken, encryptRefreshToken } from '../services/auth/refreshTokenCipher'
import { regenerateSession } from '../http/regenerateSession'

const OTP_ATTEMPT_TTL_MS = 15 * 60 * 1000

export type AuthRoutesDeps = {
  dataSource: DataSource
  stateSigningSecret: string
  /** AES-256 key for encrypting Cognito refresh tokens in the session blob. */
  refreshTokenEncryptionKey: Buffer
  idTokenVerifier: CognitoIdTokenVerifier
  cognitoAppClient: CognitoAppClientCredentials
  callbackRedirectUri: string
  spaBaseUrl: string
}

function appendQuery(u: string, p: Record<string, string>): string {
  const x = new URL(u)
  for (const [k, v] of Object.entries(p)) {
    x.searchParams.set(k, v)
  }
  return x.toString()
}

/**
 * `/auth/*` routes — see docs/identity-and-auth-architecture.md §5.
 */
export function createAuthRouter(deps: AuthRoutesDeps): Router {
  const r = createRouter()
  const resolver = new AuthDomainResolver(deps.dataSource)
  const defaultPath = getDefaultPostLoginPath()
  const authInitiateRateLimitByIp = createAuthInitiateRateLimitByIp(deps.dataSource)
  const authInitiateRateLimitByEmail = createAuthInitiateRateLimitByEmail(deps.dataSource)
  const authOtpStartRateLimitByIp = createAuthOtpStartRateLimitByIp(deps.dataSource)
  const authOtpStartRateLimitByEmail = createAuthOtpStartRateLimitByEmail(deps.dataSource)
  const authOtpVerifyRateLimitByIp = createAuthOtpVerifyRateLimitByIp(deps.dataSource)

  r.post(
    '/initiate',
    withMinDuration(),
    authInitiateRateLimitByIp,
    authInitiateRateLimitByEmail,
    (async (req, res) => {
      const emailRaw =
        req.body != null && typeof (req.body as { email?: unknown }).email === 'string'
          ? (req.body as { email: string }).email
          : ''
      const nextRaw =
        req.body != null && typeof (req.body as { next?: unknown }).next === 'string'
          ? (req.body as { next: string }).next
          : undefined
      // Same privacy-preserving 200 + null redirect as "unknown domain"; normalize
      // like OTP paths (trim/lowercase) and reject malformed addresses as no-hit.
      const emailParsed = emailField.safeParse(emailRaw)
      if (!emailParsed.success) {
        res.status(200).json({ redirectUrl: null as string | null })
        return
      }
      const email = emailParsed.data
      const safeNext = getSafeNextUrl(nextRaw, { spaBaseUrl: deps.spaBaseUrl, defaultPath })
      const state = createSignedOAuthState(safeNext, deps.stateSigningSecret)
      const hit = await resolver.resolveByEmail(email, { state })
      if (hit == null) {
        res.status(200).json({ redirectUrl: null as string | null })
        return
      }
      res.status(200).json({
        redirectUrl: hit.redirectUrl,
        ...(hit.signInOptions != null ? { signInOptions: hit.signInOptions } : {}),
      })
    }) as RequestHandler,
  )

  r.post(
    '/otp/start',
    withMinDuration(),
    authOtpStartRateLimitByIp,
    authOtpStartRateLimitByEmail,
    (async (req, res) => {
      const email =
        req.body != null && typeof (req.body as { email?: unknown }).email === 'string'
          ? (req.body as { email: string }).email
          : ''
      if (email.trim().length === 0) {
        res.status(200).json({ otpAttemptId: null as string | null })
        return
      }
      const normalizedEmail = email.trim().toLowerCase()
      const ad = await findActiveAuthDomainByEmailDomain(deps.dataSource, email)
      if (ad == null || ad.providerType !== 'cognito_native' || !ad.emailOtpLoginEnabled) {
        res.status(200).json({ otpAttemptId: null as string | null })
        return
      }
      const user = await deps.dataSource.getRepository(User).findOne({
        where: { email: normalizedEmail },
      })
      if (user == null || user.deactivatedAt != null) {
        res.status(200).json({ otpAttemptId: null as string | null })
        return
      }
      const org = await deps.dataSource.getRepository(Org).findOne({ where: { id: user.orgId } })
      if (org == null || org.deactivatedAt != null) {
        res.status(200).json({ otpAttemptId: null as string | null })
        return
      }
      await deps.dataSource.query(
        'DELETE FROM `auth_otp_attempt` WHERE `expires_at` < UTC_TIMESTAMP(3)',
      )
      try {
        const out = await initiateCustomAuthEmailOtp(
          deps.cognitoAppClient,
          normalizedEmail,
          quiverOtpEmailClientMetadata(),
        )
        const session = out.Session
        const challenge = out.ChallengeName
        if (session == null || session.length === 0 || challenge !== 'CUSTOM_CHALLENGE') {
          res.status(200).json({ otpAttemptId: null as string | null })
          return
        }
        const id = randomUUID()
        const expiresAt = new Date(Date.now() + OTP_ATTEMPT_TTL_MS)
        const row = deps.dataSource.getRepository(AuthOtpAttempt).create({
          id,
          email: normalizedEmail,
          cognitoSession: session,
          expiresAt,
        })
        await deps.dataSource.getRepository(AuthOtpAttempt).save(row)
        res.status(200).json({ otpAttemptId: id })
      } catch {
        res.status(200).json({ otpAttemptId: null as string | null })
      }
    }) as RequestHandler,
  )

  r.post('/otp/verify', withMinDuration(), authOtpVerifyRateLimitByIp, (async (req, res) => {
    const body = req.body as {
      otpAttemptId?: unknown
      email?: unknown
      code?: unknown
      next?: unknown
    }
    const otpAttemptId = typeof body.otpAttemptId === 'string' ? body.otpAttemptId : ''
    const email = typeof body.email === 'string' ? body.email : ''
    const code = typeof body.code === 'string' ? body.code : ''
    const nextRaw = typeof body.next === 'string' ? body.next : undefined
    if (otpAttemptId.length === 0 || email.trim().length === 0 || code.trim().length === 0) {
      res.status(401).json({ error: 'otp_verify_failed' })
      return
    }
    const normalizedEmail = email.trim().toLowerCase()
    const repo = deps.dataSource.getRepository(AuthOtpAttempt)
    const attempt = await repo.findOne({ where: { id: otpAttemptId } })
    if (attempt == null || attempt.email !== normalizedEmail || attempt.expiresAt < new Date()) {
      res.status(401).json({ error: 'otp_verify_failed' })
      return
    }
    const ip = clientIpFromRequest(req)
    const safeNext = getSafeNextUrl(nextRaw, { spaBaseUrl: deps.spaBaseUrl, defaultPath })
    try {
      const out = await respondCustomAuthOtp(deps.cognitoAppClient, {
        session: attempt.cognitoSession,
        email: normalizedEmail,
        answer: code,
      })
      const tokens = extractTokensFromAuthResult(out)
      if (tokens == null) {
        res.status(401).json({ error: 'otp_verify_failed' })
        return
      }
      const v = await verifyCognitoIdToken(deps.idTokenVerifier, tokens.idToken)
      const { user, cognitoUsername } = await onAuthSuccess(v, {
        dataSource: deps.dataSource,
        ipAddress: ip,
        audit: (req as Request & { audit?: AuditLogWriter }).audit,
      })
      // Prevent session fixation: issue a fresh session id before privilege elevation.
      await regenerateSession(req)
      await new Promise<void>((resolve, reject) => {
        ;(req as Request & { login: (u: unknown, cb: (e?: Error) => void) => void }).login(
          user,
          (e?: Error) => {
            if (e) reject(e)
            else resolve()
          },
        )
      })
      const sess = (
        req as Request & { session: { cognitoRefreshToken?: string; cognitoUsername?: string } }
      ).session
      sess.cognitoRefreshToken = encryptRefreshToken(
        tokens.refreshToken,
        deps.refreshTokenEncryptionKey,
      )
      sess.cognitoUsername = cognitoUsername
      const session = (req as Request & { session: { activeOrgId?: number } }).session
      const postLoginNext = await resolvePostLoginNextUrl(
        deps.dataSource,
        user.id,
        session,
        safeNext,
        deps.spaBaseUrl,
      )
      await new Promise<void>((resolve, reject) => {
        if (typeof req.session.save !== 'function') {
          resolve()
          return
        }
        req.session.save((err) => {
          if (err) reject(err)
          else resolve()
        })
      })
      await repo.delete({ id: attempt.id })
      res.status(200).json({ ok: true as const, next: postLoginNext })
    } catch (e) {
      if (
        e instanceof UserDeactivatedError ||
        e instanceof UserNotProvisionedError ||
        e instanceof NoActiveMembershipsError
      ) {
        res.status(401).json({ error: 'otp_verify_failed' })
        return
      }
      if (e instanceof CognitoSubConflictError) {
        res.status(401).json({ error: 'otp_verify_failed' })
        return
      }
      await recordAuditEvent(
        { dataSource: deps.dataSource, request: req, principal: null },
        {
          action: 'LOGIN_FAILURE',
          actorUserId: null,
          actorOrgId: getAuthSystemAuditOrgId(),
          resourceType: 'user',
          resourceId: 0,
          details: { via: 'otp_verify', reason: e instanceof Error ? e.message : String(e) },
        },
      )
      res.status(401).json({ error: 'otp_verify_failed' })
    }
  }) as RequestHandler)

  r.get('/callback', (async (req, res) => {
    const q = req.query as Record<string, string | undefined>
    const err = q.error
    const statePayload = parseSignedOAuthState(q.state, deps.stateSigningSecret)
    const nextFallback = getSafeNextUrl(undefined, { spaBaseUrl: deps.spaBaseUrl, defaultPath })
    const nextFromState =
      statePayload != null
        ? getSafeNextUrl(statePayload.next, { spaBaseUrl: deps.spaBaseUrl, defaultPath })
        : nextFallback
    if (err) {
      res.redirect(appendQuery(nextFromState, { auth_error: 'cognito' }))
      return
    }
    const code = q.code
    if (code == null || code.length === 0) {
      res.redirect(appendQuery(nextFromState, { auth_error: 'missing_code' }))
      return
    }
    const ip = clientIpFromRequest(req)
    try {
      const tokens = await exchangeAuthorizationCode(
        code,
        deps.callbackRedirectUri,
        deps.cognitoAppClient,
      )
      const v = await verifyCognitoIdToken(deps.idTokenVerifier, tokens.idToken)
      const { user, cognitoUsername } = await onAuthSuccess(v, {
        dataSource: deps.dataSource,
        ipAddress: ip,
        audit: (req as Request & { audit?: AuditLogWriter }).audit,
      })
      // Prevent session fixation: issue a fresh session id before privilege elevation.
      await regenerateSession(req)
      await new Promise<void>((resolve, reject) => {
        ;(req as Request & { login: (u: unknown, cb: (e?: Error) => void) => void }).login(
          user,
          (e?: Error) => {
            if (e) reject(e)
            else resolve()
          },
        )
      })
      const sess = (
        req as Request & { session: { cognitoRefreshToken?: string; cognitoUsername?: string } }
      ).session
      sess.cognitoRefreshToken = encryptRefreshToken(
        tokens.refreshToken,
        deps.refreshTokenEncryptionKey,
      )
      sess.cognitoUsername = cognitoUsername
      const session = (req as Request & { session: { activeOrgId?: number } }).session
      const postLoginNext = await resolvePostLoginNextUrl(
        deps.dataSource,
        user.id,
        session,
        nextFromState,
        deps.spaBaseUrl,
      )
      await new Promise<void>((resolve, reject) => {
        if (typeof req.session.save !== 'function') {
          resolve()
          return
        }
        req.session.save((err) => {
          if (err) reject(err)
          else resolve()
        })
      })
      res.redirect(postLoginNext)
    } catch (e) {
      if (e instanceof UserDeactivatedError) {
        res.redirect(appendQuery(nextFromState, { auth_error: 'deactivated' }))
        return
      }
      if (e instanceof UserNotProvisionedError || e instanceof NoActiveMembershipsError) {
        res.redirect(appendQuery(nextFromState, { auth_error: 'not_provisioned' }))
        return
      }
      if (e instanceof CognitoSubConflictError) {
        res.redirect(appendQuery(nextFromState, { auth_error: 'account_mismatch' }))
        return
      }
      await recordAuditEvent(
        { dataSource: deps.dataSource, request: req, principal: null },
        {
          action: 'LOGIN_FAILURE',
          actorUserId: null,
          actorOrgId: getAuthSystemAuditOrgId(),
          resourceType: 'user',
          resourceId: 0,
          details: { via: 'callback', reason: e instanceof Error ? e.message : String(e) },
        },
      )
      res.redirect(appendQuery(nextFromState, { auth_error: 'login_failed' }))
    }
  }) as RequestHandler)

  r.post(
    '/token/refresh',
    (req, res, next) => {
      if (typeof req.isAuthenticated === 'function' && req.isAuthenticated()) {
        return next()
      }
      res.status(401).json({ error: 'unauthenticated' })
    },
    (async (req, res) => {
      const s = (
        req as Request & { session: { cognitoRefreshToken?: string; cognitoUsername?: string } }
      ).session
      const stored = s.cognitoRefreshToken
      const un = s.cognitoUsername
      if (stored == null || un == null) {
        res.status(401).json({ error: 'no_refresh_token' })
        return
      }
      const rt = decryptRefreshToken(stored, deps.refreshTokenEncryptionKey)
      if (rt == null) {
        res.status(401).json({ error: 'no_refresh_token' })
        return
      }
      try {
        const nextTokens = await refreshWithRefreshToken(rt, deps.cognitoAppClient, un)
        s.cognitoRefreshToken = encryptRefreshToken(
          nextTokens.refreshToken,
          deps.refreshTokenEncryptionKey,
        )
        const v = await verifyCognitoIdToken(deps.idTokenVerifier, nextTokens.idToken)
        const u = req.user
        if (u != null) {
          await deps.dataSource
            .getRepository(User)
            .update({ id: u.id }, { lastLoginAt: new Date() })
        }
        res.status(200).json({ expiresIn: 3600, cognitoSub: v.cognitoSub })
      } catch {
        res.status(401).json({ error: 'refresh_failed' })
      }
    }) as RequestHandler,
  )

  r.post('/logout', (async (req, res) => {
    const s = (
      req as Request & { session: { cognitoRefreshToken?: string; cognitoUsername?: string } }
    ).session
    const stored = s.cognitoRefreshToken
    const rt = stored != null ? decryptRefreshToken(stored, deps.refreshTokenEncryptionKey) : null
    const u = req.user
    if (u != null) {
      await recordAuditEvent(
        { dataSource: deps.dataSource, request: req, principal: null },
        {
          action: 'LOGOUT',
          actorUserId: u.id,
          actorOrgId: u.orgId,
          resourceType: 'user',
          resourceId: u.id,
          details: {},
        },
      )
    }
    if (rt) {
      try {
        await revokeRefreshToken(rt, deps.cognitoAppClient)
      } catch (err) {
        // Still clear the session; the refresh stays valid at Cognito until it expires.
        console.warn(
          JSON.stringify({
            event: 'cognito_logout_revoke_failed',
            ...(err instanceof CognitoRevokeError ? { status: err.status, code: err.code } : {}),
          }),
        )
      }
    }
    s.cognitoRefreshToken = undefined
    s.cognitoUsername = undefined
    const pLogout = (req as Request & { logout?: (cb: (e?: Error) => void) => void }).logout
    if (typeof pLogout === 'function') {
      await new Promise<void>((resolve, reject) => {
        pLogout((e?: Error) => {
          if (e) reject(e)
          else resolve()
        })
      })
    }
    ;(req as Request & { session: { destroy: (cb: (e?: Error) => void) => void } }).session.destroy(
      (err) => {
        if (err) {
          return res.status(500).json({ error: 'session_destroy' })
        }
        const cookieDomain = getSessionCookieDomain()
        res.clearCookie(getSessionCookieName(), {
          ...sessionCookieConfig,
          path: '/',
          ...(cookieDomain != null ? { domain: cookieDomain } : {}),
        })
        res.status(204).end()
      },
    )
  }) as RequestHandler)

  r.get('/session', (async (req, res) => {
    if (
      typeof (req as Request & { isAuthenticated?: () => boolean }).isAuthenticated !== 'function'
    ) {
      res.status(401).json({ error: 'unauthenticated' })
      return
    }
    if (!req.isAuthenticated() || !req.user) {
      res.status(401).json({ error: 'unauthenticated' })
      return
    }
    const built = await buildSessionResponseForRequest(req, deps.dataSource)
    if (built.kind === 'revoked') {
      await clearRevokedActiveOrg(req, deps.dataSource, built.user, built.activeOrgId)
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.activeOrgUnavailable,
        'Active organization no longer available',
      )
      return
    }
    if (built.kind === 'none') {
      res.status(401).json({ error: 'unauthenticated' })
      return
    }
    res.status(200).json(built.body)
  }) as RequestHandler)

  return r
}
