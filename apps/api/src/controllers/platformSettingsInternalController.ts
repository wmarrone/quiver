import type { Request, RequestHandler, Response } from 'express'
import { putPlatformSettingsRequestSchema } from '@quiver/types'
import { PLATFORM_SETTINGS_AUDIT_ACTIONS } from '../audit/platformSettingsAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'
import { parseBody } from '../util/zodBody'

export type PlatformSettingsInternalControllerDeps = {
  platformSettings: PlatformSettingsService
}

export function createPlatformSettingsInternalController(
  deps: PlatformSettingsInternalControllerDeps,
): {
  get: RequestHandler
  put: RequestHandler
  clear: RequestHandler
} {
  return {
    get: async (_req: Request, res: Response) => {
      const body = await deps.platformSettings.getEffective()
      res.status(200).json(body)
    },

    put: async (req: Request, res: Response) => {
      const parsed = parseBody(req.body, putPlatformSettingsRequestSchema, {})
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const { changes, envOverriddenKeys } = await deps.platformSettings.replaceAll(parsed.value)
      const audit = req.audit
      const p = req.principal
      if (audit && p != null) {
        await audit.log(
          {
            action: PLATFORM_SETTINGS_AUDIT_ACTIONS.updated,
            resourceType: 'platform_setting',
            resourceId: 0,
            details: {
              mode: 'replace',
              changes,
              envOverriddenKeys,
            },
          },
          p,
        )
      }
      res.status(204).send()
    },

    clear: async (req: Request, res: Response) => {
      const { changes, envOverriddenKeys } = await deps.platformSettings.clearAll()
      const audit = req.audit
      const p = req.principal
      if (audit && p != null) {
        await audit.log(
          {
            action: PLATFORM_SETTINGS_AUDIT_ACTIONS.cleared,
            resourceType: 'platform_setting',
            resourceId: 0,
            details: {
              mode: 'clear',
              changes,
              envOverriddenKeys,
            },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
