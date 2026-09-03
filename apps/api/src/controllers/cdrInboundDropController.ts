import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { createCdrInboundDropService } from '../services/cdr/cdrInboundDropService'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'

export function createCdrInboundDropController(
  dataSource: DataSource,
  platformSettings: PlatformSettingsService,
): {
  list: RequestHandler
} {
  const service = createCdrInboundDropService(dataSource, platformSettings)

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
            },
          },
          p,
        )
      }
      res.json(response)
    },
  }
}
