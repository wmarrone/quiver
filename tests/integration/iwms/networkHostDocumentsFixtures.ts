import { Readable } from 'node:stream'
import {
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
  EQUIPMENT_CATEGORY_BY_KEY,
  generateSlug,
  LICENSE_TYPE_BY_KEY,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  roleKeysForUser,
  type DocumentHostTypeKey,
  type FeatureKey,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { Document } from '../../../apps/api/src/entities/Document'
import { Equipment } from '../../../apps/api/src/entities/Equipment'
import { EquipmentLocation } from '../../../apps/api/src/entities/EquipmentLocation'
import { Location } from '../../../apps/api/src/entities/Location'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { OperatingUnitMemberLocation } from '../../../apps/api/src/entities/OperatingUnitMemberLocation'
import { OpsLicense } from '../../../apps/api/src/entities/OpsLicense'
import { OpsLicenseLocation } from '../../../apps/api/src/entities/OpsLicenseLocation'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { OrgRelationship } from '../../../apps/api/src/entities/OrgRelationship'
import { User } from '../../../apps/api/src/entities/User'
import { UserFeatureAssignment } from '../../../apps/api/src/entities/UserFeatureAssignment'
import { UserFeatureAssignmentPractice } from '../../../apps/api/src/entities/UserFeatureAssignmentPractice'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { Vendor } from '../../../apps/api/src/entities/Vendor'
import { VendorContract } from '../../../apps/api/src/entities/VendorContract'
import { VendorContractLocation } from '../../../apps/api/src/entities/VendorContractLocation'
import type { NonclinicalScope } from '../../../apps/api/src/services/authz/resolveNonclinicalScope'
import type { DocumentStorageService } from '../../../apps/api/src/services/documents/DocumentStorageService'
import type { Principal } from '../../../apps/api/src/types/principal'
import { seedNetworkIwmsAssignments } from '../../../apps/api/src/__tests__/helpers/seedNetworkFeatureAssignment'
import { buildIwmsDocsTestApp } from '../../../apps/api/src/__tests__/support/iwmsDocsTestApp'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'

export const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
export const PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
export const SUPPORT_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code
export const INVESTOR_TYPE = ORG_TYPE_BY_KEY.get('investor')!.code

export const PORTFOLIO_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
export const HOLDING_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
export const SUPPORT_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
export const STAKEHOLDER_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

export const NON_STAFF_HOST_TYPES = [
  'vendor_contract',
  'ops_license',
  'equipment',
  'location',
  'org',
] as const satisfies readonly DocumentHostTypeKey[]

export type NonStaffHostType = (typeof NON_STAFF_HOST_TYPES)[number]

const ALL_IWMS_FEATURES: readonly FeatureKey[] = [
  'operational.facilities.manage',
  'operational.equipment.manage',
  'operational.staff.manage',
]

export function makeDocStorageMock(): DocumentStorageService {
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])
  return {
    getExpiresInSeconds: () => 300,
    presignPost: async () => ({ url: 'https://example.invalid/post', fields: { key: 'k' } }),
    getObjectPrefix: async () => pdf,
    presignGet: async () => 'https://example.invalid/get',
    headObject: async () => ({
      exists: true,
      contentLength: 1024,
      contentType: 'application/pdf',
      versionId: null,
      etag: null,
    }),
    openObjectRead: async () => ({ body: Readable.from(Buffer.from(pdf)), contentLength: 1024 }),
    getObjectBytes: async () => ({ bytes: pdf, contentType: 'application/pdf' }),
  } as unknown as DocumentStorageService
}

export function makeIwmsDocsApp(getPrincipal: () => Principal) {
  return buildIwmsDocsTestApp(AppDataSource, getPrincipal, makeDocStorageMock())
}

