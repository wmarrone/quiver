import type { Request, RequestHandler, Response } from 'express'
import {
  CDR_VISIT_LIST_SORT_KEYS,
  isAppointmentStatusKey,
  type CdrAppointmentTypeRef,
  type CdrPatientClinicRef,
  type CdrPatientProviderRef,
  type CdrVisitListResponse,
  type ListSortOrder,
} from '@quiver/types'
import { CdrAppointmentType } from '../entities/CdrAppointmentType'
import { CdrEhrUser } from '../entities/CdrEhrUser'
import { CdrVisit } from '../entities/CdrVisit'
import { Location } from '../entities/Location'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { canPrincipalAccessPhi } from '../services/authz/withinOrg'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBoolQuery } from '../util/requestQuery'
import { offsetSkip, parseOffsetListQuery } from '../util/offsetListQuery'
import type { MountCdrRoutesDeps } from '../routes/cdr'
import { serializeVisitListItem } from './cdrVisitSerialize'

function parseIsoInstantQuery(
  raw: unknown,
  field: string,
): { ok: true; value: Date | null } | { ok: false; message: string } {
  if (raw == null || raw === '') return { ok: true, value: null }
  if (typeof raw !== 'string') {
    return { ok: false, message: `${field} must be an ISO-8601 timestamp` }
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0) return { ok: true, value: null }
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, message: `${field} must be an ISO-8601 timestamp` }
  }
  return { ok: true, value: parsed }
}

function rawRef(
  raw: Record<string, unknown>,
  slugKey: string,
  nameKey: string,
): { slug: string; name: string | null } | null {
  const slug = raw[slugKey]
  if (slug == null || String(slug).length === 0) return null
  const name = raw[nameKey]
  return { slug: String(slug), name: name != null ? String(name) : null }
}

