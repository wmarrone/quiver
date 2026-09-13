import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { cdrInboundDropsResponseSchema } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { createCdrInboundDropService } from '../services/cdr/cdrInboundDropService'
import {
  createCdrInboundInboxService,
  tryCreateInboundInboxStore,
} from '../services/cdr/cdrInboundInboxService'
import type { SunoSplitObjectStore } from '../services/cdr/sunoSplit/sunoSplitPorts'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'

export function createCdrInboundDropController(
  dataSource: DataSource,
  platformSettings: PlatformSettingsService,
  inboxStore?: SunoSplitObjectStore | null,
): {
  list: RequestHandler
  listInbox: RequestHandler
} {
  const service = createCdrInboundDropService(dataSource, platformSettings)
  const inbox = createCdrInboundInboxService(
    inboxStore === undefined ? tryCreateInboundInboxStore() : inboxStore,
  )

  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const response = await service.listDrops()
      if (req.audit != null) {
        const practiceIds = [
          ...new Set(response.drops.flatMap((d) => d.files.map((f) => f.sunoPracticeId))),
        ]
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.inboundDrop.list,
            resourceType: 'cdr_inbound_drop',
            resourceId: 0,
            details: {
              dropSlugs: response.drops.map((d) => d.slug),
              practiceIds,
              count: response.drops.length,
              truncated: response.truncated,
              listedCount: response.listedCount,
            },
          },
          p,
        )
      }
      const parsed = cdrInboundDropsResponseSchema.safeParse(response)
      if (!parsed.success) {
        // Paths/codes only — issue messages can echo mapped fields (keys, practice ids).
        console.error('[cdr-inbound-drops] schema drift', {
          issueCount: parsed.error.issues.length,
          paths: parsed.error.issues.map((i) => i.path.join('.')),
          codes: parsed.error.issues.map((i) => i.code),
        })
        sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Inbound drop list failed validation')
        return
      }
      res.json(parsed.data)
    },

    listInbox: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const response = await inbox.listInbox()
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.inboundInbox.list,
            resourceType: 'cdr_inbound_inbox',
            resourceId: 0,
            details: {
              count: response.objects.length,
              truncated: response.truncated,
              configured: response.configured,
              keys: response.objects.map((o) => o.key),
            },
          },
          p,
        )
      }
      res.json(response)
    },
  }
}
