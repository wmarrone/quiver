import type {
  CdrAppointmentTypeRef,
  CdrPatientClinicRef,
  CdrPatientProviderRef,
  CdrPatientVisitItem,
  CdrSourceCaptureSummary,
  CdrVisitListItem,
} from '@quiver/types'
import type { CdrAppointmentType } from '../entities/CdrAppointmentType'
import type { CdrPatient } from '../entities/CdrPatient'
import type { CdrVisit } from '../entities/CdrVisit'
import { patientSummaryRef } from './cdrInvoiceSerialize'

export type SerializedVisitFields = Omit<CdrPatientVisitItem, 'notes' | 'latestCapture'>

export function appointmentTypeRef(
  appointmentType: CdrAppointmentType | null | undefined,
): CdrAppointmentTypeRef | null {
  if (appointmentType == null) return null
  return {
    slug: appointmentType.slug,
    name: appointmentType.name,
    color: appointmentType.color,
    defaultDurationSeconds: appointmentType.defaultDurationSeconds,
  }
}

export function serializeVisitFields(input: {
  visit: CdrVisit
  location: CdrPatientClinicRef | null
  provider: CdrPatientProviderRef | null
  appointmentType: CdrAppointmentTypeRef | null
}): SerializedVisitFields {
  const { visit, location, provider, appointmentType } = input
  return {
    slug: visit.slug,
    scheduledAt: visit.scheduledAt != null ? visit.scheduledAt.toISOString() : null,
    scheduledEndAt: visit.scheduledEndAt != null ? visit.scheduledEndAt.toISOString() : null,
    startedAt: visit.startedAt != null ? visit.startedAt.toISOString() : null,
    endedAt: visit.endedAt != null ? visit.endedAt.toISOString() : null,
    status: visit.status,
    ehrStatusCode: visit.ehrStatusCode,
    ehrOutcomeCode: visit.ehrOutcomeCode,
    location,
    provider,
    appointmentType,
    ehrAppointmentTypeId: visit.ehrAppointmentTypeId,
  }
}

export function serializePatientVisitItem(input: {
  visit: CdrVisit
  location: CdrPatientClinicRef | null
  provider: CdrPatientProviderRef | null
  appointmentType: CdrAppointmentTypeRef | null
  notes: string | null
  latestCapture: CdrSourceCaptureSummary | null
}): CdrPatientVisitItem {
  return {
    ...serializeVisitFields(input),
    notes: input.notes,
    latestCapture: input.latestCapture,
  }
}

export function serializeVisitListItem(input: {
  visit: CdrVisit
  patient: CdrPatient
  location: CdrPatientClinicRef | null
  provider: CdrPatientProviderRef | null
  appointmentType: CdrAppointmentTypeRef | null
  canPhi: boolean
}): CdrVisitListItem {
  return {
    ...serializeVisitFields(input),
    patient: patientSummaryRef(input.patient, input.canPhi),
  }
}
