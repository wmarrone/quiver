import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgRelationshipsRouter } from '../../routes/orgRelationships'
import { createOrgsRouter } from '../../routes/orgs'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY, roleKeysForUser } from '@quiver/types'
import { SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE } from '../../services/featureAccess/supportServiceClinicalBa'
import { CrossOrgAccessResolver } from '../../services/authz/CrossOrgAccessResolver'
import { resolveOpsScope } from '../../services/operational/resolveOpsScope'
import { runOrgDeactivation } from '../../services/orgRelationships/deactivateIncidentEdges'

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
  app.use('/api/orgs', createOrgsRouter(AppDataSource))
  app.use('/api/org-relationships', createOrgRelationshipsRouter(AppDataSource))
  return app
}

function platformPrincipal(userId: number, orgId: number, orgSlug: string): Principal {
  return testPrincipal({
    userId,
    orgId,
    orgSlug,
    isAdmin: true,
    isProvider: false,
    roleKeys: roleKeysForUser(0, false, true, false),
    orgType: 0,
    effectiveOrgId: orgId,
    effectiveOrgSlug: orgSlug,
    effectiveOrgType: 0,
    isCrossOrg: false,
    canAccessPhi: true,
    homeOrgType: 0,
    homeIsAdmin: true,
  })
}

function nonPlatformPrincipal(userId: number, orgId: number, orgSlug: string): Principal {
  return testPrincipal({
    userId,
    orgId,
    orgSlug,
    isAdmin: true,
    isProvider: false,
    roleKeys: roleKeysForUser(2, false, true, false),
    orgType: 2,
    effectiveOrgId: orgId,
    effectiveOrgSlug: orgSlug,
    effectiveOrgType: 2,
    isCrossOrg: false,
    canAccessPhi: true,
  })
}

async function makeOrg(
  name: string,
  type: number,
  extra?: { slug?: string; deactivatedAt?: Date | null },
): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = false
  o.deactivatedAt = extra?.deactivatedAt ?? null
  if (extra?.slug != null) {
    o.slug = extra.slug
  }
  return AppDataSource.getRepository(Org).save(o)
}

async function makeUser(
  orgId: number,
  isAdmin: boolean,
  email = `u-${generateSlug()}@ex.com`,
): Promise<User> {
  const u = new User()
  u.email = email
  u.firstName = 'T'
  u.lastName = 'U'
  u.orgId = orgId
  u.isAdmin = isAdmin
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  return AppDataSource.getRepository(User).save(u)
}

