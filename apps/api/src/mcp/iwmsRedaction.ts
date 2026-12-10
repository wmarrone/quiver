import type {
  ContactResponse,
  DocumentResponse,
  EquipmentResponse,
  IwmsListResource,
  LocationEhrLinkResponse,
  LocationHoursEntry,
  LocationResponse,
  LocationTagResponse,
  OperatingUnitMemberLeaf,
  OperatingUnitMemberLocation,
  OperatingUnitResponse,
  OpsLicenseResponse,
  OrgOperationalProfileResponse,
  ScheduledWorkItemResponse,
  VendorContractResponse,
  VendorResponse,
} from '@quiver/types'
import { IWMS_LIST_RESOURCES } from '@quiver/types'
import type { IwmsUpdateResource } from './iwmsWriteCatalog'
import { isRecord } from './mcpToolContract'

type StripOrKeep = 'keep' | 'strip'

type NestedRef<T extends object> = { readonly nested: FieldClassification<T> }

type ClassifyField<T> = T extends readonly (infer E)[]
  ? E extends object
    ? NestedRef<E> | 'strip'
    : StripOrKeep
  : T extends object
    ? NestedRef<T> | 'strip'
    : StripOrKeep

/** Every key of a response type is keep, strip, or a nested classification. */
export type FieldClassification<T> = {
  readonly [K in keyof Required<T>]: ClassifyField<NonNullable<T[K]>>
}

type ClassLeaf = 'keep' | 'strip' | { readonly nested: Readonly<Record<string, ClassLeaf>> }

export type RemovalNode = {
  strip: ReadonlySet<string>
  nested: Readonly<Record<string, RemovalNode>>
}

function removalFrom(classification: Readonly<Record<string, ClassLeaf>>): RemovalNode {
  const strip = new Set<string>()
  const nested: Record<string, RemovalNode> = {}
  for (const [key, rule] of Object.entries(classification)) {
    if (rule === 'strip') strip.add(key)
    else if (typeof rule === 'object') nested[key] = removalFrom(rule.nested)
  }
  return { strip, nested }
}

const LOCATION_HOURS_FIELDS = {
  dayOfWeek: 'keep',
  opensAt: 'keep',
  closesAt: 'keep',
  isClosed: 'keep',
} as const satisfies FieldClassification<LocationHoursEntry>

const LOCATION_EHR_LINK_FIELDS = {
  slug: 'keep',
  locationSlug: 'keep',
  ehrId: 'keep',
  ehrName: 'keep',
  isCdrPrimary: 'keep',
  deactivatedAt: 'keep',
} as const satisfies FieldClassification<LocationEhrLinkResponse>

const SCHEDULED_WORK_FIELDS = {
  slug: 'keep',
  kind: 'keep',
  status: 'keep',
  outcome: 'keep',
  attempt: 'keep',
  availableAt: 'keep',
  claimedAt: 'keep',
  finishedAt: 'keep',
} as const satisfies FieldClassification<ScheduledWorkItemResponse>

/** Exported for the build-breaking classification cases. */
export const LOCATION_FIELDS = {
  id: 'strip',
  slug: 'keep',
  orgId: 'strip',
  ownerOrgSlug: 'keep',
  ownerName: 'keep',
  ownerEhrSystem: 'keep',
  ownerEhrPracticeId: 'keep',
  name: 'keep',
  type: 'keep',
  addressLine1: 'keep',
  addressLine2: 'keep',
  city: 'keep',
  state: 'keep',
  postalCode: 'keep',
  country: 'keep',
  phone: 'keep',
  phoneExt: 'keep',
  phoneType: 'keep',
  email: 'keep',
  clinicType: 'keep',
  fax: 'keep',
  website: 'keep',
  taxId: 'keep',
  squareFootage: 'keep',
  treatmentRoomCount: 'keep',
  internalCode: 'keep',
  timeZone: 'keep',
  tenure: 'keep',
  hasMortgage: 'keep',
  occupiedSince: 'keep',
  operatingSchedule: 'keep',
  operationalStatus: 'keep',
  acquiredDate: 'keep',
  hours: { nested: LOCATION_HOURS_FIELDS },
  openedOn: 'keep',
  operatingUnitSlug: 'keep',
  tagSlugs: 'keep',
  deactivatedAt: 'keep',
  createdAt: 'keep',
  updatedAt: 'keep',
  ehrLinks: { nested: LOCATION_EHR_LINK_FIELDS },
  backgroundWork: { nested: SCHEDULED_WORK_FIELDS },
} as const satisfies FieldClassification<LocationResponse>

const MEMBER_LEAF_FIELDS = {
  slug: 'keep',
  name: 'keep',
  ownerOrgSlug: 'keep',
  ownerName: 'keep',
} as const satisfies FieldClassification<OperatingUnitMemberLeaf>

const MEMBER_LOCATION_FIELDS = {
  slug: 'keep',
  name: 'keep',
  ownerOrgSlug: 'keep',
  ownerName: 'keep',
} as const satisfies FieldClassification<OperatingUnitMemberLocation>

