import express from 'express'
import {
  generateSlug,
  LICENSE_TYPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  roleKeysForUser,
  type FeatureKey,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Contact } from '../../entities/Contact'
import { Location } from '../../entities/Location'
import { OpsLicense } from '../../entities/OpsLicense'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { Vendor } from '../../entities/Vendor'
import { VendorContract } from '../../entities/VendorContract'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createContactsRouter } from '../../routes/contacts'
import { createOpsLicensesRouter } from '../../routes/opsLicenses'
import { createOpsScopeRouter } from '../../routes/opsScope'
import { createOrgProfileRouter } from '../../routes/orgProfile'
import { createVendorContractsRouter } from '../../routes/vendorContracts'
import { createVendorsRouter } from '../../routes/vendors'
import type { Principal } from '../../types/principal'
import { seedNetworkIwmsAssignments } from '../helpers/seedNetworkFeatureAssignment'
import { testPrincipal } from '../testPrincipal'

export const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
export const supportService = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
export const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
export const networkType = ORG_TYPE_BY_KEY.get('network')!.code
export const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
export const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
export const investorType = ORG_TYPE_BY_KEY.get('investor')!.code

const FACILITIES: readonly FeatureKey[] = ['operational.facilities.manage']

/** Opens and migrates the connection unless the ci-pr runner already did in its setup file. */
export async function openIntegrationDb(): Promise<boolean> {
  if (AppDataSource.isInitialized) return false
  await AppDataSource.initialize()
  await AppDataSource.runMigrations()
  return true
}

export async function closeIntegrationDb(opened: boolean): Promise<void> {
  if (opened && AppDataSource.isInitialized) {
    await AppDataSource.destroy()
  }
}

/** Each request gets a copy of the principal: `orgContext` mutates the one it is given. */
export function makeTestApp(getPrincipal: () => Principal | undefined) {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use((req, _res, next) => {
    const p = getPrincipal()
    if (p != null) {
      ;(req as express.Request & { principal?: Principal }).principal = { ...p }
    }
    next()
  })
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use('/api/ops-scope', createOpsScopeRouter(AppDataSource))
  app.use('/api/vendor-contracts', createVendorContractsRouter(AppDataSource))
  app.use('/api/ops-licenses', createOpsLicensesRouter(AppDataSource))
  app.use('/api/vendors', createVendorsRouter(AppDataSource))
  app.use('/api/contacts', createContactsRouter(AppDataSource))
  app.use('/api/org-profile', createOrgProfileRouter(AppDataSource))
  return app
}

export function orgPrincipal(
  userId: number,
  org: Org,
  isAdmin: boolean,
  overrides: Partial<Principal> = {},
): Principal {
  return testPrincipal({
    userId,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin,
    isPracticeGroup: org.isPracticeGroup,
    roleKeys: roleKeysForUser(org.type, org.isPracticeGroup, isAdmin, false),
    orgType: org.type,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
    ...overrides,
  })
}

export function adminPrincipal(userId: number, org: Org): Principal {
  return orgPrincipal(userId, org, true)
}

export async function grantFeatures(orgId: number, featureKeys: readonly FeatureKey[]) {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  for (const featureKey of featureKeys) {
    for (const roleKey of ['practice_manager', 'practice_pcc', 'org_admin', 'org_user'] as const) {
      await repo.save(repo.create({ orgId, roleKey, featureKey, enabled: true }))
    }
  }
}

export async function makeOrg(
  name: string,
  type: number,
  opts: { isPracticeGroup?: boolean; featureKeys?: readonly FeatureKey[] } = {},
): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = type === practiceType
  o.isPracticeGroup = opts.isPracticeGroup ?? false
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  await grantFeatures(saved.id, opts.featureKeys ?? FACILITIES)
  return saved
}

/** Regular Network members also get the per-person IWMS assignments R7 requires. */
export async function makeUser(org: Org, isAdmin = true): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `ops-scope-${generateSlug()}@example.com`
  u.firstName = 'Test'
  u.lastName = 'User'
  u.orgId = org.id
  u.isAdmin = isAdmin
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  u.lastLoginAt = null
  const saved = await AppDataSource.getRepository(User).save(u)
  if (org.type === networkType && !org.isPracticeGroup) {
    await seedNetworkIwmsAssignments(AppDataSource, saved.id, org.id)
  }
  return saved
}

export async function linkEdge(
  source: Org,
  target: Org,
  context: number,
  isHipaaBa = false,
): Promise<void> {
  const rel = new OrgRelationship()
  rel.sourceOrgId = source.id
  rel.targetOrgId = target.id
  rel.context = context
  rel.isHipaaBa = isHipaaBa
  rel.deactivatedAt = null
  rel.metadata = null
  await AppDataSource.getRepository(OrgRelationship).save(rel)
}

export async function linkPortfolio(network: Org, practice: Org): Promise<void> {
  await linkEdge(network, practice, portfolio)
}

export async function makeVendor(org: Org, name: string, deactivated = false): Promise<Vendor> {
  const vendor = new Vendor()
  vendor.slug = generateSlug()
  vendor.orgId = org.id
  vendor.name = name
  vendor.deactivatedAt = deactivated ? new Date() : null
  return AppDataSource.getRepository(Vendor).save(vendor)
}

export async function makeContact(
  org: Org,
  firstName: string,
  lastName: string,
  opts: { title?: string; email?: string; deactivated?: boolean } = {},
): Promise<Contact> {
  const contact = new Contact()
  contact.slug = generateSlug()
  contact.orgId = org.id
  contact.prefix = null
  contact.firstName = firstName
  contact.lastName = lastName
  contact.suffix = null
  contact.title = opts.title ?? null
  contact.email = opts.email ?? null
  contact.deactivatedAt = opts.deactivated === true ? new Date() : null
  return AppDataSource.getRepository(Contact).save(contact)
}

export async function makeLocation(org: Org, name: string): Promise<Location> {
  const location = new Location()
  location.slug = generateSlug()
  location.orgId = org.id
  location.operatingUnitId = null
  location.name = name
  location.type = 'clinic'
  location.timeZone = 'America/Chicago'
  location.internalCode = generateSlug()
  location.deactivatedAt = null
  return AppDataSource.getRepository(Location).save(location)
}

/** A practice-owned rent contract, or location-scoped when `location` is given. */
export async function makeContract(
  owner: Org,
  vendor: Vendor,
  contact: Contact | null = null,
  location: Location | null = null,
): Promise<VendorContract> {
  const contract = new VendorContract()
  contract.slug = generateSlug()
  contract.orgId = owner.id
  contract.scope = location == null ? 2 : 1
  contract.locationId = location?.id ?? null
  contract.vendorId = vendor.id
  contract.contactId = contact?.id ?? null
  contract.contractType = 1
  contract.autoRenew = false
  contract.deactivatedAt = null
  return AppDataSource.getRepository(VendorContract).save(contract)
}

/** A practice-owned business license, or location-scoped when `location` is given. */
export async function makeLicense(
  owner: Org,
  contact: Contact | null,
  location: Location | null = null,
): Promise<OpsLicense> {
  const license = new OpsLicense()
  license.slug = generateSlug()
  license.orgId = owner.id
  license.scope = location == null ? 2 : 1
  license.locationId = location?.id ?? null
  license.licenseType = LICENSE_TYPE_BY_KEY.get('business_operating')!.code
  license.licenseNumber = `LIC-${generateSlug().slice(0, 8)}`
  license.contactId = contact?.id ?? null
  license.deactivatedAt = null
  return AppDataSource.getRepository(OpsLicense).save(license)
}