describeOrSkip(
  'platform-admin org & org-relationship APIs (set QUIVER_INTEGRATION_DB=1, MySQL required)',
  () => {
    let platformUserId: number
    let platformOrgId: number
    let platformOrgSlug: string
    let otherAdminPrincipal: Principal
    const portfolioContext = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
    const holdingContext = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
    const stakeholderContext = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
    const networkType = ORG_TYPE_BY_KEY.get('network')!.code
    const audType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    const investorType = ORG_TYPE_BY_KEY.get('investor')!.code
    const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
    const supportServiceContext = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

    async function enableClinicalOverride(orgId: number): Promise<void> {
      const ovr = new OrgFeatureGrant()
      ovr.orgId = orgId
      ovr.roleKey = 'practice_manager'
      ovr.featureKey = 'cdr.clinical-review.read'
      ovr.enabled = true
      await AppDataSource.getRepository(OrgFeatureGrant).save(ovr)
    }

    beforeAll(async () => {
      if (!AppDataSource.isInitialized) {
        await AppDataSource.initialize()
      }
      await AppDataSource.runMigrations()
      const plat = await makeOrg('Platform IT', 0)
      platformOrgId = plat.id
      platformOrgSlug = plat.slug
      const pu = await makeUser(plat.id, true)
      platformUserId = pu.id
      const other = await makeOrg('Audio Place', 2)
      const ou = await makeUser(other.id, true)
      otherAdminPrincipal = nonPlatformPrincipal(ou.id, other.id, other.slug)
    })

    afterAll(async () => {
      if (AppDataSource.isInitialized) {
        await AppDataSource.destroy()
      }
    })

    it('GET /api/orgs is 401 without principal', async () => {
      const app = makeTestApp(() => undefined)
      const res = await request(app).get('/api/orgs')
      expect(res.status).toBe(401)
    })

    it('GET /api/orgs is 403 + ACCESS_DENIED for non–platform admin', async () => {
      const app = makeTestApp(() => otherAdminPrincipal)
      const res = await request(app).get('/api/orgs')
      expect(res.status).toBe(403)
      const last = await AppDataSource.getRepository(AuditLog).find({
        where: { action: 'ACCESS_DENIED' },
        order: { id: 'DESC' },
        take: 1,
      })
      expect(last.length).toBe(1)
    })

    it('POST /api/orgs 201, auto slug, ORG_CREATED audit; duplicate slug 409', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const name = `Org ${generateSlug()}`
      const r1 = await request(app).post('/api/orgs').send({ name, type: 2 })
      expect(r1.status).toBe(201)
      expect(r1.body.slug).toBeTruthy()
      const createdId = r1.body.id as number
      const audit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'ORG_CREATED', resourceId: createdId },
        order: { id: 'DESC' },
      })
      expect(audit).not.toBeNull()
      expect(audit?.actorUserId).toBe(platformUserId)
      expect(audit?.resourceType).toBe('org')
      expect(audit?.effectiveOrgId).toBe(platformOrgId)
      const grants = await AppDataSource.getRepository(OrgFeatureGrant).count({
        where: { orgId: createdId },
      })
      expect(grants).toBeGreaterThan(0)

      const r2 = await request(app)
        .post('/api/orgs')
        .send({ name: 'Dup', type: 2, slug: r1.body.slug as string })
      expect(r2.status).toBe(409)

      const r3 = await request(app).post('/api/orgs').send({ name: 'Fake platform', type: 0 })
      expect(r3.status).toBe(400)
    })

    it('PATCH unknown org slug 404; partial PATCH 200 + ORG_UPDATED', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const r0 = await request(app).patch('/api/orgs/unknown-slug-xyz').send({ name: 'N' })
      expect(r0.status).toBe(404)

      const o = await makeOrg('Patchy', 2)
      const r1 = await request(app).patch(`/api/orgs/${o.slug}`).send({ isHipaaCe: true })
      expect(r1.status).toBe(200)
      expect(r1.body.isHipaaCe).toBe(true)
      const a = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'ORG_UPDATED', resourceId: o.id },
        order: { id: 'DESC' },
      })
      expect(a).not.toBeNull()
    })

    it('DELETE deactivates; GET 404 unless includeDeactivated; PATCH reactivates', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const o = await makeOrg('To Deac', 2)
      const d = await request(app).delete(`/api/orgs/${o.slug}`)
      expect(d.status).toBe(204)
      const deAudit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'ORG_DEACTIVATED', resourceId: o.id },
      })
      expect(deAudit).not.toBeNull()
      const g1 = await request(app).get(`/api/orgs/${o.slug}`)
      expect(g1.status).toBe(404)
      const g2 = await request(app).get(`/api/orgs/${o.slug}?includeDeactivated=true`)
      expect(g2.status).toBe(200)
      expect(g2.body.deactivatedAt).not.toBeNull()
      const r3 = await request(app).patch(`/api/orgs/${o.slug}`).send({ deactivatedAt: null })
      expect(r3.status).toBe(200)
      expect(r3.body.deactivatedAt).toBeNull()
      const g3 = await request(app).get(`/api/orgs/${o.slug}`)
      expect(g3.status).toBe(200)
    })

    it('relationship: self 400; duplicate 409; portfolio delete soft-deletes + recreate 201', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const a = await makeOrg(`RA ${generateSlug()}`, networkType)
      const b = await makeOrg(`RB ${generateSlug()}`, audType)

      const self = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: a.slug,
        targetOrgSlug: a.slug,
        context: portfolioContext,
      })
      expect(self.status).toBe(400)

      const first = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: a.slug,
        targetOrgSlug: b.slug,
        context: portfolioContext,
      })
      expect(first.status).toBe(201)
      const relId = first.body.id as number
      const relSlug = first.body.slug as string
      const createAudit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'RELATIONSHIP_CREATED', resourceId: relId },
      })
      expect(createAudit).not.toBeNull()
      expect(createAudit?.resourceType).toBe('org_relationship')

      const dup = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: a.slug,
        targetOrgSlug: b.slug,
        context: portfolioContext,
      })
      expect(dup.status).toBe(409)

      const del = await request(app).delete(`/api/org-relationships/${relSlug}`)
      expect(del.status).toBe(204)
      const rowAfterDel = await AppDataSource.getRepository(OrgRelationship).findOne({
        where: { id: relId },
      })
      expect(rowAfterDel).not.toBeNull()
      expect(rowAfterDel?.deactivatedAt).not.toBeNull()
      const delAudit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'RELATIONSHIP_DELETED', resourceId: relId },
      })
      expect(delAudit).not.toBeNull()
      expect(delAudit?.resourceType).toBe('org_relationship')

      const again = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: a.slug,
        targetOrgSlug: b.slug,
        context: portfolioContext,
      })
      expect(again.status).toBe(201)
    })

    it('DELETE holding, support_service, and stakeholder soft-deletes and recreate returns 201', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const cases = [
        { context: holdingContext, sourceType: networkType, targetType: networkType },
        { context: supportServiceContext, sourceType: supportType, targetType: audType },
        { context: stakeholderContext, sourceType: investorType, targetType: networkType },
      ]
      for (const row of cases) {
        const source = await makeOrg(`Src ${generateSlug()}`, row.sourceType)
        const target = await makeOrg(`Tgt ${generateSlug()}`, row.targetType)
        const created = await request(app).post('/api/org-relationships').send({
          sourceOrgSlug: source.slug,
          targetOrgSlug: target.slug,
          context: row.context,
        })
        expect(created.status).toBe(201)
        const relId = created.body.id as number
        const del = await request(app).delete(
          `/api/org-relationships/${created.body.slug as string}`,
        )
        expect(del.status).toBe(204)
        const stored = await AppDataSource.getRepository(OrgRelationship).findOne({
          where: { id: relId },
        })
        expect(stored).not.toBeNull()
        expect(stored?.deactivatedAt).not.toBeNull()
        const delAudit = await AppDataSource.getRepository(AuditLog).findOne({
          where: { action: 'RELATIONSHIP_DELETED', resourceId: relId },
        })
        expect(delAudit).not.toBeNull()
        const again = await request(app).post('/api/org-relationships').send({
          sourceOrgSlug: source.slug,
          targetOrgSlug: target.slug,
          context: row.context,
        })
        expect(again.status).toBe(201)
        expect(again.body.id).not.toBe(relId)
      }
    })

    it('POST against a deactivated org returns 400', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const live = await makeOrg(`Live ${generateSlug()}`, networkType)
      const dead = await makeOrg(`Dead ${generateSlug()}`, audType)
      await request(app).delete(`/api/orgs/${dead.slug}`).expect(204)
      const r = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: live.slug,
        targetOrgSlug: dead.slug,
        context: portfolioContext,
      })
      expect(r.status).toBe(400)
      expect(r.body.detail).toBe(
        'sourceOrgSlug and targetOrgSlug must refer to existing organizations.',
      )
    })

    it('deactivation rolls back the org and its edges when the transaction fails', async () => {
      const network = await makeOrg(`RbN ${generateSlug()}`, networkType)
      const practice = await makeOrg(`RbP ${generateSlug()}`, audType)
      const rel = new OrgRelationship()
      rel.sourceOrgId = network.id
      rel.targetOrgId = practice.id
      rel.context = portfolioContext
      rel.isHipaaBa = false
      rel.deactivatedAt = null
      await AppDataSource.getRepository(OrgRelationship).save(rel)
      const loaded = await AppDataSource.getRepository(Org).findOneByOrFail({ id: practice.id })
      await expect(
        AppDataSource.transaction(async (manager) => {
          await runOrgDeactivation(manager, loaded)
          throw new Error('rollback')
        }),
      ).rejects.toThrow('rollback')
      const orgAfter = await AppDataSource.getRepository(Org).findOneByOrFail({ id: practice.id })
      const edgeAfter = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: rel.id,
      })
      expect(orgAfter.deactivatedAt).toBeNull()
      expect(edgeAfter.deactivatedAt).toBeNull()
    })

    it('reactivating an org leaves edges off and grants no IWMS or cross-org access until recreate', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const network = await makeOrg(`ReN ${generateSlug()}`, networkType)
      const practice = await makeOrg(`ReP ${generateSlug()}`, audType)
      const created = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: network.slug,
        targetOrgSlug: practice.slug,
        context: portfolioContext,
      })
      expect(created.status).toBe(201)
      const retired = new OrgRelationship()
      retired.sourceOrgId = network.id
      retired.targetOrgId = practice.id
      retired.context = 1
      retired.isHipaaBa = false
      retired.deactivatedAt = null
      await AppDataSource.getRepository(OrgRelationship).save(retired)
      const outgoing = new OrgRelationship()
      outgoing.sourceOrgId = practice.id
      outgoing.targetOrgId = network.id
      outgoing.context = holdingContext
      outgoing.isHipaaBa = false
      outgoing.deactivatedAt = null
      await AppDataSource.getRepository(OrgRelationship).save(outgoing)

      await request(app).delete(`/api/orgs/${practice.slug}`).expect(204)
      const stored = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: created.body.id as number,
      })
      const retiredStored = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: retired.id,
      })
      expect(stored.deactivatedAt).not.toBeNull()
      expect(retiredStored.deactivatedAt).not.toBeNull()
      const outgoingStored = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: outgoing.id,
      })
      expect(outgoingStored.deactivatedAt).not.toBeNull()
      const audit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'ORG_DEACTIVATED', resourceId: practice.id },
        order: { id: 'DESC' },
      })
      const details = audit?.details as {
        edgesDeactivated?: Record<string, number>
        clinicalSupportServicesWithoutBa?: number
      }
      expect(details.edgesDeactivated).toEqual({
        '0': 1,
        '1': 1,
        '2': 0,
        '6': 0,
        '7': 1,
      })
      expect(details.clinicalSupportServicesWithoutBa).toBe(0)
      expect(JSON.stringify(details)).not.toContain(retired.slug)
      expect(JSON.stringify(details)).not.toContain(outgoing.slug)

      const revived = await request(app)
        .patch(`/api/orgs/${practice.slug}`)
        .send({ deactivatedAt: null })
      expect(revived.status).toBe(200)
      const stillOff = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: stored.id,
      })
      expect(stillOff.deactivatedAt).not.toBeNull()
      const scope = await resolveOpsScope(AppDataSource, network.id)
      expect(scope?.scopeOrgIds).not.toContain(practice.id)
      const grants = await new CrossOrgAccessResolver(AppDataSource).resolveAccess(
        network.id,
        practice.id,
        { isAdmin: true, isPlatformAdmin: false },
      )
      expect(grants).toEqual([])

      const again = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: network.slug,
        targetOrgSlug: practice.slug,
        context: portfolioContext,
      })
      expect(again.status).toBe(201)
      const restored = await resolveOpsScope(AppDataSource, network.id)
      expect(restored?.scopeOrgIds).toContain(practice.id)
      const restoredGrants = await new CrossOrgAccessResolver(AppDataSource).resolveAccess(
        network.id,
        practice.id,
        { isAdmin: true, isPlatformAdmin: false },
      )
      expect(restoredGrants.length).toBeGreaterThan(0)
    })

    it('POST portfolio second network on same practice returns 409; transfer after first portfolio removed', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const n1 = await makeOrg(`N1 ${generateSlug()}`, networkType)
      const n2 = await makeOrg(`N2 ${generateSlug()}`, networkType)
      const pr = await makeOrg(`Pr ${generateSlug()}`, audType)

      const own1 = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: n1.slug,
        targetOrgSlug: pr.slug,
        context: portfolioContext,
      })
      expect(own1.status).toBe(201)
      const own2 = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: n2.slug,
        targetOrgSlug: pr.slug,
        context: portfolioContext,
      })
      expect(own2.status).toBe(409)
      expect(String(own2.body.title ?? '')).toMatch(/portfolio|in a portfolio/i)

      const relSlug = own1.body.slug as string
      const end = await request(app).delete(`/api/org-relationships/${relSlug}`)
      expect(end.status).toBe(204)

      const own3 = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: n2.slug,
        targetOrgSlug: pr.slug,
        context: portfolioContext,
      })
      expect(own3.status).toBe(201)
    })

    it('POST /api/orgs network with isPracticeGroup true coerces isHipaaCe true', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const networkType = ORG_TYPE_BY_KEY.get('network')!.code
      const r = await request(app)
        .post('/api/orgs')
        .send({
          name: `PG ${generateSlug()}`,
          type: networkType,
          isPracticeGroup: true,
          isHipaaCe: false,
        })
      expect(r.status).toBe(201)
      expect(r.body.isPracticeGroup).toBe(true)
      expect(r.body.isHipaaCe).toBe(true)
    })

    it('POST /api/orgs aud_practice with isHipaaCe false returns 201 with isHipaaCe true', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const r = await request(app)
        .post('/api/orgs')
        .send({ name: `CE ${generateSlug()}`, type: audType, isHipaaCe: false })
      expect(r.status).toBe(201)
      expect(r.body.isHipaaCe).toBe(true)
    })

    it('PATCH org type to aud_practice coerces isHipaaCe true', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
      const o = await makeOrg(`ToAud ${generateSlug()}`, supportType)
      const r = await request(app).patch(`/api/orgs/${o.slug}`).send({ type: audType })
      expect(r.status).toBe(200)
      expect(r.body.type).toBe(audType)
      expect(r.body.isHipaaCe).toBe(true)
    })

    it('POST stakeholder investor → network 201', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const inv = await makeOrg(`Inv ${generateSlug()}`, investorType)
      const net = await makeOrg(`Net ${generateSlug()}`, networkType)
      const r = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: inv.slug,
        targetOrgSlug: net.slug,
        context: stakeholderContext,
      })
      expect(r.status).toBe(201)
    })

    it('POST portfolio with invalid org-type pairing returns 400', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const x = await makeOrg(`X ${generateSlug()}`, audType)
      const y = await makeOrg(`Y ${generateSlug()}`, audType)
      const r = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: x.slug,
        targetOrgSlug: y.slug,
        context: portfolioContext,
      })
      expect(r.status).toBe(400)
      expect(String(r.body.detail ?? '')).toContain('Portfolio')
    })

    it('POST /api/orgs/from-scenario creates practice with family overrides and no parent', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'owned_clinic',
          org: { name: `Clinic ${generateSlug()}`, type: audType },
          accessFamilies: { clinical: true, financial: true, operational: false },
        })
      expect(r.status).toBe(201)
      expect(r.body.org.type).toBe(audType)
      expect(r.body.relatedOrgs).toHaveLength(0)
      const rels = await AppDataSource.getRepository(OrgRelationship).find({
        where: { targetOrgId: r.body.org.id as number, context: portfolioContext },
      })
      expect(rels).toHaveLength(0)
      const ovrs = await AppDataSource.getRepository(OrgFeatureGrant).find({
        where: { orgId: r.body.org.id as number, featureKey: 'operational.facilities.manage' },
      })
      expect(ovrs[0]?.enabled).toBe(false)
      const clinical = await AppDataSource.getRepository(OrgFeatureGrant).find({
        where: { orgId: r.body.org.id as number, featureKey: 'cdr.clinical-review.read' },
      })
      expect(clinical[0]?.enabled).toBe(true)
    })

    it('POST /api/orgs/from-scenario attaches parentOrgSlug as portfolio', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const parent = await makeOrg(`Net ${generateSlug()}`, networkType)
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'owned_clinic',
          org: { name: `Clinic ${generateSlug()}`, type: audType },
          parentOrgSlug: parent.slug,
        })
      expect(r.status).toBe(201)
      const rels = await AppDataSource.getRepository(OrgRelationship).find({
        where: { targetOrgId: r.body.org.id as number, context: portfolioContext },
      })
      expect(rels).toHaveLength(1)
      expect(rels[0]?.sourceOrgId).toBe(parent.id)
    })

    it('POST /api/orgs/from-scenario attaches parentOrgSlug as holding for a practice group', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const parent = await makeOrg(`Net ${generateSlug()}`, networkType)
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'practice_group',
          org: { name: `Group ${generateSlug()}`, type: networkType, isPracticeGroup: true },
          parentOrgSlug: parent.slug,
        })
      expect(r.status).toBe(201)
      expect(r.body.org.isPracticeGroup).toBe(true)
      const rels = await AppDataSource.getRepository(OrgRelationship).find({
        where: { targetOrgId: r.body.org.id as number, context: holdingContext },
      })
      expect(rels).toHaveLength(1)
      expect(rels[0]?.sourceOrgId).toBe(parent.id)
    })

    it('POST /api/orgs/from-scenario rejects parentOrgSlug on a deactivated parent', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const parent = await makeOrg(`Net ${generateSlug()}`, networkType)
      await AppDataSource.getRepository(Org).update(
        { id: parent.id },
        { deactivatedAt: new Date() },
      )
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'owned_clinic',
          org: { name: `Clinic ${generateSlug()}`, type: audType },
          parentOrgSlug: parent.slug,
        })
      expect(r.status).toBe(400)
    })

    it('POST /api/orgs/from-scenario rejects a practice group parenting another practice group', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const parent = await makeOrg(`Group ${generateSlug()}`, networkType)
      await AppDataSource.getRepository(Org).update({ id: parent.id }, { isPracticeGroup: true })
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'practice_group',
          org: { name: `Child ${generateSlug()}`, type: networkType, isPracticeGroup: true },
          parentOrgSlug: parent.slug,
        })
      expect(r.status).toBe(400)
    })

    it('POST /api/orgs/from-scenario rejects advanced Support Service clinical without BA', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
      const name = `RCM ${generateSlug()}`
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'advanced',
          org: { name, type: supportType },
          accessFamilies: { clinical: true, financial: false, operational: true },
        })
      expect(r.status).toBe(400)
      expect(await AppDataSource.getRepository(Org).findOne({ where: { name } })).toBeNull()
    })

    it('POST /api/orgs/from-scenario audits families and BA on partner create', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
      const client = await makeOrg(`Client ${generateSlug()}`, networkType)
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'partner_vendor',
          org: { name: `RCM ${generateSlug()}`, type: supportType },
          accessFamilies: { clinical: true, financial: false, operational: true },
          isHipaaBa: true,
          related: [{ role: 'support_client', orgSlug: client.slug }],
        })
      expect(r.status).toBe(201)
      const orgId = r.body.org.id as number
      const orgAudit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'ORG_CREATED', resourceId: orgId },
        order: { id: 'DESC' },
      })
      expect(orgAudit?.details).toMatchObject({
        accessFamilies: { clinical: true, financial: false, operational: true },
      })
      expect((orgAudit?.details.featureOverrideCount as number) > 0).toBe(true)
      const rel = await AppDataSource.getRepository(OrgRelationship).findOne({
        where: { sourceOrgId: orgId, targetOrgId: client.id },
      })
      expect(rel?.isHipaaBa).toBe(true)
      const relAudit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'RELATIONSHIP_CREATED', resourceId: rel!.id },
        order: { id: 'DESC' },
      })
      expect(relAudit?.details).toMatchObject({ isHipaaBa: true })
    })

    it('POST /api/orgs/from-scenario network_region defaults deny clinical travel', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'network_region',
          org: { name: `Net ${generateSlug()}`, type: networkType },
          accessFamilies: { clinical: false, financial: true, operational: true },
        })
      expect(r.status).toBe(201)
      const clinical = await AppDataSource.getRepository(OrgFeatureGrant).find({
        where: { orgId: r.body.org.id as number, featureKey: 'cdr.clinical-review.read' },
      })
      expect(clinical[0]?.enabled).toBe(false)
    })

    it('POST /api/orgs/from-scenario network clinical true writes the grant', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'network_region',
          org: { name: `Net ${generateSlug()}`, type: networkType },
          accessFamilies: { clinical: true, financial: true, operational: true },
        })
      expect(r.status).toBe(201)
      const clinical = await AppDataSource.getRepository(OrgFeatureGrant).find({
        where: { orgId: r.body.org.id as number, featureKey: 'cdr.clinical-review.read' },
      })
      expect(clinical[0]?.enabled).toBe(true)
    })

    it('POST /api/orgs/from-scenario rejects investor clinical families', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'investor',
          org: { name: `Fund ${generateSlug()}`, type: investorType },
          accessFamilies: { clinical: true, financial: true, operational: false },
        })
      expect(r.status).toBe(400)
    })

    it('POST /api/orgs/from-scenario rejects pairing failure and does not leave the primary org', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const name = `Bad ${generateSlug()}`
      const r = await request(app)
        .post('/api/orgs/from-scenario')
        .send({
          scenarioId: 'network_region',
          org: { name, type: networkType },
          related: [
            {
              role: 'owned_practice',
              create: { name: `NotPractice ${generateSlug()}`, type: networkType },
            },
          ],
        })
      expect(r.status).toBe(400)
      const leftover = await AppDataSource.getRepository(Org).findOne({ where: { name } })
      expect(leftover).toBeNull()
    })

    it('POST stakeholder with isHipaaBa true returns 400', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const inv = await makeOrg(`Inv2 ${generateSlug()}`, investorType)
      const net = await makeOrg(`Net2 ${generateSlug()}`, networkType)
      const r = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: inv.slug,
        targetOrgSlug: net.slug,
        context: stakeholderContext,
        isHipaaBa: true,
      })
      expect(r.status).toBe(400)
    })

    it('POST non-BA support_service from an SS with clinical overrides → 400', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const ss = await makeOrg(`RCM ${generateSlug()}`, supportType)
      const clinic = await makeOrg(`Clinic ${generateSlug()}`, audType)
      await enableClinicalOverride(ss.id)
      const r = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: ss.slug,
        targetOrgSlug: clinic.slug,
        context: supportServiceContext,
        isHipaaBa: false,
      })
      expect(r.status).toBe(400)
      expect(r.body.detail).toBe(SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE)
      const rows = await AppDataSource.getRepository(OrgRelationship).find({
        where: { sourceOrgId: ss.id, targetOrgId: clinic.id, context: supportServiceContext },
      })
      expect(rows).toHaveLength(0)
    })

    it('PATCH non-BA support_service from an SS with clinical overrides → 400', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const ss = await makeOrg(`RCM ${generateSlug()}`, supportType)
      const clinic = await makeOrg(`Clinic ${generateSlug()}`, audType)
      const rel = new OrgRelationship()
      rel.sourceOrgId = ss.id
      rel.targetOrgId = clinic.id
      rel.context = supportServiceContext
      rel.isHipaaBa = false
      rel.deactivatedAt = null
      await AppDataSource.getRepository(OrgRelationship).save(rel)
      await enableClinicalOverride(ss.id)
      const r = await request(app).patch(`/api/org-relationships/${rel.slug}`).send({
        isHipaaBa: false,
      })
      expect(r.status).toBe(400)
      expect(r.body.detail).toBe(SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE)
    })

    it('PATCH clearing BA while clinical overrides exist → 400', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const ss = await makeOrg(`RCM ${generateSlug()}`, supportType)
      const clinic = await makeOrg(`Clinic ${generateSlug()}`, audType)
      await enableClinicalOverride(ss.id)
      const created = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: ss.slug,
        targetOrgSlug: clinic.slug,
        context: supportServiceContext,
        isHipaaBa: true,
      })
      expect(created.status).toBe(201)
      const r = await request(app)
        .patch(`/api/org-relationships/${created.body.slug as string}`)
        .send({
          isHipaaBa: false,
        })
      expect(r.status).toBe(400)
      expect(r.body.detail).toBe(SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE)
      const persisted = await AppDataSource.getRepository(OrgRelationship).findOne({
        where: { slug: created.body.slug as string },
      })
      expect(persisted?.isHipaaBa).toBe(true)
    })

    it('DELETE last BA support_service edge while clinical overrides exist → 400', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const ss = await makeOrg(`RCM ${generateSlug()}`, supportType)
      const clinic = await makeOrg(`Clinic ${generateSlug()}`, audType)
      await enableClinicalOverride(ss.id)
      const created = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: ss.slug,
        targetOrgSlug: clinic.slug,
        context: supportServiceContext,
        isHipaaBa: true,
      })
      expect(created.status).toBe(201)
      const r = await request(app).delete(`/api/org-relationships/${created.body.slug as string}`)
      expect(r.status).toBe(400)
      expect(r.body.detail).toBe(SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE)
      const persisted = await AppDataSource.getRepository(OrgRelationship).findOne({
        where: { slug: created.body.slug as string },
      })
      expect(persisted).not.toBeNull()
    })

    it('deactivating the only client of a clinical support service leaves the BA edge off', async () => {
      const p = platformPrincipal(platformUserId, platformOrgId, platformOrgSlug)
      const app = makeTestApp(() => p)
      const ss = await makeOrg(`RCM ${generateSlug()}`, supportType)
      const clinic = await makeOrg(`Clinic ${generateSlug()}`, audType)
      const other = await makeOrg(`Other ${generateSlug()}`, audType)
      await enableClinicalOverride(ss.id)
      const created = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: ss.slug,
        targetOrgSlug: clinic.slug,
        context: supportServiceContext,
        isHipaaBa: true,
      })
      expect(created.status).toBe(201)

      await request(app).delete(`/api/orgs/${clinic.slug}`).expect(204)
      const edge = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: created.body.id as number,
      })
      expect(edge.deactivatedAt).not.toBeNull()
      expect(edge.isHipaaBa).toBe(true)
      const audit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'ORG_DEACTIVATED', resourceId: clinic.id },
        order: { id: 'DESC' },
      })
      const details = audit?.details as { clinicalSupportServicesWithoutBa?: number }
      expect(details.clinicalSupportServicesWithoutBa).toBe(1)
      expect(JSON.stringify(details)).not.toContain(ss.slug)
      const scope = await resolveOpsScope(AppDataSource, ss.id)
      expect(scope?.scopeOrgIds ?? []).not.toContain(clinic.id)
      const grants = await new CrossOrgAccessResolver(AppDataSource).resolveAccess(
        ss.id,
        clinic.id,
        { isAdmin: true, isPlatformAdmin: false },
      )
      expect(grants).toEqual([])

      const keepClinical = await request(app)
        .put(`/api/orgs/${ss.slug}/feature-access/overrides`)
        .send({
          featureOverrides: [
            {
              roleKey: 'org_admin',
              featureKey: 'cdr.clinical-review.read',
              enabled: true,
            },
          ],
        })
      expect(keepClinical.status).toBe(400)
      expect(keepClinical.body.detail).toBe(SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE)

      const nonBa = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: ss.slug,
        targetOrgSlug: other.slug,
        context: supportServiceContext,
        isHipaaBa: false,
      })
      expect(nonBa.status).toBe(400)
      expect(nonBa.body.detail).toBe(SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE)

      const turnOff = await request(app)
        .put(`/api/orgs/${ss.slug}/feature-access/overrides`)
        .send({ featureOverrides: [] })
      expect(turnOff.status).toBe(204)
      const featureAudit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'FEATURE_OVERRIDE_UPDATED', resourceId: ss.id },
        order: { id: 'DESC' },
      })
      expect(featureAudit).not.toBeNull()

      const ba = await request(app).post('/api/org-relationships').send({
        sourceOrgSlug: ss.slug,
        targetOrgSlug: other.slug,
        context: supportServiceContext,
        isHipaaBa: true,
      })
      expect(ba.status).toBe(201)
    })
  },
)
