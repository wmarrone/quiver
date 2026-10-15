export type DualWrittenEntity = 'patient' | 'visit' | 'line_item'

export type OwnershipClass =
  | 'exclude'
  | 'identityRequired'
  | 'identityFillNull'
  | 'provenance'
  | 'api'
  | 'csv'
  | 'shared'

export type OwnershipEntry = {
  klass: OwnershipClass
  feedMustNotProject?: boolean
}

const EXCLUDE: OwnershipEntry = { klass: 'exclude' }
const IDENTITY_REQUIRED: OwnershipEntry = { klass: 'identityRequired' }
const IDENTITY_FILL_NULL: OwnershipEntry = { klass: 'identityFillNull' }
const PROVENANCE: OwnershipEntry = { klass: 'provenance' }
const API: OwnershipEntry = { klass: 'api' }
const CSV: OwnershipEntry = { klass: 'csv' }
const CSV_NO_FEED: OwnershipEntry = { klass: 'csv', feedMustNotProject: true }
const SHARED: OwnershipEntry = { klass: 'shared' }

const COMMON_EXCLUDE = {
  id: EXCLUDE,
  slug: EXCLUDE,
  orgId: EXCLUDE,
  ehrSystem: EXCLUDE,
  ehrId: EXCLUDE,
  createdAt: EXCLUDE,
  updatedAt: EXCLUDE,
  sourceCaptureId: EXCLUDE,
  csvSourceUpdatedAt: EXCLUDE,
  apiSourceUpdatedAt: EXCLUDE,
  sharedFieldsSourceUpdatedAt: EXCLUDE,
} as const

export const PATIENT_OWNERSHIP = {
  ...COMMON_EXCLUDE,
  ehrCreatedAt: PROVENANCE,
  ehrUpdatedAt: PROVENANCE,
  noahPatientGuid: API,
  noahDeletedAt: EXCLUDE,
  noahMergedIntoPatientId: EXCLUDE,
  preferredCommunicationMethod: API,
  doNotEmail: API,
  doNotMessage: API,
  photoUrl: API,
  crmSegment: API,
  unreadInboundMessageCount: API,
  referralSourceEhrId: API,
  referralSourceName: API,
  subReferralSourceEhrId: API,
  subReferralSourceName: API,
  primaryCarePhysicianName: API,
  referringPhysicianName: API,
  preferredClinicEhrId: API,
  preferredProviderEhrId: API,
  givenName: SHARED,
  familyName: SHARED,
  middleName: SHARED,
  preferredName: SHARED,
  displayFullName: SHARED,
  title: SHARED,
  dateOfBirth: SHARED,
  sex: SHARED,
  gender: SHARED,
  maritalStatus: SHARED,
  email: SHARED,
  phone: SHARED,
  phoneType: SHARED,
  secondaryPhone: SHARED,
  secondaryPhoneType: SHARED,
  addressLine1: SHARED,
  addressLine2: SHARED,
  city: SHARED,
  state: SHARED,
  country: SHARED,
  postalCode: SHARED,
  deactivatedAt: SHARED,
} as const satisfies Record<string, OwnershipEntry>

export const VISIT_OWNERSHIP = {
  ...COMMON_EXCLUDE,
  visitAnchorAt: EXCLUDE,
  visitAnchorDate: EXCLUDE,
  patientId: IDENTITY_REQUIRED,
  locationId: IDENTITY_FILL_NULL,
  appointmentTypeId: IDENTITY_FILL_NULL,
  ehrCreatedAt: PROVENANCE,
  ehrUpdatedAt: PROVENANCE,
  notes: API,
  providerEhrUserId: API,
  ehrProviderId: API,
  ehrAppointmentTypeId: API,
  ehrStatusCode: API,
  startedAt: API,
  endedAt: API,
  ehrOutcomeCode: API,
  outcome: CSV,
  outcomeReason: CSV,
  outcomeNotes: CSV,
  isOpportunity: CSV,
  companionPresent: CSV,
  hearingAidDemoPerformed: CSV,
  companionType: CSV,
  companionName: CSV,
  patientFeedbackRating: CSV,
  patientFeedbackText: CSV,
  referralSourceName: CSV,
  subReferralSourceName: CSV,
  createdByName: CSV,
  assignedTags: CSV,
  scheduledAt: SHARED,
  scheduledEndAt: SHARED,
  status: SHARED,
  deactivatedAt: SHARED,
} as const satisfies Record<string, OwnershipEntry>