export function buildPrincipal(
  user: User,
  org: Org,
  overrides: Partial<Principal> = {},
): Principal {
  return testPrincipal({
    userId: user.id,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: user.isAdmin,
    orgIsPracticeGroup: org.isPracticeGroup,
    roleKeys: [...roleKeysForUser(org.type, org.isPracticeGroup, user.isAdmin, false)],
    orgType: org.type,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
    ...overrides,
  })
}

export async function grantOrgFeatures(orgId: number, features: readonly FeatureKey[]) {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  const roles = ['practice_manager', 'practice_pcc', 'org_admin', 'org_user'] as const
  for (const featureKey of features) {
    for (const roleKey of roles) {
      await repo.save(repo.create({ orgId, roleKey, featureKey, enabled: true }))
    }
  }
}

export async function makeOrg(
  prefix: string,
  type: number,
  opts: { isPracticeGroup?: boolean; features?: readonly FeatureKey[] } = {},
): Promise<Org> {
  const o = new Org()
  o.name = `${prefix}-${generateSlug().slice(0, 8)}`
  o.type = type
  o.isHipaaCe = type === PRACTICE_TYPE
  o.isPracticeGroup = opts.isPracticeGroup ?? false
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  await grantOrgFeatures(saved.id, opts.features ?? ALL_IWMS_FEATURES)
  return saved
}

export async function makeUser(
  org: Org,
  opts: { isAdmin?: boolean; assignAllIwms?: boolean } = {},
): Promise<User> {
  const isAdmin = opts.isAdmin ?? true
  const u = new User()
  u.slug = generateSlug()
  u.email = `qvr296-${generateSlug()}@example.test`
  u.firstName = 'Test'
  u.lastName = 'Member'
  u.orgId = org.id
  u.isAdmin = isAdmin
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  u.lastLoginAt = null
  const saved = await AppDataSource.getRepository(User).save(u)
  if (opts.assignAllIwms !== false && org.type === NETWORK_TYPE && !org.isPracticeGroup) {
    await seedNetworkIwmsAssignments(AppDataSource, saved.id, org.id)
  }
  return saved
}

export async function assignSubsetPractices(
  userId: number,
  networkOrgId: number,
  featureKeys: readonly FeatureKey[],
  practiceOrgIds: readonly number[],
): Promise<void> {
  const repo = AppDataSource.getRepository(UserFeatureAssignment)
  const pRepo = AppDataSource.getRepository(UserFeatureAssignmentPractice)
  const now = new Date()
  for (const featureKey of featureKeys) {
    const saved = await repo.save(
      repo.create({
        slug: generateSlug(),
        userId,
        orgId: networkOrgId,
        featureKey,
        allPractices: false,
        reasonCode: 'ops_coverage',
        note: null,
        grantedByUserId: userId,
        grantedAt: now,
        grantedVia: 'web',
        revokedAt: null,
        revokedByUserId: null,
        revokedVia: null,
      }),
    )
    for (const practiceOrgId of practiceOrgIds) {
      await pRepo.save(pRepo.create({ assignmentId: saved.id, practiceOrgId }))
    }
  }
}

export async function linkEdge(
  source: Org,
  target: Org,
  context: number,
  opts: { deactivated?: boolean } = {},
): Promise<OrgRelationship> {
  const rel = new OrgRelationship()
  rel.sourceOrgId = source.id
  rel.targetOrgId = target.id
  rel.context = context
  rel.isHipaaBa = false
  rel.deactivatedAt = opts.deactivated ? new Date() : null
  rel.metadata = null
  return AppDataSource.getRepository(OrgRelationship).save(rel)
}

export async function makeLocation(
  org: Org,
  name: string,
  opts: { deactivated?: boolean; operatingUnitId?: number | null } = {},
): Promise<Location> {
  const loc = new Location()
  loc.slug = generateSlug()
  loc.orgId = org.id
  loc.operatingUnitId = opts.operatingUnitId ?? null
  loc.name = name
  loc.type = 1
  loc.country = 'US'
  loc.deactivatedAt = opts.deactivated ? new Date() : null
  return AppDataSource.getRepository(Location).save(loc)
}

