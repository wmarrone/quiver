import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import {
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
  generateSlug,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Document } from '../../entities/Document'
import { Location } from '../../entities/Location'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createDocumentsRouter } from '../../routes/documents'
import type { DocumentStorageService } from '../../services/documents/DocumentStorageService'
import { seedNetworkIwmsAssignments } from '../helpers/seedNetworkFeatureAssignment'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const supportServiceContext = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
const locationHost = DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code
const contractType = DOCUMENT_TYPE_BY_KEY.get('contract')!.code
const pendingStatus = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
const storedStatus = DOCUMENT_STATUS_BY_KEY.get('stored')!.code

const CROSS_ORG_DENIED = '/problems/cross-org-denied'

const storage = {
  getExpiresInSeconds: () => 300,
  presignPost: async () => ({ url: 'https://example.invalid/post', fields: { key: 'k' } }),
  getObjectPrefix: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
  presignGet: async () => 'https://example.invalid/get',
  headObject: async () => ({
    exists: true,
    contentLength: 1024,
    contentType: 'application/pdf',
  }),
  getObjectBytes: async () => ({ bytes: new Uint8Array([1]), contentType: 'application/pdf' }),
} as unknown as DocumentStorageService

async function makeOrg(name: string, type: number): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = type === practiceType
  o.isPracticeGroup = false
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  for (const roleKey of ['practice_manager', 'practice_pcc', 'org_admin', 'org_user'] as const) {
    const grant = new OrgFeatureGrant()
    grant.orgId = saved.id
    grant.roleKey = roleKey
    grant.featureKey = 'operational.facilities.manage'
    grant.enabled = true
    await AppDataSource.getRepository(OrgFeatureGrant).save(grant)
  }
  return saved
}

async function makeUser(org: Org, isAdmin: boolean): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `doc-xorg-${generateSlug()}@example.com`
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

async function linkEdge(source: Org, target: Org, context: number): Promise<void> {
  const rel = new OrgRelationship()
  rel.sourceOrgId = source.id
  rel.targetOrgId = target.id
  rel.context = context
  rel.isHipaaBa = false
  rel.deactivatedAt = null
  rel.metadata = null
  await AppDataSource.getRepository(OrgRelationship).save(rel)
}

function appFor(user: User, org: Org) {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use((req, _res, next) => {
    ;(req as express.Request & { principal?: unknown }).principal = testPrincipal({
      userId: user.id,
      orgId: org.id,
      orgSlug: org.slug,
      isAdmin: user.isAdmin,
      orgType: org.type,
    })
    next()
  })
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use('/api/documents', createDocumentsRouter(AppDataSource, storage))
  return app
}

async function seedLocation(orgId: number): Promise<Location> {
  return AppDataSource.getRepository(Location).save(
    Object.assign(new Location(), {
      orgId,
      name: 'Document clinic',
      type: 'physical',
      operatingUnitId: null,
      deactivatedAt: null,
    }),
  )
}

async function seedDocument(
  orgId: number,
  locationId: number,
  status: 'pending' | 'stored',
): Promise<Document> {
  return AppDataSource.getRepository(Document).save(
    Object.assign(new Document(), {
      orgId,
      hostType: locationHost,
      hostId: locationId,
      documentType: contractType,
      status: status === 'pending' ? pendingStatus : storedStatus,
      title: 'Lease',
      fileName: 'lease.pdf',
      contentType: 'application/pdf',
      byteSize: '1024',
      storageKey: `documents/${generateSlug()}/lease.pdf`,
      notes: 'original',
      uploadedByUserId: null,
      deactivatedAt: null,
    }),
  )
}

function createBody(locationSlug: string) {
  return {
    hostType: 'location',
    hostSlug: locationSlug,
    documentType: 'contract',
    title: 'New lease',
    fileName: 'new.pdf',
    contentType: 'application/pdf',
    byteSize: 1024,
  }
}

async function reload(id: number): Promise<Document> {
  const row = await AppDataSource.getRepository(Document).findOneBy({ id })
  if (row == null) throw new Error(`document ${id} missing`)
  return row
}

function unchanged(before: Document, after: Document): void {
  expect(after.title).toBe(before.title)
  expect(after.status).toBe(before.status)
  expect(after.storageKey).toBe(before.storageKey)
  expect(after.deactivatedAt).toBeNull()
}

