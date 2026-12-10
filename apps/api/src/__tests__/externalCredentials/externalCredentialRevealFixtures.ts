import express from 'express'
import { vi } from 'vitest'
import {
  EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
  generateSlug,
  roleKeysForUser,
  type ExternalCredentialHostTypeKey,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { ExternalCredential } from '../../entities/ExternalCredential'
import { ExternalCredentialRotation } from '../../entities/ExternalCredentialRotation'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { Vendor } from '../../entities/Vendor'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createImpersonationMiddleware } from '../../middleware/impersonation'
import { createInvestorOriginWriteMiddleware } from '../../middleware/investorOriginWrite'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createExternalCredentialsRouter } from '../../routes/externalCredentials'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import { previewPassword } from '../../services/crypto/passwordPreview'
import type { Principal } from '../../types/principal'
import { seedNetworkIwmsAssignments } from '../helpers/seedNetworkFeatureAssignment'
import { testPrincipal } from '../testPrincipal'

export const PORTFOLIO_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
export const SUPPORT_SERVICE_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
export const STAKEHOLDER_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
export const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
export const PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
export const SUPPORT_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code
export const PLATFORM_TYPE = PLATFORM_ORG_TYPE_CODE

const PRACTICE_SCOPE = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code

export type RevealSpyCrypto = {
  service: EncryptedFieldService
  encrypt: ReturnType<typeof vi.fn>
  decrypt: ReturnType<typeof vi.fn>
  reset: () => void
}

export function createRevealSpyCrypto(): RevealSpyCrypto {
  const secretsByCiphertext = new Map<string, string>()
  const encrypt = vi.fn(async (plaintext: string, ctx: { subject: string }) => {
    const ct = `enc:v1:${ctx.subject}:${plaintext}`
    secretsByCiphertext.set(ct, plaintext)
    return ct
  })
  const decrypt = vi.fn(async (ciphertext: string) => {
    const known = secretsByCiphertext.get(ciphertext)
    if (known != null) return known
    if (ciphertext.startsWith('enc:v1:')) {
      const parts = ciphertext.split(':')
      return parts.slice(3).join(':')
    }
    throw new Error(`Unknown test ciphertext: ${ciphertext}`)
  })
  return {
    service: { encrypt, decrypt } as unknown as EncryptedFieldService,
    encrypt,
    decrypt,
    reset() {
      encrypt.mockClear()
      decrypt.mockClear()
    },
  }
}

export async function createTestOrg(
  name: string,
  type: number,
  opts?: { isPracticeGroup?: boolean },
): Promise<Org> {
  const org = new Org()
  org.name = name
  org.type = type
  org.isHipaaCe = type === PRACTICE_TYPE
  org.isPracticeGroup = opts?.isPracticeGroup === true
  org.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(org)

  const roleKeys =
    type === PLATFORM_TYPE
      ? (['platform_admin', 'platform_user'] as const)
      : type === PRACTICE_TYPE || saved.isPracticeGroup
        ? (['practice_manager', 'practice_pcc'] as const)
        : (['org_admin', 'org_user'] as const)

  for (const roleKey of roleKeys) {
    const grant = new OrgFeatureGrant()
    grant.orgId = saved.id
    grant.roleKey = roleKey
    grant.featureKey = 'operational.facilities.manage'
    grant.enabled = true
    await AppDataSource.getRepository(OrgFeatureGrant).save(grant)
  }
  return saved
}

export async function createTestUser(org: Org, isAdmin: boolean): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `qvr203-${generateSlug()}@example.com`
  u.firstName = 'Test'
  u.lastName = 'User'
  u.orgId = org.id
  u.isAdmin = isAdmin
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  u.lastLoginAt = null
  const saved = await AppDataSource.getRepository(User).save(u)

  const membership = new UserOrgMembership()
  membership.userId = saved.id
  membership.orgId = org.id
  membership.isAdmin = isAdmin
  membership.isProvider = false
  membership.nonclinicalScope = PRACTICE_SCOPE
  membership.cdrEhrUserId = null
  membership.deactivatedAt = null
  await AppDataSource.getRepository(UserOrgMembership).save(membership)

  if (org.type === NETWORK_TYPE && !org.isPracticeGroup) {
    await seedNetworkIwmsAssignments(AppDataSource, saved.id, org.id)
  }
  return saved
}

export async function linkOrgs(source: Org, target: Org, context: number): Promise<void> {
  const rel = new OrgRelationship()
  rel.sourceOrgId = source.id
  rel.targetOrgId = target.id
  rel.context = context
  rel.isHipaaBa = false
  rel.deactivatedAt = null
  rel.metadata = null
  await AppDataSource.getRepository(OrgRelationship).save(rel)
}

