import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull } from 'typeorm'
import {
  CDR_PATIENT_DETAIL_MEASURES_LIMIT,
  type CdrClinicalMeasuresSyncRunResponse,
  type CdrPatientDetailResponse,
  type CdrPatientListResponse,
  type OrgEhrConnectionSyncResponse,
} from '@quiver/types'
import { CdrAppointmentType } from '../entities/CdrAppointmentType'
import { CdrEhrUser } from '../entities/CdrEhrUser'
import { Location } from '../entities/Location'
import { LocationEhrLink } from '../entities/LocationEhrLink'
import { CdrInvoice } from '../entities/CdrInvoice'
import { CdrLineItem } from '../entities/CdrLineItem'
import { CdrPayment } from '../entities/CdrPayment'
import { CdrPatient } from '../entities/CdrPatient'
import { CdrPatientPolicy } from '../entities/CdrPatientPolicy'
import { CdrPatientDevice } from '../entities/CdrPatientDevice'
import { CdrPatientMeasure } from '../entities/CdrPatientMeasure'
import { CdrSourceCapture } from '../entities/CdrSourceCapture'
import { CdrVisit } from '../entities/CdrVisit'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseResourceSlugParam, requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import { CdrHarvestService } from '../services/cdr/CdrHarvestService'
import { extractPatientMeasurePatients } from '../services/cdr/ingestionRunSummary'
import { CdrIngestionRun } from '../entities/CdrIngestionRun'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import type { MountCdrRoutesDeps } from '../routes/cdr'
import { serializeInvoiceItem, toCaptureSummary } from './cdrInvoiceSerialize'
import { serializePaymentItem } from './cdrPaymentSerialize'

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
      const limit = Math.min(parseInt(String(req.query.limit ?? '50'), 10) || 50, 100)
      const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null

      const qb = dataSource
        .getRepository(CdrPatient)
        .createQueryBuilder('patient')
        .where('patient.orgId = :orgId', { orgId: p.effectiveOrgId })
        .orderBy('patient.familyName', 'ASC')
        .addOrderBy('patient.givenName', 'ASC')
        .addOrderBy('patient.slug', 'ASC')
        .take(limit + 1)

      if (!includeDeactivated) {
        qb.andWhere('patient.deactivatedAt IS NULL')
      }
      if (q.length > 0) {
        qb.andWhere(
          '(patient.givenName LIKE :q OR patient.familyName LIKE :q OR patient.displayFullName LIKE :q OR patient.ehrId LIKE :q)',
          { q: `%${q}%` },
        )
      }
      if (cursor != null) {
        qb.andWhere('patient.slug > :cursor', { cursor })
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

      const rows = await qb.getMany()
      const hasMore = rows.length > limit
      const items = (hasMore ? rows.slice(0, limit) : rows).map(patientListItem)
      const payload: CdrPatientListResponse = {
        items,
        nextCursor: hasMore ? (items[items.length - 1]?.slug ?? null) : null,
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.patient.list,
            resourceType: 'cdr_patient',
            resourceId: 0,
            details: {
              count: items.length,
              filters: {
                q: q.length > 0,
                includeDeactivated,
                hasInsurancePolicy,
                hasRemsMeasures,
              },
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

      const policies = await dataSource.getRepository(CdrPatientPolicy).find({
        where: { patientId: patient.id, orgId: p.effectiveOrgId },
        order: { policyRank: 'ASC', createdAt: 'ASC' },
      })

      const visits = await dataSource.getRepository(CdrVisit).find({
        where: { patientId: patient.id, orgId: p.effectiveOrgId },
        order: { scheduledAt: 'DESC', slug: 'DESC' },
        take: 50,
      })

      const measures = await dataSource.getRepository(CdrPatientMeasure).find({
        where: { patientId: patient.id, orgId: p.effectiveOrgId },
        order: { observedAt: 'DESC', slug: 'DESC' },
        take: CDR_PATIENT_DETAIL_MEASURES_LIMIT,
      })

      const devices = await dataSource.getRepository(CdrPatientDevice).find({
        where: { patientId: patient.id, orgId: p.effectiveOrgId },
        order: { observedAt: 'DESC', slug: 'DESC' },
        take: 50,
      })

      const invoices = await dataSource.getRepository(CdrInvoice).find({
        where: { patientId: patient.id, orgId: p.effectiveOrgId, deactivatedAt: IsNull() },
        order: { issuedAt: 'DESC', slug: 'DESC' },
        take: 50,
      })

      const payments = await dataSource.getRepository(CdrPayment).find({
        where: { patientId: patient.id, orgId: p.effectiveOrgId, deactivatedAt: IsNull() },
        order: { paidAt: 'DESC', slug: 'DESC' },
        take: 50,
      })

      const lineItemsByInvoiceId = new Map<string, CdrLineItem[]>()
      if (invoices.length > 0) {
        const lineItems = await dataSource.getRepository(CdrLineItem).find({
          where: {
            orgId: p.effectiveOrgId,
            invoiceId: In(invoices.map((inv) => inv.id)),
            deactivatedAt: IsNull(),
          },
          order: { slug: 'ASC' },
        })
        for (const line of lineItems) {
          const bucket = lineItemsByInvoiceId.get(line.invoiceId) ?? []
          bucket.push(line)
          lineItemsByInvoiceId.set(line.invoiceId, bucket)
        }
      }

      const visitById = new Map<string, CdrVisit>()
      for (const v of visits) visitById.set(v.id, v)

      const linkedVisitIds = [
        ...new Set(
          measures
            .map((m) => m.visitId)
            .filter((id): id is string => id != null && !visitById.has(id)),
        ),
      ]
      if (linkedVisitIds.length > 0) {
        const linkedVisits = await dataSource
          .getRepository(CdrVisit)
          .findBy({ id: In(linkedVisitIds) })
        for (const v of linkedVisits) visitById.set(v.id, v)
      }

      const deviceById = new Map<number, CdrPatientDevice>()
      for (const d of devices) deviceById.set(d.id, d)

      const locationIds = [
        ...new Set([
          ...visits.map((v) => v.locationId).filter((id) => id != null),
          ...invoices.map((inv) => inv.locationId).filter((id) => id != null),
          ...payments.map((pay) => pay.locationId).filter((id) => id != null),
        ]),
      ]
      const providerIds = [
        ...new Set([
          ...visits.map((v) => v.providerEhrUserId).filter((id) => id != null),
          ...invoices.map((inv) => inv.staffEhrUserId).filter((id) => id != null),
          ...payments.map((pay) => pay.staffEhrUserId).filter((id) => id != null),
        ]),
      ]
      const appointmentTypeIds = [
        ...new Set(visits.map((v) => v.appointmentTypeId).filter((id) => id != null)),
      ]

      const locationById = new Map<number, Location>()
      if (locationIds.length > 0) {
        const locations = await dataSource.getRepository(Location).findBy({ id: In(locationIds) })
        for (const loc of locations) locationById.set(loc.id, loc)
      }

      const providerById = new Map<number, CdrEhrUser>()
      if (providerIds.length > 0) {
        const providers = await dataSource.getRepository(CdrEhrUser).findBy({ id: In(providerIds) })
        for (const prov of providers) providerById.set(prov.id, prov)
      }

      const appointmentTypeById = new Map<number, CdrAppointmentType>()
      if (appointmentTypeIds.length > 0) {
        const types = await dataSource
          .getRepository(CdrAppointmentType)
          .findBy({ id: In(appointmentTypeIds) })
        for (const t of types) appointmentTypeById.set(t.id, t)
      }

      const invoiceById = new Map<string, CdrInvoice>()
      for (const inv of invoices) invoiceById.set(inv.id, inv)
      const paymentInvoiceIds = [
        ...new Set(
          payments
            .map((pay) => pay.invoiceId)
            .filter((id): id is string => id != null && !invoiceById.has(id)),
        ),
      ]
      if (paymentInvoiceIds.length > 0) {
        const linkedInvoices = await dataSource.getRepository(CdrInvoice).findBy({
          id: In(paymentInvoiceIds),
        })
        for (const inv of linkedInvoices) invoiceById.set(inv.id, inv)
      }

      const lineItemById = new Map<string, CdrLineItem>()
      const paymentLineItemIds = [
        ...new Set(payments.map((pay) => pay.lineItemId).filter((id): id is string => id != null)),
      ]
      if (paymentLineItemIds.length > 0) {
        const linkedLineItems = await dataSource.getRepository(CdrLineItem).findBy({
          id: In(paymentLineItemIds),
        })
        for (const line of linkedLineItems) lineItemById.set(line.id, line)
      }

      let preferredClinic: { slug: string; name: string | null } | null = null
      if (patient.preferredClinicEhrId != null && patient.ehrSystem != null) {
        const link = await dataSource.getRepository(LocationEhrLink).findOne({
          where: {
            orgId: p.effectiveOrgId,
            ehrSystem: patient.ehrSystem,
            ehrId: patient.preferredClinicEhrId,
          },
        })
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
          ...visits.map((v) => v.sourceCaptureId),
          ...invoices.map((inv) => inv.sourceCaptureId),
          ...payments.map((pay) => pay.sourceCaptureId),
          ...measures.map((m) => m.sourceCaptureId).filter((id): id is string => id != null),
          ...devices.map((d) => d.sourceCaptureId).filter((id): id is string => id != null),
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

      const canPhi = p.canAccessPhi === true
      const patientCapture =
        patientCaptureId != null ? (captureById.get(patientCaptureId) ?? null) : null

      const payload: CdrPatientDetailResponse = {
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
        visits: visits.map((visit) => {
          const visitCapture = captureById.get(visit.sourceCaptureId) ?? null
          const location =
            visit.locationId != null ? (locationById.get(visit.locationId) ?? null) : null
          const provider =
            visit.providerEhrUserId != null
              ? (providerById.get(visit.providerEhrUserId) ?? null)
              : null
          const appointmentType =
            visit.appointmentTypeId != null
              ? (appointmentTypeById.get(visit.appointmentTypeId) ?? null)
              : null
          return {
            slug: visit.slug,
            scheduledAt: visit.scheduledAt != null ? visit.scheduledAt.toISOString() : null,
            scheduledEndAt:
              visit.scheduledEndAt != null ? visit.scheduledEndAt.toISOString() : null,
            startedAt: visit.startedAt != null ? visit.startedAt.toISOString() : null,
            endedAt: visit.endedAt != null ? visit.endedAt.toISOString() : null,
            status: visit.status,
            ehrStatusCode: visit.ehrStatusCode,
            ehrOutcomeCode: visit.ehrOutcomeCode,
            location: location != null ? { slug: location.slug, name: location.name } : null,
            provider:
              provider != null ? { slug: provider.slug, fullName: provider.fullName } : null,
            appointmentType:
              appointmentType != null
                ? {
                    slug: appointmentType.slug,
                    name: appointmentType.name,
                    color: appointmentType.color,
                    defaultDurationSeconds: appointmentType.defaultDurationSeconds,
                  }
                : null,
            ehrAppointmentTypeId: visit.ehrAppointmentTypeId,
            notes: canPhi ? visit.notes : null,
            latestCapture: visitCapture != null ? toCaptureSummary(visitCapture, canPhi) : null,
          }
        }),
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
        devices: devices.map((device) => {
          const deviceCapture =
            device.sourceCaptureId != null
              ? (captureById.get(device.sourceCaptureId) ?? null)
              : null
          return {
            slug: device.slug,
            model: device.model,
            serialNumber: device.serialNumber,
            ear: device.ear,
            typeCode: device.typeCode,
            subtypeCode: device.subtypeCode,
            observedAt: device.observedAt != null ? device.observedAt.toISOString() : null,
            latestCapture: deviceCapture != null ? toCaptureSummary(deviceCapture, canPhi) : null,
          }
        }),
        invoices: invoices.map((invoice) => {
          const invoiceCapture = captureById.get(invoice.sourceCaptureId) ?? null
          const lines = lineItemsByInvoiceId.get(invoice.id) ?? []
          const location =
            invoice.locationId != null ? (locationById.get(invoice.locationId) ?? null) : null
          const staffUser =
            invoice.staffEhrUserId != null
              ? (providerById.get(invoice.staffEhrUserId) ?? null)
              : null
          return serializeInvoiceItem({
            invoice,
            lineItems: lines,
            location,
            staff: staffUser,
            invoiceCapture,
            canPhi,
          })
        }),
        payments: payments.map((payment) => {
          const paymentCapture = captureById.get(payment.sourceCaptureId) ?? null
          const invoice =
            payment.invoiceId != null ? (invoiceById.get(payment.invoiceId) ?? null) : null
          const lineItem =
            payment.lineItemId != null ? (lineItemById.get(payment.lineItemId) ?? null) : null
          const location =
            payment.locationId != null ? (locationById.get(payment.locationId) ?? null) : null
          const staffUser =
            payment.staffEhrUserId != null
              ? (providerById.get(payment.staffEhrUserId) ?? null)
              : null
          return serializePaymentItem({
            payment,
            invoice,
            lineItem,
            location,
            staff: staffUser,
            paymentCapture,
            canPhi,
          })
        }),
        latestCapture: patientCapture != null ? toCaptureSummary(patientCapture, canPhi) : null,
        rawPayloadAccess: canPhi ? 'granted' : 'denied',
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
      const first = patientStats[0]

      const payload: CdrClinicalMeasuresSyncRunResponse = {
        slug: run.slug,
        status: run.status,
        finishedAt: run.finishedAt != null ? run.finishedAt.toISOString() : null,
        patientEhrId: first?.patientEhrId ?? null,
        patientMeasurePatients: patientStats,
        fatal: typeof summary.fatal === 'string' ? summary.fatal : null,
      }
      res.json(payload)
    },
  }
}
