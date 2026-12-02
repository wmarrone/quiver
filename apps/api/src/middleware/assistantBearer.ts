import type { NextFunction, Request, Response } from 'express'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { getAuthSystemAuditOrgId } from '../config/env'
import { User } from '../entities/User'
import {
  composedActingOrgId,
  composedConfirmedMeta,
  isComposedRequest,
} from '../mcp/composeRequest'
import { isAssistantBearerReadRoute } from '../mcp/assistantBearerRoutes'
import { isAssistantBearerWriteRoute, isNeverAgentPath } from '../mcp/assistantBearerWriteRoutes'
import {
  checkAssistantWriteContent,
  resolveEffectiveOrgForContentCheck,
  type WriteContentGate,
} from '../mcp/assistantWriteContentCheck'
import {
  accessTokenBinding,
  type AssistantGrantService,
} from '../services/assistant/AssistantGrantService'
import { buildPrincipalForUser } from '../services/auth/buildPrincipalForUser'
import {
  ASSISTANT_CALL_CEILING,
  ASSISTANT_MCP_IP_PER_MINUTE,
  ASSISTANT_READ_PER_MINUTE,
  assistantLimit,
  assistantLimitMax,
  type AssistantLimiter,
} from '../services/assistant/assistantLimiter'
import {
  AccessTokenVerificationError,
  type CognitoAccessTokenVerifier,
  type VerifiedAssistantAccessToken,
} from '../services/cognito/CognitoAccessTokenVerifier'
import type { Principal } from '../types/principal'
import { clientIpFromRequest } from '../util/request'
import { PROBLEM_TYPES, sendProblem } from './problemJson'

export type BearerSurface = 'read' | 'mcp'

export type BearerAuditEvent = {
  action: 'LOGIN_FAILURE' | 'assistant.api' | 'AUTHZ_FORBIDDEN'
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
  /** `platform.assistant_mcp_write`. Absent or throwing means off. */
  writeOn?: () => Promise<boolean>
  /** `platform.assistant_mcp_operator`. Absent or throwing means off (fail-closed). */
  operatorOn?: () => Promise<boolean>
  /** MCP per-IP ceiling. Absent uses the production default of 300. */
  mcpIpPerMinute?: () => Promise<number | 'invalid'>
  limiter: AssistantLimiter
  audit: (req: Request, event: BearerAuditEvent) => Promise<void>
  /** Resource metadata URL placed on MCP 401 responses. */
  resourceMetadataUrl: string
}

function bearerToken(req: Request): string | null {
  const header = req.headers?.authorization
  if (typeof header !== 'string') return null
  const match = /^Bearer\s+(\S+)/i.exec(header)
  const token = match?.[1]
  return token != null && token.length > 0 ? token : null
}

export type WriteGate = 'allowlist' | 'setting' | 'token' | 'grant' | 'audit' | WriteContentGate

export const ASSISTANT_WRITE_SCOPE = 'quiver/api.write'

function tokenHasWrite(verified: VerifiedAssistantAccessToken): boolean {
  return verified.scope.split(' ').includes(ASSISTANT_WRITE_SCOPE)
}

/** The live grant's consent level. A row without `scopeLevel` is read only. */
function grantAllowsWrite(grant: object): boolean {
  return 'scopeLevel' in grant && grant.scopeLevel === 'read_write'
}