describeOrSkip('document writes use the host-org edge (set QUIVER_INTEGRATION_DB=1)', () => {
  let openedConnection = false

  beforeAll(async () => {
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

  it('refuses a portfolio read edge with no header and still returns the document', async () => {
    const network = await makeOrg('Doc Read Network', networkType)
    const member = await makeOrg('Doc Read Member', practiceType)
    await linkEdge(network, member, portfolio)
    const reader = await makeUser(network, false)
    const location = await seedLocation(member.id)
    const stored = await seedDocument(member.id, location.id, 'stored')
    const pending = await seedDocument(member.id, location.id, 'pending')
    const beforeCount = await AppDataSource.getRepository(Document).count({
      where: { orgId: member.id },
    })
    const app = appFor(reader, network)

    const read = await request(app).get(`/api/documents/${stored.slug}`)
    expect(read.status).toBe(200)
    expect(read.body.title).toBe('Lease')

    const created = await request(app).post('/api/documents').send(createBody(location.slug))
    const confirmed = await request(app).post(`/api/documents/${pending.slug}/confirm`).send({})
    const patched = await request(app)
      .patch(`/api/documents/${stored.slug}`)
      .send({ title: 'Renamed' })
    const removed = await request(app).delete(`/api/documents/${stored.slug}`)
    for (const res of [created, confirmed, patched, removed]) {
      expect(res.status).toBe(403)
      expect(res.body.type).toBe(CROSS_ORG_DENIED)
    }
    expect(await AppDataSource.getRepository(Document).count({ where: { orgId: member.id } })).toBe(
      beforeCount,
    )
    unchanged(stored, await reload(stored.id))
    unchanged(pending, await reload(pending.id))
  })

  it('lets a portfolio admin write a member document with no header', async () => {
    const network = await makeOrg('Doc Admin Network', networkType)
    const member = await makeOrg('Doc Admin Member', practiceType)
    await linkEdge(network, member, portfolio)
    const admin = await makeUser(network, true)
    const location = await seedLocation(member.id)
    const stored = await seedDocument(member.id, location.id, 'stored')
    const pending = await seedDocument(member.id, location.id, 'pending')
    pending.uploadedByUserId = admin.id
    await AppDataSource.getRepository(Document).save(pending)
    const doomed = await seedDocument(member.id, location.id, 'stored')
    const app = appFor(admin, network)

    const created = await request(app).post('/api/documents').send(createBody(location.slug))
    expect(created.status).toBe(201)
    const confirmed = await request(app).post(`/api/documents/${pending.slug}/confirm`).send({})
    expect(confirmed.status).toBe(200)
    expect((await reload(pending.id)).status).toBe(storedStatus)
    const patched = await request(app)
      .patch(`/api/documents/${stored.slug}`)
      .send({ title: 'Admin rename' })
    expect(patched.status).toBe(200)
    expect((await reload(stored.id)).title).toBe('Admin rename')
    const removed = await request(app).delete(`/api/documents/${doomed.slug}`)
    expect(removed.status).toBe(204)
    const gone = await reload(doomed.id)
    expect(gone.deactivatedAt).not.toBeNull()
    expect(gone.storageKey).toBe(doomed.storageKey)
  })

  it('lets a Support Service user write a member document with no header', async () => {
    const partner = await makeOrg('Doc SS Partner', supportType)
    const member = await makeOrg('Doc SS Member', practiceType)
    await linkEdge(partner, member, supportServiceContext)
    const caller = await makeUser(partner, false)
    const location = await seedLocation(member.id)
    const stored = await seedDocument(member.id, location.id, 'stored')
    const doomed = await seedDocument(member.id, location.id, 'stored')
    const app = appFor(caller, partner)

    const patched = await request(app)
      .patch(`/api/documents/${stored.slug}`)
      .send({ title: 'Partner rename' })
    expect(patched.status).toBe(200)
    expect((await reload(stored.id)).title).toBe('Partner rename')
    const removed = await request(app).delete(`/api/documents/${doomed.slug}`)
    expect(removed.status).toBe(204)
    const gone = await reload(doomed.id)
    expect(gone.deactivatedAt).not.toBeNull()
    expect(gone.storageKey).toBe(doomed.storageKey)
  })

  it('lets a practice user write a document in their own org', async () => {
    const practice = await makeOrg('Doc Own Practice', practiceType)
    const user = await makeUser(practice, false)
    const location = await seedLocation(practice.id)
    const stored = await seedDocument(practice.id, location.id, 'stored')
    const pending = await seedDocument(practice.id, location.id, 'pending')
    pending.uploadedByUserId = user.id
    await AppDataSource.getRepository(Document).save(pending)
    const app = appFor(user, practice)

    const created = await request(app).post('/api/documents').send(createBody(location.slug))
    expect(created.status).toBe(201)
    const confirmed = await request(app).post(`/api/documents/${pending.slug}/confirm`).send({})
    expect(confirmed.status).toBe(200)
    const patched = await request(app)
      .patch(`/api/documents/${stored.slug}`)
      .send({ title: 'Own rename' })
    expect(patched.status).toBe(200)
    const removed = await request(app).delete(`/api/documents/${stored.slug}`)
    expect(removed.status).toBe(204)
    expect((await reload(stored.id)).storageKey).toBe(stored.storageKey)

    const headed = await seedDocument(practice.id, location.id, 'stored')
    const headedPatch = await request(app)
      .patch(`/api/documents/${headed.slug}`)
      .set('X-Org-Context', practice.slug)
      .send({ title: 'Own headed' })
    expect(headedPatch.status).toBe(200)
    expect((await reload(headed.id)).title).toBe('Own headed')
    const headedDelete = await request(app)
      .delete(`/api/documents/${headed.slug}`)
      .set('X-Org-Context', practice.slug)
    expect(headedDelete.status).toBe(204)
    const headedRow = await reload(headed.id)
    expect(headedRow.deactivatedAt).not.toBeNull()
    expect(headedRow.storageKey).toBe(headed.storageKey)
  })

  it('refuses a portfolio read edge switched into the member practice', async () => {
    const network = await makeOrg('Doc Switch Read Network', networkType)
    const member = await makeOrg('Doc Switch Read Member', practiceType)
    await linkEdge(network, member, portfolio)
    const reader = await makeUser(network, false)
    const location = await seedLocation(member.id)
    const stored = await seedDocument(member.id, location.id, 'stored')
    const pending = await seedDocument(member.id, location.id, 'pending')
    const beforeCount = await AppDataSource.getRepository(Document).count({
      where: { orgId: member.id },
    })
    const app = appFor(reader, network)
    const asMember = (req: request.Test) => req.set('X-Org-Context', member.slug)

    const created = await asMember(request(app).post('/api/documents')).send(
      createBody(location.slug),
    )
    const confirmed = await asMember(
      request(app).post(`/api/documents/${pending.slug}/confirm`),
    ).send({})
    const patched = await asMember(request(app).patch(`/api/documents/${stored.slug}`)).send({
      title: 'Switched',
    })
    const removed = await asMember(request(app).delete(`/api/documents/${stored.slug}`))
    for (const res of [created, confirmed, patched, removed]) {
      expect(res.status).toBe(403)
      expect(res.body.type).toBe(CROSS_ORG_DENIED)
    }
    expect(await AppDataSource.getRepository(Document).count({ where: { orgId: member.id } })).toBe(
      beforeCount,
    )
    unchanged(stored, await reload(stored.id))
    unchanged(pending, await reload(pending.id))
  })

  it('lets a portfolio admin and a Support Service user write through X-Org-Context', async () => {
    const network = await makeOrg('Doc Switch Admin Network', networkType)
    const member = await makeOrg('Doc Switch Admin Member', practiceType)
    await linkEdge(network, member, portfolio)
    const admin = await makeUser(network, true)
    const location = await seedLocation(member.id)
    const stored = await seedDocument(member.id, location.id, 'stored')
    const doomed = await seedDocument(member.id, location.id, 'stored')
    const adminApp = appFor(admin, network)
    const patched = await request(adminApp)
      .patch(`/api/documents/${stored.slug}`)
      .set('X-Org-Context', member.slug)
      .send({ title: 'Switched admin' })
    expect(patched.status).toBe(200)
    expect((await reload(stored.id)).title).toBe('Switched admin')
    const removed = await request(adminApp)
      .delete(`/api/documents/${doomed.slug}`)
      .set('X-Org-Context', member.slug)
    expect(removed.status).toBe(204)
    const gone = await reload(doomed.id)
    expect(gone.deactivatedAt).not.toBeNull()
    expect(gone.storageKey).toBe(doomed.storageKey)

    const partner = await makeOrg('Doc Switch SS', supportType)
    await linkEdge(partner, member, supportServiceContext)
    const caller = await makeUser(partner, false)
    const partnerDoc = await seedDocument(member.id, location.id, 'stored')
    const partnerDoomed = await seedDocument(member.id, location.id, 'stored')
    const partnerApp = appFor(caller, partner)
    const partnerPatch = await request(partnerApp)
      .patch(`/api/documents/${partnerDoc.slug}`)
      .set('X-Org-Context', member.slug)
      .send({ title: 'Switched partner' })
    expect(partnerPatch.status).toBe(200)
    expect((await reload(partnerDoc.id)).title).toBe('Switched partner')
    const partnerDelete = await request(partnerApp)
      .delete(`/api/documents/${partnerDoomed.slug}`)
      .set('X-Org-Context', member.slug)
    expect(partnerDelete.status).toBe(204)
    const partnerGone = await reload(partnerDoomed.id)
    expect(partnerGone.deactivatedAt).not.toBeNull()
    expect(partnerGone.storageKey).toBe(partnerDoomed.storageKey)
  })
})
