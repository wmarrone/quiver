import express, { Router } from 'express'
import type { Request, Response } from 'express'
import { getAuthSystemAuditOrgId } from '../config/env'
import { User } from '../entities/User'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { ASSISTANT_ACCESS_TTL_SECONDS } from '../services/assistant/assistantCrypto'
import {
  ASSISTANT_TOKEN_PER_MINUTE,
  assistantLimit,
  type AssistantLimiter,
} from '../services/assistant/assistantLimiter'
import type { AssistantGrantService } from '../services/assistant/AssistantGrantService'
import type { AssistantOAuthTransactionService } from '../services/assistant/AssistantOAuthTransactionService'
import type { CognitoAppClientCredentials } from '../services/auth/loadCognitoAppClient'
import { refreshWithRefreshToken } from '../services/auth/tokenExchange'
import { clientIpFromRequest } from '../util/request'

const SCOPE = 'openid quiver/api.read'

export type AssistantTokenDeps = {
  dataSource: DataSource
  transactions: AssistantOAuthTransactionService
  grants: AssistantGrantService
  credentials: CognitoAppClientCredentials
  limiter: AssistantLimiter
  flagOn: () => Promise<boolean>
}

function noStore(res: Response): void {
  res.setHeader('Cache-Control', 'no-store')
}

function oauthError(res: Response, status: number, error: string): void {
  noStore(res)
  res.status(status).json({ error })
}

export function createAssistantOauthRouter(deps: AssistantTokenDeps): Router {
  const r = Router()
  r.use(express.urlencoded({ extended: false }))

  r.post('/token', async (req, res) => {
    if (!(await deps.flagOn())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const allowed = await deps.limiter.allow(
      `token:${clientIpFromRequest(req)}`,
      assistantLimit(ASSISTANT_TOKEN_PER_MINUTE),
    )
    if (!allowed) {
      noStore(res)
      sendProblem(res, 429, PROBLEM_TYPES.rateLimited, 'Too many requests', 'Try again shortly.')
      return
    }
    const grantType = form(req, 'grant_type')
    if (grantType === 'authorization_code') {
      await authorizationCode(deps, req, res)
      return
    }
    if (grantType === 'refresh_token') {
      await refresh(deps, req, res)
      return
    }
    oauthError(res, 400, 'unsupported_grant_type')
  })

  r.post('/revoke', async (req, res) => {
    if (!(await deps.flagOn())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const token = form(req, 'token')
    if (token.length === 0) {
      res.status(200).end()
      return
    }
    const classified = await deps.grants.classifyPresented(token)
    if (classified.kind === 'active') {
      const orgId = await orgForUser(deps.dataSource, classified.grant.userId)
      await deps.grants.revokeRow(classified.grant, orgId, 'connector_revoke')
    } else if (classified.kind === 'previous') {
      const orgId = await orgForUser(deps.dataSource, classified.grant.userId)
      await deps.grants.revokeRow(classified.grant, orgId, 'refresh_reuse')
    } else if (classified.kind === 'revoked') {
      await deps.grants.disconnect(
        classified.grant.userId,
        classified.grant.oauthClientId,
        classified.grant.userId,
      )
    }
    res.status(200).end()
  })

  return r
}

async function authorizationCode(
  deps: AssistantTokenDeps,
  req: Request,
  res: Response,
): Promise<void> {
  const code = form(req, 'code')
  const redirectUri = form(req, 'redirect_uri')
  const verifier = form(req, 'code_verifier')
  const consumed = await deps.transactions.consumeCode({
    code,
    redirectUri,
    codeVerifier: verifier,
    oauthClientId: deps.credentials.clientId,
  })
  if (!consumed.ok) {
    oauthError(res, 400, 'invalid_grant')
    return
  }
  const grant = await deps.grants.findForUser(consumed.userId, deps.credentials.clientId)
  if (grant == null) {
    oauthError(res, 400, 'invalid_grant')
    return
  }
  try {
    const access = await mint(deps, grant)
    noStore(res)
    res.json({
      access_token: access,
      token_type: 'Bearer',
      expires_in: ASSISTANT_ACCESS_TTL_SECONDS,
      refresh_token: consumed.connectorRefresh,
      scope: SCOPE,
    })
  } catch {
    oauthError(res, 400, 'invalid_grant')
  }
}

async function refresh(deps: AssistantTokenDeps, req: Request, res: Response): Promise<void> {
  const presented = form(req, 'refresh_token')
  const classified = await deps.grants.classifyPresented(presented)
  const orgHint =
    classified.kind === 'unknown'
      ? getAuthSystemAuditOrgId()
      : await orgForUser(deps.dataSource, classified.grant.userId)
  const rotated = await deps.grants.rotate(presented, orgHint)
  if (!rotated.ok) {
    oauthError(res, 400, 'invalid_grant')
    return
  }
  try {
    const access = await mint(deps, rotated.grant)
    noStore(res)
    res.json({
      access_token: access,
      token_type: 'Bearer',
      expires_in: ASSISTANT_ACCESS_TTL_SECONDS,
      refresh_token: rotated.opaqueRefresh,
      scope: SCOPE,
    })
  } catch {
    oauthError(res, 400, 'invalid_grant')
  }
}

async function mint(
  deps: AssistantTokenDeps,
  grant: NonNullable<Awaited<ReturnType<AssistantGrantService['findForUser']>>>,
): Promise<string> {
  const current = await deps.grants.readCognitoRefresh(grant)
  if (current == null) throw new Error('missing refresh')
  const tokens = await refreshWithRefreshToken(current, deps.credentials, grant.cognitoUsername)
  if (tokens.refreshToken !== current) {
    await deps.grants.noteRotatedCognitoRefresh(grant, tokens.refreshToken)
  }
  return tokens.accessToken
}

async function orgForUser(dataSource: DataSource, userId: number): Promise<number> {
  const user = await dataSource.getRepository(User).findOne({ where: { id: userId } })
  return user?.orgId ?? getAuthSystemAuditOrgId()
}

function form(req: Request, key: string): string {
  const body = req.body as Record<string, unknown> | undefined
  const value = body?.[key]
  return typeof value === 'string' ? value : ''
}
