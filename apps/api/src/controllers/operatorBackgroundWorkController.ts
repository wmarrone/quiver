import type { Request, RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { In, IsNull } from 'typeorm'
import {
  isPracticeOrgTypeCode,
  operatorPlannerSnapshotEnqueueRequestSchema,
  operatorVisitDateEnqueueRequestSchema,
  type OperatorBackgroundWorkListResponse,
  type OperatorPracticeLocationsResponse,
  type OperatorVisitDateEnqueueRequest,
} from '@quiver/types'
import { Location } from '../entities/Location'
import { Org } from '../entities/Org'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import type { Principal } from '../types/principal'
import { enqueueScheduledWork, listOperatorBackgroundWork } from '../services/workQueue/scheduledWorkQueue'

async function findPractice(dataSource: DataSource, orgSlug: string): Promise<Org | null> {
  const slug = orgSlug.trim()
  if (slug.length === 0) return null
  const org = await dataSource.getRepository(Org).findOne({
    where: { slug, deactivatedAt: IsNull() },
  })
  if (org == null || !isPracticeOrgTypeCode(org.type)) return null
  return org
}

function readOrgSlugQuery(req: Request): string {
  const raw = req.query.orgSlug
  return typeof raw === 'string' ? raw : ''
}

export function createOperatorBackgroundWorkController(dataSource: DataSource): {
  list: RequestHandler
  listLocations: RequestHandler
  enqueueSnapshot: RequestHandler
  enqueueVisitDates: RequestHandler
} {
  async function logEnqueue(
    req: Request,
    principal: Principal,
    orgId: number,
    item: { kind: string; slug: string; attempt: number },
    extra: Record<string, unknown>,
  ): Promise<void> {
    await req.audit?.log(
      {
        action: 'scheduled_work.enqueue',
        resourceType: 'scheduled_work_item',
        resourceId: orgId,
        details: { kind: item.kind, slug: item.slug, attempt: item.attempt, ...extra },
      },
      principal,
    )
  }

  return {
    list: async (_req, res) => {
      const items = await listOperatorBackgroundWork(dataSource)
      const body: OperatorBackgroundWorkListResponse = { items }
      res.json(body)
    },

    listLocations: async (req, res) => {
      const org = await findPractice(dataSource, readOrgSlugQuery(req))
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Practice not found')
        return
      }
      const rows = await dataSource.getRepository(Location).find({
        where: { orgId: org.id, deactivatedAt: IsNull() },
        select: ['slug', 'name'],
        order: { name: 'ASC' },
      })
      const body: OperatorPracticeLocationsResponse = {
        locations: rows.map((row) => ({ slug: row.slug, name: row.name })),
      }
      res.json(body)
    },

    enqueueSnapshot: async (req, res) => {
      const principal = req.principal
      if (principal == null) return
      const parsed = operatorPlannerSnapshotEnqueueRequestSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.validationFailed, 'Invalid request')
        return
      }
      const org = await findPractice(dataSource, parsed.data.orgSlug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Practice not found')
        return
      }
      const item = await enqueueScheduledWork(dataSource, {
        orgId: org.id,
        kind: 'vcp.precompute',
        payload: {},
        requestedByUserId: principal.userId,
        recordJobAudit: false,
      })
      await logEnqueue(req, principal, org.id, item, {})
      res.status(202).json(item)
    },

    enqueueVisitDates: async (req, res) => {
      const principal = req.principal
      if (principal == null) return
      const parsed = operatorVisitDateEnqueueRequestSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.validationFailed, 'Invalid request')
        return
      }
      const body: OperatorVisitDateEnqueueRequest = parsed.data
      const org = await findPractice(dataSource, body.orgSlug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Practice not found')
        return
      }
      if (body.scope === 'locations') {
        const locationSlugs = [...new Set(body.locationSlugs)]
        const found = await dataSource.getRepository(Location).find({
          where: { orgId: org.id, slug: In(locationSlugs), deactivatedAt: IsNull() },
          select: ['slug'],
        })
        if (found.length !== locationSlugs.length) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.validationFailed,
            'Unknown location',
            'Each location must belong to the selected practice.',
          )
          return
        }
        const item = await enqueueScheduledWork(dataSource, {
          orgId: org.id,
          kind: 'vcp.recompute_visit_dates',
          payload: { scope: 'locations', locationSlugs },
          requestedByUserId: principal.userId,
          recordJobAudit: false,
        })
        await logEnqueue(req, principal, org.id, item, { scope: 'locations', locationSlugs })
        res.status(202).json(item)
        return
      }
      const item = await enqueueScheduledWork(dataSource, {
        orgId: org.id,
        kind: 'vcp.recompute_visit_dates',
        payload: { scope: 'org' },
        requestedByUserId: principal.userId,
        recordJobAudit: false,
      })
      await logEnqueue(req, principal, org.id, item, { scope: 'org' })
      res.status(202).json(item)
    },
  }
}