function auditWorks(req: Request): boolean {
  return req.audit != null && typeof req.audit.log === 'function'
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
          ? await this.mcpIpMax()
          : assistantLimit(ASSISTANT_READ_PER_MINUTE)
      const ipAllowed = await this.deps.limiter.allow(`ip:${options.surface}:${ip}`, ipMax)
      if (!ipAllowed) {
        sendProblem(res, 429, PROBLEM_TYPES.rateLimited, 'Too many requests', 'Try again shortly.')
        return
      }
    }
    const write = composed && req.method !== 'GET'
    if (options.surface === 'read' && !write && !isAssistantBearerReadRoute(req, composed)) {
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
    let grant: Awaited<ReturnType<AssistantGrantService['findForUser']>>
    try {
      grant = await this.deps.grants.findForUser(user.id, this.deps.oauthClientId)
    } catch (e) {
      if (!write) throw e
      const gate = (await this.writeMissBeforeGrant(req, verified)) ?? 'grant'
      await this.refuseWrite(req, res, gate, user.id, user.orgId, 0, null)
      return
    }
    if (grant == null || grant.status !== 'active') {
      await deny('grant_revoked', user.id, user.orgId, grant?.id ?? 0)
      return
    }
    const binding = accessTokenBinding(grant, verified)
    if (binding !== 'ok') {
      await deny(binding, user.id, user.orgId, grant.id)
      return
    }
    if (!composed && options.surface !== 'mcp' && user.org?.type === PLATFORM_ORG_TYPE_CODE) {
      const rawOrgCtx = req.headers['x-org-context']
      const hasClientOrgContext =
        typeof rawOrgCtx === 'string'
          ? rawOrgCtx.trim().length > 0
          : Array.isArray(rawOrgCtx) && rawOrgCtx.some((v) => v.trim().length > 0)
      if (hasClientOrgContext) {
        await this.auditDenial(
          req,
          'x_org_context_forbidden',
          verified.clientId,
          user.id,
          grant.id,
          user.orgId,
        )
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Forbidden',
          'X-Org-Context is not accepted on direct assistant API requests.',
        )
        return
      }
    }
    const actingOrgId = composed ? composedActingOrgId(req) : null
    const built = await buildPrincipalForUser(
      this.deps.dataSource,
      user,
      actingOrgId != null ? { activeOrgId: actingOrgId, strict: true } : undefined,
    )
    if (built.kind !== 'ok' || (actingOrgId != null && built.principal.orgId !== actingOrgId)) {
      if (composed && actingOrgId != null) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.activeOrgUnavailable,
          'Active organization no longer available',
        )
        return
      }
      await deny('org_deactivated', user.id, user.orgId, grant.id)
      return
    }
    const principal = built.principal
    if (principal.homeOrgType === PLATFORM_ORG_TYPE_CODE && !(await this.operatorSettingOn())) {
      await deny('operator_not_allowed', user.id, user.orgId, grant.id)
      return
    }
    principal.authn = {
      method: 'assistant_bearer',
      grantId: grant.id,
      grantSlug: grant.slug,
      oauthClientId: this.deps.oauthClientId,
      via: composed ? 'mcp' : 'direct',
      ...(options.surface === 'mcp'
        ? { writeAllowed: await this.writeAllowedForMcp(verified, grant) }
        : {}),
    }
    principal.canAccessPhi = false
    principal.actingAsUserId = null
    if (write) {
      const fullPath = `${req.baseUrl}${req.path}`
      let gate: WriteGate | null = null
      if (isNeverAgentPath(fullPath)) {
        gate = 'allowlist'
      } else {
        const rawHeader = req.headers['x-org-context']
        const xOrgContext = typeof rawHeader === 'string' ? rawHeader.trim() : undefined
        const eff = await resolveEffectiveOrgForContentCheck(
          this.deps.dataSource,
          principal,
          xOrgContext,
        )
        gate =
          (await checkAssistantWriteContent(this.deps.dataSource, {
            method: req.method,
            fullPath,
            body: req.body,
            effectiveOrgId: eff.effectiveOrgId,
            effectiveOrgType: eff.effectiveOrgType,
            confirmed: composedConfirmedMeta(req) != null,
          })) ??
          (await this.writeMissBeforeGrant(req, verified)) ??
          (grantAllowsWrite(grant) ? null : 'grant') ??
          (auditWorks(req) ? null : 'audit')
      }
      if (gate != null) {
        await this.refuseWrite(req, res, gate, user.id, user.orgId, grant.id, principal)
        return
      }
    }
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

  /** The first write gate that misses before the grant is consulted. */
  private async writeMissBeforeGrant(
    req: Request,
    verified: VerifiedAssistantAccessToken,
  ): Promise<WriteGate | null> {
    if (!isAssistantBearerWriteRoute(req, true)) return 'allowlist'
    if (!(await this.writeSettingOn())) return 'setting'
    if (!tokenHasWrite(verified)) return 'token'
    return null
  }

  private async mcpIpMax(): Promise<number> {
    let raw: number | 'invalid' = ASSISTANT_MCP_IP_PER_MINUTE
    if (this.deps.mcpIpPerMinute != null) {
      try {
        raw = await this.deps.mcpIpPerMinute()
      } catch {
        raw = 'invalid'
      }
    }
    const resolved = assistantLimitMax(raw, ASSISTANT_CALL_CEILING)
    return resolved <= 0 ? resolved : assistantLimit(resolved)
  }

  private async writeSettingOn(): Promise<boolean> {
    if (this.deps.writeOn == null) return false
    try {
      return (await this.deps.writeOn()) === true
    } catch {
      return false
    }
  }

  private async operatorSettingOn(): Promise<boolean> {
    if (this.deps.operatorOn == null) return false
    try {
      return (await this.deps.operatorOn()) === true
    } catch {
      return false
    }
  }

  private async writeAllowedForMcp(
    verified: VerifiedAssistantAccessToken,
    grant: object,
  ): Promise<boolean> {
    return tokenHasWrite(verified) && grantAllowsWrite(grant) && (await this.writeSettingOn())
  }

  /** 403 for a composed write. The row names one gate and carries no values. */
  private async refuseWrite(
    req: Request,
    res: Response,
    gate: WriteGate,
    actorUserId: number,
    actorOrgId: number,
    grantId: number,
    principal: Principal | null,
  ): Promise<void> {
    try {
      await this.deps.audit(req, {
        action: 'AUTHZ_FORBIDDEN',
        actorUserId,
        actorOrgId,
        resourceId: grantId,
        principal,
        details: { via: 'assistant_bearer', reason: 'write_not_permitted', gate },
      })
    } catch {
      console.error(JSON.stringify({ event: 'assistant_write_refusal_audit_failed', gate }))
    }
    sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Write not permitted')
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
