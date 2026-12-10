import { IsNull, type FindOptionsWhere } from 'typeorm'
import type { CdrVisit } from '../../entities/CdrVisit'

/** Shared TypeORM WHERE fragment for live visits bound to a specific patient in an org. */
export function liveVisitWhere(orgId: number, patientId: number): FindOptionsWhere<CdrVisit> {
  return {
    orgId,
    patientId,
    deactivatedAt: IsNull(),
  }
}

/** Shared live-row predicate used by both care visit workspace resolution and launch lookup. */
export function isLiveVisitForPatient(
  visit: Pick<CdrVisit, 'patientId' | 'deactivatedAt'> | null | undefined,
  patientId: number,
): boolean {
  return visit != null && visit.deactivatedAt == null && visit.patientId === patientId
}

/** Return the visit's appointment type only when it is live (not deactivated). */
export function liveAppointmentType<T extends { deactivatedAt: Date | null }>(visit: {
  appointmentType?: T | null
}): T | null {
  return visit.appointmentType != null && visit.appointmentType.deactivatedAt == null
    ? visit.appointmentType
    : null
}