export function createCdrVisitController(deps: MountCdrRoutesDeps): {
  list: RequestHandler
} {
  const { dataSource } = deps

  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
      const patientSlug =
        typeof req.query.patientSlug === 'string' ? req.query.patientSlug.trim() : ''
      const locationSlug =
        typeof req.query.locationSlug === 'string' ? req.query.locationSlug.trim() : ''
      const staffSlug = typeof req.query.staffSlug === 'string' ? req.query.staffSlug.trim() : ''
      const statusRaw = typeof req.query.status === 'string' ? req.query.status.trim() : ''
      if (statusRaw.length > 0 && !isAppointmentStatusKey(statusRaw)) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'status must be a known appointment status')
        return
      }

      const fromParsed = parseIsoInstantQuery(req.query.scheduledFrom, 'scheduledFrom')
      if (!fromParsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, fromParsed.message)
        return
      }
      const toParsed = parseIsoInstantQuery(req.query.scheduledTo, 'scheduledTo')
      if (!toParsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, toParsed.message)
        return
      }
      const scheduledFrom = fromParsed.value
      const scheduledTo = toParsed.value
      const hasScheduleBound = scheduledFrom != null || scheduledTo != null
      const defaultOrder: ListSortOrder = scheduledFrom != null ? 'ASC' : 'DESC'

      const paging = parseOffsetListQuery(req.query, CDR_VISIT_LIST_SORT_KEYS, {
        sort: 'scheduledAt',
        order: defaultOrder,
      })
      if (!paging.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, paging.message)
        return
      }
      const { page, pageSize, order } = paging.value

      const qb = dataSource
        .getRepository(CdrVisit)
        .createQueryBuilder('visit')
        .innerJoinAndSelect('visit.patient', 'patient')
        .leftJoin(Location, 'location', 'location.id = visit.location_id')
        .leftJoin(CdrEhrUser, 'staff', 'staff.id = visit.provider_ehr_user_id')
        .leftJoin(CdrAppointmentType, 'apptType', 'apptType.id = visit.appointment_type_id')
        .addSelect(['location.slug', 'location.name'])
        .addSelect(['staff.slug', 'staff.fullName'])
        .addSelect([
          'apptType.slug',
          'apptType.name',
          'apptType.color',
          'apptType.defaultDurationSeconds',
        ])
        .where('visit.orgId = :orgId', { orgId: p.effectiveOrgId })

      if (!includeDeactivated) {
        qb.andWhere('visit.deactivatedAt IS NULL')
      }
      if (hasScheduleBound) {
        qb.andWhere('visit.scheduledAt IS NOT NULL')
      }
      if (scheduledFrom != null) {
        qb.andWhere('visit.scheduledAt >= :scheduledFrom', { scheduledFrom })
      }
      if (scheduledTo != null) {
        qb.andWhere('visit.scheduledAt <= :scheduledTo', { scheduledTo })
      }
      if (q.length > 0) {
        qb.andWhere(
          `(patient.givenName LIKE :q OR patient.familyName LIKE :q OR patient.displayFullName LIKE :q OR patient.ehrId LIKE :q OR visit.ehrId LIKE :q OR apptType.name LIKE :q)`,
          { q: `%${q}%` },
        )
      }
      if (patientSlug.length > 0) {
        qb.andWhere('patient.slug = :patientSlug', { patientSlug })
      }
      if (locationSlug.length > 0) {
        qb.andWhere('location.slug = :locationSlug', { locationSlug })
      }
      if (staffSlug.length > 0) {
        qb.andWhere('staff.slug = :staffSlug', { staffSlug })
      }
      if (statusRaw.length > 0) {
        qb.andWhere('visit.status = :status', { status: statusRaw })
      }

      const total = await qb.clone().getCount()
      if (!hasScheduleBound) {
        qb.orderBy('visit.scheduledAt IS NULL', 'ASC')
        qb.addOrderBy('visit.scheduledAt', order)
      } else {
        qb.orderBy('visit.scheduledAt', order)
      }
      qb.addOrderBy('visit.slug', order)
      const { entities: pageRows, raw: rawPage } = await qb
        .skip(offsetSkip(page, pageSize))
        .take(pageSize)
        .getRawAndEntities()

      const canPhi = canPrincipalAccessPhi(p)
      const items = pageRows.map((visit, index) => {
        const raw = (rawPage[index] ?? {}) as Record<string, unknown>
        const location = rawRef(raw, 'location_slug', 'location_name') as CdrPatientClinicRef | null
        const staffName = raw.staff_fullName ?? raw.staff_full_name
        const provider: CdrPatientProviderRef | null =
          raw.staff_slug != null
            ? {
                slug: String(raw.staff_slug),
                fullName: staffName != null ? String(staffName) : null,
              }
            : null
        const appointmentType: CdrAppointmentTypeRef | null =
          raw.apptType_slug != null || raw.apptType_name != null
            ? {
                slug: String(raw.apptType_slug ?? ''),
                name: String(raw.apptType_name ?? ''),
                color: raw.apptType_color != null ? String(raw.apptType_color) : null,
                defaultDurationSeconds:
                  raw.apptType_defaultDurationSeconds != null
                    ? Number(raw.apptType_defaultDurationSeconds)
                    : raw.apptType_default_duration_seconds != null
                      ? Number(raw.apptType_default_duration_seconds)
                      : null,
              }
            : null
        return serializeVisitListItem({
          visit,
          patient: visit.patient,
          location,
          provider,
          appointmentType,
          canPhi,
        })
      })

      const payload: CdrVisitListResponse = { items, page, pageSize, total }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.visit.list,
            resourceType: 'cdr_visit',
            resourceId: 0,
            details: {
              count: items.length,
              page,
              pageSize,
              sort: paging.value.sort,
              filters: {
                q: q.length > 0,
                patientSlug: patientSlug.length > 0,
                locationSlug: locationSlug.length > 0,
                staffSlug: staffSlug.length > 0,
                status: statusRaw.length > 0,
                scheduledFrom: scheduledFrom != null,
                scheduledTo: scheduledTo != null,
                includeDeactivated,
              },
            },
          },
          p,
        )
      }
      res.json(payload)
    },
  }
}
