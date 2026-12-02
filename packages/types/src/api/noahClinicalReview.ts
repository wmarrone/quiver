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

export type NoahRecordTreeCutoffReason = 'node_limit' | 'byte_limit' | 'depth_limit'

export type NoahRecordTreeUnit =
  | { kind: 'recorded'; text: string }
  | { kind: 'missing' }
  | { kind: 'unrecognized'; text: string }

/** One visible node. Encrypted nodes carry the label only. Hidden identity nodes are absent. */
export type NoahRecordTreeNode = {
  recordedName?: string
  label: string
  unknown?: boolean
  unparsed?: boolean
  encrypted?: boolean
  value?: string | number | boolean | null
  unit?: NoahRecordTreeUnit
  expandable?: boolean
  /** Server-issued index cursor. The client sends it back unchanged. */
  cursor?: string
  cutoff?: { reason: NoahRecordTreeCutoffReason; limit: number }
}

export type NoahClinicalReviewAction = {
  captureSlug: string
  dataType: number | null
  label: string
  actionDate: string | null
  sessionId: string | null
  presentation: 'public' | 'stub'
  stubReason?: 'unparsed'
  shortened?: boolean
  omittedField?: boolean
  /** Collapsed root nodes. Values and children arrive from the expand request. */
  outline?: NoahRecordTreeNode[]
  /** A review-budget stub that is still under the display cap can be expanded. */
  expandable?: boolean
  parseRejections?: NoahParseRejection[]
  publicDocument?: NoahEsPublicValue
}

export type NoahActionTreeResponse = {
  captureSlug: string
  presentation: 'public' | 'stub'
  stubReason?: 'unparsed'
  parseRejections?: NoahParseRejection[]
  nodes: NoahRecordTreeNode[]
  continuationCursor?: string
  cutoff?: { reason: NoahRecordTreeCutoffReason; limit: number }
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
