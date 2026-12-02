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
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { Vendor } from '../../entities/Vendor'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createContactsRouter } from '../../routes/contacts'
import { createVendorsRouter } from '../../routes/vendors'
import { CrossOrgAccessResolver } from '../../services/authz/CrossOrgAccessResolver'
import { seedNetworkIwmsAssignments } from '../helpers/seedNetworkFeatureAssignment'
import { replaceOrgFeatureGrants } from '../../services/featureAccess/materializeOrgFeatureGrants'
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
  app.use('/api/vendors', createVendorsRouter(AppDataSource))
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
    orgIsPracticeGroup: org.isPracticeGroup,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
  })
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
    await replaceOrgFeatureGrants(
      AppDataSource.manager,
      saved.id,
      saved.type,
      saved.isPracticeGroup,
      null,
    )
  }
  return saved
}

async function makeUser(org: Org): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `cv-${generateSlug()}@example.com`
  u.firstName = 'Test'
  u.lastName = 'User'
  u.orgId = org.id
  u.isAdmin = true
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

describeOrSkip('contacts/vendors API (set QUIVER_INTEGRATION_DB=1)', () => {
  let principal: Principal | undefined
  let openedConnection = false

  beforeAll(async () => {
    // The ci-pr integration runner already opens this connection in tests/integration/setup.ts.
    // Opening it again throws. A unit-config run still has to open and migrate itself.
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
      await AppDataSource.runMigrations()
      openedConnection = true
    }
  })

  afterAll(async () => {
    if (openedConnection && AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('CRUD contact and vendor in own org', async () => {
    const org = await makeOrg('CV Own Org', practiceType)
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const createContact = await request(app)
      .post('/api/contacts')
      .send({ firstName: 'Jane', lastName: 'Contact', email: 'jane@example.com' })
    expect(createContact.status).toBe(201)
    expect(createContact.body.slug).toBeTruthy()
    expect(createContact.body.displayName).toBe('Jane Contact')
    const contactSlug = createContact.body.slug as string

    const createVendor = await request(app)
      .post('/api/vendors')
      .send({ name: 'Local HVAC', defaultContactSlug: contactSlug })
    expect(createVendor.status).toBe(201)
    expect(createVendor.body.defaultContactSlug).toBe(contactSlug)
    expect(createVendor.body.country).toBe('US')

    const list = await request(app).get('/api/contacts')
    expect(list.status).toBe(200)
    expect(list.body.some((c: { slug: string }) => c.slug === contactSlug)).toBe(true)

    const patch = await request(app).patch(`/api/contacts/${contactSlug}`).send({ title: 'Owner' })
    expect(patch.status).toBe(200)
    expect(patch.body.title).toBe('Owner')

    const del = await request(app).delete(`/api/vendors/${createVendor.body.slug}`)
    expect(del.status).toBe(204)
  })

  it('returns 403 when operational features are not enabled for the org', async () => {
    const org = await makeOrg('CV No Feature', practiceType, false, { enableFacilities: false })
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const res = await request(app).get('/api/contacts')
    expect(res.status).toBe(403)
  })

  it('practice-group member can list/get/assign group-owned rows but not patch/delete them', async () => {
    const network = await makeOrg('PG Network', networkType, true)
    const member = await makeOrg('PG Member Practice', practiceType)
    const networkUser = await makeUser(network)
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
    groupContact.lastName = 'Contact'
    groupContact.suffix = null
    groupContact.email = null
    groupContact.phone = null
    groupContact.phoneExt = null
    groupContact.title = null
    groupContact.notes = null
    groupContact.deactivatedAt = null
    await AppDataSource.getRepository(Contact).save(groupContact)

    const groupVendor = new Vendor()
    groupVendor.slug = generateSlug()
    groupVendor.orgId = network.id
    groupVendor.name = 'Group HVAC'
    groupVendor.website = null
    groupVendor.phone = null
    groupVendor.phoneExt = null
    groupVendor.addressLine1 = null
    groupVendor.addressLine2 = null
    groupVendor.city = null
    groupVendor.state = null
    groupVendor.postalCode = null
    groupVendor.country = 'US'
    groupVendor.notes = null
    groupVendor.defaultContactId = groupContact.id
    groupVendor.deactivatedAt = null
    await AppDataSource.getRepository(Vendor).save(groupVendor)

    principal = adminPrincipal(memberUser.id, member)
    const app = makeTestApp(() => principal)

    const listContacts = await request(app).get('/api/contacts')
    expect(listContacts.status).toBe(200)
    expect(listContacts.body.some((c: { slug: string }) => c.slug === groupContact.slug)).toBe(true)

    const getContact = await request(app).get(`/api/contacts/${groupContact.slug}`)
    expect(getContact.status).toBe(200)
    expect(getContact.body.orgId).toBe(network.id)

    const listVendors = await request(app).get('/api/vendors')
    expect(listVendors.status).toBe(200)
    expect(listVendors.body.some((v: { slug: string }) => v.slug === groupVendor.slug)).toBe(true)

    const patchDenied = await request(app)
      .patch(`/api/contacts/${groupContact.slug}`)
      .send({ title: 'Hacked' })
    expect(patchDenied.status).toBe(404)

    const deleteDenied = await request(app).delete(`/api/vendors/${groupVendor.slug}`)
    expect(deleteDenied.status).toBe(404)

    // Member can create own vendor assigning the group-owned contact.
    const assign = await request(app)
      .post('/api/vendors')
      .send({ name: 'Member Vendor', defaultContactSlug: groupContact.slug })
    expect(assign.status).toBe(201)
    expect(assign.body.orgId).toBe(member.id)
    expect(assign.body.defaultContactSlug).toBe(groupContact.slug)

    // Network owner can still mutate group rows.
    principal = adminPrincipal(networkUser.id, network)
    const patchOk = await request(app)
      .patch(`/api/contacts/${groupContact.slug}`)
      .send({ title: 'Group Owner' })
    expect(patchOk.status).toBe(200)
    expect(patchOk.body.title).toBe('Group Owner')
  })

  it('plain org without practice group cannot see sibling org contacts', async () => {
    const a = await makeOrg('Plain A', practiceType)
    const b = await makeOrg('Plain B', practiceType)
    const userA = await makeUser(a)

    const contactB = new Contact()
    contactB.slug = generateSlug()
    contactB.orgId = b.id
    contactB.prefix = null
    contactB.firstName = 'B'
    contactB.lastName = 'Only'
    contactB.suffix = null
    contactB.email = null
    contactB.phone = null
    contactB.phoneExt = null
    contactB.title = null
    contactB.notes = null
    contactB.deactivatedAt = null
    await AppDataSource.getRepository(Contact).save(contactB)

    principal = adminPrincipal(userA.id, a)
    const app = makeTestApp(() => principal)

    const list = await request(app).get('/api/contacts')
    expect(list.status).toBe(200)
    expect(list.body.some((c: { slug: string }) => c.slug === contactB.slug)).toBe(false)

    const get = await request(app).get(`/api/contacts/${contactB.slug}`)
    expect(get.status).toBe(404)
  })

  /**
   * QVR-125 D14 probe (BH125-2). Contacts and vendors write to `effectiveOrgId`. A read edge must
   * not let `X-Org-Context` create, change or deactivate a row in the member practice.
   */
  it('read-edge portfolio org_user with X-Org-Context=<member> cannot create, change or deactivate member contacts or vendors', async () => {
    const network = await makeOrg('Probe Network', networkType, false, { enableFacilities: false })
    const member = await makeOrg('Probe Member Practice', practiceType)
    const rel = new OrgRelationship()
    rel.sourceOrgId = network.id
    rel.targetOrgId = member.id
    rel.context = portfolio
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    rel.metadata = null
    await AppDataSource.getRepository(OrgRelationship).save(rel)

    for (const roleKey of ['org_user', 'org_admin'] as const) {
      const grant = new OrgFeatureGrant()
      grant.orgId = network.id
      grant.roleKey = roleKey
      grant.featureKey = 'operational.facilities.manage'
      grant.enabled = true
      await AppDataSource.getRepository(OrgFeatureGrant).save(grant)
    }

    const networkAdmin = await makeUser(network)
    const reader = await makeUser(network)
    reader.isAdmin = false
    await AppDataSource.getRepository(User).save(reader)

    const [edge] = await new CrossOrgAccessResolver(AppDataSource).resolveAccess(
      network.id,
      member.id,
      { isAdmin: false, isPlatformAdmin: false },
    )
    expect(edge?.accessLevel).toBe('read')

    const memberContact = new Contact()
    memberContact.slug = generateSlug()
    memberContact.orgId = member.id
    memberContact.prefix = null
    memberContact.firstName = 'Member'
    memberContact.lastName = 'Contact'
    memberContact.suffix = null
    memberContact.email = null
    memberContact.phone = null
    memberContact.phoneExt = null
    memberContact.title = 'Original'
    memberContact.notes = null
    memberContact.deactivatedAt = null
    await AppDataSource.getRepository(Contact).save(memberContact)

    const memberVendor = new Vendor()
    memberVendor.slug = generateSlug()
    memberVendor.orgId = member.id
    memberVendor.name = 'Member HVAC'
    memberVendor.website = null
    memberVendor.phone = null
    memberVendor.phoneExt = null
    memberVendor.addressLine1 = null
    memberVendor.addressLine2 = null
    memberVendor.city = null
    memberVendor.state = null
    memberVendor.postalCode = null
    memberVendor.country = 'US'
    memberVendor.notes = 'Original'
    memberVendor.defaultContactId = null
    memberVendor.deactivatedAt = null
    await AppDataSource.getRepository(Vendor).save(memberVendor)

    const memberSnapshot = async () => ({
      contacts: (
        await AppDataSource.getRepository(Contact).find({
          where: { orgId: member.id },
          order: { id: 'ASC' },
        })
      ).map((c) => ({
        slug: c.slug,
        firstName: c.firstName,
        title: c.title,
        deactivatedAt: c.deactivatedAt,
      })),
      vendors: (
        await AppDataSource.getRepository(Vendor).find({
          where: { orgId: member.id },
          order: { id: 'ASC' },
        })
      ).map((v) => ({
        slug: v.slug,
        name: v.name,
        notes: v.notes,
        deactivatedAt: v.deactivatedAt,
      })),
    })
    const before = await memberSnapshot()

    principal = undefined
    const appFor = (user: User, isAdmin: boolean) =>
      makeTestApp(() =>
        testPrincipal({
          userId: user.id,
          orgId: network.id,
          orgSlug: network.slug,
          isAdmin,
          orgType: network.type,
        }),
      )
    const app = appFor(reader, false)

    // The feature gate passes on the home org, so a refusal below is the cross-org check.
    const homeCreate = await request(app)
      .post('/api/contacts')
      .send({ firstName: 'Home', lastName: 'Only' })
    expect(homeCreate.status).toBe(201)
    expect(homeCreate.body.orgId).toBe(network.id)

    const asMember = (req: request.Test) => req.set('X-Org-Context', member.slug)
    const writes = {
      'POST /api/contacts': await asMember(request(app).post('/api/contacts')).send({
        firstName: 'Probe',
        lastName: 'Create',
      }),
      'PATCH /api/contacts/:slug': await asMember(
        request(app).patch(`/api/contacts/${memberContact.slug}`),
      ).send({ title: 'Probe' }),
      'DELETE /api/contacts/:slug': await asMember(
        request(app).delete(`/api/contacts/${memberContact.slug}`),
      ),
      'POST /api/vendors': await asMember(request(app).post('/api/vendors')).send({
        name: 'Probe Vendor',
      }),
      'PATCH /api/vendors/:slug': await asMember(
        request(app).patch(`/api/vendors/${memberVendor.slug}`),
      ).send({ notes: 'Probe' }),
      'DELETE /api/vendors/:slug': await asMember(
        request(app).delete(`/api/vendors/${memberVendor.slug}`),
      ),
    }
    for (const [route, res] of Object.entries(writes)) {
      expect([route, res.status, res.body.type]).toEqual([route, 403, '/problems/cross-org-denied'])
    }
    expect(await memberSnapshot()).toEqual(before)

    // A full edge (network admin) still writes in the member practice.
    const adminApp = appFor(networkAdmin, true)
    const fullCreate = await asMember(request(adminApp).post('/api/contacts')).send({
      firstName: 'Full',
      lastName: 'Edge',
    })
    expect(fullCreate.status).toBe(201)
    expect(fullCreate.body.orgId).toBe(member.id)
    const fullPatch = await asMember(
      request(adminApp).patch(`/api/vendors/${memberVendor.slug}`),
    ).send({ notes: 'Full edge' })
    expect(fullPatch.status).toBe(200)
  })
})
