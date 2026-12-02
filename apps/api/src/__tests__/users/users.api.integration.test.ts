import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, roleKeysForUser } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../entities/AuthDomainOrgMembership'
import { CdrEhrUser } from '../../entities/CdrEhrUser'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { Location } from '../../entities/Location'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createLocationsRouter } from '../../routes/locations'
import { createUsersRouter } from '../../routes/users'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

function makeTestApp(getPrincipal: () => Principal | undefined) {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use((req, _res, next) => {
    const p = getPrincipal()
    if (p != null) {
      ;(req as express.Request & { principal?: Principal }).principal = p
    }
    next()
  })
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use('/api/users', createUsersRouter(AppDataSource))
  app.use('/api/locations', createLocationsRouter(AppDataSource))
  return app
}

function adminPrincipal(
  userId: number,
  orgId: number,
  orgSlug: string,
  orgType: number,
  overrides?: Partial<
    Pick<
      Principal,
      | 'effectiveOrgId'
      | 'effectiveOrgSlug'
      | 'effectiveOrgType'
      | 'isCrossOrg'
      | 'canAccessPhi'
      | 'isProvider'
    >
  >,
): Principal {
  const isProvider = overrides?.isProvider ?? false
  return testPrincipal({
    userId,
    orgId,
    orgSlug,
    isAdmin: true,
    isProvider,
    roleKeys: roleKeysForUser(orgType, false, true, isProvider),
    orgType,
    effectiveOrgId: overrides?.effectiveOrgId ?? orgId,
    effectiveOrgSlug: overrides?.effectiveOrgSlug ?? orgSlug,
    effectiveOrgType: overrides?.effectiveOrgType ?? orgType,
    isCrossOrg: overrides?.isCrossOrg ?? false,
    canAccessPhi: overrides?.canAccessPhi ?? true,
  })
}

async function makeOrg(name: string, type: number): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = false
  o.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(o)
}

async function makeUser(orgId: number, isAdmin: boolean, email?: string): Promise<User> {
  const u = new User()
  u.email = email ?? `u-${generateSlug()}@ex.com`
  u.firstName = 'T'
  u.lastName = 'U'
  u.orgId = orgId
  u.isAdmin = isAdmin
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  return AppDataSource.getRepository(User).save(u)
}

async function makeActiveAuthDomain(orgId: number, domain: string): Promise<AuthDomain> {
  const ad = new AuthDomain()
  ad.orgId = orgId
  ad.domain = domain
  ad.providerType = 'oidc_generic'
  ad.cognitoIdpName = null
  ad.providerConfig = {}
  ad.verificationToken = null
  ad.verifiedAt = new Date()
  ad.syncStatus = 'active'
  ad.deactivatedAt = null
  const saved = await AppDataSource.getRepository(AuthDomain).save(ad)
  const m = new AuthDomainOrgMembership()
  m.authDomainId = saved.id
  m.orgId = orgId
  m.isOwner = true
  m.jitEnabled = false
  m.isPrimaryForJit = false
  await AppDataSource.getRepository(AuthDomainOrgMembership).save(m)
  return saved
}

async function makeLocation(
  orgId: number,
  name: string,
  type: 'physical' | 'virtual',
): Promise<Location> {
  const l = new Location()
  l.orgId = orgId
  l.name = name
  l.type = type
  l.addressLine1 = null
  l.addressLine2 = null
  l.city = null
  l.state = null
  l.postalCode = null
  l.country = 'US'
  l.phone = null
  l.phoneExt = null
  l.phoneType = null
  l.email = null
  l.deactivatedAt = null
  return AppDataSource.getRepository(Location).save(l)
}

