export type CandidateVisit = {
  id: string
  slug: string
  status: string | null
  scheduledAt: Date | null
  endedAt: Date | null
  visitAnchorAt: Date | null
  quiverAppointmentTypeKey: string | null
  typeName: string | null
  locationName: string | null
  providerName: string | null
  deactivatedAt: Date | null
}

export type CandidateDevice = {
  id: number
  slug: string
  typeCode: string
  observedAt: Date | null
  isInUse: boolean
  deactivatedAt: Date | null
  discardedAt: Date | null
  lineReturnedAt: Date | null
  lineDeliveredAt: Date | null
}

export type CandidatePatient = {
  id: number
  slug: string
  givenName: string | null
  familyName: string | null
  preferredName: string | null
  displayFullName: string | null
  dateOfBirth: string | null
  email: string | null
  phone: string | null
  city: string | null
  state: string | null
  postalCode: string | null
  doNotEmail: boolean
  doNotMessage: boolean
  deactivatedAt: Date | null
}

export type CandidateGraph = {
  patient: CandidatePatient
  visits: CandidateVisit[]
  devices: CandidateDevice[]
  liveMembershipOnThisList: boolean
}

export type MatchTrigger =
  | { arm: 'visit'; visitId: string; triggerKey: string }
  | { arm: 'device'; deviceId: number; triggerKey: string }

export type MatchResult = {
  matched: boolean
  trigger?: MatchTrigger
}

export class CriteriaNotImplementedError extends Error {
  readonly code = 'not_implemented'
  constructor(readonly eventKey: string) {
    super(`${eventKey} is not implemented until D2 mapping exists`)
    this.name = 'CriteriaNotImplementedError'
  }
}
