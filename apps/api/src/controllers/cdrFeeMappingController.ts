import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { putCdrFeeMappingRequestSchema } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendInternalProblem, sendProblem } from '../middleware/problemJson'
import { parseBody } from '../util/zodBody'
import { assertUnrestrictedNonclinical } from '../services/authz/resolveNonclinicalScope'
import { assertOperationalWriteAllowed } from '../services/authz/investorOriginWrite'
import {
  buildAuditLogRowFromHttpRequest,
  insertAuditLogRowTx,
} from '../services/audit/AuditLogWriter'
import { createCdrFeeMappingService } from '../services/cdr/cdrFeeMappingService'
import { bumpRevision } from '../services/vcp/concessionMappingRevision'
import { enqueueVcpPrecompute } from '../services/workQueue/scheduledWorkQueue'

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
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      if (!assertOperationalWriteAllowed(p, res)) return

      const parsed = parseBody(req.body, putCdrFeeMappingRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      try {
        const result = await dataSource.transaction(async (em) => {
          const written = await service.upsertMappingTx(em, p.effectiveOrgId, parsed.value)
          if (written == null) {
            return { invalid: true as const }
          }
          if (written.unchanged) {
            return {
              invalid: false as const,
              unchanged: true as const,
              description: written.description,
            }
          }
          const row = buildAuditLogRowFromHttpRequest(
            req,
            {
              action: CDR_AUDIT_ACTIONS.feeMapping.update,
              resourceType: 'cdr_fee_mapping',
              resourceId: written.id,
              details: {
                description: written.description,
                feeRole: written.newFeeRole,
                before: { feeRole: written.oldFeeRole },
                after: { feeRole: written.newFeeRole },
              },
            },
            p,
          )
          await insertAuditLogRowTx(em, row)
          await bumpRevision(em, p.effectiveOrgId)
          const enqueued = await enqueueVcpPrecompute(em, {
            orgId: p.effectiveOrgId,
            origin: 'mapping-change',
            requestedByUserId: p.homeUserId,
            actingAsUserId: p.actingAsUserId,
            recordJobAudit: false,
          })
          return {
            invalid: false as const,
            unchanged: false as const,
            description: written.description,
            enqueued,
          }
        })

        if (result.invalid) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid description')
          return
        }
        if (!result.unchanged) {
          try {
            await req.audit?.log(
              {
                action: 'scheduled_work.enqueue',
                resourceType: 'scheduled_work_item',
                resourceId: p.effectiveOrgId,
                details: {
                  kind: 'vcp.precompute',
                  slug: result.enqueued.slug,
                  attempt: result.enqueued.attempt,
                },
              },
              p,
            )
          } catch {
            console.error('[fee-mapping] post_commit_audit_failed')
          }
        }
        const updated = await service.getRowForDescription(p.effectiveOrgId, result.description)
        res.json(updated)
      } catch {
        console.error('[fee-mapping] write_failed')
        sendInternalProblem(res, 'Fee mapping update failed.')
      }
    },
  }
}