export async function makeVendor(org: Org, name = 'Synthetic Vendor'): Promise<Vendor> {
  const v = new Vendor()
  v.slug = generateSlug()
  v.orgId = org.id
  v.name = name
  v.deactivatedAt = null
  return AppDataSource.getRepository(Vendor).save(v)
}

export async function makeContract(
  owner: Org,
  vendor: Vendor,
  opts: { location?: Location | null; deactivated?: boolean } = {},
): Promise<VendorContract> {
  const c = new VendorContract()
  c.slug = generateSlug()
  c.orgId = owner.id
  c.scope = opts.location != null ? 1 : 2
  c.locationId = opts.location?.id ?? null
  c.vendorId = vendor.id
  c.contactId = null
  c.contractType = 1
  c.autoRenew = false
  c.deactivatedAt = opts.deactivated ? new Date() : null
  const saved = await AppDataSource.getRepository(VendorContract).save(c)
  if (opts.location != null) {
    await AppDataSource.getRepository(VendorContractLocation).save({
      vendorContractId: saved.id,
      locationId: opts.location.id,
    })
  }
  return saved
}

export async function makeLicense(
  owner: Org,
  opts: { location?: Location | null; deactivated?: boolean } = {},
): Promise<OpsLicense> {
  const l = new OpsLicense()
  l.slug = generateSlug()
  l.orgId = owner.id
  l.scope = opts.location != null ? 1 : 2
  l.locationId = opts.location?.id ?? null
  l.licenseType = LICENSE_TYPE_BY_KEY.get('business_operating')!.code
  l.licenseNumber = `LIC-${generateSlug().slice(0, 8)}`
  l.contactId = null
  l.deactivatedAt = opts.deactivated ? new Date() : null
  const saved = await AppDataSource.getRepository(OpsLicense).save(l)
  if (opts.location != null) {
    await AppDataSource.getRepository(OpsLicenseLocation).save({
      opsLicenseId: saved.id,
      locationId: opts.location.id,
    })
  }
  return saved
}

export async function makeEquipment(
  owner: Org,
  opts: { location?: Location | null; deactivated?: boolean } = {},
): Promise<Equipment> {
  const e = new Equipment()
  e.slug = generateSlug()
  e.orgId = owner.id
  e.category = EQUIPMENT_CATEGORY_BY_KEY.get('audiology')!.code
  e.equipmentType = 1
  e.make = 'SyntheticMake'
  e.model = 'Model-1'
  e.isSpare = false
  e.deactivatedAt = opts.deactivated ? new Date() : null
  const saved = await AppDataSource.getRepository(Equipment).save(e)
  if (opts.location != null) {
    await AppDataSource.getRepository(EquipmentLocation).save({
      equipmentId: saved.id,
      locationId: opts.location.id,
    })
  }
  return saved
}

export async function makeDocument(opts: {
  orgId: number
  hostType: DocumentHostTypeKey
  hostId: number
  title: string
  fileName?: string
  notes?: string | null
  status?: 'stored' | 'pending'
  documentType?: 'contract' | 'license'
  deactivatedAt?: Date | null
}): Promise<Document> {
  const row = new Document()
  row.slug = generateSlug()
  row.orgId = opts.orgId
  row.hostType = DOCUMENT_HOST_TYPE_BY_KEY.get(opts.hostType)!.code
  row.hostId = opts.hostId
  row.documentType = DOCUMENT_TYPE_BY_KEY.get(opts.documentType ?? 'contract')!.code
  row.status = DOCUMENT_STATUS_BY_KEY.get(opts.status ?? 'stored')!.code
  row.title = opts.title
  row.fileName = opts.fileName ?? `${opts.title.toLowerCase().replace(/\s+/g, '-')}.pdf`
  row.contentType = 'application/pdf'
  row.byteSize = '1024'
  row.storageKey = `documents/${generateSlug()}/file.pdf`
  row.notes = opts.notes ?? null
  row.deactivatedAt = opts.deactivatedAt ?? null
  return AppDataSource.getRepository(Document).save(row)
}

