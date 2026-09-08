import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { putSageExportAllowlistRequestSchema } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { createSageExportAllowlistService } from '../services/cdr/sagePublish/sageExportAllowlistService'
import { parseBody } from '../util/zodBody'

export function createSageExportAllowlistController(dataSource: DataSource): {
  list: RequestHandler
  replace: RequestHandler
  listPublishes: RequestHandler
} {
  const service = createSageExportAllowlistService(dataSource)

  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const response = await service.list()
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.sageExportAllowlist.list,
            resourceType: 'sage_export_allowlist',
            resourceId: 0,
            details: { count: response.entries.length, orgSlugs: response.entries.map((e) => e.orgSlug) },
          },
          p,
        )
      }
      res.json(response)
    },

    replace: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const parsed = parseBody(req.body, putSageExportAllowlistRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const response = await service.replace(parsed.value.orgSlugs, p.userId)
        if (req.audit != null) {
          await req.audit.log(
            {
              action: CDR_AUDIT_ACTIONS.sageExportAllowlist.replace,
              resourceType: 'sage_export_allowlist',
              resourceId: 0,
              details: {
                count: response.entries.length,
                orgSlugs: response.entries.map((e) => e.orgSlug),
              },
            },
            p,
          )
        }
        res.json(response)
      } catch (err) {
        if (err instanceof Error && err.name === 'SageAllowlistUnknownSlug') {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Unknown org slug', err.message)
          return
        }
        throw err
      }
    },

    listPublishes: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const response = await service.listPublishes()
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.sageExportPublish.list,
            resourceType: 'sage_export_publish',
            resourceId: 0,
            details: {
              count: response.publishes.length,
              slugs: [...new Set(response.publishes.map((row) => row.slug))].sort(),
            },
          },
          p,
        )
      }
      res.json(response)
    },
  }
}
