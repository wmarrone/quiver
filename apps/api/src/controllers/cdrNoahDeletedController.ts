import type { Request, Response } from 'express'
import {
  NOAH_DELETED_LIST_MAX_PAGE_SIZE,
  noahDeletedListQuerySchema,
  type NoahDeletedChartResponse,
  type NoahDeletedListItem,
  type NoahDeletedListResponse,
} from '@quiver/types'
import { CdrPatient } from '../entities/CdrPatient'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  isGrantedInAccess,
  resolveEffectiveFeatures,
} from '../services/featureAccess/resolveEffectiveFeatures'
import { listNoahDeletedRows, type NoahDeletedRow } from '../services/cdr/noahDeletedRead'
import type { MountCdrRoutesDeps } from '../routes/cdr'

function toChartItem(row: NoahDeletedRow): NoahDeletedChartResponse['items'][number] | null {
  if (row.kind === 'deleted_patient') return null
  if (row.kind === 'deleted_action') {
    return {
      kind: 'deleted_action',
      patientSlug: row.patientSlug,
      measureSlug: row.measureSlug,
      removedAt: row.occurredAt,
      occurredAt: row.occurredAt,
      occurredAtSource: row.occurredAtSource,
    }
  }
  if (row.survivorPatientSlug == null) return null
  return {
    kind: 'merged_alias',
    patientSlug: row.patientSlug,
    survivorPatientSlug: row.survivorPatientSlug,
    mergedAt: row.occurredAt,
    occurredAt: row.occurredAt,
    occurredAtSource: row.occurredAtSource,
  }
}

function toItem(row: NoahDeletedRow): NoahDeletedListItem | null {
  if (row.kind === 'deleted_patient') {
    return {
      kind: 'deleted_patient',
      patientSlug: row.patientSlug,
      noahOnly: row.noahOnly,
      deletedAt: row.occurredAt,
      occurredAt: row.occurredAt,
      occurredAtSource: row.occurredAtSource,
    }
  }
  if (row.kind === 'deleted_action') {
    return {
      kind: 'deleted_action',
      patientSlug: row.patientSlug,
      measureSlug: row.measureSlug,
      removedAt: row.occurredAt,
      occurredAt: row.occurredAt,
      occurredAtSource: row.occurredAtSource,
    }
  }
  if (row.survivorPatientSlug == null) return null
  return {
    kind: 'merged_alias',
    patientSlug: row.patientSlug,
    survivorPatientSlug: row.survivorPatientSlug,
    mergedAt: row.occurredAt,
    occurredAt: row.occurredAt,
    occurredAtSource: row.occurredAtSource,
  }
}

export function createCdrNoahDeletedController(deps: MountCdrRoutesDeps) {
  const { dataSource } = deps

  async function granted(req: Request, res: Response): Promise<boolean> {
    const principal = req.principal
    if (principal == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return false
    }
    const access = await resolveEffectiveFeatures(dataSource, principal)
    if (!isGrantedInAccess(access, 'cdr.noah-deleted.read')) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return false
    }
    return true
  }

  return {
    list: async (req: Request, res: Response) => {
      if (!(await granted(req, res))) return
      const principal = req.principal
      if (principal == null) return
      const parsed = noahDeletedListQuerySchema.safeParse({
        page: req.query.page,
        pageSize: req.query.pageSize,
      })
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid page')
        return
      }
      const { page, pageSize } = parsed.data
      const offset = (page - 1) * pageSize
      const listed = await listNoahDeletedRows(dataSource, {
        orgId: principal.effectiveOrgId,
        offset,
        limit: pageSize,
      })
      const items = listed.rows.flatMap((row) => {
        const item = toItem(row)
        return item == null ? [] : [item]
      })
      if (req.audit != null) {
        await req.audit.log(
          {
            action: 'noah_es_deleted.read',
            resourceType: 'cdr_patient',
            resourceId: null,
            details: { view: 'practice_list', page, pageSize },
          },
          principal,
        )
      }
      const body: NoahDeletedListResponse = { items, page, pageSize, total: listed.total }
      res.json(body)
    },

    chart: async (req: Request, res: Response) => {
      if (!(await granted(req, res))) return
      const principal = req.principal
      if (principal == null) return
      const slug = typeof req.params.patientSlug === 'string' ? req.params.patientSlug : ''
      const patient = await dataSource.getRepository(CdrPatient).findOne({
        where: { slug, orgId: principal.effectiveOrgId },
      })
      if (patient == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient not found')
        return
      }
      const listed = await listNoahDeletedRows(dataSource, {
        orgId: principal.effectiveOrgId,
        offset: 0,
        limit: NOAH_DELETED_LIST_MAX_PAGE_SIZE,
        patientSlug: slug,
      })
      const items = listed.rows.flatMap((row) => {
        const item = toChartItem(row)
        return item == null ? [] : [item]
      })
      if (req.audit != null) {
        await req.audit.log(
          {
            action: 'noah_es_deleted.read',
            resourceType: 'cdr_patient',
            resourceId: patient.id,
            details: { view: 'chart_section' },
          },
          principal,
        )
      }
      const body: NoahDeletedChartResponse = { items }
      res.json(body)
    },
  }
}
