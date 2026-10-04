import type { Request, Response } from 'express'
import { noahEsStartBodySchema } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { sendIngestLaunchProblem } from './ingestLaunchProblem'
import { IngestAcceptingClosedError, OrgIngestBusyError } from '../services/cdr/ingestRunRegistry'
import { PlaintextTooLargeError } from '../services/crypto/EncryptedFieldService'
import {
  NoahEsClientCredentialsRejected,
  NoahEsUpstreamError,
} from '../services/noahEs/NoahEsApiClient'
import type { NoahEsHarvestService } from '../services/noahEs/NoahEsHarvestService'
import { NoahEsClientSecretInvalid } from '../services/noahEs/NoahEsPlatformSecret'
import {
  NoahEsHimsaRejectedError,
  NoahEsInvalidTenantError,
  NoahEsNoTenantError,
  NoahEsNotConnectedError,
  NoahEsNotPracticeError,
  NoahEsOrgNotFoundError,
  NoahEsSubmitIncompleteError,
  NoahEsSubmitRateLimitedError,
  NoahEsSystemTokenRejectedError,
  NoahEsTenantConflictError,
  type NoahEsAuditFn,
  type NoahEsConnectionService,
} from '../services/noahEs/noahEsConnectionService'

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
        details: {
          requestSlug: event.requestSlug,
          outcome: event.outcome,
          ...(event.tenantId != null ? { tenantId: event.tenantId } : {}),
          ...(event.list != null ? { list: event.list } : {}),
          ...(event.detail != null ? { detail: event.detail } : {}),
        },
      },
      req.principal,
    )
  }
}

export function createNoahEsOperatorController(
  service: NoahEsConnectionService,
  harvest?: NoahEsHarvestService,
) {
  return {
    get: async (req: Request, res: Response): Promise<void> => {
      try {
        const dto = await service.getOperatorStatus(paramSlug(req), operatorAudit(req))
        if (harvest != null) {
          dto.latestHarvest = await harvest.latestSummary(paramSlug(req))
          const backlog = await harvest.eventBacklog(paramSlug(req))
          dto.eventIngest = { ...dto.eventIngest, ...backlog }
        }
        res.json(dto)
      } catch (err) {
        sendOperatorError(res, err)
      }
    },
    harvest: async (req: Request, res: Response): Promise<void> => {
      try {
        if (harvest == null) {
          sendProblem(res, 500, PROBLEM_TYPES.internalError, 'NOAH ES harvest is not configured')
          return
        }
        const actorUserId = req.principal?.homeUserId
        if (actorUserId == null) {
          sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
          return
        }
        const started = await harvest.start(paramSlug(req), actorUserId)
        res.status(202).json({ runSlug: started.runSlug })
      } catch (err) {
        if (err instanceof NoahEsClientCredentialsRejected) {
          sendProblem(res, 502, PROBLEM_TYPES.badRequest, 'HIMSA rejected the app credentials.')
          return
        }
        if (err instanceof NoahEsNotConnectedError) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, 'The practice is not connected.')
          return
        }
        if (err instanceof OrgIngestBusyError || err instanceof IngestAcceptingClosedError) {
          sendIngestLaunchProblem(res, err, 'NOAH ES harvest failed')
          return
        }
        sendOperatorError(res, err)
      }
    },
    start: async (req: Request, res: Response): Promise<void> => {
      try {
        const actorUserId = req.principal?.homeUserId
        if (actorUserId == null) {
          sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
          return
        }
        const parsed = noahEsStartBodySchema.safeParse(req.body ?? {})
        const tenantId = parsed.success ? parsed.data.tenantId : ''
        const dto = await service.start(paramSlug(req), actorUserId, tenantId, operatorAudit(req))
        res.status(200).json(dto)
      } catch (err) {
        sendOperatorError(res, err)
      }
    },
    update: async (req: Request, res: Response): Promise<void> => {
      try {
        const actorUserId = req.principal?.homeUserId
        if (actorUserId == null) {
          sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
          return
        }
        const dto = await service.update(paramSlug(req), actorUserId, operatorAudit(req))
        res.status(200).json(dto)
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
  if (err instanceof NoahEsNoTenantError) {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.badRequest,
      'Start the connection before updating the request.',
    )
    return
  }
  if (err instanceof NoahEsInvalidTenantError) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Enter the tenant ID from Noah ES. It looks like a GUID.',
    )
    return
  }
  if (err instanceof NoahEsTenantConflictError) {
    res.status(409).json(err.connection)
    return
  }
  if (err instanceof NoahEsSubmitRateLimitedError) {
    sendProblem(res, 429, PROBLEM_TYPES.badRequest, 'Too many requests')
    return
  }
  if (err instanceof NoahEsHimsaRejectedError) {
    sendProblem(
      res,
      502,
      PROBLEM_TYPES.upstreamError,
      "We couldn't start the connection. Check the tenant ID and try again.",
    )
    return
  }
  if (err instanceof NoahEsSystemTokenRejectedError) {
    sendProblem(res, 502, PROBLEM_TYPES.upstreamError, 'HIMSA rejected the app credentials.')
    return
  }
  if (err instanceof NoahEsClientSecretInvalid) {
    sendProblem(
      res,
      500,
      PROBLEM_TYPES.internalError,
      'NOAH ES app credentials are not set up',
      'The HIMSA client secret for this NOAH ES target is missing or is for a different target. Quiver did not contact HIMSA.',
    )
    return
  }
  if (err instanceof NoahEsSubmitIncompleteError) {
    sendProblem(
      res,
      502,
      PROBLEM_TYPES.upstreamError,
      'NOAH ES did not finish the request',
      `Submit ${err.tenantId} again.`,
    )
    return
  }
  if (err instanceof NoahEsUpstreamError || err instanceof PlaintextTooLargeError) {
    sendProblem(res, 502, PROBLEM_TYPES.upstreamError, 'NOAH ES status could not be refreshed')
    return
  }
  sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Request failed')
}
