import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { OperatingUnitMemberUnit } from '../../entities/OperatingUnitMemberUnit'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { UserOperatingUnitGrant } from '../../entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgRelationshipsRouter } from '../../routes/orgRelationships'
import { createOrgsRouter } from '../../routes/orgs'
import { resolveNonclinicalScopeForIdentity } from '../../services/authz/resolveNonclinicalScope'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const portfolioContext = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const unitsScope = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code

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

function platformPrincipal(userId: number, org: Org): Principal {
  return testPrincipal({
    userId,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: true,
    roleKeys: roleKeysForUser(0, false, true, false),
    orgType: 0,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: 0,
    homeOrgType: 0,
    homeIsAdmin: true,
  })
}

async function makeOrg(
  name: string,
  opts?: { type?: number; isPracticeGroup?: boolean },
): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = opts?.type ?? practiceType
  o.isHipaaCe = true
  o.isPracticeGroup = opts?.isPracticeGroup ?? false
  o.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(o)
}

async function makeUser(org: Org): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `cascade-${generateSlug()}@example.com`
  u.firstName = 'Test'
  u.lastName = 'User'
  u.orgId = org.id
  u.isAdmin = true
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  return AppDataSource.getRepository(User).save(u)
}

async function makeUnit(orgId: number, name: string): Promise<OperatingUnit> {
  const row = AppDataSource.getRepository(OperatingUnit).create({
    orgId,
    name,
    code: null,
    deactivatedAt: null,
  })
  return AppDataSource.getRepository(OperatingUnit).save(row)
}

describeOrSkip('group-membership cascade (set QUIVER_INTEGRATION_DB=1)', () => {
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

  it('removes group-unit members when a portfolio edge is deleted', async () => {
    const platform = await makeOrg('Cascade Platform', { type: 0 })
    const group = await makeOrg('Cascade PG', { type: networkType, isPracticeGroup: true })
    const pracA = await makeOrg('Cascade Practice A')
    const pracB = await makeOrg('Cascade Practice B')
    const relRepo = AppDataSource.getRepository(OrgRelationship)
    const relA = await relRepo.save(
      relRepo.create({
        sourceOrgId: group.id,
        targetOrgId: pracA.id,
        context: portfolioContext,
        isHipaaBa: false,
        deactivatedAt: null,
      }),
    )
    await relRepo.save(
      relRepo.create({
        sourceOrgId: group.id,
        targetOrgId: pracB.id,
        context: portfolioContext,
        isHipaaBa: false,
        deactivatedAt: null,
      }),
    )

    const leafA = await makeUnit(pracA.id, 'Cascade Leaf A')
    const leafB = await makeUnit(pracB.id, 'Cascade Leaf B')
    const groupUnit = await makeUnit(group.id, 'Cascade Group Unit')
    await AppDataSource.getRepository(OperatingUnitMemberUnit).save([
      { groupUnitId: groupUnit.id, leafUnitId: leafA.id },
      { groupUnitId: groupUnit.id, leafUnitId: leafB.id },
    ])
    const locA = await AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId: pracA.id,
        name: 'Cascade A site',
        type: 'physical',
        country: 'US',
        operatingUnitId: leafA.id,
        deactivatedAt: null,
      }),
    )
    const locB = await AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId: pracB.id,
        name: 'Cascade B site',
        type: 'physical',
        country: 'US',
        operatingUnitId: leafB.id,
        deactivatedAt: null,
      }),
    )

    const operator = await makeUser(platform)
    const groupUser = await makeUser(group)
    await AppDataSource.getRepository(UserOrgMembership).save(
      AppDataSource.getRepository(UserOrgMembership).create({
        userId: groupUser.id,
        orgId: group.id,
        isAdmin: true,
        isProvider: false,
        nonclinicalScope: unitsScope,
        deactivatedAt: null,
      }),
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save(
      AppDataSource.getRepository(UserOperatingUnitGrant).create({
        userId: groupUser.id,
        orgId: group.id,
        operatingUnitId: groupUnit.id,
      }),
    )

    const before = await resolveNonclinicalScopeForIdentity(AppDataSource, {
      userId: groupUser.id,
      orgId: group.id,
      orgType: networkType,
      isCrossOrg: false,
      operatorNotImpersonating: false,
    })
    expect(before.kind).toBe('units')
    if (before.kind === 'units') {
      expect(before.locationIds.sort((a, b) => a - b)).toEqual(
        [locA.id, locB.id].sort((a, b) => a - b),
      )
    }

    const app = makeTestApp(() => platformPrincipal(operator.id, platform))
    const del = await request(app).delete(`/api/org-relationships/${relA.slug}`)
    expect(del.status).toBe(204)

    const remaining = await AppDataSource.getRepository(OperatingUnitMemberUnit).find({
      where: { groupUnitId: groupUnit.id },
    })
    expect(remaining.map((r) => r.leafUnitId)).toEqual([leafB.id])

    const after = await resolveNonclinicalScopeForIdentity(AppDataSource, {
      userId: groupUser.id,
      orgId: group.id,
      orgType: networkType,
      isCrossOrg: false,
      operatorNotImpersonating: false,
    })
    expect(after.kind).toBe('units')
    if (after.kind === 'units') {
      expect(after.locationIds).toEqual([locB.id])
    }
  })
})
