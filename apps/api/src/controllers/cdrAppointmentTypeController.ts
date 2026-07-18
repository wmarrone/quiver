import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { patchCdrAppointmentTypeMappingRequestSchema } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBody } from '../util/zodBody'
import { requireSlugParam } from '../util/resourceSlug'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import type { Principal } from '../types/principal'
import { createCdrAppointmentTypeMappingService } from '../services/cdr/cdrAppointmentTypeMappingService'

async function auditMappingUpdate(
  req: Request,
  p: Principal,
  typeSlug: string,
  details: {
    quiverAppointmentTypeKey?: string | null
    payerChannel?: string | null
  },
): Promise<void> {
  const audit = (req as Request & { audit?: AuditLogWriter }).audit
  if (audit == null) {
    return
  }
  await audit.log(
    {
      action: CDR_AUDIT_ACTIONS.appointmentType.update,
      resourceType: 'cdr_appointment_type',
      resourceId: p.userId,
      details: { typeSlug, ...details },
    },
    p,
  )
}

export function createCdrAppointmentTypeController(dataSource: DataSource): {
  listMappings: RequestHandler
  patchMapping: RequestHandler
} {
  const service = createCdrAppointmentTypeMappingService(dataSource)

  return {
    listMappings: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const response = await service.listForOrg(p.effectiveOrgId)
      res.json(response)
    },

    patchMapping: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const typeSlug = requireSlugParam(req, res, 'Appointment type')
      if (typeSlug == null) {
        return
      }

      const parsed = parseBody(req.body, patchCdrAppointmentTypeMappingRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const updated = await service.updateMapping(p.effectiveOrgId, typeSlug, parsed.value)
      if (updated == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Appointment type not found')
        return
      }

      await auditMappingUpdate(req, p, typeSlug, {
        quiverAppointmentTypeKey: parsed.value.quiverAppointmentTypeKey,
        payerChannel: parsed.value.payerChannel,
      })
      res.json(updated)
    },
  }
}
