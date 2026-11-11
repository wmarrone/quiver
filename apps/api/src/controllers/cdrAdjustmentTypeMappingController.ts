import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { putCdrAdjustmentTypeMappingRequestSchema, type AdjustmentTypeRole } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendInternalProblem, sendProblem } from '../middleware/problemJson'
import { parseBody } from '../util/zodBody'
import { requireSlugParam } from '../util/resourceSlug'
import { assertUnrestrictedNonclinical } from '../services/authz/resolveNonclinicalScope'
import {
  assertOperationalWriteAllowed,
  operationalWriteAllowed,
} from '../services/authz/investorOriginWrite'
import { AuditUnavailableError, requireAuditLog } from '../services/audit/requireAuditLog'
import {
  buildAuditLogRowFromHttpRequest,
  insertAuditLogRowTx,
} from '../services/audit/AuditLogWriter'
import { createCdrAdjustmentTypeMappingService } from '../services/cdr/cdrAdjustmentTypeMappingService'
import { bumpRevision, reconcileOrg } from '../services/vcp/concessionMappingRevision'
import { enqueueVcpPrecompute } from '../services/workQueue/scheduledWorkQueue'

const NOT_FOUND = 'Adjustment type mapping not found'

function examplesAllowed(req: Request): boolean {
  const p = req.principal
  if (p == null) return false
  if (p.canAccessPhi !== true) return false
  if (p.authn?.method === 'assistant_bearer') return false
  return operationalWriteAllowed(p)
}

export function createCdrAdjustmentTypeMappingController(dataSource: DataSource): {
  listMappings: RequestHandler
  putMapping: RequestHandler
  deleteMapping: RequestHandler
} {
  const service = createCdrAdjustmentTypeMappingService(dataSource)

  return {
    listMappings: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const includeExamples = examplesAllowed(req) && req.query.examples !== '0'
      try {
        const response = await service.listForOrg(p.effectiveOrgId, { includeExamples })
        if (includeExamples) {
          const examplesReturned = response.rows.filter((row) => row.example != null).length
          if (examplesReturned > 0) {
            try {
              await requireAuditLog(
                req,
                {
                  action: CDR_AUDIT_ACTIONS.adjustmentTypeMapping.sampleRead,
                  resourceType: 'org',
                  resourceId: p.effectiveOrgId,
                  details: { typeCount: response.rows.length, examplesReturned },
                },
                p,
              )
            } catch (err) {
              if (err instanceof AuditUnavailableError) {
                res.setHeader('Cache-Control', 'private, no-store')
                res.json({
                  ...response,
                  rows: response.rows.map((row) => ({ ...row, example: null })),
                })
                return
              }
              throw err
            }
          }
        }
        res.setHeader('Cache-Control', 'private, no-store')
        res.json(response)
      } catch (err) {
        if (err instanceof AuditUnavailableError) {
          console.error('[adjustment-type-mapping] audit_unavailable')
        } else {
          console.error('[adjustment-type-mapping] list_failed')
        }
        sendInternalProblem(res, 'Adjustment type mapping list failed.')
      }
    },

    putMapping: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      if (!assertOperationalWriteAllowed(p, res)) return
      const parsed = parseBody(req.body, putCdrAdjustmentTypeMappingRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request')
        return
      }
      await writeMapping(req, res, dataSource, service, {
        adjustmentType: parsed.value.adjustmentType,
        role: parsed.value.role as AdjustmentTypeRole,
      })
    },

    deleteMapping: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      if (!assertOperationalWriteAllowed(p, res)) return
      const slug = requireSlugParam(req, res, 'Adjustment type mapping')
      if (slug == null) return
      const existing = await service.findForOrg(p.effectiveOrgId, slug)
      if (existing == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, NOT_FOUND)
        return
      }
      await writeMapping(req, res, dataSource, service, { slug })
    },
  }
}

