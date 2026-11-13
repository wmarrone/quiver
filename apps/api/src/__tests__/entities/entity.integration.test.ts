import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { IsNull, QueryFailedError } from 'typeorm'
import { AppDataSource } from '../../db/data-source'
import { getAppendOnlyAuditLogRepository } from '../../repositories/auditLogRepository'
import { ORG_TYPE_BY_KEY, generateSlug } from '@quiver/types'
import { AuthDomain } from '../../entities/AuthDomain'
import { CdrEhrUser } from '../../entities/CdrEhrUser'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { Location } from '../../entities/Location'
import { LocationEhrLink } from '../../entities/LocationEhrLink'
import { LocationHours } from '../../entities/LocationHours'
import { Contact } from '../../entities/Contact'
import { Vendor } from '../../entities/Vendor'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { OrgRelationship } from '../../entities/OrgRelationship'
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

  it('org_relationship active uniqueness applies outside portfolio', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const a = makeOrg('HA')
    const b = makeOrg('HB')
    await orgRepo.save(a)
    await orgRepo.save(b)
    const relRepo = AppDataSource.getRepository(OrgRelationship)
    const holding = 7
    const r1 = new OrgRelationship()
    r1.sourceOrgId = a.id
    r1.targetOrgId = b.id
    r1.context = holding
    r1.isHipaaBa = false
    r1.deactivatedAt = null
    r1.metadata = null
    await relRepo.save(r1)
    const r2 = new OrgRelationship()
    r2.sourceOrgId = a.id
    r2.targetOrgId = b.id
    r2.context = holding
    r2.isHipaaBa = false
    r2.deactivatedAt = null
    r2.metadata = null
    await expect(relRepo.save(r2)).rejects.toThrow(QueryFailedError)
    r1.deactivatedAt = new Date()
    await relRepo.save(r1)
    const r3 = new OrgRelationship()
    r3.sourceOrgId = a.id
    r3.targetOrgId = b.id
    r3.context = holding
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

  it('location allows manual row; location_ehr_link enforces unique EHR identity and many links per location', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeAudPracticeOrg('Loc EHR')
    o.slug = generateSlug()
    await orgRepo.save(o)

    const runRepo = AppDataSource.getRepository(CdrIngestionRun)
    const run = new CdrIngestionRun()
    run.orgId = o.id
    run.slug = generateSlug()
    run.importMechanism = 2
    run.sourceRef = 'test'
    run.startedAt = new Date()
    run.status = 'running'
    await runRepo.save(run)

    const capRepo = AppDataSource.getRepository(CdrSourceCapture)
    const cap = new CdrSourceCapture()
    cap.orgId = o.id
    cap.slug = generateSlug()
    cap.firstRunId = run.id
    cap.lastRunId = run.id
    cap.ehrSystem = 1
    cap.ehrRecordKind = 'clinic'
    cap.ehrRecordId = '99'
    cap.payloadHash = 'a'.repeat(64)
    cap.hashVersion = 1
    cap.rawPayload = { id: 99 }
    cap.firstSeenAt = new Date()
    cap.lastSeenAt = new Date()
    await capRepo.save(cap)

    const locRepo = AppDataSource.getRepository(Location)
    const manual = new Location()
    manual.orgId = o.id
    manual.slug = generateSlug()
    manual.name = 'Manual site'
    manual.type = 'physical'
    manual.country = 'US'
    manual.deactivatedAt = null
    await locRepo.save(manual)

    const harvested = new Location()
    harvested.orgId = o.id
    harvested.slug = generateSlug()
    harvested.name = 'Suno clinic'
    harvested.type = 'physical'
    harvested.country = 'US'
    harvested.deactivatedAt = null
    await locRepo.save(harvested)

    const linkRepo = AppDataSource.getRepository(LocationEhrLink)
    const link = new LocationEhrLink()
    link.orgId = o.id
    link.slug = generateSlug()
    link.locationId = harvested.id
    link.ehrSystem = 1
    link.ehrId = '99'
    link.sourceCaptureId = cap.id
    link.ehrName = 'Suno clinic'
    link.deactivatedAt = null
    await linkRepo.save(link)

    const secondLink = new LocationEhrLink()
    secondLink.orgId = o.id
    secondLink.slug = generateSlug()
    secondLink.locationId = harvested.id
    secondLink.ehrSystem = 1
    secondLink.ehrId = '100'
    secondLink.sourceCaptureId = cap.id
    secondLink.ehrName = 'Same site alternate EHR id'
    secondLink.deactivatedAt = null
    await linkRepo.save(secondLink)

    const dup = new LocationEhrLink()
    dup.orgId = o.id
    dup.slug = generateSlug()
    dup.locationId = manual.id
    dup.ehrSystem = 1
    dup.ehrId = '99'
    dup.sourceCaptureId = cap.id
    dup.deactivatedAt = null
    await expect(linkRepo.save(dup)).rejects.toThrow(QueryFailedError)
  })

  it('user_org_membership.cdr_ehr_user_id clears on ehr user delete', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeAudPracticeOrg('Membership EHR link')
    o.slug = generateSlug()
    await orgRepo.save(o)

    const userRepo = AppDataSource.getRepository(User)
    const u = new User()
    u.slug = generateSlug()
    u.email = `ehr-link-${generateSlug()}@example.com`
    u.firstName = 'Test'
    u.lastName = 'User'
    u.orgId = o.id
    u.isAdmin = false
    u.isProvider = true
    u.cognitoSub = null
    u.deactivatedAt = null
    u.lastLoginAt = null
    await userRepo.save(u)

    const runRepo = AppDataSource.getRepository(CdrIngestionRun)
    const run = new CdrIngestionRun()
    run.orgId = o.id
    run.slug = generateSlug()
    run.importMechanism = 2
    run.sourceRef = 'test'
    run.startedAt = new Date()
    run.status = 'running'
    await runRepo.save(run)

    const capRepo = AppDataSource.getRepository(CdrSourceCapture)
    const cap = new CdrSourceCapture()
    cap.orgId = o.id
    cap.slug = generateSlug()
    cap.firstRunId = run.id
    cap.lastRunId = run.id
    cap.ehrSystem = 1
    cap.ehrRecordKind = 'ehr_user'
    cap.ehrRecordId = 'staff-1'
    cap.payloadHash = 'b'.repeat(64)
    cap.hashVersion = 1
    cap.rawPayload = { id: 'staff-1' }
    cap.firstSeenAt = new Date()
    cap.lastSeenAt = new Date()
    await capRepo.save(cap)

    const ehrUserRepo = AppDataSource.getRepository(CdrEhrUser)
    const staff = new CdrEhrUser()
    staff.orgId = o.id
    staff.slug = generateSlug()
    staff.sourceCaptureId = cap.id
    staff.ehrSystem = 1
    staff.ehrId = 'staff-1'
    staff.isProvider = true
    staff.deactivatedAt = null
    await ehrUserRepo.save(staff)

    const memRepo = AppDataSource.getRepository(UserOrgMembership)
    const mem = new UserOrgMembership()
    mem.userId = u.id
    mem.orgId = o.id
    mem.isAdmin = false
    mem.isProvider = true
    mem.cdrEhrUserId = staff.id
    mem.deactivatedAt = null
    await memRepo.save(mem)

    await ehrUserRepo.delete(staff.id)
    const refreshed = await memRepo.findOneBy({ userId: u.id, orgId: o.id })
    expect(refreshed?.cdrEhrUserId).toBeNull()
  })

  it('cdr_invoice and cdr_line_item enforce org-scoped ehr_id uniqueness', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeAudPracticeOrg('Billing entities')
    o.slug = generateSlug()
    o.ehrSystem = 1
    await orgRepo.save(o)

    const runRepo = AppDataSource.getRepository(CdrIngestionRun)
    const run = new CdrIngestionRun()
    run.orgId = o.id
    run.slug = generateSlug()
    run.importMechanism = 1
    run.sourceRef = 'billing-test.csv'
    run.startedAt = new Date()
    run.status = 'succeeded'
    await runRepo.save(run)

    const capRepo = AppDataSource.getRepository(CdrSourceCapture)
    const cap = new CdrSourceCapture()
    cap.orgId = o.id
    cap.slug = generateSlug()
    cap.firstRunId = run.id
    cap.lastRunId = run.id
    cap.ehrSystem = 1
    cap.ehrRecordKind = 'invoice'
    cap.ehrRecordId = 'inv-1'
    cap.payloadHash = 'c'.repeat(64)
    cap.hashVersion = 1
    cap.rawPayload = { id: 'inv-1', lines: [] }
    cap.firstSeenAt = new Date()
    cap.lastSeenAt = new Date()
    await capRepo.save(cap)

    const patientRepo = AppDataSource.getRepository(CdrPatient)
    const patient = new CdrPatient()
    patient.orgId = o.id
    patient.slug = generateSlug()
    patient.ehrSystem = 1
    patient.ehrId = 'pat-1'
    patient.deactivatedAt = null
    await patientRepo.save(patient)

    const invoiceRepo = AppDataSource.getRepository(CdrInvoice)
    const invoice = new CdrInvoice()
    invoice.orgId = o.id
    invoice.slug = generateSlug()
    invoice.patientId = patient.id
    invoice.sourceCaptureId = cap.id
    invoice.ehrSystem = 1
    invoice.ehrId = 'inv-1'
    invoice.totalAmountCents = '5000'
    invoice.currency = 'USD'
    invoice.status = 'completed'
    invoice.deactivatedAt = null
    await invoiceRepo.save(invoice)

    const lineRepo = AppDataSource.getRepository(CdrLineItem)
    const line = new CdrLineItem()
    line.orgId = o.id
    line.slug = generateSlug()
    line.invoiceId = invoice.id
    line.sourceCaptureId = cap.id
    line.ehrSystem = 1
    line.ehrId = 'inv-1:abc:1'
    line.description = 'Test line'
    line.quantity = '1'
    line.unitAmountCents = '5000'
    line.totalAmountCents = '5000'
    line.deactivatedAt = null
    await lineRepo.save(line)

    const dupLine = new CdrLineItem()
    dupLine.orgId = o.id
    dupLine.slug = generateSlug()
    dupLine.invoiceId = invoice.id
    dupLine.sourceCaptureId = cap.id
    dupLine.ehrSystem = 1
    dupLine.ehrId = 'inv-1:abc:1'
    dupLine.description = 'Dup'
    dupLine.deactivatedAt = null
    await expect(lineRepo.save(dupLine)).rejects.toThrow(QueryFailedError)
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

  it('contact and vendor: unique slugs; vendor.default_contact_id SET NULL on contact delete', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeOrg('Contact Vendor Org')
    o.slug = generateSlug()
    await orgRepo.save(o)

    const contactRepo = AppDataSource.getRepository(Contact)
    const c = new Contact()
    c.slug = generateSlug()
    c.orgId = o.id
    c.prefix = null
    c.firstName = 'Primary'
    c.lastName = 'Contact'
    c.suffix = null
    c.email = null
    c.phone = null
    c.phoneExt = null
    c.title = null
    c.notes = null
    c.deactivatedAt = null
    await contactRepo.save(c)

    const dupContact = new Contact()
    dupContact.slug = c.slug
    dupContact.orgId = o.id
    dupContact.prefix = null
    dupContact.firstName = 'Dup'
    dupContact.lastName = 'Contact'
    dupContact.suffix = null
    dupContact.email = null
    dupContact.phone = null
    dupContact.phoneExt = null
    dupContact.title = null
    dupContact.notes = null
    dupContact.deactivatedAt = null
    await expect(contactRepo.save(dupContact)).rejects.toThrow(QueryFailedError)

    const vendorRepo = AppDataSource.getRepository(Vendor)
    const v = new Vendor()
    v.slug = generateSlug()
    v.orgId = o.id
    v.name = 'HVAC Co'
    v.website = null
    v.phone = null
    v.phoneExt = null
    v.addressLine1 = null
    v.addressLine2 = null
    v.city = null
    v.state = null
    v.postalCode = null
    v.country = 'US'
    v.notes = null
    v.defaultContactId = c.id
    v.deactivatedAt = null
    await vendorRepo.save(v)

    const dupVendor = new Vendor()
    dupVendor.slug = v.slug
    dupVendor.orgId = o.id
    dupVendor.name = 'Dup Vendor'
    dupVendor.website = null
    dupVendor.phone = null
    dupVendor.phoneExt = null
    dupVendor.addressLine1 = null
    dupVendor.addressLine2 = null
    dupVendor.city = null
    dupVendor.state = null
    dupVendor.postalCode = null
    dupVendor.country = 'US'
    dupVendor.notes = null
    dupVendor.defaultContactId = null
    dupVendor.deactivatedAt = null
    await expect(vendorRepo.save(dupVendor)).rejects.toThrow(QueryFailedError)

    await contactRepo.delete({ id: c.id })
    const reloaded = await vendorRepo.findOne({ where: { id: v.id } })
    expect(reloaded).not.toBeNull()
    expect(reloaded!.defaultContactId).toBeNull()
  })

  it('location_hours cascade-deletes when location is deleted', async () => {
    const orgRepo = AppDataSource.getRepository(Org)
    const o = makeOrg('Hours cascade org')
    o.slug = generateSlug()
    await orgRepo.save(o)

    const locRepo = AppDataSource.getRepository(Location)
    const loc = new Location()
    loc.orgId = o.id
    loc.slug = generateSlug()
    loc.name = 'Hours site'
    loc.type = 'physical'
    loc.country = 'US'
    loc.clinicType = 1
    loc.tenure = 2
    loc.hasMortgage = true
    loc.operationalStatus = 2
    loc.deactivatedAt = null
    await locRepo.save(loc)

    const hoursRepo = AppDataSource.getRepository(LocationHours)
    const h = new LocationHours()
    h.locationId = loc.id
    h.dayOfWeek = 1
    h.opensAt = '09:00:00'
    h.closesAt = '17:00:00'
    h.isClosed = false
    await hoursRepo.save(h)

    const before = await hoursRepo.find({ where: { locationId: loc.id } })
    expect(before).toHaveLength(1)

    await locRepo.delete({ id: loc.id })
    const after = await hoursRepo.find({ where: { locationId: loc.id } })
    expect(after).toHaveLength(0)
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
