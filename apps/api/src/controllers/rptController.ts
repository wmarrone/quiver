import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  applyRptSetupSuggestionsRequestSchema,
  createRptProviderAssignmentRequestSchema,
  patchRptProviderAssignmentRequestSchema,
  putRptLocationMonthlyHoursRequestSchema,
  recomputeRptLocationMonthlyHoursRequestSchema,
  rptSetupSuggestionsQuerySchema,
  type RptLocationMonthlyHoursCell,
  type RptLocationMonthlyHoursGridResponse,
  type RptProviderLocationAssignmentResponse,
  type RptProviderSummary,
} from '@quiver/types'
import { IsNull } from 'typeorm'
import { CdrEhrUser } from '../entities/CdrEhrUser'
import { Location } from '../entities/Location'
import { RptLocationMonthlyHours } from '../entities/RptLocationMonthlyHours'
import { RptProviderLocationAssignment } from '../entities/RptProviderLocationAssignment'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
  inScopeLocationIds,
  locationInNonclinicalScope,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import {
  createRptProviderHoursService,
  enumerateCalendarMonths,
  parseCalendarMonth,
} from '../services/rpt/rptProviderHoursService'
import {
  compareCalendarMonths,
  createRptPatientCohortsService,
} from '../services/rpt/rptPatientCohortsService'
import { buildLocationOpeningContext } from '../services/locations/locationOpeningDateService'
import {
  AssignmentNotProviderError,
  AssignmentOverlapError,
  SetupSuggestionNotFoundError,
  createRptProviderAssignmentSuggestionService,
} from '../services/rpt/rptProviderAssignmentSuggestionService'
import { findOverlappingAssignment } from '../services/rpt/rptProviderAssignmentOverlap'
import type { Principal } from '../types/principal'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { parseResourceSlugParam, requireSlugParam } from '../util/resourceSlug'
import { parseBody } from '../util/zodBody'

function providerDisplayName(user: CdrEhrUser): string | null {
  const composed = [user.givenName, user.familyName].filter(Boolean).join(' ')
  return user.fullName ?? (composed || null)
}

function assignmentToResponse(
  assignment: RptProviderLocationAssignment,
  location: Location,
  provider: CdrEhrUser,
): RptProviderLocationAssignmentResponse {
  return {
    slug: assignment.slug,
    orgId: assignment.orgId,
    locationId: location.id,
    locationSlug: location.slug,
    locationName: location.name,
    cdrEhrUserId: provider.id,
    providerSlug: provider.slug,
    providerName: providerDisplayName(provider),
    weeklyHours: parseFloat(assignment.weeklyHours) || 0,
    effectiveStart: assignment.effectiveStart,
    effectiveEnd: assignment.effectiveEnd,
    deactivatedAt: assignment.deactivatedAt != null ? assignment.deactivatedAt.toISOString() : null,
    createdAt: assignment.createdAt.toISOString(),
    updatedAt: assignment.updatedAt.toISOString(),
  }
}

