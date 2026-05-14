import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { IsNull, QueryFailedError } from 'typeorm'
import { AppDataSource } from '../../db/data-source'
import { getAppendOnlyAuditLogRepository } from '../../repositories/auditLogRepository'
import { ORG_TYPE_BY_KEY, generateSlug } from '@quiver/types'
import { AuthDomain } from '../../entities/AuthDomain'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { assertOrgEligibleForCdrWrite, CdrOrgNotEligibleError } from '../../services/cdrAccess'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

function makeOrg(name: string): Org {
  const o = new Org()
  o.name = name
  o.type = 0
  o.isHipaaCe = false
  o.deactivatedAt = null
  return o
}

function makeAudPracticeOrg(name: string): Org {
  const o = new Org()
  o.name = name
  o.type = ORG_TYPE_BY_KEY.get('aud_practice')!.code
  o.isHipaaCe = true
  o.deactivatedAt = null
  return o
}

describeOrSkip('entity DB constraints (set QUIVER_INTEGRATION_DB=1, MySQL required)', () => {
  beforeAll(async () => {
    await AppDataSource.initialize()
    await AppDataSource.runMigrations()
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('org slug is unique', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeOrg('Test')
    o.slug = generateSlug()
    await orgRepo.save(o)
    const dup = makeOrg('Test2')
    dup.slug = o.slug
    await expect(orgRepo.save(dup)).rejects.toThrow(QueryFailedError)
  })

  it('org_relationship active (source, target, context) is unique; soft-deleted allows re-add', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const a = makeOrg('RA')
    const b = makeOrg('RB')
    await orgRepo.save(a)
    await orgRepo.save(b)
    const relRepo = AppDataSource.getRepository(OrgRelationship)
    const r1 = new OrgRelationship()
    r1.sourceOrgId = a.id
    r1.targetOrgId = b.id
    r1.context = 0
    r1.isHipaaBa = false
    r1.deactivatedAt = null
    r1.metadata = null
    await relRepo.save(r1)
    const r2 = new OrgRelationship()
    r2.sourceOrgId = a.id
    r2.targetOrgId = b.id
    r2.context = 0
    r2.isHipaaBa = false
    r2.deactivatedAt = null
    r2.metadata = null
    await expect(relRepo.save(r2)).rejects.toThrow(QueryFailedError)
    r1.deactivatedAt = new Date()
    await relRepo.save(r1)
    const r3 = new OrgRelationship()
    r3.sourceOrgId = a.id
    r3.targetOrgId = b.id
    r3.context = 0
    r3.isHipaaBa = false
    r3.deactivatedAt = null
    r3.metadata = null
    await relRepo.save(r3)
  })

  it('auth_domain.domain and user.email are unique', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeOrg('ForDomain')
    await orgRepo.save(o)
    const d = `dom-${generateSlug()}.com`
    const adRepo = AppDataSource.getRepository(AuthDomain)
    const ad1 = new AuthDomain()
    ad1.orgId = o.id
    ad1.domain = d
    ad1.providerType = 'oidc_generic'
    ad1.cognitoIdpName = null
    ad1.providerConfig = {}
    ad1.syncStatus = 'unverified'
    ad1.deactivatedAt = null
    await adRepo.save(ad1)
    const ad2 = new AuthDomain()
    ad2.orgId = o.id
    ad2.domain = d
    ad2.providerType = 'oidc_generic'
    ad2.cognitoIdpName = null
    ad2.providerConfig = {}
    ad2.syncStatus = 'unverified'
    ad2.deactivatedAt = null
    await expect(adRepo.save(ad2)).rejects.toThrow(QueryFailedError)

    const uRepo = AppDataSource.getRepository(User)
    const email = `p-${generateSlug()}@ex.com`
    const u1 = new User()
    u1.email = email
    u1.firstName = 'A'
    u1.lastName = 'B'
    u1.orgId = o.id
    u1.isAdmin = false
    u1.cognitoSub = null
    u1.deactivatedAt = null
    u1.lastLoginAt = null
    await uRepo.save(u1)
    const u2 = new User()
    u2.email = email
    u2.firstName = 'C'
    u2.lastName = 'D'
    u2.orgId = o.id
    u2.isAdmin = false
    u2.cognitoSub = null
    u2.deactivatedAt = null
    u2.lastLoginAt = null
    await expect(uRepo.save(u2)).rejects.toThrow(QueryFailedError)
  })

  it('user.cognito_sub is unique (non-null)', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeOrg('ForCognito')
    await orgRepo.save(o)
    const uRepo = AppDataSource.getRepository(User)
    const sub = `cognito|${generateSlug()}`
    const u1 = new User()
    u1.email = `u1-${generateSlug()}@ex.com`
    u1.firstName = 'A'
    u1.lastName = 'B'
    u1.orgId = o.id
    u1.isAdmin = false
    u1.cognitoSub = sub
    u1.deactivatedAt = null
    u1.lastLoginAt = null
    await uRepo.save(u1)
    const u2 = new User()
    u2.email = `u2-${generateSlug()}@ex.com`
    u2.firstName = 'C'
    u2.lastName = 'D'
    u2.orgId = o.id
    u2.isAdmin = false
    u2.cognitoSub = sub
    u2.deactivatedAt = null
    u2.lastLoginAt = null
    await expect(uRepo.save(u2)).rejects.toThrow(QueryFailedError)
  })

  it('deactivated org row can be read by slug', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeOrg('Inactive')
    o.deactivatedAt = new Date()
    await orgRepo.save(o)
    const found = await orgRepo.findOne({ where: { slug: o.slug } })
    expect(found).not.toBeNull()
    expect(found?.deactivatedAt).not.toBeNull()
  })

  it('active-only query excludes soft-deleted orgs (use deactivatedAt: IsNull())', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeOrg('Gone')
    o.deactivatedAt = new Date()
    await orgRepo.save(o)
    const active = await orgRepo.findOne({
      where: { slug: o.slug, deactivatedAt: IsNull() },
    })
    expect(active).toBeNull()
  })

  it('getAppendOnlyAuditLogRepository throws on update and delete', () => {
    const repo = getAppendOnlyAuditLogRepository(AppDataSource)
    expect(() => {
      void repo.update({ id: '1' }, { action: 'x' } as never)
    }).toThrow(/append-only/)
    expect(() => {
      void repo.delete({ id: '1' })
    }).toThrow(/append-only/)
  })

  it('cdr_source_capture dedup unique key rejects duplicate payload version', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeAudPracticeOrg('CDR Dedup')
    o.slug = generateSlug()
    await orgRepo.save(o)

    const runRepo = AppDataSource.getRepository(CdrIngestionRun)
    const run = new CdrIngestionRun()
    run.orgId = o.id
    run.slug = generateSlug()
    run.importMechanism = 1
    run.sourceRef = 'test'
    run.startedAt = new Date()
    run.status = 'running'
    await runRepo.save(run)

    const capRepo = AppDataSource.getRepository(CdrSourceCapture)
    const now = new Date()
    const hash = '0'.repeat(64)
    const c1 = new CdrSourceCapture()
    c1.orgId = o.id
    c1.slug = generateSlug()
    c1.firstRunId = run.id
    c1.lastRunId = run.id
    c1.ehrSystem = 1
    c1.ehrRecordKind = 'patient'
    c1.ehrRecordId = 'ext-123'
    c1.payloadHash = hash
    c1.hashVersion = 1
    c1.rawPayload = { a: 1 }
    c1.firstSeenAt = now
    c1.lastSeenAt = now
    await capRepo.save(c1)

    const c2 = new CdrSourceCapture()
    c2.orgId = o.id
    c2.slug = generateSlug()
    c2.firstRunId = run.id
    c2.lastRunId = run.id
    c2.ehrSystem = 1
    c2.ehrRecordKind = 'patient'
    c2.ehrRecordId = 'ext-123'
    c2.payloadHash = hash
    c2.hashVersion = 1
    c2.rawPayload = { a: 1 }
    c2.firstSeenAt = now
    c2.lastSeenAt = now
    await expect(capRepo.save(c2)).rejects.toThrow(QueryFailedError)
  })

  it('assertOrgEligibleForCdrWrite rejects platform org; allows aud practice', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const platform = makeOrg('CDR Platform')
    platform.slug = generateSlug()
    await orgRepo.save(platform)
    await expect(assertOrgEligibleForCdrWrite(AppDataSource, platform.id)).rejects.toThrow(
      CdrOrgNotEligibleError,
    )

    const practice = makeAudPracticeOrg('CDR Practice OK')
    practice.slug = generateSlug()
    await orgRepo.save(practice)
    await expect(assertOrgEligibleForCdrWrite(AppDataSource, practice.id)).resolves.toBeUndefined()
  })

  it('N-1: last migration reverts and reapplies (schema restored)', async () => {
    await AppDataSource.undoLastMigration()
    await AppDataSource.runMigrations()
    const tables = (await AppDataSource.query('SHOW TABLES')) as object[]
    expect(tables.length).toBeGreaterThan(0)
  })
})

describe('Org entity (in-memory, no DB)', () => {
  it('exposes ORM fields and slug from helper', () => {
    const o = new Org()
    o.slug = generateSlug()
    o.name = 'X'
    o.type = 0
    o.isHipaaCe = false
    o.deactivatedAt = null
    o.createdAt = new Date()
    o.updatedAt = new Date()
    expect(o.slug).toHaveLength(24)
  })
})
