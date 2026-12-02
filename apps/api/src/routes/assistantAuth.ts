import { IsNull } from 'typeorm'
import express, { Router } from 'express'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { DataSource } from 'typeorm'
import {
  getApiPublicBaseUrl,
  getAssistantOauthRedirectAllowlist,
  getCognitoOAuthBaseUrl,
  getSpaBaseUrl,
} from '../config/env'
import { AuthDomain } from '../entities/AuthDomain'
import { User } from '../entities/User'
import { PlaintextTooLargeError } from '../services/crypto/EncryptedFieldService'
import {
  ASSISTANT_AUTHORIZE_PER_MINUTE,
  assistantLimit,
  type AssistantLimiter,
} from '../services/assistant/assistantLimiter'
import {
  connectCsrfToken,
  sha256Hex,
  verifyConnectCsrf,
} from '../services/assistant/assistantCrypto'
import {
  PreviousGrantRevokeError,
  type AssistantGrantService,
} from '../services/assistant/AssistantGrantService'
import type { AssistantOAuthTransactionService } from '../services/assistant/AssistantOAuthTransactionService'
import { auditWriterFromRequest } from '../services/assistant/assistantRuntime'
import {
  assistantScopeAllowsWrite,
  exactAssistantScope,
} from '../services/cognito/CognitoAccessTokenVerifier'
import { cognitoAuthorizeScope, grantScopeLevel } from '../services/assistant/assistantScope'
import { connectorKindForRedirectUri } from '../services/assistant/assistantConnectors'
import type { CognitoAccessTokenVerifier } from '../services/cognito/CognitoAccessTokenVerifier'
import type { CognitoIdTokenVerifier } from '../services/cognito/tokenVerifier'
import type { CognitoAppClientCredentials } from '../services/auth/loadCognitoAppClient'
import { exchangeAuthorizationCode, revokeRefreshToken } from '../services/auth/tokenExchange'
import { appendAuditEvent } from '../services/audit/AuditLogWriter'
import { clientIpFromRequest } from '../util/request'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { connectPage, consentPage, messagePage } from './assistantPages'
import type { Request, RequestHandler, Response } from 'express'

export type AssistantAuthDeps = {
  dataSource: DataSource
  transactions: AssistantOAuthTransactionService
  grants: AssistantGrantService
  idVerifier: CognitoIdTokenVerifier
  accessVerifier: CognitoAccessTokenVerifier
  credentials: CognitoAppClientCredentials
  limiter: AssistantLimiter
  sessionSecret: string
  flagOn: () => Promise<boolean>
  /** `platform.assistant_mcp_write`. Absent or throwing means off. */
  writeOn?: () => Promise<boolean>
  /** `platform.assistant_mcp_operator`. Absent or throwing means off (fail-closed). */
  operatorOn?: () => Promise<boolean>
}

function noStore(res: Response): void {
  res.setHeader('Cache-Control', 'no-store')
}

function html(res: Response, status: number, body: string): void {
  noStore(res)
  res.status(status).type('text/html; charset=utf-8').send(body)
}

export function stripAssistantSetCookie(_req: Request, res: Response, next: () => void): void {
  const setHeader = res.setHeader.bind(res)
  const appendHeader = res.appendHeader.bind(res)
  res.setHeader = ((name: string, value: unknown) => {
    if (String(name).toLowerCase() === 'set-cookie') return res
    return setHeader(name, value as never)
  }) as typeof res.setHeader
  res.appendHeader = ((name: string, value: unknown) => {
    if (String(name).toLowerCase() === 'set-cookie') return res
    return appendHeader(name, value as never)
  }) as typeof res.appendHeader
  next()
}

function sessionId(req: Request): string {
  const id = (req as Request & { sessionID?: string }).sessionID
  return typeof id === 'string' ? id : ''
}

