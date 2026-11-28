import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import {
  generateSlug,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Contact } from '../../entities/Contact'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgOperationalProfile } from '../../entities/OrgOperationalProfile'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createContactsRouter } from '../../routes/contacts'
import { createOrgProfileRouter } from '../../routes/orgProfile'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code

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
  app.use('/api/contacts', createContactsRouter(AppDataSource))
  app.use('/api/org-profile', createOrgProfileRouter(AppDataSource))
  return app
}

function adminPrincipal(userId: number, org: Org): Principal {
  return testPrincipal({
    userId,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: true,
    roleKeys: roleKeysForUser(org.type, org.isPracticeGroup, true, false),
    orgType: org.type,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
  })
}

async function enableFacilitiesFeature(orgId: number): Promise<void> {
  const ovr = new OrgFeatureGrant()
  ovr.orgId = orgId
  ovr.roleKey = 'practice_manager'
  ovr.featureKey = 'operational.facilities.manage'
  ovr.enabled = true
  await AppDataSource.getRepository(OrgFeatureGrant).save(ovr)
}

async function makeOrg(
  name: string,
  type: number,
  isPracticeGroup = false,
  opts?: { enableFacilities?: boolean },
): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = type === practiceType
  o.isPracticeGroup = isPracticeGroup
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  if (opts?.enableFacilities !== false) {
    await enableFacilitiesFeature(saved.id)
  }
  return saved
}

async function makeUser(org: Org): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `op-${generateSlug()}@example.com`
  u.firstName = 'Test'
  u.lastName = 'User'
  u.orgId = org.id
  u.isAdmin = true
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  u.lastLoginAt = null
  return AppDataSource.getRepository(User).save(u)
}