export const LINE_ITEM_OWNERSHIP = {
  ...COMMON_EXCLUDE,
  invoiceId: IDENTITY_REQUIRED,
  ehrCreatedAt: PROVENANCE,
  ehrUpdatedAt: PROVENANCE,
  typeCode: CSV,
  subtypeCode: CSV,
  itemType: CSV,
  itemSubtype: CSV,
  manufacturerWarrantyExpiration: CSV,
  lossAndDamageWarrantyExpiration: CSV,
  assignedTags: CSV,
  /** Set only by Phase 6a. Neither feed nor API harvest may write it. */
  legacyEhrId: EXCLUDE,
  tier: CSV,
  serialNumber: CSV,
  referralSource: CSV,
  subReferralSource: CSV,
  costCents: CSV,
  taxableAmountCents: CSV,
  lineAmountReturnedCents: CSV,
  lineAmountPaidCents: CSV,
  patientResponsibilityCents: API,
  insurerResponsibilityCents: API,
  billable: API,
  lineAmountAdjustedCents: CSV_NO_FEED,
  description: SHARED,
  cptCode: SHARED,
  quantity: SHARED,
  unitAmountCents: SHARED,
  totalAmountCents: SHARED,
  taxable: SHARED,
  taxRate: SHARED,
  lineTaxCents: SHARED,
  returnedAt: SHARED,
  exchangedAt: SHARED,
  deliveredAt: SHARED,
  deactivatedAt: SHARED,
} as const satisfies Record<string, OwnershipEntry>

export const OWNERSHIP_BY_ENTITY: Record<
  DualWrittenEntity,
  Readonly<Record<string, OwnershipEntry>>
> = {
  patient: PATIENT_OWNERSHIP,
  visit: VISIT_OWNERSHIP,
  line_item: LINE_ITEM_OWNERSHIP,
}

/** Overlay-only patient fields — map test is this list ⊆ union(list projection, overlay). */
export const PATIENT_OVERLAY_API_FIELDS = [
  'preferredCommunicationMethod',
  'doNotEmail',
  'doNotMessage',
  'photoUrl',
  'crmSegment',
  'unreadInboundMessageCount',
  'referralSourceEhrId',
  'referralSourceName',
  'subReferralSourceEhrId',
  'subReferralSourceName',
  'primaryCarePhysicianName',
  'referringPhysicianName',
] as const

export function ownershipEntry(
  entity: DualWrittenEntity,
  column: string,
): OwnershipEntry | undefined {
  return OWNERSHIP_BY_ENTITY[entity][column]
}

export function columnsOfClass(entity: DualWrittenEntity, klass: OwnershipClass): string[] {
  return Object.entries(OWNERSHIP_BY_ENTITY[entity])
    .filter(([, entry]) => entry.klass === klass)
    .map(([col]) => col)
}

export function feedMustNotProjectColumns(entity: DualWrittenEntity): string[] {
  return Object.entries(OWNERSHIP_BY_ENTITY[entity])
    .filter(([, entry]) => entry.feedMustNotProject === true)
    .map(([col]) => col)
}

export function assertOwnershipMapComplete(
  entity: DualWrittenEntity,
  liveColumns: readonly string[],
): void {
  const map = OWNERSHIP_BY_ENTITY[entity]
  const unknown = liveColumns.filter((col) => map[col] == null)
  if (unknown.length > 0) {
    throw new Error(`ownership map: unknown ${entity} columns: ${unknown.join(', ')}`)
  }
}

export function channelOwnedClass(channel: 'api' | 'csv' | 'ui_report'): 'api' | 'csv' {
  return channel === 'api' ? 'api' : 'csv'
}