function originMatches(req: Request): boolean {
  const site = req.header('sec-fetch-site')?.trim().toLowerCase()
  if (site === 'cross-site' || site === 'same-site') return false
  if (site === 'same-origin') return true
  if (site == null || site === 'none') {
    const origin = req.header('origin')
    return origin != null && origin === getApiPublicBaseUrl()
  }
  return false
}

function callbackUrl(): string {
  return `${getApiPublicBaseUrl()}/auth/assistant/callback`
}

function allowlistHit(uri: string): { uri: string; displayName: string } | null {
  return getAssistantOauthRedirectAllowlist().find((entry) => entry.uri === uri) ?? null
}

async function writeSettingOn(deps: AssistantAuthDeps): Promise<boolean> {
  if (deps.writeOn == null) return false
  try {
    return (await deps.writeOn()) === true
  } catch {
    return false
  }
}

async function operatorSettingOn(deps: AssistantAuthDeps): Promise<boolean> {
  if (deps.operatorOn == null) return false
  try {
    return (await deps.operatorOn()) === true
  } catch {
    return false
  }
}

function cognitoAuthorizeUrl(input: {
  state: string
  nonce: string
  codeChallenge: string
  identityProvider?: string
  clientId: string
  scope: string
}): string {
  const u = new URL(`${getCognitoOAuthBaseUrl()}/oauth2/authorize`)
  u.searchParams.set('client_id', input.clientId)
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('scope', input.scope)
  u.searchParams.set('redirect_uri', callbackUrl())
  u.searchParams.set('state', input.state)
  u.searchParams.set('nonce', input.nonce)
  u.searchParams.set('code_challenge', input.codeChallenge)
  u.searchParams.set('code_challenge_method', 'S256')
  if (input.identityProvider != null && input.identityProvider.length > 0) {
    u.searchParams.set('identity_provider', input.identityProvider)
  }
  return u.toString()
}

async function identityProviderForEmail(
  dataSource: DataSource,
  email: string,
): Promise<string | undefined> {
  const at = email.indexOf('@')
  if (at < 1) return undefined
  const domain = email.slice(at + 1).toLowerCase()
  const row = await dataSource.getRepository(AuthDomain).findOne({
    where: { domain, deactivatedAt: IsNull() },
  })
  if (row == null || row.providerType === 'cognito_native' || row.cognitoIdpName == null)
    return undefined
  return row.cognitoIdpName
}

async function auditOperatorDenied(
  deps: AssistantAuthDeps,
  req: Request,
  userId: number | null,
  orgId: number,
): Promise<void> {
  await appendAuditEvent(deps.dataSource, {
    action: 'LOGIN_FAILURE',
    actorUserId: userId,
    actorOrgId: orgId,
    resourceType: 'assistant_oauth_grant',
    resourceId: 0,
    details: { via: 'assistant_bearer', reason: 'operator_not_allowed' },
    ipAddress: clientIpFromRequest(req),
    requestPath: req.path,
    requestMethod: req.method,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  })
}

function formValue(req: Request, key: string): string {
  const body = req.body as Record<string, unknown> | undefined
  const value = body?.[key]
  return typeof value === 'string' ? value : ''
}

