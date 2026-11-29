import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgsRouter } from '../../routes/orgs'
import { OrgNetworkService } from '../../services/orgNetwork/orgNetworkService'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY, roleKeysForUser } from '@quiver/types'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
const HOLDING = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code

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

async function makeOrg(name: string, type: number): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = false
  return AppDataSource.getRepository(Org).save(o)
}

async function makeRel(
  sourceOrgId: number,
  targetOrgId: number,
  context: number,
): Promise<OrgRelationship> {
  const r = new OrgRelationship()
  r.sourceOrgId = sourceOrgId
  r.targetOrgId = targetOrgId
  r.context = context
  r.isHipaaBa = false
  return AppDataSource.getRepository(OrgRelationship).save(r)
}

describeOrSkip('org network API', () => {
  let platformOrg: Org
  let platformUser: User
  let app: ReturnType<typeof makeTestApp>

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
    }
    platformOrg = await makeOrg(`Platform ${generateSlug()}`, ORG_TYPE_BY_KEY.get('platform')!.code)
    platformUser = new User()
    platformUser.email = `op-${generateSlug()}@ex.com`
    platformUser.firstName = 'Op'
    platformUser.lastName = 'Erator'
    platformUser.orgId = platformOrg.id
    platformUser.isAdmin = true
    platformUser.isProvider = false
    platformUser.cognitoSub = null
    await AppDataSource.getRepository(User).save(platformUser)

    app = makeTestApp(() => platformPrincipal(platformUser.id, platformOrg.id, platformOrg.slug))
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('GET /api/orgs/network returns all orgs and relationships', async () => {
    const a = await makeOrg(`Net A ${generateSlug()}`, NETWORK_TYPE)
    const b = await makeOrg(`Net B ${generateSlug()}`, NETWORK_TYPE)
    await makeRel(a.id, b.id, HOLDING)

    const res = await request(app).get('/api/orgs/network').expect(200)
    expect(res.body.orgs.length).toBeGreaterThanOrEqual(2)
    expect(
      res.body.relationships.some((r: { sourceOrgId: number }) => r.sourceOrgId === a.id),
    ).toBe(true)
  })

  it('GET /api/orgs/:slug/network limits subgraph by depth', async () => {
    const root = await makeOrg(`Root ${generateSlug()}`, NETWORK_TYPE)
    const mid = await makeOrg(`Mid ${generateSlug()}`, NETWORK_TYPE)
    const leaf = await makeOrg(`Leaf ${generateSlug()}`, NETWORK_TYPE)
    await makeRel(root.id, mid.id, HOLDING)
    await makeRel(mid.id, leaf.id, HOLDING)

    const res = await request(app)
      .get(`/api/orgs/${root.slug}/network`)
      .query({ depth: 1, contexts: 'holding' })
      .expect(200)

    const ids = new Set(res.body.orgs.map((o: { id: number }) => o.id))
    expect(ids.has(root.id)).toBe(true)
    expect(ids.has(mid.id)).toBe(true)
    expect(ids.has(leaf.id)).toBe(false)
  })

  it('GET /api/orgs/network rejects non-operator', async () => {
    const practice = await makeOrg(
      `Practice ${generateSlug()}`,
      ORG_TYPE_BY_KEY.get('aud_practice')!.code,
    )
    const nonOpApp = makeTestApp(() =>
      testPrincipal({
        userId: 1,
        orgId: practice.id,
        orgSlug: practice.slug,
        isAdmin: true,
        isProvider: false,
        roleKeys: roleKeysForUser(2, false, true, false),
        orgType: practice.type,
        effectiveOrgId: practice.id,
        effectiveOrgSlug: practice.slug,
        effectiveOrgType: practice.type,
        isCrossOrg: false,
        canAccessPhi: true,
        homeOrgType: practice.type,
        homeIsAdmin: true,
      }),
    )
    await request(nonOpApp).get('/api/orgs/network').expect(403)
  })

  it('does not walk a deactivated hub between two active orgs', async () => {
    const root = await makeOrg(`Hub root ${generateSlug()}`, NETWORK_TYPE)
    const hub = await makeOrg(`Hub mid ${generateSlug()}`, NETWORK_TYPE)
    const leaf = await makeOrg(`Hub leaf ${generateSlug()}`, NETWORK_TYPE)
    const rootToHub = await makeRel(root.id, hub.id, HOLDING)
    await makeRel(hub.id, leaf.id, HOLDING)
    hub.deactivatedAt = new Date()
    await AppDataSource.getRepository(Org).save(hub)

    const hidden = await request(app)
      .get(`/api/orgs/${root.slug}/network`)
      .query({ depth: 2, contexts: 'holding' })
      .expect(200)
    const hiddenIds = new Set(hidden.body.orgs.map((o: { id: number }) => o.id))
    expect(hiddenIds.has(root.id)).toBe(true)
    expect(hiddenIds.has(hub.id)).toBe(false)
    expect(hiddenIds.has(leaf.id)).toBe(false)
    expect(hidden.body.relationships.some((r: { id: number }) => r.id === rootToHub.id)).toBe(false)

    const shown = await request(app)
      .get(`/api/orgs/${root.slug}/network`)
      .query({ depth: 2, contexts: 'holding', includeDeactivated: 'true' })
      .expect(200)
    const shownIds = new Set(shown.body.orgs.map((o: { id: number }) => o.id))
    expect(shownIds.has(hub.id)).toBe(true)
    expect(shownIds.has(leaf.id)).toBe(true)
  })

  it('drops a soft-deleted edge on the same org-network service instance', async () => {
    const root = await makeOrg(`Cache root ${generateSlug()}`, NETWORK_TYPE)
    const leaf = await makeOrg(`Cache leaf ${generateSlug()}`, NETWORK_TYPE)
    const edge = await makeRel(root.id, leaf.id, HOLDING)
    const service = new OrgNetworkService(AppDataSource)
    const query = {
      depth: 1,
      contextCodes: [HOLDING],
      contextKeys: ['holding'],
      perspectiveSlug: root.slug,
      includeDeactivated: false,
      hipaaBaOnly: false,
    }
    const before = await service.getSubgraph(root.slug, query)
    expect(before?.relationships.some((r) => r.id === edge.id)).toBe(true)
    expect(before?.accessByOrgSlug?.[leaf.slug]?.accessLevel).toBe('full')

    edge.deactivatedAt = new Date()
    await AppDataSource.getRepository(OrgRelationship).save(edge)

    const after = await service.getSubgraph(root.slug, query)
    expect(after?.relationships.some((r) => r.id === edge.id)).toBe(false)
    expect(after?.accessByOrgSlug?.[leaf.slug]).toBeUndefined()

    const withHistory = await service.getSubgraph(root.slug, {
      ...query,
      includeDeactivated: true,
    })
    expect(withHistory?.orgs.some((o) => o.id === leaf.id)).toBe(true)
    expect(withHistory?.accessByOrgSlug?.[leaf.slug]).toBeUndefined()
  })
})
