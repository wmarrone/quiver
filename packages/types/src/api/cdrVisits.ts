import type {
  CdrAppointmentTypeRef,
  CdrPatientClinicRef,
  CdrPatientListItem,
  CdrPatientProviderRef,
} from './cdrPatients.js'

export type CdrVisitListPatientRef = Pick<
  CdrPatientListItem,
  'slug' | 'displayFullName' | 'givenName' | 'familyName' | 'ehrId'
>

export type CdrVisitListItem = {
  slug: string
  scheduledAt: string | null
  scheduledEndAt: string | null
  startedAt: string | null
  endedAt: string | null
  status: string | null
  ehrStatusCode: number | null
  ehrOutcomeCode: number | null
  location: CdrPatientClinicRef | null
  provider: CdrPatientProviderRef | null
  appointmentType: CdrAppointmentTypeRef | null
  ehrAppointmentTypeId: string | null
  patient: CdrVisitListPatientRef
}

export type CdrVisitListResponse = {
  items: CdrVisitListItem[]
  page: number
  pageSize: number
  total: number
}