const OPERATING_UNIT_FIELDS = {
  id: 'strip',
  slug: 'keep',
  orgId: 'strip',
  ownerOrgSlug: 'keep',
  ownerName: 'keep',
  ownerEhrSystem: 'keep',
  ownerEhrPracticeId: 'keep',
  name: 'keep',
  code: 'keep',
  kind: 'keep',
  memberLeafUnits: { nested: MEMBER_LEAF_FIELDS },
  memberLocations: { nested: MEMBER_LOCATION_FIELDS },
  deactivatedAt: 'keep',
  createdAt: 'keep',
  updatedAt: 'keep',
} as const satisfies FieldClassification<OperatingUnitResponse>

const LOCATION_TAG_FIELDS = {
  id: 'strip',
  slug: 'keep',
  orgId: 'strip',
  ownerOrgSlug: 'keep',
  ownerName: 'keep',
  ownerEhrSystem: 'keep',
  ownerEhrPracticeId: 'keep',
  name: 'keep',
  deactivatedAt: 'keep',
  createdAt: 'keep',
  updatedAt: 'keep',
} as const satisfies FieldClassification<LocationTagResponse>

const ORG_PROFILE_FIELDS = {
  id: 'strip',
  slug: 'keep',
  orgId: 'strip',
  legalNames: 'keep',
  dbaNames: 'keep',
  taxId: 'keep',
  entityStructure: 'keep',
  yearFounded: 'keep',
  hqAddressLine1: 'keep',
  hqAddressLine2: 'keep',
  hqCity: 'keep',
  hqState: 'keep',
  hqPostalCode: 'keep',
  hqCountry: 'keep',
  acquisitionDate: 'keep',
  notes: 'keep',
  ownerContactSlug: 'keep',
  ownerContactName: 'keep',
  ownerContactTitle: 'keep',
  primaryContactSlug: 'keep',
  primaryContactName: 'keep',
  primaryContactTitle: 'keep',
  deactivatedAt: 'keep',
  createdAt: 'keep',
  updatedAt: 'keep',
  reactivated: 'keep',
} as const satisfies FieldClassification<OrgOperationalProfileResponse>

const CONTACT_FIELDS = {
  id: 'strip',
  slug: 'keep',
  orgId: 'strip',
  prefix: 'keep',
  firstName: 'keep',
  lastName: 'keep',
  suffix: 'keep',
  displayName: 'keep',
  email: 'keep',
  phone: 'keep',
  phoneExt: 'keep',
  title: 'keep',
  notes: 'keep',
  deactivatedAt: 'keep',
  createdAt: 'keep',
  updatedAt: 'keep',
} as const satisfies FieldClassification<ContactResponse>

const VENDOR_FIELDS = {
  id: 'strip',
  slug: 'keep',
  orgId: 'strip',
  name: 'keep',
  website: 'keep',
  phone: 'keep',
  phoneExt: 'keep',
  addressLine1: 'keep',
  addressLine2: 'keep',
  city: 'keep',
  state: 'keep',
  postalCode: 'keep',
  country: 'keep',
  notes: 'keep',
  defaultContactSlug: 'keep',
  deactivatedAt: 'keep',
  createdAt: 'keep',
  updatedAt: 'keep',
} as const satisfies FieldClassification<VendorResponse>

const EQUIPMENT_FIELDS = {
  id: 'strip',
  slug: 'keep',
  orgId: 'strip',
  ownerOrgSlug: 'keep',
  ownerName: 'keep',
  category: 'keep',
  equipmentType: 'keep',
  make: 'keep',
  model: 'keep',
  serialNumber: 'keep',
  purchaseCostCents: 'keep',
  currentValueCents: 'keep',
  purchaseDate: 'keep',
  warrantyExpiration: 'keep',
  condition: 'keep',
  isSpare: 'keep',
  notes: 'keep',
  calibrationDate: 'keep',
  calibrationDueDate: 'keep',
  assignedToUserSlug: 'keep',
  locationSlugs: 'keep',
  deactivatedAt: 'keep',
  createdAt: 'keep',
  updatedAt: 'keep',
} as const satisfies FieldClassification<EquipmentResponse>

const VENDOR_CONTRACT_FIELDS = {
  id: 'strip',
  slug: 'keep',
  orgId: 'strip',
  ownerOrgSlug: 'keep',
  ownerName: 'keep',
  scope: 'keep',
  locationSlug: 'keep',
  vendorSlug: 'keep',
  vendorName: 'keep',
  vendorDeactivated: 'keep',
  contractType: 'keep',
  contractTypeUnknown: 'keep',
  insuranceType: 'keep',
  insuranceTypeUnknown: 'keep',
  description: 'keep',
  amountCents: 'keep',
  billingFrequency: 'keep',
  startDate: 'keep',
  endDate: 'keep',
  renewalDate: 'keep',
  autoRenew: 'keep',
  cancellationNoticeDays: 'keep',
  accountNumber: 'keep',
  contactSlug: 'keep',
  contactName: 'keep',
  contactTitle: 'keep',
  contactDeactivated: 'keep',
  portalUrl: 'keep',
  status: 'keep',
  notes: 'keep',
  appliesToLocationSlugs: 'keep',
  appliesToPracticeSlugs: 'keep',
  documentCount: 'keep',
  hasPendingDocument: 'keep',
  deactivatedAt: 'keep',
  createdAt: 'keep',
  updatedAt: 'keep',
  steps: {
    nested: {
      slug: 'keep',
      effectiveDate: 'keep',
      amountCents: 'keep',
      note: 'keep',
    },
  },
} as const satisfies FieldClassification<VendorContractResponse>

