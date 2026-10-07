import type { NextFunction, Request, Response } from 'express'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { getAuthSystemAuditOrgId } from '../config/env'
import { User } from '../entities/User'
import { isComposedRequest } from '../mcp/composeRequest'
import { isAssistantBearerReadRoute } from '../mcp/assistantBearerRoutes'
import {
  accessTokenBinding,
  type AssistantGrantService,
} from '../services/assistant/AssistantGrantService'
import { buildPrincipalForUser } from '../services/assistant/buildPrincipalForUser'
import {
  ASSISTANT_MCP_IP_PER_MINUTE,
  ASSISTANT_MCP_USER_PER_MINUTE,
  ASSISTANT_READ_PER_MINUTE,
  assistantLimit,
  type AssistantLimiter,
} from '../services/assistant/assistantLimiter'
import {
  AccessTokenVerificationError,
  type CognitoAccessTokenVerifier,
} from '../services/cognito/CognitoAccessTokenVerifier'
import type { Principal } from '../types/principal'
import { clientIpFromRequest } from '../util/request'
import { PROBLEM_TYPES, sendProblem } from './problemJson'

export type BearerSurface = 'read' | 'mcp'

export type BearerAuditEvent = {
  action: 'LOGIN_FAILURE' | 'assistant.api'
  actorUserId: number | null
  actorOrgId: number
  resourceId: number
  details: Record<string, unknown>
  principal?: Principal | null
}

export type AssistantBearerDeps = {
  dataSource: DataSource
  verifier: CognitoAccessTokenVerifier
  grants: AssistantGrantService
  oauthClientId: string
  flagOn: () => Promise<boolean>
  limiter: AssistantLimiter
  audit: (req: Request, event: BearerAuditEvent) => Promise<void>
  /** Resource metadata URL placed on MCP 401 responses. */
  resourceMetadataUrl: string
}

const badTokenLog = new Map<string, number>()

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null
  const token = header.slice('Bearer '.length).trim()
  return token.length > 0 ? token : null
}

function wwwAuthenticate(res: Response, url: string, surface: BearerSurface): void {
  if (surface !== 'mcp') return
  res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${url}"`)
}

/**
 * The only Bearer implementation. `/api` and `POST /mcp` both call it.
 * A Bearer header never falls through to the session cookie.
 */
export class AssistantBearerAuthenticator {
  constructor(private readonly deps: AssistantBearerDeps) {}

