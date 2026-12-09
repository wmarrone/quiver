import { Between, IsNull, type DataSource } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrVisit } from '../../../entities/CdrVisit'
import { Org } from '../../../entities/Org'
import { isActivePatient } from '../activePatient'
import { liveAppointmentType, liveVisitWhere } from '../liveVisit'
import type { CdrLaunchLookupStore, CdrLaunchLookupVisitRecord } from './cdrLaunchLookupService'

function toRecord(visit: CdrVisit): CdrLaunchLookupVisitRecord {
  const liveType = liveAppointmentType(visit)
  return {
    slug: visit.slug,
    patientId: visit.patientId,
    deactivatedAt: visit.deactivatedAt,
    scheduledAt: visit.scheduledAt,
    status: visit.status,
    locationTimeZone: visit.location?.timeZone ?? null,
    appointmentTypeName: liveType?.name ?? null,
  }
}

export function createTypeormCdrLaunchLookupStore(dataSource: DataSource): CdrLaunchLookupStore {
  return {
    async findActivePatient(orgId, patientSlug) {
      const patient = await dataSource.getRepository(CdrPatient).findOne({
        where: { orgId, slug: patientSlug },
      })
      if (patient == null || !isActivePatient(patient)) return null
      return { id: patient.id, slug: patient.slug }
    },

    async findOrgEhrSystem(orgId) {
      const org = await dataSource.getRepository(Org).findOne({
        select: { id: true, ehrSystem: true },
        where: { id: orgId, deactivatedAt: IsNull() },
      })
      return org?.ehrSystem ?? null
    },

    async findVisitByEhrId(orgId, ehrSystem, ehrId) {
      // Hits UQ_cdr_visit_org_ehr (org_id, ehr_system, ehr_id) with an exact bound `=` predicate.
      const visit = await dataSource.getRepository(CdrVisit).findOne({
        where: { orgId, ehrSystem, ehrId },
        relations: { location: true, appointmentType: true },
      })
      return visit != null ? toRecord(visit) : null
    },

    async listPatientVisitsInWindow(orgId, patientId, windowStart, windowEnd) {
      // Hits IX_cdr_visit_patient_scheduled (org_id, patient_id, scheduled_at).
      const visits = await dataSource.getRepository(CdrVisit).find({
        where: {
          ...liveVisitWhere(orgId, patientId),
          scheduledAt: Between(windowStart, windowEnd),
        },
        relations: { location: true, appointmentType: true },
        order: { scheduledAt: 'ASC', slug: 'ASC' },
      })
      return visits.map(toRecord)
    },
  }
}
