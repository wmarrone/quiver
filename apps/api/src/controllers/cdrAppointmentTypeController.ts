import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { patchCdrAppointmentTypeMappingRequestSchema } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendInternalProblem, sendProblem } from '../middleware/problemJson'
import { parseBody } from '../util/zodBody'
import { requireSlugParam } from '../util/resourceSlug'
import { assertUnrestrictedNonclinical } from '../services/authz/resolveNonclinicalScope'
import { assertOperationalWriteAllowed } from '../services/authz/investorOriginWrite'
import { requireAuditLog } from '../services/audit/requireAuditLog'
import { createCdrAppointmentTypeMappingService } from '../services/cdr/cdrAppointmentTypeMappingService'
import { enqueueVcpPrecompute } from '../services/workQueue/scheduledWorkQueue'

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
      if (!assertOperationalWriteAllowed(p, res)) return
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

      const before = {
        quiverAppointmentTypeKey: existing.quiverAppointmentTypeKey,
        payerChannel: existing.payerChannel,
      }
      const nextKey =
        parsed.value.quiverAppointmentTypeKey !== undefined
          ? parsed.value.quiverAppointmentTypeKey
          : existing.quiverAppointmentTypeKey
      const nextChannel =
        parsed.value.payerChannel !== undefined ? parsed.value.payerChannel : existing.payerChannel
      const changed =
        nextKey !== before.quiverAppointmentTypeKey || nextChannel !== before.payerChannel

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
              before,
              after: {
                quiverAppointmentTypeKey: nextKey,
                payerChannel: nextChannel,
              },
            },
          },
          p,
        )
      } catch {
        sendInternalProblem(res, 'Appointment type update failed.')
        return
      }

      const updated = await service.applyMapping(existing, parsed.value)
      if (changed) {
        try {
          const enqueued = await enqueueVcpPrecompute(dataSource, {
            orgId: p.effectiveOrgId,
            origin: 'mapping-change',
            requestedByUserId: p.homeUserId,
            actingAsUserId: p.actingAsUserId,
            recordJobAudit: false,
          })
          await req.audit?.log(
            {
              action: 'scheduled_work.enqueue',
              resourceType: 'scheduled_work_item',
              resourceId: p.effectiveOrgId,
              details: {
                kind: 'vcp.precompute',
                slug: enqueued.slug,
                attempt: enqueued.attempt,
              },
            },
            p,
          )
        } catch {
          console.error('[appointment-type-mapping] enqueue_precompute_failed')
        }
      }
      res.json(updated)
    },
  }
}