  async authenticate(
    req: Request,
    res: Response,
    next: NextFunction,
    options: { surface: BearerSurface },
  ): Promise<void> {
    const composed = isComposedRequest(req)
    const ip = clientIpFromRequest(req)
    if (!composed) {
      const ipMax =
        options.surface === 'mcp'
          ? assistantLimit(ASSISTANT_MCP_IP_PER_MINUTE)
          : assistantLimit(ASSISTANT_READ_PER_MINUTE)
      const ipAllowed = await this.deps.limiter.allow(`ip:${options.surface}:${ip}`, ipMax)
      if (!ipAllowed) {
        sendProblem(res, 429, PROBLEM_TYPES.rateLimited, 'Too many requests', 'Try again shortly.')
        return
      }
    }
    if (options.surface === 'read' && !isAssistantBearerReadRoute(req)) {
      wwwAuthenticate(res, this.deps.resourceMetadataUrl, options.surface)
      sendProblem(
        res,
        401,
        PROBLEM_TYPES.authRequired,
        'Authentication required',
        'This route does not accept an assistant token.',
      )
      return
    }
    const token = bearerToken(req)
    if (token == null) {
      wwwAuthenticate(res, this.deps.resourceMetadataUrl, options.surface)
      sendProblem(
        res,
        401,
        PROBLEM_TYPES.authRequired,
        'Authentication required',
        'Bearer token required.',
      )
      return
    }
    let verified: Awaited<ReturnType<CognitoAccessTokenVerifier['verify']>>
    try {
      verified = await this.deps.verifier.verify(token)
    } catch (e) {
      const reason = e instanceof AccessTokenVerificationError ? e.reason : 'bad_token'
      if (!composed)
        await this.auditDenial(
          req,
          reason,
          reason === 'bad_token' ? null : this.deps.oauthClientId,
          null,
          0,
        )
      wwwAuthenticate(res, this.deps.resourceMetadataUrl, options.surface)
      sendProblem(
        res,
        401,
        PROBLEM_TYPES.authRequired,
        'Authentication required',
        'The access token was rejected.',
      )
      return
    }
    const deny = async (
      reason: string,
      actorUserId: number | null,
      actorOrgId: number,
      resourceId: number,
    ) => {
      if (!composed)
        await this.auditDenial(req, reason, verified.clientId, actorUserId, resourceId, actorOrgId)
      wwwAuthenticate(res, this.deps.resourceMetadataUrl, options.surface)
      sendProblem(
        res,
        401,
        PROBLEM_TYPES.authRequired,
        'Authentication required',
        'The access token was rejected.',
      )
    }
    if (!(await this.deps.flagOn())) {
      await deny('flag_off', null, getAuthSystemAuditOrgId(), 0)
      return
    }
    const user = await this.deps.dataSource.getRepository(User).findOne({
      where: { cognitoSub: verified.sub },
      relations: ['org'],
    })
    if (user == null) {
      await deny('user_unknown', null, getAuthSystemAuditOrgId(), 0)
      return
    }
    if (user.deactivatedAt != null) {
      await deny('user_deactivated', user.id, user.orgId, 0)
      return
    }
    const grant = await this.deps.grants.findForUser(user.id, this.deps.oauthClientId)
    if (grant == null || grant.status !== 'active') {
      await deny('grant_revoked', user.id, user.orgId, grant?.id ?? 0)
      return
    }
    const binding = accessTokenBinding(grant, verified)
    if (binding !== 'ok') {
      await deny(binding, user.id, user.orgId, grant.id)
      return
    }
    const principal = await buildPrincipalForUser(this.deps.dataSource, user)
    if (principal == null) {
      await deny('org_deactivated', user.id, user.orgId, grant.id)
      return
    }
    if (principal.homeOrgType === PLATFORM_ORG_TYPE_CODE) {
      await deny('operator_not_allowed', user.id, user.orgId, grant.id)
      return
    }
    if (options.surface === 'mcp') {
      const userAllowed = await this.deps.limiter.allow(
        `user:mcp:${user.id}`,
        assistantLimit(ASSISTANT_MCP_USER_PER_MINUTE),
      )
      if (!userAllowed) {
        sendProblem(res, 429, PROBLEM_TYPES.rateLimited, 'Too many requests', 'Try again shortly.')
        return
      }
    }
    principal.authn = {
      method: 'assistant_bearer',
      grantId: grant.id,
      grantSlug: grant.slug,
      oauthClientId: this.deps.oauthClientId,
      via: composed ? 'mcp' : 'direct',
    }
    principal.actingAsUserId = null
    req.principal = principal
    if (options.surface === 'read' && !composed) {
      await this.deps.audit(req, {
        action: 'assistant.api',
        actorUserId: principal.homeUserId,
        actorOrgId: principal.homeOrgId,
        resourceId: grant.id,
        principal,
        details: {
          authMethod: 'oauth_bearer_assistant',
          oauthClientId: this.deps.oauthClientId,
          grantSlug: grant.slug,
        },
      })
    }
    next()
  }

  private async auditDenial(
    req: Request,
    reason: string,
    oauthClientId: string | null,
    actorUserId: number | null,
    resourceId: number,
    actorOrgId = getAuthSystemAuditOrgId(),
  ): Promise<void> {
    if (reason === 'bad_token') {
      const ip = clientIpFromRequest(req)
      const bucket = `${ip}:bad_token`
      const allowed = await this.deps.limiter.allow(`audit:${bucket}`, 1)
      if (!allowed) {
        const minute = Math.floor(Date.now() / 60_000)
        const prev = badTokenLog.get(bucket) ?? 0
        if (prev !== minute) badTokenLog.set(bucket, minute)
        console.info(JSON.stringify({ event: 'assistant_bearer_bad_token_suppressed' }))
        return
      }
    }
    await this.deps.audit(req, {
      action: 'LOGIN_FAILURE',
      actorUserId,
      actorOrgId,
      resourceId,
      details: {
        via: 'assistant_bearer',
        reason,
        ...(oauthClientId != null ? { oauthClientId } : {}),
      },
    })
  }
}
