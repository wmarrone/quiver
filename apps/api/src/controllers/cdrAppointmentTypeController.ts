import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { patchCdrAppointmentTypeMappingRequestSchema } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBody } from '../util/zodBody'
import { requireSlugParam } from '../util/resourceSlug'
import { assertUnrestrictedNonclinical } from '../services/authz/resolveNonclinicalScope'
import { requireAuditLog } from '../services/audit/requireAuditLog'
import { createCdrAppointmentTypeMappingService } from '../services/cdr/cdrAppointmentTypeMappingService'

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
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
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

      const existing = await service.findActiveForOrg(p.effectiveOrgId, typeSlug)
      if (existing == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Appointment type not found')
        return
      }

      try {
        await requireAuditLog(
          req,
          {
            action: CDR_AUDIT_ACTIONS.appointmentType.update,
            resourceType: 'cdr_appointment_type',
            resourceId: existing.id,
            details: {
              typeSlug,
              quiverAppointmentTypeKey: parsed.value.quiverAppointmentTypeKey,
              payerChannel: parsed.value.payerChannel,
            },
          },
          p,
        )
      } catch (err) {
        if (err instanceof Error) {
          sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Appointment type update failed.')
          return
        }
        throw err
      }

      const updated = await service.applyMapping(existing, parsed.value)
      res.json(updated)
    },
  }
}