async function makeEhrUser(
  orgId: number,
  email: string | null,
  isProvider = false,
): Promise<CdrEhrUser> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.importMechanism = 2
  run.sourceRef = 'test'
  run.startedAt = new Date()
  run.status = 'running'
  await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.slug = generateSlug()
  cap.firstRunId = run.id
  cap.lastRunId = run.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'ehr_user'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = 'c'.repeat(64)
  cap.hashVersion = 1
  cap.rawPayload = { id: cap.ehrRecordId }
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  await AppDataSource.getRepository(CdrSourceCapture).save(cap)

  const staff = new CdrEhrUser()
  staff.orgId = orgId
  staff.slug = generateSlug()
  staff.sourceCaptureId = cap.id
  staff.ehrSystem = 1
  staff.ehrId = cap.ehrRecordId
  staff.givenName = 'Test'
  staff.familyName = 'Staff'
  staff.fullName = 'Test Staff'
  staff.email = email
  staff.isProvider = isProvider
  staff.isProviderOverridden = false
  staff.deactivatedAt = null
  return AppDataSource.getRepository(CdrEhrUser).save(staff)
}

describeOrSkip('users & locations admin APIs (set QUIVER_INTEGRATION_DB=1, MySQL required)', () => {
  let practiceOrg: Org
  let practiceAdmin: User
  let practicePrincipal: Principal
  let allowedDomain: string
  let loc: Location
  let platformOrg: Org
  let platformAdmin: User
  let platformPrincipal: Principal

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
    }
    await AppDataSource.runMigrations()
    practiceOrg = await makeOrg(`Practice ${generateSlug()}`, 2)
    practiceAdmin = await makeUser(practiceOrg.id, true)
    practicePrincipal = adminPrincipal(practiceAdmin.id, practiceOrg.id, practiceOrg.slug, 2)
    allowedDomain = `acme-${generateSlug()}.test`
    await makeActiveAuthDomain(practiceOrg.id, allowedDomain)
    loc = await makeLocation(practiceOrg.id, 'Main', 'physical')
    platformOrg = await makeOrg(`Platform ${generateSlug()}`, 0)
    platformAdmin = await makeUser(platformOrg.id, true)
    platformPrincipal = adminPrincipal(platformAdmin.id, platformOrg.id, platformOrg.slug, 0)
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('GET /api/users is 401 without principal', async () => {
    const app = makeTestApp(() => undefined)
    const res = await request(app).get('/api/users')
    expect(res.status).toBe(401)
  })

  it('GET /api/users is 403 for non-admin', async () => {
    const u = await makeUser(practiceOrg.id, false)
    const app = makeTestApp(() =>
      testPrincipal({
        userId: u.id,
        orgId: practiceOrg.id,
        orgSlug: practiceOrg.slug,
        isAdmin: false,
        isProvider: false,
        roleKeys: roleKeysForUser(2, false, false, false),
        orgType: 2,
        effectiveOrgId: practiceOrg.id,
        effectiveOrgSlug: practiceOrg.slug,
        effectiveOrgType: 2,
        isCrossOrg: false,
        canAccessPhi: true,
      }),
    )
    const res = await request(app).get('/api/users')
    expect(res.status).toBe(403)
  })

  it('POST user rejects orgId in body', async () => {
    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app)
      .post('/api/users')
      .send({
        email: `a@${allowedDomain}`,
        isAdmin: false,
        locationIds: [],
        orgId: practiceOrg.id,
      })
    expect(res.status).toBe(400)
  })

  it('POST user 422 when domain not allowed', async () => {
    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app).post('/api/users').send({
      email: 'alice@evil-not-allowed.example',
      isAdmin: false,
      locationIds: [],
    })
    expect(res.status).toBe(422)
    expect(res.body.type).toContain('domain-not-allowed')
  })

  it('POST user 201 when domain matches active auth_domain + USER_CREATED audit', async () => {
    const app = makeTestApp(() => practicePrincipal)
    const email = `alice-${generateSlug()}@${allowedDomain}`
    const res = await request(app)
      .post('/api/users')
      .send({
        email,
        isAdmin: true,
        locationIds: [loc.id],
      })
    expect(res.status).toBe(201)
    expect(res.body.orgId).toBe(practiceOrg.id)
    expect(res.body.email).toBe(email.toLowerCase())
    expect(res.body.isAdmin).toBe(true)
    expect(res.body.locationIds).toEqual([loc.id])
    const audit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'USER_CREATED', resourceId: res.body.id as number },
      order: { id: 'DESC' },
    })
    expect(audit).not.toBeNull()
    expect(audit?.resourceType).toBe('user')
  })

  it('POST user 400 when locationId is not in org', async () => {
    const other = await makeOrg('Other', 2)
    const otherLoc = await makeLocation(other.id, 'X', 'virtual')
    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app)
      .post('/api/users')
      .send({
        email: `x-${generateSlug()}@${allowedDomain}`,
        isAdmin: false,
        locationIds: [otherLoc.id],
      })
    expect(res.status).toBe(400)
  })

  it('POST user 422 when Platform context invites a customer-domain email', async () => {
    const app = makeTestApp(() => platformPrincipal)
    const email = `plat-leak-${generateSlug()}@${allowedDomain}`
    const res = await request(app).post('/api/users').send({
      email,
      isAdmin: false,
      locationIds: [],
    })
    expect(res.status).toBe(422)
    expect(res.body.type).toContain('domain-not-allowed')
    const created = await AppDataSource.getRepository(User).findOne({ where: { email } })
    expect(created).toBeNull()
  })

  it('platform org may create user with arbitrary email without auth_domain', async () => {
    const app = makeTestApp(() => platformPrincipal)
    const email = `plat-${generateSlug()}@no-auth-domain-here.example`
    const res = await request(app).post('/api/users').send({
      email,
      isAdmin: false,
      locationIds: [],
    })
    expect(res.status).toBe(201)
    expect(res.body.orgId).toBe(platformOrg.id)
  })

  it('platform admin with X-Org-Context creates user in target org', async () => {
    const app = makeTestApp(() => platformPrincipal)
    const email = `ctx-${generateSlug()}@${allowedDomain}`
    const res = await request(app)
      .post('/api/users')
      .set('X-Org-Context', practiceOrg.slug)
      .send({ email, isAdmin: false, locationIds: [] })
    expect(res.status).toBe(201)
    expect(res.body.orgId).toBe(practiceOrg.id)
  })

  it('soft-deleted user hidden from list unless includeDeactivated', async () => {
    const app = makeTestApp(() => practicePrincipal)
    const email = `gone-${generateSlug()}@${allowedDomain}`
    const c = await request(app).post('/api/users').send({ email, isAdmin: false, locationIds: [] })
    expect(c.status).toBe(201)
    const uid = c.body.id as number
    const userSlug = c.body.slug as string
    const d = await request(app).delete(`/api/users/${userSlug}`)
    expect(d.status).toBe(204)
    const list1 = await request(app).get('/api/users')
    expect(list1.body.some((u: { id: number }) => u.id === uid)).toBe(false)
    const list2 = await request(app).get('/api/users?includeDeactivated=true')
    expect(list2.body.some((u: { id: number }) => u.id === uid)).toBe(true)
  })

  it('GET /api/users?locationId= filters by association', async () => {
    const app = makeTestApp(() => practicePrincipal)
    const email = `locf-${generateSlug()}@${allowedDomain}`
    const c = await request(app)
      .post('/api/users')
      .send({
        email,
        isAdmin: false,
        locationIds: [loc.id],
      })
    expect(c.status).toBe(201)
    const uid = c.body.id as number
    const r = await request(app).get(`/api/users?locationId=${loc.id}`)
    expect(r.status).toBe(200)
    expect(r.body.some((u: { id: number }) => u.id === uid)).toBe(true)
  })

  it('POST location rejects invalid type', async () => {
    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app).post('/api/locations').send({
      name: 'Bad',
      type: 'warehouse',
    })
    expect(res.status).toBe(400)
  })

  it('POST user 422 when isProvider on non-practice org', async () => {
    const app = makeTestApp(() => platformPrincipal)
    const email = `prov-${generateSlug()}@no-auth-domain-here.example`
    const res = await request(app).post('/api/users').send({
      email,
      isAdmin: false,
      isProvider: true,
      locationIds: [],
    })
    expect(res.status).toBe(422)
    expect(res.body.type).toContain('invalid-role')
  })

  it('POST user 201 with isProvider on practice org', async () => {
    const app = makeTestApp(() => practicePrincipal)
    const email = `prov-${generateSlug()}@${allowedDomain}`
    const res = await request(app).post('/api/users').send({
      email,
      isAdmin: false,
      isProvider: true,
      locationIds: [],
    })
    expect(res.status).toBe(201)
    expect(res.body.isProvider).toBe(true)
  })

  it('POST location 201 + LOCATION_CREATED audit', async () => {
    const app = makeTestApp(() => practicePrincipal)
    const name = `Clinic ${generateSlug()}`
    const res = await request(app).post('/api/locations').send({
      name,
      type: 'virtual',
    })
    expect(res.status).toBe(201)
    expect(res.body.type).toBe('virtual')
    const audit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'LOCATION_CREATED', resourceId: res.body.id as number },
      order: { id: 'DESC' },
    })
    expect(audit).not.toBeNull()
    expect(audit?.resourceType).toBe('location')
  })

  it('GET /api/users/invite-domains returns active owned domains', async () => {
    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app).get('/api/users/invite-domains')
    expect(res.status).toBe(200)
    expect(res.body.domains).toEqual(expect.arrayContaining([{ domain: allowedDomain }]))
  })

  it('GET /api/users/invite-domains includes co-tenant domains and excludes inactive', async () => {
    const owner = await makeOrg(`Owner ${generateSlug()}`, 2)
    const coDomain = `co-${generateSlug()}.test`
    const ad = await makeActiveAuthDomain(owner.id, coDomain)
    await AppDataSource.getRepository(AuthDomainOrgMembership).save(
      Object.assign(new AuthDomainOrgMembership(), {
        authDomainId: ad.id,
        orgId: practiceOrg.id,
        isOwner: false,
        jitEnabled: false,
        isPrimaryForJit: false,
      }),
    )
    const inactive = new AuthDomain()
    inactive.orgId = practiceOrg.id
    inactive.domain = `inactive-${generateSlug()}.test`
    inactive.providerType = 'oidc_generic'
    inactive.cognitoIdpName = null
    inactive.providerConfig = {}
    inactive.verificationToken = null
    inactive.verifiedAt = null
    inactive.syncStatus = 'unverified'
    inactive.deactivatedAt = null
    const inactiveSaved = await AppDataSource.getRepository(AuthDomain).save(inactive)
    await AppDataSource.getRepository(AuthDomainOrgMembership).save(
      Object.assign(new AuthDomainOrgMembership(), {
        authDomainId: inactiveSaved.id,
        orgId: practiceOrg.id,
        isOwner: true,
        jitEnabled: false,
        isPrimaryForJit: false,
      }),
    )

    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app).get('/api/users/invite-domains')
    expect(res.status).toBe(200)
    const domains = (res.body.domains as { domain: string }[]).map((d) => d.domain)
    expect(domains).toEqual(expect.arrayContaining([allowedDomain, coDomain]))
    expect(domains).not.toContain(inactive.domain)
  })

  it('GET /api/users/invite-domains is empty for platform org', async () => {
    const app = makeTestApp(() => platformPrincipal)
    const res = await request(app).get('/api/users/invite-domains')
    expect(res.status).toBe(200)
    expect(res.body.domains).toEqual([])
  })

  it('PUT /api/users/:slug/home-org moves a platform-homed user to an affiliated co-tenant', async () => {
    const stranded = await makeUser(
      platformOrg.id,
      false,
      `stranded-${generateSlug()}@${allowedDomain}`,
    )
    await AppDataSource.getRepository(UserOrgMembership).save(
      Object.assign(new UserOrgMembership(), {
        userId: stranded.id,
        orgId: platformOrg.id,
        isAdmin: false,
        isProvider: false,
        nonclinicalScope: 0,
        deactivatedAt: null,
      }),
    )

    const app = makeTestApp(() => platformPrincipal)
    const res = await request(app)
      .put(`/api/users/${stranded.slug}/home-org`)
      .send({ orgSlug: practiceOrg.slug })

    expect(res.status).toBe(200)
    expect(res.body.orgId).toBe(practiceOrg.id)
    const moved = await AppDataSource.getRepository(User).findOne({ where: { id: stranded.id } })
    expect(moved?.orgId).toBe(practiceOrg.id)
    const membership = await AppDataSource.getRepository(UserOrgMembership).findOne({
      where: { userId: stranded.id, orgId: practiceOrg.id },
    })
    expect(membership?.deactivatedAt).toBeNull()
    const audit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'USER_HOME_ORG_CHANGED', resourceId: stranded.id },
      order: { id: 'DESC' },
    })
    expect(audit).not.toBeNull()
    expect(JSON.stringify(audit?.details ?? {})).not.toContain(stranded.email)
  })

  it('PUT /api/users/:slug/home-org keeps the user’s admin role in the new org', async () => {
    const admin = await makeUser(platformOrg.id, true, `admin-${generateSlug()}@${allowedDomain}`)
    await AppDataSource.getRepository(UserOrgMembership).save(
      Object.assign(new UserOrgMembership(), {
        userId: admin.id,
        orgId: platformOrg.id,
        isAdmin: true,
        isProvider: false,
        nonclinicalScope: 0,
        deactivatedAt: null,
      }),
    )

    const app = makeTestApp(() => platformPrincipal)
    const res = await request(app)
      .put(`/api/users/${admin.slug}/home-org`)
      .send({ orgSlug: practiceOrg.slug })

    expect(res.status).toBe(200)
    expect(res.body.isAdmin).toBe(true)
    const membership = await AppDataSource.getRepository(UserOrgMembership).findOne({
      where: { userId: admin.id, orgId: practiceOrg.id },
    })
    expect(membership?.isAdmin).toBe(true)
  })

  it('PUT /api/users/:slug/home-org 422 when the target org is not on the email’s auth domain', async () => {
    const unaffiliated = await makeOrg(`Unaffiliated ${generateSlug()}`, 2)
    const u = await makeUser(practiceOrg.id, false, `move-${generateSlug()}@${allowedDomain}`)

    const app = makeTestApp(() => platformPrincipal)
    const res = await request(app)
      .put(`/api/users/${u.slug}/home-org`)
      .send({ orgSlug: unaffiliated.slug })

    expect(res.status).toBe(422)
    expect(res.body.type).toContain('domain-not-allowed')
    const unmoved = await AppDataSource.getRepository(User).findOne({ where: { id: u.id } })
    expect(unmoved?.orgId).toBe(practiceOrg.id)
  })

  it('DELETE membership 409 when it is the user’s home org', async () => {
    const u = await makeUser(practiceOrg.id, false, `home-${generateSlug()}@${allowedDomain}`)
    const other = await makeOrg(`Other ${generateSlug()}`, 2)
    const repo = AppDataSource.getRepository(UserOrgMembership)
    await repo.save(
      Object.assign(new UserOrgMembership(), {
        userId: u.id,
        orgId: practiceOrg.id,
        isAdmin: false,
        isProvider: false,
        nonclinicalScope: 0,
        deactivatedAt: null,
      }),
    )
    await repo.save(
      Object.assign(new UserOrgMembership(), {
        userId: u.id,
        orgId: other.id,
        isAdmin: false,
        isProvider: false,
        nonclinicalScope: 0,
        deactivatedAt: null,
      }),
    )

    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app).delete(`/api/users/${u.slug}/memberships/${practiceOrg.slug}`)

    expect(res.status).toBe(409)
    const home = await repo.findOne({ where: { userId: u.id, orgId: practiceOrg.id } })
    expect(home?.deactivatedAt).toBeNull()
  })

  it('POST /api/users/invite-from-ehr 201 invited user linked to EHR staff', async () => {
    const ehr = await makeEhrUser(practiceOrg.id, `ehr-${generateSlug()}@${allowedDomain}`, true)
    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app)
      .post('/api/users/invite-from-ehr')
      .send({ ehrUserSlug: ehr.slug })
    expect(res.status).toBe(201)
    expect(res.body.provisioningStatus).toBe('invited')
    expect(res.body.ehrUserSlug).toBe(ehr.slug)
    expect(res.body.isProvider).toBe(true)
    expect(res.body.email).toBe(ehr.email)
    const membership = await AppDataSource.getRepository(UserOrgMembership).findOne({
      where: { userId: res.body.id as number, orgId: practiceOrg.id },
    })
    expect(membership?.cdrEhrUserId).toBe(ehr.id)
    const audit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'USER_CREATED', resourceId: res.body.id as number },
      order: { id: 'DESC' },
    })
    expect(audit).not.toBeNull()
  })

  it('POST /api/users/invite-from-ehr 400 when EHR staff has no email', async () => {
    const ehr = await makeEhrUser(practiceOrg.id, null)
    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app)
      .post('/api/users/invite-from-ehr')
      .send({ ehrUserSlug: ehr.slug })
    expect(res.status).toBe(400)
  })

  it('POST /api/users/invite-from-ehr 422 when email domain is not allowed', async () => {
    const ehr = await makeEhrUser(practiceOrg.id, `ehr-${generateSlug()}@evil-not-allowed.example`)
    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app)
      .post('/api/users/invite-from-ehr')
      .send({ ehrUserSlug: ehr.slug })
    expect(res.status).toBe(422)
    expect(res.body.type).toContain('domain-not-allowed')
  })

  it('POST /api/users/invite-from-ehr 403 without users.manage', async () => {
    const u = await makeUser(practiceOrg.id, false)
    const ehr = await makeEhrUser(practiceOrg.id, `ehr-${generateSlug()}@${allowedDomain}`)
    const app = makeTestApp(() =>
      testPrincipal({
        userId: u.id,
        orgId: practiceOrg.id,
        orgSlug: practiceOrg.slug,
        isAdmin: false,
        isProvider: false,
        roleKeys: roleKeysForUser(2, false, false, false),
        orgType: 2,
        effectiveOrgId: practiceOrg.id,
        effectiveOrgSlug: practiceOrg.slug,
        effectiveOrgType: 2,
        isCrossOrg: false,
        canAccessPhi: true,
      }),
    )
    const res = await request(app)
      .post('/api/users/invite-from-ehr')
      .send({ ehrUserSlug: ehr.slug })
    expect(res.status).toBe(403)
  })

  it('POST /api/users/invite-from-ehr is idempotent 200 when already invited', async () => {
    const ehr = await makeEhrUser(practiceOrg.id, `ehr-idemp-${generateSlug()}@${allowedDomain}`)
    const app = makeTestApp(() => practicePrincipal)
    const first = await request(app)
      .post('/api/users/invite-from-ehr')
      .send({ ehrUserSlug: ehr.slug })
    expect(first.status).toBe(201)
    const second = await request(app)
      .post('/api/users/invite-from-ehr')
      .send({ ehrUserSlug: ehr.slug })
    expect(second.status).toBe(200)
    expect(second.body.id).toBe(first.body.id)
    expect(second.body.provisioningStatus).toBe('invited')
    expect(second.body.ehrUserSlug).toBe(ehr.slug)
  })

  it('POST /api/users/from-ehr-user still creates ehr_imported', async () => {
    const ehr = await makeEhrUser(practiceOrg.id, `eq-${generateSlug()}@${allowedDomain}`)
    const app = makeTestApp(() => practicePrincipal)
    const res = await request(app).post('/api/users/from-ehr-user').send({ ehrUserSlug: ehr.slug })
    expect(res.status).toBe(201)
    expect(res.body.provisioningStatus).toBe('ehr_imported')
    expect(res.body.ehrUserSlug).toBe(ehr.slug)
  })
})
