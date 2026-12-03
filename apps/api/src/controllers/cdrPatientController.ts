import type { Request, RequestHandler, Response } from 'express'
import { In } from 'typeorm'
import {
  CDR_PATIENT_DETAIL_MEASURES_LIMIT,
  CDR_PATIENT_LIST_SORT_KEYS,
  CDR_VISIT_LIST_SORT_KEYS,
  CDR_DEVICE_LIST_SORT_KEYS,
  type CdrClinicalMeasuresSyncRunResponse,
  type CdrPatientDetailResponse,
  type CdrPatientDeviceListResponse,
  type CdrPatientListResponse,
  type CdrPatientVisitListResponse,
  type OrgEhrConnectionSyncResponse,
} from '@quiver/types'
import { CdrAppointmentType } from '../entities/CdrAppointmentType'
import { canPrincipalAccessPhi } from '../services/authz/withinOrg'
import { CdrEhrUser } from '../entities/CdrEhrUser'
import { Location } from '../entities/Location'
import { CdrPatient } from '../entities/CdrPatient'
import { CdrPatientPolicy } from '../entities/CdrPatientPolicy'
import { CdrPatientDevice } from '../entities/CdrPatientDevice'
import { CdrPatientMeasure } from '../entities/CdrPatientMeasure'
import { CdrSourceCapture } from '../entities/CdrSourceCapture'
import { CdrVisit } from '../entities/CdrVisit'
import { OrgEhrConnection } from '../entities/OrgEhrConnection'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { isPatientCsvGateOpen } from '../services/cdr/ingestGraph'
import { activeMeasureSql } from '../services/cdr/activeMeasure'
import {
  activePatientSql,
  isNoahOnlyPatient,
  noahRetiredPatientSql,
} from '../services/cdr/activePatient'
import { parseResourceSlugParam, requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import { offsetSkip, parseOffsetListQuery } from '../util/offsetListQuery'
import { CdrHarvestService } from '../services/cdr/CdrHarvestService'
import { findCdrPrimaryLocationLink } from '../services/locations/findCdrPrimaryLocationLink'
import {
  extractPatientMeasurePatients,
  extractPatientMeasurePatientsOmitted,
} from '../services/cdr/ingestionRunSummary'
import { CdrIngestionRun } from '../entities/CdrIngestionRun'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import type { MountCdrRoutesDeps } from '../routes/cdr'
import { locationRef, staffRef, toCaptureSummary } from './cdrInvoiceSerialize'
import { appointmentTypeRef, serializePatientVisitItem } from './cdrVisitSerialize'

function patientListItem(p: CdrPatient) {
  return {
    slug: p.slug,
    givenName: p.givenName,
    familyName: p.familyName,
    displayFullName: p.displayFullName,
    dateOfBirth: p.dateOfBirth,
    ehrId: p.ehrId,
    ehrUpdatedAt: p.ehrUpdatedAt != null ? p.ehrUpdatedAt.toISOString() : null,
    deactivatedAt: p.deactivatedAt != null ? p.deactivatedAt.toISOString() : null,
  }
}

export function createCdrPatientController(deps: MountCdrRoutesDeps): {
  list: RequestHandler
  get: RequestHandler
  listVisits: RequestHandler
  listDevices: RequestHandler
  syncClinicalMeasures: RequestHandler
  getClinicalMeasuresSyncRun: RequestHandler
} {
  const { dataSource } = deps
  const harvestService = new CdrHarvestService(deps)

  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const hasInsurancePolicy = parseBoolQuery(req.query.hasInsurancePolicy)
      const hasRemsMeasures = parseBoolQuery(req.query.hasRemsMeasures)
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
      const ehrId = typeof req.query.ehrId === 'string' ? req.query.ehrId.trim() : ''
      const client = req.query.client === 'sidecar' ? 'sidecar' : undefined
      const paging = parseOffsetListQuery(req.query, CDR_PATIENT_LIST_SORT_KEYS, {
        sort: 'familyName',
        order: 'ASC',
      })
      if (!paging.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, paging.message)
        return
      }
      const { page, pageSize, sort, order } = paging.value

      const qb = dataSource
        .getRepository(CdrPatient)
        .createQueryBuilder('patient')
        .where('patient.orgId = :orgId', { orgId: p.effectiveOrgId })

      if (!includeDeactivated) {
        qb.andWhere(activePatientSql('patient'))
      } else {
        qb.andWhere(noahRetiredPatientSql('patient'))
      }
      if (q.length > 0) {
        qb.andWhere(
          '(patient.givenName LIKE :q OR patient.familyName LIKE :q OR patient.displayFullName LIKE :q OR patient.ehrId LIKE :q)',
          { q: `%${q}%` },
        )
      }
      if (ehrId.length > 0) {
        qb.andWhere('patient.ehrId = :ehrId', { ehrId })
      }
      if (hasInsurancePolicy) {
        qb.andWhere(
          `EXISTS (
            SELECT 1 FROM cdr_patient_policy pol
            WHERE pol.patient_id = patient.id
              AND pol.org_id = patient.org_id
              AND pol.deactivated_at IS NULL
          )`,
        )
      }
      if (hasRemsMeasures) {
        qb.andWhere(
          `EXISTS (
            SELECT 1 FROM cdr_patient_measure m
            WHERE m.patient_id = patient.id
              AND m.org_id = patient.org_id
              AND m.type_code = 'REMS'
              AND m.deactivated_at IS NULL
          )`,
        )
      }

      const total = await qb.clone().getCount()
      if (sort === 'ehrId') {
        qb.orderBy('patient.ehrId', order).addOrderBy('patient.slug', order)
      } else {
        qb.orderBy('patient.familyName', order)
          .addOrderBy('patient.givenName', order)
          .addOrderBy('patient.slug', order)
      }
      const rows = await qb.skip(offsetSkip(page, pageSize)).take(pageSize).getMany()
      const items = rows.map(patientListItem)
      const payload: CdrPatientListResponse = {
        items,
        page,
        pageSize,
        total,
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.patient.list,
            resourceType: 'cdr_patient',
            resourceId: 0,
            details: {
              count: items.length,
              page,
              pageSize,
              sort,
              filters: {
                q: q.length > 0,
                ehrId: ehrId.length > 0,
                includeDeactivated,
                hasInsurancePolicy,
                hasRemsMeasures,
              },
              ...(client ? { client } : {}),
            },
          },
          p,
        )
      }
      res.json(payload)
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const slug = requireSlugParam(req, res, 'Patient', 'format-or-missing')
      if (slug == null) return

      const patient = await dataSource.getRepository(CdrPatient).findOne({
        where: { slug, orgId: p.effectiveOrgId },
      })
      if (patient == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient not found')
        return
      }

      if (isNoahOnlyPatient(patient) && patient.noahMergedIntoPatientId != null) {
        const survivor = await dataSource.getRepository(CdrPatient).findOne({
          where: { id: patient.noahMergedIntoPatientId, orgId: p.effectiveOrgId },
        })
        if (survivor == null) {
          sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient not found')
          return
        }
        if (req.audit != null) {
          await req.audit.log(
            {
              action: CDR_AUDIT_ACTIONS.patient.read,
              resourceType: 'cdr_patient',
              resourceId: patient.id,
              details: { slug: patient.slug },
            },
            p,
          )
        }
        res.json({ kind: 'merged', mergedIntoPatientSlug: survivor.slug })
        return
      }

      const policies = await dataSource.getRepository(CdrPatientPolicy).find({
        where: { patientId: patient.id, orgId: p.effectiveOrgId },
        order: { policyRank: 'ASC', createdAt: 'ASC' },
      })

      const measures = await dataSource
        .getRepository(CdrPatientMeasure)
        .createQueryBuilder('measure')
        .where('measure.patientId = :patientId', { patientId: patient.id })
        .andWhere('measure.orgId = :orgId', { orgId: p.effectiveOrgId })
        .andWhere(activeMeasureSql('measure'))
        .orderBy('measure.observedAt', 'DESC')
        .addOrderBy('measure.slug', 'DESC')
        .take(CDR_PATIENT_DETAIL_MEASURES_LIMIT)
        .getMany()

      const visitById = new Map<string, CdrVisit>()
      const linkedVisitIds = [
        ...new Set(measures.map((m) => m.visitId).filter((id): id is string => id != null)),
      ]
      if (linkedVisitIds.length > 0) {
        const linkedVisits = await dataSource
          .getRepository(CdrVisit)
          .findBy({ id: In(linkedVisitIds) })
        for (const v of linkedVisits) visitById.set(v.id, v)
      }

      const deviceById = new Map<number, CdrPatientDevice>()
      const linkedDeviceIds = [
        ...new Set(measures.map((m) => m.deviceId).filter((id): id is number => id != null)),
      ]
      if (linkedDeviceIds.length > 0) {
        const linkedDevices = await dataSource
          .getRepository(CdrPatientDevice)
          .findBy({ id: In(linkedDeviceIds) })
        for (const d of linkedDevices) deviceById.set(d.id, d)
      }

      let preferredClinic: { slug: string; name: string | null } | null = null
      if (patient.preferredClinicEhrId != null && patient.ehrSystem != null) {
        const link = await findCdrPrimaryLocationLink(
          dataSource.manager,
          p.effectiveOrgId,
          patient.ehrSystem,
          patient.preferredClinicEhrId,
        )
        if (link != null) {
          const clinic = await dataSource.getRepository(Location).findOne({
            where: { id: link.locationId },
          })
          if (clinic != null) {
            preferredClinic = { slug: clinic.slug, name: clinic.name }
          }
        }
      }

      let preferredProvider: { slug: string; fullName: string | null } | null = null
      if (patient.preferredProviderEhrId != null && patient.ehrSystem != null) {
        const provider = await dataSource.getRepository(CdrEhrUser).findOne({
          where: {
            orgId: p.effectiveOrgId,
            ehrSystem: patient.ehrSystem,
            ehrId: patient.preferredProviderEhrId,
          },
        })
        if (provider != null) {
          preferredProvider = { slug: provider.slug, fullName: provider.fullName }
        }
      }

      const policyCaptureIds = policies
        .map((pol) => pol.sourceCaptureId)
        .filter((id): id is string => id != null)

      const captureById = new Map<string, CdrSourceCapture>()
      const patientCaptureId = patient.sourceCaptureId
      const captureIdsToLoad = [
        ...new Set([
          ...(patientCaptureId != null ? [patientCaptureId] : []),
          ...policyCaptureIds,
          ...measures.map((m) => m.sourceCaptureId).filter((id): id is string => id != null),
        ]),
      ]
      if (captureIdsToLoad.length > 0) {
        const captures = await dataSource.getRepository(CdrSourceCapture).findBy({
          id: In(captureIdsToLoad),
          orgId: p.effectiveOrgId,
        })
        for (const capture of captures) {
          captureById.set(capture.id, capture)
        }
      }

      const canPhi = canPrincipalAccessPhi(p)
      const patientCapture =
        patientCaptureId != null ? (captureById.get(patientCaptureId) ?? null) : null

      const payload: CdrPatientDetailResponse = {
        kind: 'patient',
        noahPatientNotice:
          isNoahOnlyPatient(patient) && patient.noahDeletedAt != null ? 'deleted_in_noah' : null,
        patient: {
          ...patientListItem(patient),
          middleName: patient.middleName,
          preferredName: patient.preferredName,
          sex: patient.sex,
          gender: patient.gender,
          email: patient.email,
          phone: patient.phone,
          addressLine1: patient.addressLine1,
          addressLine2: patient.addressLine2,
          city: patient.city,
          state: patient.state,
          postalCode: patient.postalCode,
          country: patient.country,
          preferredClinicEhrId: patient.preferredClinicEhrId,
          preferredProviderEhrId: patient.preferredProviderEhrId,
          createdAt: patient.createdAt.toISOString(),
          updatedAt: patient.updatedAt.toISOString(),
        },
        policies: policies.map((pol) => {
          const policyCapture =
            pol.sourceCaptureId != null ? (captureById.get(pol.sourceCaptureId) ?? null) : null
          return {
            slug: pol.slug,
            carrierName: pol.carrierName,
            planName: pol.planName,
            memberId: pol.memberId,
            policyRank: pol.policyRank,
            policyType: pol.policyType,
            payerType: pol.payerType,
            effectiveDate: pol.effectiveDate,
            expirationDate: pol.expirationDate,
            deactivatedAt: pol.deactivatedAt != null ? pol.deactivatedAt.toISOString() : null,
            latestCapture: policyCapture != null ? toCaptureSummary(policyCapture, canPhi) : null,
          }
        }),
        preferredClinic,
        preferredProvider,
        measures: measures.map((measure) => {
          const measureCapture =
            measure.sourceCaptureId != null
              ? (captureById.get(measure.sourceCaptureId) ?? null)
              : null
          const visit = measure.visitId != null ? (visitById.get(measure.visitId) ?? null) : null
          const device =
            measure.deviceId != null ? (deviceById.get(measure.deviceId) ?? null) : null
          return {
            slug: measure.slug,
            classCode: measure.classCode,
            typeCode: measure.typeCode,
            observedAt: measure.observedAt != null ? measure.observedAt.toISOString() : null,
            visitSlug: visit?.slug ?? null,
            deviceSlug: device?.slug ?? null,
            dataSchemaVersion: measure.dataSchemaVersion,
            data: canPhi ? measure.data : undefined,
            latestCapture: measureCapture != null ? toCaptureSummary(measureCapture, canPhi) : null,
          }
        }),
        latestCapture: patientCapture != null ? toCaptureSummary(patientCapture, canPhi) : null,
        rawPayloadAccess: canPhi ? 'granted' : 'denied',
        patientIntakeViewEnabled: await deps.platformSettings.getPatientIntakeViewEnabled(),
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.patient.read,
            resourceType: 'cdr_patient',
            resourceId: patient.id,
            details: { slug: patient.slug },
          },
          p,
        )
      }
      res.json(payload)
    },

    listVisits: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const slug = requireSlugParam(req, res, 'Patient', 'format-or-missing')
      if (slug == null) return

      const patient = await dataSource.getRepository(CdrPatient).findOne({
        where: { slug, orgId: p.effectiveOrgId },
      })
      if (patient == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient not found')
        return
      }

      const paging = parseOffsetListQuery(req.query, CDR_VISIT_LIST_SORT_KEYS, {
        sort: 'scheduledAt',
        order: 'DESC',
      })
      if (!paging.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, paging.message)
        return
      }
      const { page, pageSize, order } = paging.value

      const qb = dataSource
        .getRepository(CdrVisit)
        .createQueryBuilder('visit')
        .where('visit.orgId = :orgId', { orgId: p.effectiveOrgId })
        .andWhere('visit.patientId = :patientId', { patientId: patient.id })

      const total = await qb.clone().getCount()
      const visits = await qb
        .orderBy('visit.scheduledAt', order)
        .addOrderBy('visit.slug', order)
        .skip(offsetSkip(page, pageSize))
        .take(pageSize)
        .getMany()

      const locationIds = [...new Set(visits.map((v) => v.locationId).filter((id) => id != null))]
      const providerIds = [
        ...new Set(visits.map((v) => v.providerEhrUserId).filter((id) => id != null)),
      ]
      const appointmentTypeIds = [
        ...new Set(visits.map((v) => v.appointmentTypeId).filter((id) => id != null)),
      ]
      const captureIds = [...new Set(visits.map((v) => v.sourceCaptureId))]

      const [locations, providers, types, captures] = await Promise.all([
        locationIds.length > 0
          ? dataSource.getRepository(Location).findBy({ id: In(locationIds) })
          : Promise.resolve([]),
        providerIds.length > 0
          ? dataSource.getRepository(CdrEhrUser).findBy({ id: In(providerIds) })
          : Promise.resolve([]),
        appointmentTypeIds.length > 0
          ? dataSource.getRepository(CdrAppointmentType).findBy({ id: In(appointmentTypeIds) })
          : Promise.resolve([]),
        captureIds.length > 0
          ? dataSource.getRepository(CdrSourceCapture).findBy({
              id: In(captureIds),
              orgId: p.effectiveOrgId,
            })
          : Promise.resolve([]),
      ])
      const locationById = new Map(locations.map((loc) => [loc.id, loc]))
      const providerById = new Map(providers.map((prov) => [prov.id, prov]))
      const typeById = new Map(types.map((t) => [t.id, t]))
      const captureById = new Map(captures.map((c) => [c.id, c]))
      const canPhi = canPrincipalAccessPhi(p)

      const items = visits.map((visit) => {
        const location =
          visit.locationId != null ? (locationById.get(visit.locationId) ?? null) : null
        const provider =
          visit.providerEhrUserId != null
            ? (providerById.get(visit.providerEhrUserId) ?? null)
            : null
        const appointmentType =
          visit.appointmentTypeId != null ? (typeById.get(visit.appointmentTypeId) ?? null) : null
        const visitCapture = captureById.get(visit.sourceCaptureId) ?? null
        return serializePatientVisitItem({
          visit,
          location: locationRef(location),
          provider: staffRef(provider),
          appointmentType: appointmentTypeRef(appointmentType),
          notes: canPhi ? visit.notes : null,
          latestCapture: visitCapture != null ? toCaptureSummary(visitCapture, canPhi) : null,
        })
      })

      const payload: CdrPatientVisitListResponse = { items, page, pageSize, total }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.visit.list,
            resourceType: 'cdr_visit',
            resourceId: patient.id,
            details: { count: items.length, page, pageSize, sort: paging.value.sort },
          },
          p,
        )
      }
      res.json(payload)
    },

    listDevices: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const slug = requireSlugParam(req, res, 'Patient', 'format-or-missing')
      if (slug == null) return

      const patient = await dataSource.getRepository(CdrPatient).findOne({
        where: { slug, orgId: p.effectiveOrgId },
      })
      if (patient == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient not found')
        return
      }

      const paging = parseOffsetListQuery(req.query, CDR_DEVICE_LIST_SORT_KEYS, {
        sort: 'observedAt',
        order: 'DESC',
      })
      if (!paging.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, paging.message)
        return
      }
      const { page, pageSize, order } = paging.value

      const qb = dataSource
        .getRepository(CdrPatientDevice)
        .createQueryBuilder('device')
        .leftJoinAndSelect('device.invoice', 'invoice')
        .leftJoinAndSelect('device.lineItem', 'lineItem')
        .where('device.orgId = :orgId', { orgId: p.effectiveOrgId })
        .andWhere('device.patientId = :patientId', { patientId: patient.id })

      const total = await qb.clone().getCount()
      const devices = await qb
        .orderBy('device.observedAt', order)
        .addOrderBy('device.slug', order)
        .skip(offsetSkip(page, pageSize))
        .take(pageSize)
        .getMany()

      const captureIds = [
        ...new Set(devices.map((d) => d.sourceCaptureId).filter((id): id is string => id != null)),
      ]
      const captures =
        captureIds.length > 0
          ? await dataSource.getRepository(CdrSourceCapture).findBy({
              id: In(captureIds),
              orgId: p.effectiveOrgId,
            })
          : []
      const captureById = new Map(captures.map((c) => [c.id, c]))
      const canPhi = canPrincipalAccessPhi(p)

      const items = devices.map((device) => {
        const deviceCapture =
          device.sourceCaptureId != null ? (captureById.get(device.sourceCaptureId) ?? null) : null
        const latestCapture = deviceCapture != null ? toCaptureSummary(deviceCapture, canPhi) : null
        const observedAt = device.observedAt != null ? device.observedAt.toISOString() : null
        if (!canPhi) {
          return {
            slug: device.slug,
            ear: device.ear,
            typeCode: device.typeCode,
            subtypeCode: device.subtypeCode,
            observedAt,
            latestCapture,
          }
        }
        return {
          slug: device.slug,
          model: device.model,
          serialNumber: device.serialNumber,
          ear: device.ear,
          typeCode: device.typeCode,
          subtypeCode: device.subtypeCode,
          observedAt,
          hasSale: device.hasSale,
          isInUse: device.isInUse,
          isActive: device.isActive,
          discardedAt: device.discardedAt != null ? device.discardedAt.toISOString() : null,
          invoiceSlug: device.invoice?.slug ?? null,
          lineItemSlug: device.lineItem?.slug ?? null,
          latestCapture,
        }
      })

      const payload: CdrPatientDeviceListResponse = { items, page, pageSize, total }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.patientDevice.list,
            resourceType: 'cdr_patient_device',
            resourceId: patient.id,
            details: { count: items.length, page, pageSize, sort: paging.value.sort },
          },
          p,
        )
      }
      res.json(payload)
    },

    syncClinicalMeasures: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Patient', 'format-or-missing')
      if (slug == null) return
      const p = req.principal
      if (p == null) return

      const patient = await dataSource.getRepository(CdrPatient).findOne({
        where: { slug, orgId: p.effectiveOrgId },
      })
      if (patient == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient not found')
        return
      }

      const connection = await dataSource.getRepository(OrgEhrConnection).findOne({
        where: { orgId: p.effectiveOrgId },
      })
      if (connection == null) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'EHR connection not configured')
        return
      }
      if (!isPatientCsvGateOpen(connection.patientCsvImportedAt)) {
        sendProblem(res, 422, PROBLEM_TYPES.validationFailed, 'Patient CSV has not been imported')
        return
      }

      try {
        const { runSlug } = await harvestService.runClinicalMeasuresForPatient(
          p.effectiveOrgId,
          patient.id,
          p.userId,
        )
        const payload: OrgEhrConnectionSyncResponse = {
          runSlug,
          patientEhrId: patient.ehrId ?? undefined,
        }
        res.status(202).json(payload)
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        if (message === 'Patient missing EHR id') {
          sendProblem(res, 422, PROBLEM_TYPES.badRequest, message)
          return
        }
        if (message === 'Org EHR connection not configured') {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, message)
          return
        }
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Clinical measures sync failed', message)
      }
    },

    getClinicalMeasuresSyncRun: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const runSlugParsed = parseResourceSlugParam(req.params.runSlug)
      if (runSlugParsed === 'invalid' || runSlugParsed == null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid sync run slug')
        return
      }
      const runSlug = runSlugParsed

      const run = await dataSource.getRepository(CdrIngestionRun).findOne({
        where: { slug: runSlug, orgId: p.effectiveOrgId },
      })
      if (run == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Sync run not found')
        return
      }

      const summary = run.errorsSummary ?? {}
      const patientStats = extractPatientMeasurePatients(summary)
      const omitted = extractPatientMeasurePatientsOmitted(summary)
      const first = patientStats[0]

      const payload: CdrClinicalMeasuresSyncRunResponse = {
        slug: run.slug,
        status: run.status,
        finishedAt: run.finishedAt != null ? run.finishedAt.toISOString() : null,
        patientEhrId: first?.patientEhrId ?? null,
        patientMeasurePatients: patientStats,
        ...(omitted > 0 ? { patientMeasurePatientsOmitted: omitted } : {}),
        fatal: typeof summary.fatal === 'string' ? summary.fatal : null,
      }
      res.json(payload)
    },
  }
}