export async function createTestVendor(org: Org, name: string): Promise<Vendor> {
  const v = new Vendor()
  v.orgId = org.id
  v.name = name
  v.deactivatedAt = null
  return AppDataSource.getRepository(Vendor).save(v)
}

export async function createTestUnit(org: Org, name: string): Promise<OperatingUnit> {
  const unit = new OperatingUnit()
  unit.orgId = org.id
  unit.name = name
  unit.code = null
  unit.deactivatedAt = null
  return AppDataSource.getRepository(OperatingUnit).save(unit)
}

export async function createTestLocation(
  org: Org,
  name: string,
  operatingUnitId: number | null = null,
): Promise<Location> {
  const loc = new Location()
  loc.orgId = org.id
  loc.operatingUnitId = operatingUnitId
  loc.name = name
  loc.type = 'clinic'
  loc.deactivatedAt = null
  return AppDataSource.getRepository(Location).save(loc)
}

export async function seedCredentialWithRotation(args: {
  org: Org
  hostType: ExternalCredentialHostTypeKey
  hostId: number
  label: string
  username: string
  plaintextPassword: string
  rotatedByUserId: number
  notes?: string | null
  deactivated?: boolean
}): Promise<ExternalCredential> {
  const slug = generateSlug()
  const preview = previewPassword(args.plaintextPassword)
  const now = new Date()
  const cred = AppDataSource.getRepository(ExternalCredential).create({
    slug,
    orgId: args.org.id,
    hostType: EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(args.hostType)!.code,
    hostId: args.hostId,
    label: args.label,
    portalUrl: 'https://portal.example.test',
    username: args.username,
    passwordCiphertext: args.deactivated ? null : `enc:v1:${slug}:${args.plaintextPassword}`,
    passwordPreview: preview,
    passwordRotatedAt: now,
    notes: args.notes ?? null,
    deactivatedAt: args.deactivated ? now : null,
  })
  const saved = await AppDataSource.getRepository(ExternalCredential).save(cred)
  const rot = AppDataSource.getRepository(ExternalCredentialRotation).create({
    externalCredentialId: saved.id,
    rotatedAt: now,
    rotatedByUserId: args.rotatedByUserId,
    passwordPreview: preview,
    note: 'Initial synthetic seed',
  })
  await AppDataSource.getRepository(ExternalCredentialRotation).save(rot)
  return saved
}

export function buildRevealTestApp(
  user: User,
  org: Org,
  crypto: RevealSpyCrypto,
  opts?: {
    actingAsUserId?: number
    nonclinicalScope?: Principal['nonclinicalScope']
  },
): express.Express {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use((req, _res, next) => {
    const r = req as unknown as {
      principal?: Principal
      session: { actingAsUserId?: number; save: (cb?: (err?: unknown) => void) => void }
    }
    const save = (cb?: (err?: unknown) => void) => {
      cb?.()
    }
    r.session =
      opts?.actingAsUserId != null ? { actingAsUserId: opts.actingAsUserId, save } : { save }
    r.principal = testPrincipal({
      userId: user.id,
      orgId: org.id,
      orgSlug: org.slug,
      isAdmin: user.isAdmin,
      orgType: org.type,
      orgIsPracticeGroup: org.isPracticeGroup,
      roleKeys: roleKeysForUser(org.type, org.isPracticeGroup, user.isAdmin, false),
      nonclinicalScope: opts?.nonclinicalScope ?? { kind: 'unrestricted' },
    })
    next()
  })
  app.use(createImpersonationMiddleware(AppDataSource))
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use(createInvestorOriginWriteMiddleware())
  app.use(
    '/api/external-credentials',
    createExternalCredentialsRouter({
      dataSource: AppDataSource,
      encryptedFields: crypto.service,
    }),
  )
  return app
}

export async function auditRowsForCredential(
  credentialId: number,
  sinceId = 0,
): Promise<AuditLog[]> {
  const rows = await AppDataSource.getRepository(AuditLog).find({
    where: { resourceType: 'external_credential', resourceId: credentialId },
    order: { id: 'ASC' },
  })
  return rows.filter((row) => Number(row.id) > sinceId)
}

export async function latestAuditId(): Promise<number> {
  const latest = await AppDataSource.getRepository(AuditLog)
    .createQueryBuilder('a')
    .select('MAX(a.id)', 'maxId')
    .getRawOne<{ maxId: string | null }>()
  return latest?.maxId != null ? Number(latest.maxId) : 0
}