const OPS_LICENSE_FIELDS = {
  id: 'strip',
  slug: 'keep',
  orgId: 'strip',
  ownerOrgSlug: 'keep',
  ownerName: 'keep',
  scope: 'keep',
  locationSlug: 'keep',
  licenseType: 'keep',
  licenseTypeUnknown: 'keep',
  issuingAuthority: 'keep',
  licenseNumber: 'keep',
  issuedDate: 'keep',
  expirationDate: 'keep',
  renewalDate: 'keep',
  status: 'keep',
  contactSlug: 'keep',
  contactName: 'keep',
  contactTitle: 'keep',
  contactDeactivated: 'keep',
  portalUrl: 'keep',
  notes: 'keep',
  appliesToLocationSlugs: 'keep',
  appliesToPracticeSlugs: 'keep',
  deactivatedAt: 'keep',
  createdAt: 'keep',
  updatedAt: 'keep',
} as const satisfies FieldClassification<OpsLicenseResponse>

const DOCUMENT_FIELDS = {
  id: 'strip',
  slug: 'keep',
  orgId: 'strip',
  hostType: 'keep',
  hostSlug: 'keep',
  hostLabel: 'keep',
  documentType: 'keep',
  title: 'keep',
  fileName: 'keep',
  contentType: 'keep',
  byteSize: 'keep',
  status: 'keep',
  notes: 'keep',
  uploadedByUserSlug: 'keep',
  deactivatedAt: 'keep',
  createdAt: 'keep',
  updatedAt: 'keep',
} as const satisfies FieldClassification<DocumentResponse>

const CLASSIFICATION = {
  location: LOCATION_FIELDS,
  operating_unit: OPERATING_UNIT_FIELDS,
  location_tag: LOCATION_TAG_FIELDS,
  org_profile: ORG_PROFILE_FIELDS,
  contact: CONTACT_FIELDS,
  vendor: VENDOR_FIELDS,
  equipment: EQUIPMENT_FIELDS,
  vendor_contract: VENDOR_CONTRACT_FIELDS,
  ops_license: OPS_LICENSE_FIELDS,
  document: DOCUMENT_FIELDS,
} as const satisfies Record<IwmsListResource, Readonly<Record<string, ClassLeaf>>>

export const REMOVAL_BY_RESOURCE: Record<IwmsListResource, RemovalNode> = {
  location: removalFrom(CLASSIFICATION.location),
  operating_unit: removalFrom(CLASSIFICATION.operating_unit),
  location_tag: removalFrom(CLASSIFICATION.location_tag),
  org_profile: removalFrom(CLASSIFICATION.org_profile),
  contact: removalFrom(CLASSIFICATION.contact),
  vendor: removalFrom(CLASSIFICATION.vendor),
  equipment: removalFrom(CLASSIFICATION.equipment),
  vendor_contract: removalFrom(CLASSIFICATION.vendor_contract),
  ops_license: removalFrom(CLASSIFICATION.ops_license),
  document: removalFrom(CLASSIFICATION.document),
}

export const WRITE_RESPONSE_RESOURCE = {
  location_tag: 'location_tag',
  location: 'location',
  operating_unit: 'operating_unit',
  contact: 'contact',
  vendor: 'vendor',
  equipment: 'equipment',
  vendor_contract: 'vendor_contract',
  ops_license: 'ops_license',
  org_profile: 'org_profile',
  operating_unit_members: 'operating_unit',
  document: 'document',
} as const satisfies Record<IwmsUpdateResource, IwmsListResource>

export function isIwmsUpdateResource(resource: string): resource is IwmsUpdateResource {
  return Object.prototype.hasOwnProperty.call(WRITE_RESPONSE_RESOURCE, resource)
}

function copyKept(value: unknown): unknown {
  if (Array.isArray(value)) return value.slice()
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) out[key] = value[key]
  return out
}

function redactValue(value: unknown, node: RemovalNode): unknown {
  if (Array.isArray(value)) return value.map((item) => redactValue(item, node))
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    if (node.strip.has(key)) continue
    const child = node.nested[key]
    const current = value[key]
    if (child != null) out[key] = current == null ? current : redactValue(current, child)
    else out[key] = copyKept(current)
  }
  return out
}

/** A new list or record. The input is not mutated. Unknown keys are copied. */
export function redactIwmsBody(body: unknown, resource: IwmsListResource): unknown {
  return redactValue(body, REMOVAL_BY_RESOURCE[resource])
}

/** Every list resource has a node. Used by the missing-entry test. */
export function removalResources(): readonly IwmsListResource[] {
  return IWMS_LIST_RESOURCES
}
