import type { Request, RequestHandler, Response } from 'express'
import {
  operatorOrgsListQuerySchema,
  operatorUsersSearchQuerySchema,
  securityEventsListQuerySchema,
  securityEventsSummaryQuerySchema,
} from '@quiver/types'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import type { SunoSplitObjectStore } from '../services/cdr/sunoSplit/sunoSplitPorts'
import {
  listOperatorOrgs,
  searchOperatorUsers,
} from '../services/operator/operatorDirectoryService'
import { getOperatorOrgStatus } from '../services/operator/orgStatusService'
import { getPlatformStatus } from '../services/operator/platformStatusService'
import {
  getSecurityEventsSummary,
  listSecurityEvents,
} from '../services/operator/securityEventsService'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'
import { requireSlugParam } from '../util/resourceSlug'
import { parseQuery } from '../util/zodBody'

export type OperatorControllerDeps = {
  dataSource: DataSource
  platformSettings: PlatformSettingsService
  inboundInboxStore?: SunoSplitObjectStore | null
  dbProbe?: () => Promise<boolean>
}

export function createOperatorController(deps: OperatorControllerDeps): {
  status: RequestHandler
  listOrgs: RequestHandler
  orgStatus: RequestHandler
  searchUsers: RequestHandler
  securityEventsSummary: RequestHandler
  securityEventsList: RequestHandler
} {
  return {
    status: async (_req: Request, res: Response) => {
      const payload = await getPlatformStatus({
        dataSource: deps.dataSource,
        platformSettings: deps.platformSettings,
        inboundInboxStore: deps.inboundInboxStore,
        dbProbe: deps.dbProbe,
      })
      res.setHeader('Cache-Control', 'private, no-store')
      res.json(payload)
    },

    listOrgs: async (req: Request, res: Response) => {
      const parsed = parseQuery(req.query, operatorOrgsListQuerySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
        return
      }
      const payload = await listOperatorOrgs(deps.dataSource, parsed.value)
      res.json(payload)
    },

    orgStatus: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const payload = await getOperatorOrgStatus(deps.dataSource, deps.platformSettings, slug)
      if (payload == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      res.setHeader('Cache-Control', 'private, no-store')
      res.json(payload)
    },

    searchUsers: async (req: Request, res: Response) => {
      const parsed = parseQuery(req.query, operatorUsersSearchQuerySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
        return
      }
      const payload = await searchOperatorUsers(deps.dataSource, parsed.value)
      res.json(payload)
    },

    securityEventsSummary: async (req: Request, res: Response) => {
      const parsed = parseQuery(req.query, securityEventsSummaryQuerySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
        return
      }
      const payload = await getSecurityEventsSummary(deps.dataSource, parsed.value.window)
      res.setHeader('Cache-Control', 'private, no-store')
      res.json(payload)
    },

    securityEventsList: async (req: Request, res: Response) => {
      const parsed = parseQuery(req.query, securityEventsListQuerySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
        return
      }
      const from = parsed.value.from != null ? new Date(parsed.value.from) : undefined
      const to = parsed.value.to != null ? new Date(parsed.value.to) : undefined
      if (from != null && Number.isNaN(from.getTime())) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', 'from must be ISO-8601')
        return
      }
      if (to != null && Number.isNaN(to.getTime())) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', 'to must be ISO-8601')
        return
      }
      const payload = await listSecurityEvents(deps.dataSource, {
        action: parsed.value.action,
        orgSlug: parsed.value.orgSlug,
        actorUserSlug: parsed.value.actorUserSlug,
        via: parsed.value.via,
        from,
        to,
        cursor: parsed.value.cursor,
        limit: parsed.value.limit,
      })
      res.setHeader('Cache-Control', 'private, no-store')
      res.json(payload)
    },
  }
}