async function sendMappingList(
  res: Response,
  service: ReturnType<typeof createCdrAdjustmentTypeMappingService>,
  orgId: number,
): Promise<void> {
  try {
    const list = await service.listForOrg(orgId, { includeExamples: false })
    res.setHeader('Cache-Control', 'private, no-store')
    res.json(list)
  } catch {
    console.error('[adjustment-type-mapping] post_commit_failed')
    if (!res.headersSent) {
      res.status(200).json({
        rows: [],
        mappedCount: 0,
        totalCount: 0,
        unmappedCount: 0,
        unmappedAmountCents: 0,
        noTypeCount: 0,
        noTypeAmountCents: 0,
        otherTypeCount: 0,
        currentRevision: 0,
        recomputedRevision: 0,
        listUnavailable: true,
      })
    }
  }
}

async function writeMapping(
  req: Request,
  res: Response,
  dataSource: DataSource,
  service: ReturnType<typeof createCdrAdjustmentTypeMappingService>,
  change: { adjustmentType: string; role: AdjustmentTypeRole } | { slug: string },
): Promise<void> {
  const p = req.principal
  if (p == null) return
  try {
    const queued = await dataSource.transaction(async (em) => {
      const written =
        'slug' in change
          ? await service.remove(em, p.effectiveOrgId, change.slug)
          : await service.upsert(em, p.effectiveOrgId, change)
      if (written == null) {
        return { missing: true as const }
      }
      if (written === 'outside') {
        return { outside: true as const }
      }
      if (written === 'unchanged') {
        return { unchanged: true as const }
      }
      const action = written.created
        ? CDR_AUDIT_ACTIONS.adjustmentTypeMapping.create
        : written.newRole == null
          ? CDR_AUDIT_ACTIONS.adjustmentTypeMapping.delete
          : CDR_AUDIT_ACTIONS.adjustmentTypeMapping.update
      const row = buildAuditLogRowFromHttpRequest(
        req,
        {
          action,
          resourceType: 'cdr_adjustment_type_mapping',
          resourceId: written.id,
          details: {
            adjustmentType: written.adjustmentType,
            oldRole: written.oldRole,
            newRole: written.newRole,
          },
        },
        p,
      )
      const details = { ...(row.details as Record<string, unknown>) }
      delete details.requestId
      await insertAuditLogRowTx(em, { ...row, details: details as typeof row.details })
      await bumpRevision(em, p.effectiveOrgId)
      const enqueued = await enqueueVcpPrecompute(em, {
        orgId: p.effectiveOrgId,
        origin: 'concession-mapping',
        requestedByUserId: p.homeUserId,
        actingAsUserId: p.actingAsUserId,
        recordJobAudit: false,
      })
      return { missing: false as const, outside: false as const, enqueued }
    })
    if ('missing' in queued && queued.missing) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, NOT_FOUND)
      return
    }
    if ('outside' in queued && queued.outside) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid adjustment type')
      return
    }
    if ('unchanged' in queued && queued.unchanged) {
      await sendMappingList(res, service, p.effectiveOrgId)
      return
    }
    if (!('enqueued' in queued)) return
    try {
      await req.audit?.log(
        {
          action: 'scheduled_work.enqueue',
          resourceType: 'scheduled_work_item',
          resourceId: p.effectiveOrgId,
          details: {
            kind: 'vcp.precompute',
            slug: queued.enqueued.slug,
            attempt: queued.enqueued.attempt,
          },
        },
        p,
      )
      await reconcileOrg(dataSource, p.effectiveOrgId, {
        origin: 'concession-mapping',
        requestedByUserId: p.homeUserId,
        actingAsUserId: p.actingAsUserId,
      })
    } catch {
      console.error('[adjustment-type-mapping] post_commit_failed')
    }
    await sendMappingList(res, service, p.effectiveOrgId)
  } catch (err) {
    console.error(
      `[adjustment-type-mapping] ${err instanceof AuditUnavailableError ? 'audit_unavailable' : 'write_failed'}`,
    )
    sendInternalProblem(res, 'Adjustment type mapping update failed.')
  }
}
