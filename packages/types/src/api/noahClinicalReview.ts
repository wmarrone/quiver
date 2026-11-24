import type { CdrPatientListItem, CdrPatientListResponse } from './cdrPatients.js'
import type { NoahParseRejection } from '../noahParseRejection.js'
import type { NoahPatientRecordField } from './noahReadable.js'

export type NoahClinicalReviewListItem = CdrPatientListItem

export type NoahClinicalReviewListResponse = CdrPatientListResponse

export type NoahEsPublicValue =
  | string
  | number
  | boolean
  | null
  | NoahEsPublicValue[]
  | { [key: string]: NoahEsPublicValue }

export type NoahClinicalReviewAction = {
  captureSlug: string
  dataType: number | null
  label: string
  actionDate: string | null
  sessionId: string | null
  presentation: 'public' | 'stub'
  stubReason?: 'private' | 'unparsed'
  shortened?: boolean
  omittedField?: boolean
  parseRejections?: NoahParseRejection[]
  publicDocument?: NoahEsPublicValue
}

export type NoahClinicalReviewSession = {
  sessionId: string | null
  actions: NoahClinicalReviewAction[]
}

export type NoahClinicalReviewPatient = {
  slug: string
  givenName: string | null
  familyName: string | null
  middleName: string | null
  displayFullName: string | null
  dateOfBirth: string | null
  email: string | null
  phone: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  state: string | null
  country: string | null
  postalCode: string | null
  deactivatedAt: string | null
}

export type NoahClinicalReviewDetailResponse = {
  patient: NoahClinicalReviewPatient
  /** Registry-listed patient fields in catalog order. Identity fields and T1 have no entry. */
  record: NoahPatientRecordField[]
  sessions: NoahClinicalReviewSession[]
}
