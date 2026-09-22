import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { noahEsContinueBodySchema } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { appendAuditEvent } from '../services/audit/AuditLogWriter'
import { clientIpFromRequest } from '../util/request'
import {
  NoahEsConflictError,
  NoahEsMintRateLimitedError,
  NoahEsNotPracticeError,
  NoahEsOrgNotFoundError,
  type NoahEsAuditEvent,
  type NoahEsAuditFn,
  type NoahEsConnectionService,
} from '../services/noahEs/noahEsConnectionService'
import { NoahEsUpstreamError } from '../services/noahEs/NoahEsApiClient'
import { PlaintextTooLargeError } from '../services/crypto/EncryptedFieldService'
import { platformNoahEsGrantEnabled } from '../services/noahEs/noahEsStore'

export function sendNoahEsUniformNotFound(res: Response): void {
  res.setHeader('Referrer-Policy', 'no-referrer')
  sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
}

export function createNoahEsFlagGate(dataSource: DataSource): RequestHandler {
  return async (_req, res, next) => {
    const enabled = await platformNoahEsGrantEnabled(dataSource)
    if (!enabled) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    next()
  }
}

function operatorAudit(req: Request): NoahEsAuditFn {
  return async (event) => {
    const audit = req.audit
    if (audit == null) {
      return
    }
    await audit.log(
      {
        action: event.action,
        resourceType: event.resourceType,
        resourceId: event.resourceId,
        actorUserId: req.principal?.homeUserId ?? null,
        actorOrgId: event.actorOrgId,
        details: { requestSlug: event.requestSlug, outcome: event.outcome },
      },
      req.principal,
    )
  }
}

export function createNoahEsOperatorController(service: NoahEsConnectionService) {
  return {
    get: async (req: Request, res: Response): Promise<void> => {
      try {
        const dto = await service.getOperatorStatus(paramSlug(req), operatorAudit(req))
        res.json(dto)
      } catch (err) {
        sendOperatorError(res, err)
      }
    },
    mint: async (req: Request, res: Response): Promise<void> => {
      try {
        const actorUserId = req.principal?.homeUserId
        if (actorUserId == null) {
          sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
          return
        }
        const minted = await service.mint(paramSlug(req), actorUserId, operatorAudit(req))
        res.status(201).json(minted)
      } catch (err) {
        sendOperatorError(res, err)
      }
    },
    refresh: async (req: Request, res: Response): Promise<void> => {
      try {
        const dto = await service.refresh(paramSlug(req), operatorAudit(req))
        res.json(dto)
      } catch (err) {
        sendOperatorError(res, err)
      }
    },
  }
}

function paramSlug(req: Request): string {
  const slug = req.params.slug
  return typeof slug === 'string' ? slug : ''
}

function sendOperatorError(res: Response, err: unknown): void {
  if (err instanceof NoahEsOrgNotFoundError) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
    return
  }
  if (err instanceof NoahEsNotPracticeError) {
    sendProblem(res, 422, PROBLEM_TYPES.badRequest, 'Organization is not a practice')
    return
  }
  if (err instanceof NoahEsConflictError) {
    sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Approval link cannot be minted')
    return
  }
  if (err instanceof NoahEsMintRateLimitedError) {
    sendProblem(res, 429, PROBLEM_TYPES.badRequest, 'Too many requests')
    return
  }
  if (err instanceof NoahEsUpstreamError || err instanceof PlaintextTooLargeError) {
    sendProblem(res, 502, PROBLEM_TYPES.upstreamError, 'NOAH ES status could not be refreshed')
    return
  }
  sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Request failed')
}

export function createNoahEsPublicRouterHandlers(
  service: NoahEsConnectionService,
  writeAudit: (req: Request, event: NoahEsAuditEvent) => Promise<void>,
) {
  const audit =
    (req: Request): NoahEsAuditFn =>
    async (event) => {
      await writeAudit(req, event)
    }
  return {
    landing: async (req: Request, res: Response): Promise<void> => {
      try {
        const token = typeof req.params.token === 'string' ? req.params.token : ''
        const result = await service.landing(token, req.ip ?? '0.0.0.0')
        if (!result.ok) {
          sendNoahEsUniformNotFound(res)
          return
        }
        res.setHeader('Referrer-Policy', 'no-referrer')
        res.json(result.body)
      } catch {
        sendNoahEsUniformNotFound(res)
      }
    },
    continue: async (req: Request, res: Response): Promise<void> => {
      try {
        const token = typeof req.params.token === 'string' ? req.params.token : ''
        const parsed = noahEsContinueBodySchema.safeParse(req.body ?? {})
        const nonce = parsed.success ? parsed.data.nonce : undefined
        const result = await service.continueApproval(token, nonce, req.ip ?? '0.0.0.0', audit(req))
        if (!result.ok) {
          sendNoahEsUniformNotFound(res)
          return
        }
        res.setHeader('Referrer-Policy', 'no-referrer')
        res.redirect(302, result.redirectUrl)
      } catch {
        sendNoahEsUniformNotFound(res)
      }
    },
    callback: async (req: Request, res: Response): Promise<void> => {
      try {
        const captured = (req as Request & { noahEsOidc?: { code?: string; state?: string } })
          .noahEsOidc
        const result = await service.oidcCallback(captured?.code, captured?.state, audit(req))
        if (!result.ok) {
          sendNoahEsUniformNotFound(res)
          return
        }
        res.setHeader('Referrer-Policy', 'no-referrer')
        res.redirect(302, result.redirectUrl)
      } catch {
        sendNoahEsUniformNotFound(res)
      }
    },
  }
}

export async function writeNoahEsPublicAudit(
  dataSource: DataSource,
  req: Request,
  event: NoahEsAuditEvent,
): Promise<void> {
  const path = req.path.includes('callback')
    ? '/noah-es/oidc/callback'
    : '/noah-es/approve/[redacted]'
  await appendAuditEvent(dataSource, {
    action: event.action,
    actorUserId: null,
    actorOrgId: event.actorOrgId,
    effectiveOrgId: event.actorOrgId,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    details: { requestSlug: event.requestSlug, outcome: event.outcome },
    ipAddress: clientIpFromRequest(req),
    requestPath: path,
    requestMethod: req.method,
    userAgent:
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 512)
        : null,
  })
}
