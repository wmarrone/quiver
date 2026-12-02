import { Readable } from 'node:stream'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  type RoleKey,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { Location } from '../../../apps/api/src/entities/Location'
import type { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import type { OrgRelationship } from '../../../apps/api/src/entities/OrgRelationship'
import { User } from '../../../apps/api/src/entities/User'
import { UserFeatureAssignment } from '../../../apps/api/src/entities/UserFeatureAssignment'
import { UserFeatureAssignmentPractice } from '../../../apps/api/src/entities/UserFeatureAssignmentPractice'
import { UserLocation } from '../../../apps/api/src/entities/UserLocation'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import type { NonclinicalScope } from '../../../apps/api/src/services/authz/resolveNonclinicalScope'
import type { DocumentStorageService } from '../../../apps/api/src/services/documents/DocumentStorageService'
import type { Principal } from '../../../apps/api/src/types/principal'
import { buildStaffTestApp } from '../../../apps/api/src/__tests__/support/staffTestApp'
import { seedOrg, seedRelationship } from '../seed'

type AuthMethod = NonNullable<Principal['authn']>['method']

export const PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
export const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
export const SUPPORT_SERVICE_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code
export const INVESTOR_TYPE = ORG_TYPE_BY_KEY.get('investor')!.code
export const PLATFORM_TYPE = ORG_TYPE_BY_KEY.get('platform')!.code

export const PORTFOLIO_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
export const STAKEHOLDER_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
export const SUPPORT_SERVICE_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

export function makeStaffStorageMock(): DocumentStorageService {
  const pdfBytes = new Uint8Array(1024)
  pdfBytes.set([0x25, 0x50, 0x44, 0x46, 0x2d])
  return {
    getExpiresInSeconds: () => 300,
    presignPost: async () => ({ url: 'https://example.invalid/post', fields: { key: 'k' } }),
    getObjectPrefix: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
    presignGet: async () => 'https://example.invalid/get',
    headObject: async () => ({
      exists: true,
      contentLength: 1024,
      contentType: 'application/pdf',
      versionId: null,
      etag: null,
    }),
    openObjectRead: async () => ({
      body: Readable.from(Buffer.from(pdfBytes)),
      contentLength: 1024,
    }),
    getObjectBytes: async () => ({
      bytes: pdfBytes,
      contentType: 'application/pdf',
    }),
  } as unknown as DocumentStorageService
}

export async function makeStaffOrg(
  name: string,
  type: number,
  opts?: { isPracticeGroup?: boolean },
): Promise<Org> {
  return seedOrg(AppDataSource, {
    name: `${name}-${generateSlug()}`,
    type,
    isHipaaCe: type === PRACTICE_TYPE,
    isPracticeGroup: opts?.isPracticeGroup ?? false,
  })
}

export async function linkOrgs(
  source: Org,
  target: Org,
  context: number,
): Promise<OrgRelationship> {
  return seedRelationship(AppDataSource, {
    sourceOrgId: source.id,
    targetOrgId: target.id,
    context,
  })
}

export async function setStaffFeatureGrant(
  orgId: number,
  roleKey: RoleKey,
  enabled: boolean,
  featureKey:
    | 'operational.staff.manage'
    | 'operational.facilities.manage'
    | 'operational.equipment.manage' = 'operational.staff.manage',
): Promise<void> {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  const existing = await repo.findOne({ where: { orgId, roleKey, featureKey } })
  if (existing != null) {
    existing.enabled = enabled
    await repo.save(existing)
  } else {
    const grant = new OrgFeatureGrant()
    grant.orgId = orgId
    grant.roleKey = roleKey
    grant.featureKey = featureKey
    grant.enabled = enabled
    await repo.save(grant)
  }
}

export async function makeStaffUser(opts: {
  org: Org
  firstName: string
  lastName: string
  isAdmin?: boolean
  isProvider?: boolean
  extraOrgs?: Org[]
  deactivatedAt?: Date | null
}): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `staff-${generateSlug()}@example.test`
  u.firstName = opts.firstName
  u.lastName = opts.lastName
  u.orgId = opts.org.id
  u.isAdmin = opts.isAdmin ?? false
  u.isProvider = opts.isProvider ?? false
  u.cognitoSub = null
  u.deactivatedAt = opts.deactivatedAt ?? null
  u.lastLoginAt = null
  const saved = await AppDataSource.getRepository(User).save(u)

  const practiceScope = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code
  const allOrgs = [opts.org, ...(opts.extraOrgs ?? [])]
  for (const o of allOrgs) {
    const m = new UserOrgMembership()
    m.userId = saved.id
    m.orgId = o.id
    m.isAdmin = opts.isAdmin ?? false
    m.isProvider = opts.isProvider ?? false
    m.nonclinicalScope = opts.isAdmin ? practiceScope : NONCLINICAL_SCOPE_BY_KEY.get('none')!.code
    m.deactivatedAt = null
    await AppDataSource.getRepository(UserOrgMembership).save(m)
  }
  return saved
}

export async function makeLocation(
  org: Org,
  name: string,
  opts?: { deactivatedAt?: Date | null },
): Promise<Location> {
  const loc = new Location()
  loc.slug = generateSlug()
  loc.orgId = org.id
  loc.name = name
  loc.type = 1
  loc.country = 'US'
  loc.deactivatedAt = opts?.deactivatedAt ?? null
  return AppDataSource.getRepository(Location).save(loc)
}

export async function assignUserToLocation(user: User, location: Location): Promise<UserLocation> {
  const ul = new UserLocation()
  ul.userId = user.id
  ul.locationId = location.id
  ul.deactivatedAt = null
  return AppDataSource.getRepository(UserLocation).save(ul)
}

export async function seedNetworkStaffAssignment(
  userId: number,
  networkOrgId: number,
  opts: { allPractices: boolean; practiceOrgIds?: number[] },
): Promise<UserFeatureAssignment> {
  const row = new UserFeatureAssignment()
  row.slug = generateSlug()
  row.userId = userId
  row.orgId = networkOrgId
  row.featureKey = 'operational.staff.manage'
  row.allPractices = opts.allPractices
  row.reasonCode = 'ops_coverage'
  row.note = null
  row.grantedByUserId = userId
  row.grantedAt = new Date()
  row.grantedVia = 'web'
  row.revokedAt = null
  row.revokedByUserId = null
  row.revokedVia = null
  const saved = await AppDataSource.getRepository(UserFeatureAssignment).save(row)

  if (!opts.allPractices && opts.practiceOrgIds != null) {
    for (const practiceOrgId of opts.practiceOrgIds) {
      const p = new UserFeatureAssignmentPractice()
      p.assignmentId = saved.id
      p.practiceOrgId = practiceOrgId
      await AppDataSource.getRepository(UserFeatureAssignmentPractice).save(p)
    }
  }
  return saved
}

export function makeStaffApp(
  user: User,
  org: Org,
  opts?: {
    roleKeys?: RoleKey[]
    nonclinicalScope?: NonclinicalScope
    authnMethod?: AuthMethod
    isAdmin?: boolean
    storage?: DocumentStorageService
  },
) {
  return buildStaffTestApp(AppDataSource, user, org, opts?.storage ?? makeStaffStorageMock(), opts)
}

export function isoDateOffset(daysFromToday: number): string {
  const d = new Date()
  const utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + daysFromToday)
  return new Date(utc).toISOString().slice(0, 10)
}
