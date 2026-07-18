import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { putCdrFeeMappingRequestSchema } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBody } from '../util/zodBody'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import type { Principal } from '../types/principal'
import { createCdrFeeMappingService } from '../services/cdr/cdrFeeMappingService'

async function auditFeeMappingUpdate(
  req: Request,
  p: Principal,
  details: { description: string; feeRole: string | null },
): Promise<void> {
  const audit = (req as Request & { audit?: AuditLogWriter }).audit
  if (audit == null) {
    return
  }
  await audit.log(
    {
      action: CDR_AUDIT_ACTIONS.feeMapping.update,
      resourceType: 'cdr_fee_mapping',
      resourceId: p.userId,
      details,
    },
    p,
  )
}

export function createCdrFeeMappingController(dataSource: DataSource): {
  listMappings: RequestHandler
  putMapping: RequestHandler
} {
  const service = createCdrFeeMappingService(dataSource)

  return {
    listMappings: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const response = await service.listForOrg(p.effectiveOrgId)
      res.json(response)
    },

    putMapping: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }

      const parsed = parseBody(req.body, putCdrFeeMappingRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const updated = await service.upsertMapping(p.effectiveOrgId, parsed.value)
      if (updated == null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid description')
        return
      }

      await auditFeeMappingUpdate(req, p, {
        description: parsed.value.description,
        feeRole: parsed.value.feeRole,
      })
      res.json(updated)
    },
  }
}