export function createRptController(dataSource: DataSource): {
  listProviders: RequestHandler
  listAssignments: RequestHandler
  createAssignment: RequestHandler
  patchAssignment: RequestHandler
  removeAssignment: RequestHandler
  listLocationMonthlyHours: RequestHandler
  putLocationMonthlyHours: RequestHandler
  recomputeLocationMonthlyHours: RequestHandler
  listPatientCohortStatus: RequestHandler
  getPatientCohortRebuildRange: RequestHandler
  getAssignmentSuggestions: RequestHandler
  applyAssignmentSuggestions: RequestHandler
} {
  const hoursService = createRptProviderHoursService(dataSource)
  const cohortsService = createRptPatientCohortsService(dataSource)
  const suggestionService = createRptProviderAssignmentSuggestionService(dataSource)

  return {
    listProviders: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const providers = await dataSource.getRepository(CdrEhrUser).find({
        where: { orgId: p.effectiveOrgId, isProvider: true, deactivatedAt: IsNull() },
        order: { fullName: 'ASC', familyName: 'ASC', givenName: 'ASC', id: 'ASC' },
      })

      const response: RptProviderSummary[] = providers.map((provider) => ({
        id: provider.id,
        slug: provider.slug,
        fullName: provider.fullName,
        givenName: provider.givenName,
        familyName: provider.familyName,
      }))
      res.json(response)
    },

    listAssignments: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const assignments = await dataSource.getRepository(RptProviderLocationAssignment).find({
        where: { orgId: p.effectiveOrgId, deactivatedAt: IsNull() },
        relations: ['location', 'cdrEhrUser'],
        order: { effectiveStart: 'DESC', id: 'DESC' },
      })

      res.json(
        assignments
          .filter((assignment) =>
            locationInNonclinicalScope(p.nonclinicalScope, assignment.locationId),
          )
          .map((assignment) =>
            assignmentToResponse(assignment, assignment.location, assignment.cdrEhrUser),
          ),
      )
    },

    createAssignment: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const parsed = parseBody(req.body, createRptProviderAssignmentRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const location = await dataSource.getRepository(Location).findOne({
        where: {
          orgId: p.effectiveOrgId,
          slug: parsed.value.locationSlug,
          deactivatedAt: IsNull(),
        },
      })
      if (location == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found', 'Location not found')
        return
      }
      if (!locationInNonclinicalScope(p.nonclinicalScope, location.id)) {
        sendOutOfUnitScopeNotFound(res, 'Location not found')
        return
      }

      const provider = await dataSource.getRepository(CdrEhrUser).findOne({
        where: {
          orgId: p.effectiveOrgId,
          slug: parsed.value.providerSlug,
          isProvider: true,
          deactivatedAt: IsNull(),
        },
      })
      if (provider == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Provider not found', 'Provider not found')
        return
      }

      const overlap = await findOverlappingAssignment({
        dataSource,
        orgId: p.effectiveOrgId,
        locationId: location.id,
        cdrEhrUserId: provider.id,
        effectiveStart: parsed.value.effectiveStart,
        effectiveEnd: parsed.value.effectiveEnd ?? null,
      })
      if (overlap != null) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Overlapping assignment',
          'An active assignment already covers this provider and location for the given dates.',
        )
        return
      }

      const repo = dataSource.getRepository(RptProviderLocationAssignment)
      const assignment = repo.create({
        orgId: p.effectiveOrgId,
        locationId: location.id,
        cdrEhrUserId: provider.id,
        weeklyHours: parsed.value.weeklyHours.toFixed(2),
        effectiveStart: parsed.value.effectiveStart,
        effectiveEnd: parsed.value.effectiveEnd ?? null,
        deactivatedAt: null,
      })

      try {
        await repo.save(assignment)
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'Could not allocate a unique slug; retry the request.',
          )
          return
        }
        throw e
      }

      await hoursService.recomputeMonthsFromCurrentForward(p.effectiveOrgId, location.id)

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'RPT_PROVIDER_ASSIGNMENT_CREATED',
            resourceType: 'rpt_provider_location_assignment',
            resourceId: assignment.id,
            details: { slug: assignment.slug, locationId: location.id, providerId: provider.id },
          },
          p,
        )
      }

      res.status(201).json(assignmentToResponse(assignment, location, provider))
    },

    patchAssignment: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const slug = requireSlugParam(req, res, 'Assignment')
      if (slug == null) return

      const parsed = parseBody(req.body, patchRptProviderAssignmentRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const repo = dataSource.getRepository(RptProviderLocationAssignment)
      const assignment = await repo.findOne({
        where: { orgId: p.effectiveOrgId, slug, deactivatedAt: IsNull() },
        relations: ['location', 'cdrEhrUser'],
      })
      if (assignment == null) {
        sendProblem(
          res,
          404,
          PROBLEM_TYPES.notFound,
          'Assignment not found',
          'Assignment not found',
        )
        return
      }
      if (!locationInNonclinicalScope(p.nonclinicalScope, assignment.locationId)) {
        sendOutOfUnitScopeNotFound(res, 'Assignment not found')
        return
      }

      const before = {
        weeklyHours: parseFloat(assignment.weeklyHours) || 0,
        effectiveStart: assignment.effectiveStart,
        effectiveEnd: assignment.effectiveEnd,
      }
      if (parsed.value.weeklyHours != null) {
        assignment.weeklyHours = parsed.value.weeklyHours.toFixed(2)
      }
      if (parsed.value.effectiveStart != null) {
        assignment.effectiveStart = parsed.value.effectiveStart
      }
      if (parsed.value.effectiveEnd !== undefined) {
        assignment.effectiveEnd = parsed.value.effectiveEnd
      }
      if (assignment.effectiveEnd != null && assignment.effectiveEnd < assignment.effectiveStart) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'effectiveEnd must be on or after effectiveStart',
        )
        return
      }

      const overlap = await findOverlappingAssignment({
        dataSource,
        orgId: p.effectiveOrgId,
        locationId: assignment.locationId,
        cdrEhrUserId: assignment.cdrEhrUserId,
        effectiveStart: assignment.effectiveStart,
        effectiveEnd: assignment.effectiveEnd,
        excludeSlug: assignment.slug,
      })
      if (overlap != null) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Overlapping assignment',
          'An active assignment already covers this provider and location for the given dates.',
        )
        return
      }

      await repo.save(assignment)
      await hoursService.recomputeMonthsFromCurrentForward(p.effectiveOrgId, assignment.locationId)

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'RPT_PROVIDER_ASSIGNMENT_UPDATED',
            resourceType: 'rpt_provider_location_assignment',
            resourceId: assignment.id,
            details: {
              slug: assignment.slug,
              locationSlug: assignment.location.slug,
              providerSlug: assignment.cdrEhrUser.slug,
              before,
              after: {
                weeklyHours: parseFloat(assignment.weeklyHours) || 0,
                effectiveStart: assignment.effectiveStart,
                effectiveEnd: assignment.effectiveEnd,
              },
            },
          },
          p,
        )
      }

      res.json(assignmentToResponse(assignment, assignment.location, assignment.cdrEhrUser))
    },

    removeAssignment: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const slug = requireSlugParam(req, res, 'Assignment')
      if (slug == null) return

      const repo = dataSource.getRepository(RptProviderLocationAssignment)
      const assignment = await repo.findOne({
        where: { orgId: p.effectiveOrgId, slug, deactivatedAt: IsNull() },
      })
      if (assignment == null) {
        sendProblem(
          res,
          404,
          PROBLEM_TYPES.notFound,
          'Assignment not found',
          'Assignment not found',
        )
        return
      }
      if (!locationInNonclinicalScope(p.nonclinicalScope, assignment.locationId)) {
        sendOutOfUnitScopeNotFound(res, 'Assignment not found')
        return
      }

      const before = {
        locationId: assignment.locationId,
        cdrEhrUserId: assignment.cdrEhrUserId,
        weeklyHours: parseFloat(assignment.weeklyHours) || 0,
        effectiveStart: assignment.effectiveStart,
        effectiveEnd: assignment.effectiveEnd,
      }
      assignment.deactivatedAt = new Date()
      await repo.save(assignment)
      await hoursService.recomputeMonthsFromCurrentForward(p.effectiveOrgId, assignment.locationId)

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'RPT_PROVIDER_ASSIGNMENT_DELETED',
            resourceType: 'rpt_provider_location_assignment',
            resourceId: assignment.id,
            details: { slug: assignment.slug, before },
          },
          p,
        )
      }
      res.status(204).send()
    },

    listLocationMonthlyHours: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const fromRaw = typeof req.query.from === 'string' ? req.query.from : ''
      const toRaw = typeof req.query.to === 'string' ? req.query.to : ''
      const from = parseCalendarMonth(fromRaw)
      const to = parseCalendarMonth(toRaw)
      if (from == null || to == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid query',
          'from and to must be YYYY-MM',
        )
        return
      }

      const snapshots = await hoursService.listMonthlySnapshotsForOrg(p.effectiveOrgId, from, to)
      const locations = (
        await dataSource.getRepository(Location).find({
          where: { orgId: p.effectiveOrgId, deactivatedAt: IsNull() },
          order: { name: 'ASC', id: 'ASC' },
        })
      ).filter((location) => locationInNonclinicalScope(p.nonclinicalScope, location.id))
      const locationOpeningContext = await buildLocationOpeningContext(
        dataSource,
        p.effectiveOrgId,
        locations,
      )
      const locationById = new Map(locations.map((location) => [location.id, location]))

      const cells: RptLocationMonthlyHoursCell[] = snapshots
        .filter((snapshot) => locationById.has(snapshot.locationId))
        .map((snapshot) => {
          const location = locationById.get(snapshot.locationId)!
          return {
            locationId: snapshot.locationId,
            locationSlug: location?.slug ?? String(snapshot.locationId),
            locationName: location?.name ?? 'Unknown location',
            year: snapshot.year,
            month: snapshot.month,
            hours: parseFloat(snapshot.hours) || 0,
            source: snapshot.source,
            updatedAt: snapshot.updatedAt.toISOString(),
          }
        })

      const response: RptLocationMonthlyHoursGridResponse = {
        from: fromRaw,
        to: toRaw,
        locationOpeningContext: locationOpeningContext.map((context) => ({
          locationSlug: context.locationSlug,
          locationName: context.locationName,
          openedOn: context.openedOn,
          effectiveOpenedOn: context.effectiveOpenedOn,
        })),
        cells,
      }
      res.json(response)
    },

    putLocationMonthlyHours: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const locationSlugParsed = parseResourceSlugParam(req.params.locationSlug)
      if (locationSlugParsed === 'invalid' || locationSlugParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Location slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const locationSlug = locationSlugParsed

      const year = parseInt(String(req.params.year), 10)
      const month = parseInt(String(req.params.month), 10)
      if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid month', 'year/month invalid')
        return
      }

      const parsed = parseBody(req.body, putRptLocationMonthlyHoursRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const location = await dataSource.getRepository(Location).findOne({
        where: { orgId: p.effectiveOrgId, slug: locationSlug, deactivatedAt: IsNull() },
      })
      if (location == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found', 'Location not found')
        return
      }
      if (!locationInNonclinicalScope(p.nonclinicalScope, location.id)) {
        sendOutOfUnitScopeNotFound(res, 'Location not found')
        return
      }

      const previous = await dataSource.getRepository(RptLocationMonthlyHours).findOne({
        where: { orgId: p.effectiveOrgId, locationId: location.id, year, month },
      })
      const snapshot = await hoursService.setManualLocationMonthlyHours(
        p.effectiveOrgId,
        location.id,
        year,
        month,
        parsed.value.hours,
        p.userId,
      )

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'RPT_MONTHLY_HOURS_UPDATED',
            resourceType: 'rpt_location_monthly_hours',
            resourceId: snapshot.id,
            details: {
              locationSlug: location.slug,
              year,
              month,
              before:
                previous != null
                  ? { hours: parseFloat(previous.hours) || 0, source: previous.source }
                  : null,
              after: {
                hours: parseFloat(snapshot.hours) || 0,
                source: snapshot.source,
              },
            },
          },
          p,
        )
      }

      const response: RptLocationMonthlyHoursCell = {
        locationId: location.id,
        locationSlug: location.slug,
        locationName: location.name,
        year: snapshot.year,
        month: snapshot.month,
        hours: parseFloat(snapshot.hours) || 0,
        source: snapshot.source,
        updatedAt: snapshot.updatedAt.toISOString(),
      }
      res.json(response)
    },

    recomputeLocationMonthlyHours: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const parsed = parseBody(req.body, recomputeRptLocationMonthlyHoursRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const from = parseCalendarMonth(parsed.value.from)
      const to = parseCalendarMonth(parsed.value.to)
      if (from == null || to == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'from/to must be YYYY-MM',
        )
        return
      }

      const locations = parsed.value.locationSlug
        ? await dataSource.getRepository(Location).find({
            where: {
              orgId: p.effectiveOrgId,
              slug: parsed.value.locationSlug,
              deactivatedAt: IsNull(),
            },
          })
        : await dataSource.getRepository(Location).find({
            where: { orgId: p.effectiveOrgId, deactivatedAt: IsNull() },
          })

      if (parsed.value.locationSlug && locations.length === 0) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Location not found', 'Location not found')
        return
      }
      const scopedLocations = locations.filter((location) =>
        locationInNonclinicalScope(p.nonclinicalScope, location.id),
      )
      if (parsed.value.locationSlug && scopedLocations.length === 0) {
        sendOutOfUnitScopeNotFound(res, 'Location not found')
        return
      }

      const months = enumerateCalendarMonths(from, to)
      for (const location of scopedLocations) {
        for (const { year, month } of months) {
          await hoursService.recomputeLocationMonthlyHours(
            p.effectiveOrgId,
            location.id,
            year,
            month,
          )
        }
      }

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'RPT_MONTHLY_HOURS_RECOMPUTED',
            resourceType: 'rpt_location_monthly_hours',
            resourceId: p.effectiveOrgId,
            details: {
              from: parsed.value.from,
              to: parsed.value.to,
              locationSlugs: scopedLocations.map((l) => l.slug),
              cellCount: scopedLocations.length * months.length,
            },
          },
          p,
        )
      }

      res.status(204).send()
    },

    listPatientCohortStatus: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const fromRaw = typeof req.query.from === 'string' ? req.query.from : ''
      const toRaw = typeof req.query.to === 'string' ? req.query.to : ''
      const from = parseCalendarMonth(fromRaw)
      const to = parseCalendarMonth(toRaw)
      if (from == null || to == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid query',
          'from and to must be YYYY-MM',
        )
        return
      }
      if (compareCalendarMonths(from, to) > 0) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid query',
          'from must be on or before to',
        )
        return
      }

      const response = await cohortsService.listOrgMonthStatus(p.effectiveOrgId, from, to)
      res.json(response)
    },

    getPatientCohortRebuildRange: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const response = await cohortsService.resolveOrgCohortRebuildRange(p.effectiveOrgId)
      res.json(response)
    },

    getAssignmentSuggestions: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      let timeZoneByLocationSlug: Record<string, string> | undefined
      const rawTz = req.query.timeZoneByLocationSlug
      if (typeof rawTz === 'string' && rawTz.length > 0) {
        try {
          const parsedJson: unknown = JSON.parse(rawTz)
          const parsed = rptSetupSuggestionsQuerySchema.safeParse({
            timeZoneByLocationSlug: parsedJson,
          })
          if (!parsed.success) {
            sendProblem(
              res,
              400,
              PROBLEM_TYPES.badRequest,
              'Invalid query',
              parsed.error.issues[0]?.message,
            )
            return
          }
          timeZoneByLocationSlug = parsed.data.timeZoneByLocationSlug
        } catch {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid query',
            'timeZoneByLocationSlug must be JSON',
          )
          return
        }
      }

      const preview = await suggestionService.preview({
        orgId: p.effectiveOrgId,
        locationIds: inScopeLocationIds(p.nonclinicalScope),
        timeZoneByLocationSlug,
        unrestrictedNonclinical: p.nonclinicalScope.kind === 'unrestricted',
      })

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'RPT_SETUP_SUGGESTIONS_PREVIEWED',
            resourceType: 'rpt_provider_location_assignment',
            resourceId: p.effectiveOrgId,
            details: {
              windowStart: preview.windowStart,
              windowEnd: preview.windowEnd,
              locationCount: preview.locations.length,
              providerCandidateCount: preview.providerCandidates.length,
              assignmentCount: preview.assignments.length,
              eligibleVisitCount: preview.diagnostics.eligibleVisitCount,
              missingProviderIdCount: preview.diagnostics.missingProviderIdCount,
              rowCapHit: preview.diagnostics.rowCapHit,
              zones: preview.locations.map((location) => ({
                locationSlug: location.locationSlug,
                timeZone: location.timeZone,
                timeZoneSource: location.timeZoneSource,
              })),
            },
          },
          p,
        )
      }

      res.json(preview)
    },

    applyAssignmentSuggestions: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const parsed = parseBody(req.body, applyRptSetupSuggestionsRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const needsUnrestricted =
        (parsed.value.confirmProviderSlugs != null &&
          parsed.value.confirmProviderSlugs.length > 0) ||
        (parsed.value.appointmentTypes != null && parsed.value.appointmentTypes.length > 0)
      if (needsUnrestricted) {
        if (
          !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
        ) {
          return
        }
      }

      try {
        const result = await suggestionService.apply(p.effectiveOrgId, parsed.value, {
          locationIds: inScopeLocationIds(p.nonclinicalScope),
        })

        const audit = (
          req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
        ).audit
        if (audit) {
          await audit.log(
            {
              action: 'RPT_SETUP_SUGGESTIONS_APPLIED',
              resourceType: 'rpt_provider_location_assignment',
              resourceId: p.effectiveOrgId,
              details: {
                providersConfirmed: result.providersConfirmed,
                locationsUpdated: result.locationsUpdated,
                appointmentTypesUpdated: result.appointmentTypesUpdated,
                assignmentsCreated: result.assignmentsCreated,
                assignmentsPatched: result.assignmentsPatched,
              },
            },
            p,
          )
        }

        res.json(result)
      } catch (error) {
        if (error instanceof AssignmentOverlapError) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Overlapping assignment', error.message)
          return
        }
        if (error instanceof AssignmentNotProviderError) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', error.message)
          return
        }
        if (error instanceof SetupSuggestionNotFoundError) {
          sendProblem(res, 404, PROBLEM_TYPES.notFound, error.message, error.message)
          return
        }
        throw error
      }
    },
  }
}
