import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import type {
  LocationEhrLinkListResponse,
  LocationMergeResponse,
  LocationMergeRunResponse,
} from '@quiver/types'
import { attachLocationEhrLinkSchema, mergeLocationSchema } from '@quiver/types'
import { LocationEhrLink } from '../entities/LocationEhrLink'
import { Org } from '../entities/Org'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBody } from '../util/zodBody'
import { parseResourceSlugParam, requireSlugParam } from '../util/resourceSlug'
import { IngestAcceptingClosedError, OrgIngestBusyError } from '../services/cdr/ingestRunRegistry'
import { extractRunFatal } from '../services/cdr/ingestionRunSummary'
import {
  LocationEhrLinkConflictError,
  LocationEhrLinkService,
  loadLocationInOrg,
  toLocationEhrLinkResponse,
} from '../services/locations/LocationEhrLinkService'
import {
  loadMergeRun,
  LocationMergeLaunchError,
  LocationMergeService,
} from '../services/locations/LocationMergeService'

function requireNamedSlug(
  req: Request,
  res: Response,
  param: string,
  resourceNoun: string,
): string | null {
  const parsed = parseResourceSlugParam(req.params[param])
  if (parsed === 'invalid') {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid slug',
      `${resourceNoun} slug must be 1–24 alphanumeric characters`,
    )
    return null
  }
  if (parsed == null) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid slug',
      `${resourceNoun} slug is required`,
    )
    return null
  }
  return parsed
}

function sendIngestLaunchProblem(res: Response, e: unknown, fallbackTitle: string): void {
  if (e instanceof OrgIngestBusyError) {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.conflict,
      'Ingest already running',
      'This organization already has an ingest run in progress',
    )
    return
  }
  if (e instanceof IngestAcceptingClosedError) {
    sendProblem(res, 503, PROBLEM_TYPES.internalError, 'Service shutting down', e.message)
    return
  }
  sendProblem(
    res,
    409,
    PROBLEM_TYPES.conflict,
    fallbackTitle,
    e instanceof Error ? e.message : String(e),
  )
}

export function createOrgLocationEhrController(dataSource: DataSource): {
  listLinks: RequestHandler
  attach: RequestHandler
  setCdrPrimary: RequestHandler
  merge: RequestHandler
  getMerge: RequestHandler
} {
  const links = new LocationEhrLinkService(dataSource)
  const merges = new LocationMergeService(dataSource)

  async function loadOrg(slug: string): Promise<Org | null> {
    return dataSource.getRepository(Org).findOne({ where: { slug } })
  }

  return {
    listLinks: async (req: Request, res: Response) => {
      const orgSlug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (orgSlug == null) return
      const org = await loadOrg(orgSlug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const items = await links.listForOrg(org.id)
      const payload: LocationEhrLinkListResponse = { items }
      res.json(payload)
    },

    attach: async (req: Request, res: Response) => {
      const orgSlug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (orgSlug == null) return
      const locationSlug = requireNamedSlug(req, res, 'locationSlug', 'Location')
      if (locationSlug == null) return
      const org = await loadOrg(orgSlug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      if (org.ehrSystem == null) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Organization has no EHR system')
        return
      }
      const location = await loadLocationInOrg(dataSource, org.id, locationSlug)
      if (location == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      const parsed = parseBody(req.body, attachLocationEhrLinkSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        const link = await links.attach({
          org,
          location,
          ehrId: parsed.value.ehrId,
          sourceLocationSlug: parsed.value.sourceLocationSlug,
        })
        await req.audit?.log(
          {
            action: 'LOCATION_EHR_LINK_ATTACHED',
            resourceType: 'location',
            resourceId: location.id,
            details: {
              locationSlug: location.slug,
              linkSlug: link.slug,
              ehrId: link.ehrId,
            },
          },
          req.principal!,
        )
        res.status(201).json(toLocationEhrLinkResponse(link, location.slug))
      } catch (e) {
        if (e instanceof LocationEhrLinkConflictError) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, e.message)
          return
        }
        throw e
      }
    },

    setCdrPrimary: async (req: Request, res: Response) => {
      const orgSlug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (orgSlug == null) return
      const locationSlug = requireNamedSlug(req, res, 'locationSlug', 'Location')
      if (locationSlug == null) return
      const linkSlug = requireNamedSlug(req, res, 'linkSlug', 'EHR link')
      if (linkSlug == null) return
      const org = await loadOrg(orgSlug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const location = await loadLocationInOrg(dataSource, org.id, locationSlug)
      if (location == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      const link = await dataSource.getRepository(LocationEhrLink).findOne({
        where: { slug: linkSlug, orgId: org.id },
      })
      if (link == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'EHR link not found')
        return
      }
      try {
        const { saved, previousPrimaryLinkSlug } = await links.setCdrPrimary({
          org,
          location,
          link,
        })
        await req.audit?.log(
          {
            action: 'LOCATION_EHR_LINK_PRIMARY_SET',
            resourceType: 'location',
            resourceId: location.id,
            details: {
              locationSlug: location.slug,
              linkSlug: saved.slug,
              ehrId: saved.ehrId,
              previousPrimaryLinkSlug,
            },
          },
          req.principal!,
        )
        res.json(toLocationEhrLinkResponse(saved, location.slug))
      } catch (e) {
        if (e instanceof LocationEhrLinkConflictError) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, e.message)
          return
        }
        throw e
      }
    },

    merge: async (req: Request, res: Response) => {
      const orgSlug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (orgSlug == null) return
      const sourceSlug = requireNamedSlug(req, res, 'sourceSlug', 'Location')
      if (sourceSlug == null) return
      const org = await loadOrg(orgSlug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const parsed = parseBody(req.body, mergeLocationSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const source = await loadLocationInOrg(dataSource, org.id, sourceSlug)
      const survivor = await loadLocationInOrg(dataSource, org.id, parsed.value.survivorSlug)
      if (source == null || survivor == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found')
        return
      }
      try {
        const { runSlug } = await merges.launchMerge({
          org,
          source,
          survivor,
          actorUserId: req.principal?.userId ?? null,
        })
        const payload: LocationMergeResponse = { runSlug }
        res.status(202).json(payload)
      } catch (e) {
        if (e instanceof LocationMergeLaunchError) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, e.message)
          return
        }
        sendIngestLaunchProblem(res, e, 'Location merge failed')
      }
    },

    getMerge: async (req: Request, res: Response) => {
      const orgSlug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (orgSlug == null) return
      const runSlug = requireNamedSlug(req, res, 'runSlug', 'Merge run')
      if (runSlug == null) return
      const org = await loadOrg(orgSlug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const run = await loadMergeRun(dataSource, org.id, runSlug)
      if (run == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Merge run not found')
        return
      }
      const rowCounts = run.errorsSummary?.row_counts
      const payload: LocationMergeRunResponse = {
        slug: run.slug,
        status: run.status,
        startedAt: run.startedAt.toISOString(),
        finishedAt: run.finishedAt != null ? run.finishedAt.toISOString() : null,
        recordsWritten: run.recordsWritten,
        fatal: extractRunFatal(run.errorsSummary),
        rowCounts:
          rowCounts != null && typeof rowCounts === 'object' && !Array.isArray(rowCounts)
            ? (rowCounts as Record<string, number>)
            : null,
      }
      res.json(payload)
    },
  }
}