export type HostBundle = Record<
  NonStaffHostType,
  {
    hostType: NonStaffHostType
    hostId: number
    hostSlug: string
    stored: Document
    pending: Document
  }
>

export async function seedFiveHostTypesWithDocs(
  owner: Org,
  opts: { location?: Location | null; deactivated?: boolean } = {},
): Promise<HostBundle> {
  const loc =
    opts.location ??
    (await makeLocation(owner, `${owner.name}-Clinic`, { deactivated: opts.deactivated }))
  const vendor = await makeVendor(owner, `${owner.name}-Vendor`)
  const contract = await makeContract(owner, vendor, {
    location: loc,
    deactivated: opts.deactivated,
  })
  const license = await makeLicense(owner, { location: loc, deactivated: opts.deactivated })
  const equipment = await makeEquipment(owner, { location: loc, deactivated: opts.deactivated })

  const entries: Array<[NonStaffHostType, number, string]> = [
    ['vendor_contract', contract.id, contract.slug],
    ['ops_license', license.id, license.slug],
    ['equipment', equipment.id, equipment.slug],
    ['location', loc.id, loc.slug],
    ['org', owner.id, owner.slug],
  ]

  const out = {} as HostBundle
  for (const [hostType, hostId, hostSlug] of entries) {
    const stored = await makeDocument({
      orgId: owner.id,
      hostType,
      hostId,
      title: `${owner.slug}-${hostType}-stored`,
      status: 'stored',
    })
    const pending = await makeDocument({
      orgId: owner.id,
      hostType,
      hostId,
      title: `${owner.slug}-${hostType}-pending`,
      status: 'pending',
    })
    out[hostType] = { hostType, hostId, hostSlug, stored, pending }
  }
  return out
}

export async function seedGroupOperatingUnit(
  pgOrg: Org,
  name: string,
  locations: readonly Location[],
): Promise<OperatingUnit> {
  const ou = new OperatingUnit()
  ou.slug = generateSlug()
  ou.orgId = pgOrg.id
  ou.name = name
  ou.code = name.slice(0, 6).toUpperCase()
  ou.deactivatedAt = null
  const saved = await AppDataSource.getRepository(OperatingUnit).save(ou)
  const memberRepo = AppDataSource.getRepository(OperatingUnitMemberLocation)
  for (const loc of locations) {
    await memberRepo.save(memberRepo.create({ groupUnitId: saved.id, locationId: loc.id }))
  }
  return saved
}

export async function grantUserUnitScope(
  user: User,
  org: Org,
  unit: OperatingUnit,
  locationIds: number[],
): Promise<NonclinicalScope> {
  const unitsCode = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code
  const mRepo = AppDataSource.getRepository(UserOrgMembership)
  const existing = await mRepo.findOne({ where: { userId: user.id, orgId: org.id } })
  if (existing != null) {
    existing.nonclinicalScope = unitsCode
    existing.deactivatedAt = null
    await mRepo.save(existing)
  } else {
    await mRepo.save(
      mRepo.create({
        userId: user.id,
        orgId: org.id,
        isAdmin: user.isAdmin,
        isProvider: false,
        nonclinicalScope: unitsCode,
        deactivatedAt: null,
      }),
    )
  }
  await AppDataSource.getRepository(UserOperatingUnitGrant).save(
    AppDataSource.getRepository(UserOperatingUnitGrant).create({
      userId: user.id,
      orgId: org.id,
      operatingUnitId: unit.id,
    }),
  )
  return {
    kind: 'units',
    operatingUnitIds: [unit.id],
    operatingUnitSlugs: [unit.slug],
    locationIds,
  }
}
