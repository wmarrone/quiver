import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { CdrPatientDetailResponse, CdrPatientListResponse } from '@quiver/types'
import { CdrClinic } from '../entities/CdrClinic'
import { CdrEhrUser } from '../entities/CdrEhrUser'
import { CdrPatient } from '../entities/CdrPatient'
import { CdrPatientPolicy } from '../entities/CdrPatientPolicy'
import { CdrSourceCapture } from '../entities/CdrSourceCapture'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'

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

export function createCdrPatientController(dataSource: DataSource): {
  list: RequestHandler
  get: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const hasInsurancePolicy = parseBoolQuery(req.query.hasInsurancePolicy)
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

      const rows = await qb.getMany()
      const hasMore = rows.length > limit
      const items = (hasMore ? rows.slice(0, limit) : rows).map(patientListItem)
      const payload: CdrPatientListResponse = {
        items,
        nextCursor: hasMore ? (items[items.length - 1]?.slug ?? null) : null,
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

      let preferredClinic: { slug: string; name: string | null } | null = null
      if (patient.preferredClinicEhrId != null && patient.ehrSystem != null) {
        const clinic = await dataSource.getRepository(CdrClinic).findOne({
          where: {
            orgId: p.effectiveOrgId,
            ehrSystem: patient.ehrSystem,
            ehrId: patient.preferredClinicEhrId,
          },
        })
        if (clinic != null) {
          preferredClinic = { slug: clinic.slug, name: clinic.name }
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

      let latestCapture: CdrSourceCapture | null = null
      if (patient.sourceCaptureId != null) {
        latestCapture = await dataSource.getRepository(CdrSourceCapture).findOne({
          where: { id: patient.sourceCaptureId },
        })
      }

      const canPhi = p.canAccessPhi === true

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
        policies: policies.map((pol) => ({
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
        })),
        preferredClinic,
        preferredProvider,
        latestCapture:
          latestCapture != null
            ? {
                slug: latestCapture.slug,
                ehrRecordKind: latestCapture.ehrRecordKind,
                payloadHash: latestCapture.payloadHash,
                lastSeenAt: latestCapture.lastSeenAt.toISOString(),
                ...(canPhi ? { rawPayload: latestCapture.rawPayload } : {}),
              }
            : null,
        rawPayloadAccess: canPhi ? 'granted' : 'denied',
      }
      res.json(payload)
    },
  }
}