describeOrSkip('org-profile API (set QUIVER_INTEGRATION_DB=1)', () => {
  let principal: Principal | undefined

  beforeAll(async () => {
    await AppDataSource.initialize()
    await AppDataSource.runMigrations()
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('GET returns empty-shaped default when no profile exists', async () => {
    const org = await makeOrg('OP Empty Org', practiceType)
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const res = await request(app).get('/api/org-profile')
    expect(res.status).toBe(200)
    expect(res.body.id).toBeNull()
    expect(res.body.orgId).toBe(org.id)
    expect(res.body.legalNames).toEqual([])
    expect(res.body.hqCountry).toBe('US')
  })

  it('upserts on first PATCH then updates on subsequent PATCH', async () => {
    const org = await makeOrg('OP Upsert Org', practiceType)
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const create = await request(app)
      .patch('/api/org-profile')
      .send({
        legalNames: ['Acme Audiology LLC'],
        dbaNames: ['Acme Hearing'],
        taxId: '12-3456789',
        entityStructure: 'llc',
        yearFounded: 2012,
        hqCity: 'Columbus',
        hqCountry: 'US',
      })
    expect(create.status).toBe(201)
    expect(create.body.id).toBeTruthy()
    expect(create.body.slug).toBeTruthy()
    expect(create.body.legalNames).toEqual(['Acme Audiology LLC'])
    expect(create.body.entityStructure).toBe('llc')
    expect(create.body.yearFounded).toBe(2012)

    const stored = await AppDataSource.getRepository(OrgOperationalProfile).findOne({
      where: { orgId: org.id },
    })
    expect(stored).toBeTruthy()
    expect(stored!.entityStructure).toBe(1) // llc code

    const update = await request(app)
      .patch('/api/org-profile')
      .send({ taxId: '98-7654321', entityStructure: 's_corp' })
    expect(update.status).toBe(200)
    expect(update.body.id).toBe(create.body.id)
    expect(update.body.taxId).toBe('98-7654321')
    expect(update.body.entityStructure).toBe('s_corp')
    expect(update.body.legalNames).toEqual(['Acme Audiology LLC'])

    const get = await request(app).get('/api/org-profile')
    expect(get.status).toBe(200)
    expect(get.body.taxId).toBe('98-7654321')
    expect(get.body.entityStructure).toBe('s_corp')
  })

  it('resolves owner/primary contact within visible scope including practice-group contacts', async () => {
    const network = await makeOrg('OP PG Network', networkType, true)
    const member = await makeOrg('OP PG Member', practiceType)
    const memberUser = await makeUser(member)

    const rel = new OrgRelationship()
    rel.sourceOrgId = network.id
    rel.targetOrgId = member.id
    rel.context = portfolio
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    rel.metadata = null
    await AppDataSource.getRepository(OrgRelationship).save(rel)

    const groupContact = new Contact()
    groupContact.slug = generateSlug()
    groupContact.orgId = network.id
    groupContact.prefix = null
    groupContact.firstName = 'Group'
    groupContact.lastName = 'Owner'
    groupContact.suffix = null
    groupContact.email = null
    groupContact.phone = null
    groupContact.phoneExt = null
    groupContact.title = null
    groupContact.notes = null
    groupContact.deactivatedAt = null
    await AppDataSource.getRepository(Contact).save(groupContact)

    const ownContact = new Contact()
    ownContact.slug = generateSlug()
    ownContact.orgId = member.id
    ownContact.prefix = null
    ownContact.firstName = 'Local'
    ownContact.lastName = 'Primary'
    ownContact.suffix = null
    ownContact.email = null
    ownContact.phone = null
    ownContact.phoneExt = null
    ownContact.title = null
    ownContact.notes = null
    ownContact.deactivatedAt = null
    await AppDataSource.getRepository(Contact).save(ownContact)

    principal = adminPrincipal(memberUser.id, member)
    const app = makeTestApp(() => principal)

    const res = await request(app).patch('/api/org-profile').send({
      ownerContactSlug: groupContact.slug,
      primaryContactSlug: ownContact.slug,
    })
    expect(res.status).toBe(201)
    expect(res.body.ownerContactSlug).toBe(groupContact.slug)
    expect(res.body.primaryContactSlug).toBe(ownContact.slug)
  })

  it('returns 404 for unknown or out-of-scope contact slug', async () => {
    const org = await makeOrg('OP Contact 404 Org', practiceType)
    const other = await makeOrg('OP Other Practice', practiceType)
    const user = await makeUser(org)

    const otherContact = new Contact()
    otherContact.slug = generateSlug()
    otherContact.orgId = other.id
    otherContact.prefix = null
    otherContact.firstName = 'Other'
    otherContact.lastName = 'Contact'
    otherContact.suffix = null
    otherContact.email = null
    otherContact.phone = null
    otherContact.phoneExt = null
    otherContact.title = null
    otherContact.notes = null
    otherContact.deactivatedAt = null
    await AppDataSource.getRepository(Contact).save(otherContact)

    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const outOfScope = await request(app)
      .patch('/api/org-profile')
      .send({ ownerContactSlug: otherContact.slug })
    expect(outOfScope.status).toBe(404)

    const unknown = await request(app)
      .patch('/api/org-profile')
      .send({ ownerContactSlug: 'doesnotexistcontact01' })
    expect(unknown.status).toBe(404)
  })

  it('allows re-saving a profile whose assigned contact was later deactivated (no-op)', async () => {
    const org = await makeOrg('OP Deactivated Contact', practiceType)
    const user = await makeUser(org)

    const contact = new Contact()
    contact.slug = generateSlug()
    contact.orgId = org.id
    contact.prefix = null
    contact.firstName = 'Soon'
    contact.lastName = 'Deactivated'
    contact.suffix = null
    contact.email = null
    contact.phone = null
    contact.phoneExt = null
    contact.title = null
    contact.notes = null
    contact.deactivatedAt = null
    await AppDataSource.getRepository(Contact).save(contact)

    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const create = await request(app)
      .patch('/api/org-profile')
      .send({ ownerContactSlug: contact.slug })
    expect(create.status).toBe(201)
    expect(create.body.ownerContactSlug).toBe(contact.slug)

    // Deactivate the referenced contact out of band.
    contact.deactivatedAt = new Date()
    await AppDataSource.getRepository(Contact).save(contact)

    // Re-submitting the same (now-deactivated) slug is a no-op and must still save.
    const resave = await request(app)
      .patch('/api/org-profile')
      .send({ ownerContactSlug: contact.slug, taxId: '55-5555555' })
    expect(resave.status).toBe(200)
    expect(resave.body.ownerContactSlug).toBe(contact.slug)
    expect(resave.body.taxId).toBe('55-5555555')

    // But assigning a *different* deactivated contact is still rejected.
    const otherDeactivated = new Contact()
    otherDeactivated.slug = generateSlug()
    otherDeactivated.orgId = org.id
    otherDeactivated.prefix = null
    otherDeactivated.firstName = 'Other'
    otherDeactivated.lastName = 'Deactivated'
    otherDeactivated.suffix = null
    otherDeactivated.email = null
    otherDeactivated.phone = null
    otherDeactivated.phoneExt = null
    otherDeactivated.title = null
    otherDeactivated.notes = null
    otherDeactivated.deactivatedAt = new Date()
    await AppDataSource.getRepository(Contact).save(otherDeactivated)

    const reject = await request(app)
      .patch('/api/org-profile')
      .send({ ownerContactSlug: otherDeactivated.slug })
    expect(reject.status).toBe(404)
  })

  it('returns 403 when operational.facilities.manage is disabled for the org', async () => {
    const org = await makeOrg('OP No Feature', practiceType, false, { enableFacilities: false })
    // Feature defaults enable facilities for practice_manager; explicitly deny via override.
    const deny = new OrgFeatureGrant()
    deny.orgId = org.id
    deny.roleKey = 'practice_manager'
    deny.featureKey = 'operational.facilities.manage'
    deny.enabled = false
    await AppDataSource.getRepository(OrgFeatureGrant).save(deny)

    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const get = await request(app).get('/api/org-profile')
    expect(get.status).toBe(403)

    const patch = await request(app).patch('/api/org-profile').send({ taxId: '1' })
    expect(patch.status).toBe(403)
  })

  it('rejects invalid entityStructure with 400', async () => {
    const org = await makeOrg('OP Bad Enum', practiceType)
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const res = await request(app)
      .patch('/api/org-profile')
      .send({ entityStructure: 'partnership' })
    expect(res.status).toBe(400)
  })
})
