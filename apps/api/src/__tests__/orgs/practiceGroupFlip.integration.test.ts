import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, ORG_TYPE_BY_KEY, roleKeysForUser } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgsRouter } from '../../routes/orgs'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const networkType = ORG_TYPE_BY_KEY.get('network')!.code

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

function platformPrincipal(userId: number, org: Org): Principal {
  return testPrincipal({
    userId,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: true,
    roleKeys: roleKeysForUser(0, true, false),
    orgType: 0,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: 0,
    homeOrgType: 0,
    homeIsAdmin: true,
  })
}

async function makeOrg(name: string, type: number, isPracticeGroup = false): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = isPracticeGroup
  o.isPracticeGroup = isPracticeGroup
  o.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(o)
}

async function makeUser(org: Org): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `pgflip-${generateSlug()}@example.com`
  u.firstName = 'T'
  u.lastName = 'U'
  u.orgId = org.id
  u.isAdmin = true
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  return AppDataSource.getRepository(User).save(u)
}

describeOrSkip('practice-group flip backfill (set QUIVER_INTEGRATION_DB=1)', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
      await AppDataSource.runMigrations()
    }
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('upgrades none memberships when the practice-group flag turns on', async () => {
    const platform = await makeOrg('PG Flip Platform', 0)
    const net = await makeOrg('PG Flip Network', networkType, false)
    const operator = await makeUser(platform)
    const member = await makeUser(net)
    await AppDataSource.getRepository(UserOrgMembership).save(
      AppDataSource.getRepository(UserOrgMembership).create({
        userId: member.id,
        orgId: net.id,
        isAdmin: true,
        isProvider: false,
        nonclinicalScope: 0,
        deactivatedAt: null,
      }),
    )

    const app = makeTestApp(() => platformPrincipal(operator.id, platform))
    const res = await request(app).patch(`/api/orgs/${net.slug}`).send({ isPracticeGroup: true })
    expect(res.status).toBe(200)
    expect(res.body.isPracticeGroup).toBe(true)

    const membership = await AppDataSource.getRepository(UserOrgMembership).findOne({
      where: { userId: member.id, orgId: net.id },
    })
    expect(membership?.nonclinicalScope).toBe(1)
  })

  it('blocks turning the flag off while an active group unit exists', async () => {
    const platform = await makeOrg('PG Flip Off Platform', 0)
    const group = await makeOrg('PG Flip Off Group', networkType, true)
    const operator = await makeUser(platform)
    await AppDataSource.getRepository(OperatingUnit).save(
      AppDataSource.getRepository(OperatingUnit).create({
        orgId: group.id,
        name: 'Blocked group unit',
        code: null,
        deactivatedAt: null,
      }),
    )

    const app = makeTestApp(() => platformPrincipal(operator.id, platform))
    const res = await request(app).patch(`/api/orgs/${group.slug}`).send({ isPracticeGroup: false })
    expect(res.status).toBe(400)
    expect(String(res.body.detail ?? '')).toMatch(/operating units/i)
  })

  it('is a no-op for memberships when the flag is already on', async () => {
    const platform = await makeOrg('PG Flip Noop Platform', 0)
    const group = await makeOrg('PG Flip Noop Group', networkType, true)
    const operator = await makeUser(platform)
    const member = await makeUser(group)
    await AppDataSource.getRepository(UserOrgMembership).save(
      AppDataSource.getRepository(UserOrgMembership).create({
        userId: member.id,
        orgId: group.id,
        isAdmin: false,
        isProvider: false,
        nonclinicalScope: 2,
        deactivatedAt: null,
      }),
    )

    const app = makeTestApp(() => platformPrincipal(operator.id, platform))
    const res = await request(app)
      .patch(`/api/orgs/${group.slug}`)
      .send({ isPracticeGroup: true, name: 'PG Flip Noop Group renamed' })
    expect(res.status).toBe(200)

    const membership = await AppDataSource.getRepository(UserOrgMembership).findOne({
      where: { userId: member.id, orgId: group.id },
    })
    expect(membership?.nonclinicalScope).toBe(2)
  })
})
