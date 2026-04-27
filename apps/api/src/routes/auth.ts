import type { Request, RequestHandler, Router } from 'express'
import { Router as createRouter } from 'express'
import type { DataSource } from 'typeorm'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import {
  authInitiateRateLimitByEmail,
  authInitiateRateLimitByIp,
} from '../middleware/authRateLimit'
import { withMinDuration } from '../middleware/withMinDuration'
import { AuthDomainResolver } from '../services/auth/AuthDomainResolver'
import { createSignedOAuthState, parseSignedOAuthState } from '../services/auth/oauthState'
import {
  getDefaultPostLoginPath,
  getSessionCookieName,
  getAuthSystemAuditOrgId,
} from '../config/env'
import { getSafeNextUrl } from '../services/auth/safeNextUrl'
import type { CognitoIdTokenVerifier } from '../services/cognito/tokenVerifier'
import { verifyCognitoIdToken } from '../services/cognito/tokenVerifier'
import {
  exchangeAuthorizationCode,
  refreshWithRefreshToken,
  revokeRefreshToken,
} from '../services/auth/tokenExchange'
import type { CognitoAppClientCredentials } from '../services/auth/loadCognitoAppClient'
import {
  CognitoSubConflictError,
  onAuthSuccess,
  UserDeactivatedError,
  UserNotProvisionedError,
} from '../services/auth/onAuthSuccess'
import { writeAuthAudit } from '../services/audit/writeAuthAudit'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'

export type AuthRoutesDeps = {
  dataSource: DataSource
  stateSigningSecret: string
  idTokenVerifier: CognitoIdTokenVerifier
  cognitoAppClient: CognitoAppClientCredentials
  callbackRedirectUri: string
  spaBaseUrl: string
}

function clientIp(req: Request): string {
  const xf = req.headers['x-forwarded-for']
  const fromHeader = typeof xf === 'string' ? xf.split(',')[0]?.trim() : null
  return fromHeader && fromHeader.length > 0 ? fromHeader : (req.ip ?? '0.0.0.0')
}

async function writeAuthEvent(
  req: Request,
  dataSource: DataSource,
  event: {
    action: string
    actorUserId: number | null
    actorOrgId: number
    resourceType: string
    resourceId: number
    details: Record<string, unknown>
    ipFromRequest: string
  },
): Promise<void> {
  const audit = (req as Request & { audit?: AuditLogWriter }).audit
  if (audit) {
    await audit.log(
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
  await writeAuthAudit(dataSource, {
    action: event.action,
    actorUserId: event.actorUserId,
    actorOrgId: event.actorOrgId,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    details: event.details,
    ipAddress: event.ipFromRequest,
  })
}

function appendQuery(u: string, p: Record<string, string>): string {
  const x = new URL(u)
  for (const [k, v] of Object.entries(p)) {
    x.searchParams.set(k, v)
  }
  return x.toString()
}

/**
 * /auth/* routes (Plan 04).
 */
export function createAuthRouter(deps: AuthRoutesDeps): Router {
  const r = createRouter()
  const resolver = new AuthDomainResolver(deps.dataSource)
  const defaultPath = getDefaultPostLoginPath()

  r.post(
    '/initiate',
    withMinDuration(),
    authInitiateRateLimitByIp,
    authInitiateRateLimitByEmail,
    (async (req, res) => {
      const email =
        req.body != null && typeof (req.body as { email?: unknown }).email === 'string'
          ? (req.body as { email: string }).email
          : ''
      const nextRaw =
        req.body != null && typeof (req.body as { next?: unknown }).next === 'string'
          ? (req.body as { next: string }).next
          : undefined
      if (email.length === 0) {
        res.status(200).json({ redirectUrl: null as string | null })
        return
      }
      const safeNext = getSafeNextUrl(nextRaw, { spaBaseUrl: deps.spaBaseUrl, defaultPath })
      const state = createSignedOAuthState(safeNext, deps.stateSigningSecret)
      const hit = await resolver.resolveByEmail(email, { state })
      if (hit == null) {
        res.status(200).json({ redirectUrl: null as string | null })
        return
      }
      res.status(200).json({ redirectUrl: hit.redirectUrl })
    }) as RequestHandler,
  )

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
    const ip = clientIp(req)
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
      await new Promise<void>((resolve, reject) => {
        ;(req as Request & { login: (u: unknown, cb: (e?: Error) => void) => void }).login(
          user,
          (e?: Error) => {
            if (e) reject(e)
            else resolve()
          },
        )
      })
      ;(
        req as Request & { session: { cognitoRefreshToken?: string; cognitoUsername?: string } }
      ).session.cognitoRefreshToken = tokens.refreshToken
      ;(
        req as Request & { session: { cognitoRefreshToken?: string; cognitoUsername?: string } }
      ).session.cognitoUsername = cognitoUsername
      res.redirect(nextFromState)
    } catch (e) {
      if (e instanceof UserDeactivatedError) {
        res.redirect(appendQuery(nextFromState, { auth_error: 'deactivated' }))
        return
      }
      if (e instanceof UserNotProvisionedError) {
        res.redirect(appendQuery(nextFromState, { auth_error: 'not_provisioned' }))
        return
      }
      if (e instanceof CognitoSubConflictError) {
        res.redirect(appendQuery(nextFromState, { auth_error: 'account_mismatch' }))
        return
      }
      await writeAuthEvent(req, deps.dataSource, {
        action: 'LOGIN_FAILURE',
        actorUserId: null,
        actorOrgId: getAuthSystemAuditOrgId(),
        resourceType: 'user',
        resourceId: 0,
        details: { via: 'callback', reason: e instanceof Error ? e.message : String(e) },
        ipFromRequest: ip,
      })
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
      const rt = s.cognitoRefreshToken
      const un = s.cognitoUsername
      if (rt == null || un == null) {
        res.status(401).json({ error: 'no_refresh_token' })
        return
      }
      try {
        const nextTokens = await refreshWithRefreshToken(rt, deps.cognitoAppClient, un)
        s.cognitoRefreshToken = nextTokens.refreshToken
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
    const rt = s.cognitoRefreshToken
    const u = req.user
    const ip = clientIp(req)
    if (u != null) {
      await writeAuthEvent(req, deps.dataSource, {
        action: 'LOGOUT',
        actorUserId: u.id,
        actorOrgId: u.orgId,
        resourceType: 'user',
        resourceId: u.id,
        details: {},
        ipFromRequest: ip,
      })
    }
    if (rt) {
      try {
        await revokeRefreshToken(rt, deps.cognitoAppClient)
      } catch {
        // still clear session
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
        res.clearCookie(getSessionCookieName(), {
          path: '/',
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
    const u = req.user
    const org = await deps.dataSource.getRepository(Org).findOne({ where: { id: u.orgId } })
    res.status(200).json({
      principal: {
        id: u.id,
        slug: u.slug,
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        orgId: u.orgId,
        orgType: org?.type ?? 0,
        isAdmin: u.isAdmin,
        cognitoSub: u.cognitoSub,
      },
    })
  }) as RequestHandler)

  return r
}