export function createAssistantAuthRouter(deps: AssistantAuthDeps): RequestHandler {
  const r = Router()
  r.use(express.urlencoded({ extended: false }))
  r.use(stripAssistantSetCookie)

  r.get('/authorize', async (req, res) => {
    if (!(await deps.flagOn())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const allowed = await deps.limiter.allow(
      `authorize:${clientIpFromRequest(req)}`,
      assistantLimit(ASSISTANT_AUTHORIZE_PER_MINUTE),
    )
    if (!allowed) {
      noStore(res)
      sendProblem(res, 429, PROBLEM_TYPES.rateLimited, 'Too many requests', 'Try again shortly.')
      return
    }
    const redirectUri =
      typeof req.query['redirect_uri'] === 'string' ? req.query['redirect_uri'] : ''
    const entry = allowlistHit(redirectUri)
    const responseType = req.query['response_type']
    const method = req.query['code_challenge_method']
    const challenge =
      typeof req.query['code_challenge'] === 'string' ? req.query['code_challenge'] : ''
    const scope = typeof req.query['scope'] === 'string' ? req.query['scope'] : ''
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : ''
    if (
      entry == null ||
      responseType !== 'code' ||
      method !== 'S256' ||
      challenge.length === 0 ||
      !exactAssistantScope(scope)
    ) {
      noStore(res)
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid authorization request')
      return
    }
    const requestedWrite = assistantScopeAllowsWrite(scope)
    const inserted = await deps.transactions.insertConnector({
      redirectUri,
      connectorState: state,
      codeChallenge: challenge,
      requestedWrite,
    })
    const authorizeScope = cognitoAuthorizeScope(requestedWrite, await writeSettingOn(deps))
    let identityProvider: string | undefined
    if (req.user?.email) {
      identityProvider = await identityProviderForEmail(deps.dataSource, req.user.email)
    }
    res.redirect(
      cognitoAuthorizeUrl({
        state: inserted.cognitoState,
        nonce: inserted.nonce,
        codeChallenge: inserted.codeChallenge,
        clientId: deps.credentials.clientId,
        scope: authorizeScope,
        ...(identityProvider != null ? { identityProvider } : {}),
      }),
    )
  })

  r.get('/connect', async (req, res) => {
    if (!(await deps.flagOn())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const user = req.user
    const csrf =
      user != null
        ? connectCsrfToken(deps.sessionSecret, user.id, sessionId(req), Date.now() + 10 * 60 * 1000)
        : null
    html(
      res,
      200,
      connectPage({
        signedIn: user != null,
        csrfToken: csrf,
        spaLoginUrl: `${getSpaBaseUrl()}/auth/initiate`,
      }),
    )
  })

  r.post('/connect', async (req, res) => {
    if (!(await deps.flagOn())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    if (!originMatches(req)) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Cross-site request rejected')
      return
    }
    const user = req.user
    if (user == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    if (
      !verifyConnectCsrf(
        deps.sessionSecret,
        user.id,
        sessionId(req),
        formValue(req, 'csrf'),
        Date.now(),
      )
    ) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Request rejected')
      return
    }
    const loaded = await deps.dataSource.getRepository(User).findOne({
      where: { id: user.id },
      relations: ['org'],
    })
    if (loaded?.org?.type === PLATFORM_ORG_TYPE_CODE && !(await operatorSettingOn(deps))) {
      await auditOperatorDenied(deps, req, loaded.id, loaded.orgId)
      html(
        res,
        401,
        messagePage('Assistant unavailable', 'Platform operators cannot connect an assistant.'),
      )
      return
    }
    const inserted = await deps.transactions.insertSettings(formValue(req, 'csrf'))
    const identityProvider = loaded?.email
      ? await identityProviderForEmail(deps.dataSource, loaded.email)
      : undefined
    res.redirect(
      cognitoAuthorizeUrl({
        state: inserted.cognitoState,
        nonce: inserted.nonce,
        codeChallenge: inserted.codeChallenge,
        clientId: deps.credentials.clientId,
        scope: cognitoAuthorizeScope(false, false),
        ...(identityProvider != null ? { identityProvider } : {}),
      }),
    )
  })

  r.get('/callback', async (req, res) => {
    if (!(await deps.flagOn())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    noStore(res)
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : ''
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : ''
    const pending = await deps.transactions.findByState(state)
    if (pending == null || code.length === 0) {
      html(
        res,
        400,
        messagePage('Sign-in failed', 'This connection request is invalid or expired.'),
      )
      return
    }
    let refresh = ''
    let idToken = ''
    let accessToken = ''
    try {
      const verifier = await deps.transactions.pkceVerifier(pending)
      const tokens = await exchangeAuthorizationCode(
        code,
        callbackUrl(),
        deps.credentials,
        verifier,
      )
      idToken = tokens.idToken
      accessToken = tokens.accessToken
      refresh = tokens.refreshToken
    } catch {
      html(
        res,
        502,
        messagePage('Sign-in failed', 'The identity provider did not complete sign-in.'),
      )
      return
    }
    let idClaims: { cognitoSub: string; email?: string; claims: Readonly<Record<string, unknown>> }
    let access: { sub: string; username: string; originJti: string | null; write: boolean }
    try {
      idClaims = await deps.idVerifier.verifyCognitoIdToken(idToken)
      access = await deps.accessVerifier.verify(accessToken)
    } catch {
      await revokeQuiet(refresh, deps.credentials)
      html(res, 401, messagePage('Sign-in failed', 'The identity provider token was rejected.'))
      return
    }
    const nonce = typeof idClaims.claims['nonce'] === 'string' ? idClaims.claims['nonce'] : ''
    if (
      nonce.length === 0 ||
      sha256Hex(nonce) !== pending.nonceHash ||
      access.sub !== idClaims.cognitoSub
    ) {
      await revokeQuiet(refresh, deps.credentials)
      html(res, 401, messagePage('Sign-in failed', 'The identity provider token was rejected.'))
      return
    }
    const user = await deps.dataSource.getRepository(User).findOne({
      where: { cognitoSub: access.sub },
      relations: ['org'],
    })
    if (user == null || user.deactivatedAt != null) {
      await revokeQuiet(refresh, deps.credentials)
      html(res, 401, messagePage('Sign-in failed', 'No active Quiver user matches this sign-in.'))
      return
    }
    if (pending.kind === 'settings' && req.user?.cognitoSub !== access.sub) {
      await revokeQuiet(refresh, deps.credentials)
      html(
        res,
        401,
        messagePage('Sign-in failed', 'Sign in as the same person who started this connection.'),
      )
      return
    }
    const isPlatformHome = user.org?.type === PLATFORM_ORG_TYPE_CODE
    if (isPlatformHome && !(await operatorSettingOn(deps))) {
      await revokeQuiet(refresh, deps.credentials)
      await auditOperatorDenied(deps, req, user.id, user.orgId)
      html(
        res,
        401,
        messagePage('Assistant unavailable', 'Platform operators cannot connect an assistant.'),
      )
      return
    }
    try {
      const bound = await deps.transactions.bindCallback({
        state,
        cognitoRefresh: refresh,
        cognitoUsername: access.username,
        cognitoOriginJti: access.originJti,
        userId: user.id,
        nonce,
        tokenHasWrite: access.write === true,
      })
      if (bound == null) {
        await revokeQuiet(refresh, deps.credentials)
        html(
          res,
          400,
          messagePage('Sign-in failed', 'This connection request is invalid or expired.'),
        )
        return
      }
      const grant = await deps.grants.findForUser(user.id, deps.credentials.clientId)
      const entry =
        bound.row.kind === 'connector' && bound.row.connectorRedirectUri != null
          ? allowlistHit(bound.row.connectorRedirectUri)
          : null
      const host = entry != null ? new URL(entry.uri).host : 'Quiver settings'
      const settings = bound.row.kind === 'settings'
      html(
        res,
        200,
        consentPage({
          kind: settings ? 'settings' : 'connector',
          connectorName: entry?.displayName ?? 'Quiver settings',
          redirectHost: host,
          userLabel: `${user.firstName} ${user.lastName}`.trim(),
          email: user.email ?? '',
          csrfToken: bound.csrfToken,
          slug: bound.row.slug,
          replacing:
            grant?.status === 'active' && (!settings || grant.connectorRefreshHash != null),
          offerWrite:
            !settings &&
            bound.row.connectorRequestedWrite === true &&
            bound.row.tokenHasWrite === true &&
            (await writeSettingOn(deps)),
          isOperator: isPlatformHome,
        }),
      )
    } catch (err) {
      await revokeQuiet(refresh, deps.credentials)
      const status = err instanceof PlaintextTooLargeError ? 502 : 500
      html(res, status, messagePage('Sign-in failed', 'The connection could not be stored.'))
    }
  })

  r.post('/consent', async (req, res) => {
    if (!(await deps.flagOn())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    if (!originMatches(req)) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Cross-site request rejected')
      return
    }
    const slug = formValue(req, 'slug')
    const csrf = formValue(req, 'csrf')
    const decision = formValue(req, 'decision')
    const row = await deps.transactions.findBySlug(slug)
    if (row == null) {
      html(res, 400, messagePage('Connection expired', 'Start the connection again.'))
      return
    }
    if (decision === 'deny') {
      const denied = await deps.transactions.deny(slug, csrf)
      if (denied === 'csrf' || denied === 'missing') {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Request rejected')
        return
      }
      if (denied.kind === 'connector' && denied.redirectUri != null) {
        const target = new URL(denied.redirectUri)
        target.searchParams.set('error', 'access_denied')
        if (denied.connectorState != null) target.searchParams.set('state', denied.connectorState)
        res.redirect(target.toString())
        return
      }
      res.redirect(`${getSpaBaseUrl()}/settings/assistant`)
      return
    }
    if (row.userId == null) {
      html(res, 400, messagePage('Connection expired', 'Start the connection again.'))
      return
    }
    const user = await deps.dataSource.getRepository(User).findOne({
      where: { id: row.userId },
      relations: ['org'],
    })
    if (
      user == null ||
      (user.org?.type === PLATFORM_ORG_TYPE_CODE && !(await operatorSettingOn(deps)))
    ) {
      await deps.transactions.deny(slug, csrf)
      if (user != null) await auditOperatorDenied(deps, req, user.id, user.orgId)
      html(
        res,
        401,
        messagePage('Assistant unavailable', 'Platform operators cannot connect an assistant.'),
      )
      return
    }
    let approved: Awaited<ReturnType<AssistantOAuthTransactionService['approve']>>
    try {
      approved = await deps.transactions.approve(
        {
          slug,
          csrfToken: csrf,
          userId: user.id,
          actorOrgId: user.orgId,
          oauthClientId: deps.credentials.clientId,
          scopeLevel: grantScopeLevel({
            ticked: formValue(req, 'write') === '1',
            tokenHasWrite: row.tokenHasWrite === true,
            connectorRequestedWrite: row.connectorRequestedWrite === true,
            writeSettingOn: await writeSettingOn(deps),
            settingsFlow: row.kind === 'settings',
          }),
          connectorKind:
            row.kind === 'connector' && row.connectorRedirectUri != null
              ? connectorKindForRedirectUri(row.connectorRedirectUri)
              : null,
        },
        auditWriterFromRequest(req),
      )
    } catch (err) {
      if (err instanceof PreviousGrantRevokeError) {
        html(
          res,
          502,
          messagePage(
            'Connection failed',
            'Quiver could not end your previous assistant connection, so nothing was changed. Wait a few minutes, then start again.',
          ),
        )
        return
      }
      throw err
    }
    if (approved === 'csrf' || approved === 'missing' || approved === 'expired') {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Request rejected')
      return
    }
    if (approved.kind === 'connector' && approved.redirectUri != null && approved.code != null) {
      const target = new URL(approved.redirectUri)
      target.searchParams.set('code', approved.code)
      if (approved.connectorState != null) target.searchParams.set('state', approved.connectorState)
      res.redirect(target.toString())
      return
    }
    res.redirect(`${getSpaBaseUrl()}/settings/assistant`)
  })

  return r
}

async function revokeQuiet(refresh: string, cred: CognitoAppClientCredentials): Promise<void> {
  if (refresh.length === 0) return
  try {
    await revokeRefreshToken(refresh, cred)
  } catch {
    // The refresh was not stored. A failed revoke is logged by the caller only when a row remains.
  }
}
