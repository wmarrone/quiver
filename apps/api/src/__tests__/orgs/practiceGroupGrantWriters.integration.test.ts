import express from 'express'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { FEATURES, ORG_TYPE_BY_KEY, generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { createFeatureAccessInternalController } from '../../controllers/featureAccessInternalController'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createImpersonationMiddleware } from '../../middleware/impersonation'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createPrincipalMiddleware } from '../../middleware/principal'
import { PracticeGroupRoles1745645100139 } from '../../migrations/1745645100139-PracticeGroupRoles'
import { createOrgsRouter } from '../../routes/orgs'
import { requireOperator } from '../../services/authz/operatorAccess'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const PLATFORM_TYPE = ORG_TYPE_BY_KEY.get('platform')!.code
const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code

function makeApp(getOperatorId: () => number | undefined) {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const id = getOperatorId()
    const r = req as unknown as Record<string, unknown>
    if (id != null) {
      r.isAuthenticated = () => true
      r.user = { id }
      r.session = {}
    } else {
      r.isAuthenticated = () => false
    }
    next()
  })
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use(
    '/api',
    createPrincipalMiddleware(AppDataSource),
    createImpersonationMiddleware(AppDataSource),
    createOrgContextMiddleware(AppDataSource),
  )
  app.use('/api/orgs', createOrgsRouter(AppDataSource))
  const fac = createFeatureAccessInternalController(AppDataSource)
  const op = requireOperator()
  app.get('/api/internal/feature-access/defaults', op, fac.getDefaults)
  app.put('/api/internal/feature-access/defaults', op, fac.putDefaults)
  app.delete('/api/internal/feature-access/defaults', op, fac.deleteDefaults)
  app.get('/api/internal/feature-access/apply-template', op, fac.previewApplyTemplate)
  app.post('/api/internal/feature-access/apply-template', op, fac.applyTemplate)
  return app
}

async function createOperator(): Promise<User> {
  const platform = new Org()
  platform.name = `AC6 Platform ${generateSlug()}`
  platform.type = PLATFORM_TYPE
  platform.isHipaaCe = false
  platform.isPracticeGroup = false
  platform.deactivatedAt = null
  const savedOrg = await AppDataSource.getRepository(Org).save(platform)

  const u = new User()
  u.slug = generateSlug()
  u.email = `ac6-op-${generateSlug()}@example.com`
  u.firstName = 'Ops'
  u.lastName = 'Admin'
  u.orgId = savedOrg.id
  u.isAdmin = true
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  const savedUser = await AppDataSource.getRepository(User).save(u)
  await AppDataSource.getRepository(UserOrgMembership).save(
    AppDataSource.getRepository(UserOrgMembership).create({
      userId: savedUser.id,
      orgId: savedOrg.id,
      isAdmin: true,
      isProvider: false,
      nonclinicalScope: 1,
      deactivatedAt: null,
    }),
  )
  return savedUser
}

async function assertOnlyPracticeRoleColumns(orgId: number): Promise<OrgFeatureGrant[]> {
  const rows = await AppDataSource.getRepository(OrgFeatureGrant).find({ where: { orgId } })
  const roleKeys = new Set(rows.map((r) => r.roleKey))
  expect([...roleKeys].sort()).toEqual(['practice_manager', 'practice_pcc', 'practice_provider'])
  expect(rows.some((r) => r.roleKey === 'org_admin' || r.roleKey === 'org_user')).toBe(false)
  expect(rows.length).toBe(FEATURES.length * 3)
  return rows
}

describeOrSkip(
  'QVR-261-AC6: every practice-group grant writer + wrong-role guard + template parity',
  () => {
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

    it('produces only practice_* grants across migration + every grant writer, rejects org_admin/org_user PUT with 400, and matches Network template minus IWMS', async () => {
      const operator = await createOperator()
      const app = makeApp(() => operator.id)

      const fdRepo = AppDataSource.getRepository(FeatureDefault)
      const originalDefaults = await fdRepo.find()
      try {
        // 1. POST /api/orgs: compare new practice group vs new regular Network cell-for-cell.
        const pgRes = await request(app)
          .post('/api/orgs')
          .send({
            name: `AC6 Direct PG ${generateSlug()}`,
            type: NETWORK_TYPE,
            isPracticeGroup: true,
          })
        expect(pgRes.status).toBe(201)
        const netRes = await request(app)
          .post('/api/orgs')
          .send({
            name: `AC6 Direct Net ${generateSlug()}`,
            type: NETWORK_TYPE,
            isPracticeGroup: false,
          })
        expect(netRes.status).toBe(201)

        const pgGrants = await assertOnlyPracticeRoleColumns(pgRes.body.id as number)
        const netGrants = await AppDataSource.getRepository(OrgFeatureGrant).find({
          where: { orgId: netRes.body.id as number },
        })
        const netMap = new Map(netGrants.map((g) => [`${g.roleKey}:${g.featureKey}`, g.enabled]))
        const pgMap = new Map(pgGrants.map((g) => [`${g.roleKey}:${g.featureKey}`, g.enabled]))

        for (const def of FEATURES) {
          expect(pgMap.get(`practice_manager:${def.key}`)).toBe(netMap.get(`org_admin:${def.key}`))
          const expectedNonAdmin =
            def.key === 'operational.facilities.manage' ||
            def.key === 'operational.equipment.manage'
              ? false
              : netMap.get(`org_user:${def.key}`)
          expect(pgMap.get(`practice_provider:${def.key}`)).toBe(expectedNonAdmin)
          expect(pgMap.get(`practice_pcc:${def.key}`)).toBe(expectedNonAdmin)
        }

        // 2. POST /api/orgs/from-scenario (scenarioId = practice_group).
        const scenRes = await request(app)
          .post('/api/orgs/from-scenario')
          .send({
            scenarioId: 'practice_group',
            org: {
              name: `AC6 Scenario PG ${generateSlug()}`,
              type: NETWORK_TYPE,
              isPracticeGroup: true,
            },
          })
        expect(scenRes.status).toBe(201)
        await assertOnlyPracticeRoleColumns(scenRes.body.org.id as number)

        // 3. PUT /api/orgs/:slug/feature-access/overrides: denial on org_admin/org_user returns 400 and preserves grants.
        const badPut = await request(app)
          .put(`/api/orgs/${pgRes.body.slug}/feature-access/overrides`)
          .send({
            featureOverrides: [
              { roleKey: 'org_admin', featureKey: 'vcp.planner', enabled: true },
              { roleKey: 'org_user', featureKey: 'vcp.planner', enabled: false },
            ],
          })
        expect(badPut.status).toBe(400)
        expect(badPut.body.title).toBe('Invalid role key')
        await assertOnlyPracticeRoleColumns(pgRes.body.id as number)

        // 4. PUT /api/orgs/:slug/feature-access/overrides with valid practice_* grants.
        const validPut = await request(app)
          .put(`/api/orgs/${pgRes.body.slug}/feature-access/overrides`)
          .send({
            featureOverrides: [
              { roleKey: 'practice_manager', featureKey: 'vcp.planner', enabled: true },
              { roleKey: 'practice_provider', featureKey: 'vcp.planner', enabled: false },
              { roleKey: 'practice_pcc', featureKey: 'vcp.planner', enabled: false },
            ],
          })
        expect(validPut.status).toBe(204)
        await assertOnlyPracticeRoleColumns(pgRes.body.id as number)

        // 5. GET & POST /api/internal/feature-access/apply-template (preview + apply).
        const previewRes = await request(app).get(
          `/api/internal/feature-access/apply-template?orgSlugs=${encodeURIComponent(pgRes.body.slug as string)}`,
        )
        expect(previewRes.status).toBe(200)
        expect(previewRes.body.diffs).toHaveLength(1)
        const previewRoles = new Set(
          (previewRes.body.diffs[0].changes as Array<{ roleKey: string }>).map((c) => c.roleKey),
        )
        expect(previewRoles.has('org_admin')).toBe(false)
        expect(previewRoles.has('org_user')).toBe(false)

        const applyRes = await request(app)
          .post('/api/internal/feature-access/apply-template')
          .send({ orgSlugs: [pgRes.body.slug] })
        expect(applyRes.status).toBe(200)
        await assertOnlyPracticeRoleColumns(pgRes.body.id as number)

        // 6. DELETE /api/orgs/:slug/feature-access/overrides resets to practice-group template.
        const delRes = await request(app).delete(
          `/api/orgs/${pgRes.body.slug}/feature-access/overrides`,
        )
        expect(delRes.status).toBe(204)
        await assertOnlyPracticeRoleColumns(pgRes.body.id as number)

        // 7. Stored feature_default customization is respected when creating a new practice group.
        const getDefaults = await request(app).get('/api/internal/feature-access/defaults')
        expect(getDefaults.status).toBe(200)
        const editedDefaults = (
          getDefaults.body.featureDefaults as Array<{
            orgType: number
            roleKey: string
            featureKey: string
            enabled: boolean
          }>
        ).map((row) =>
          row.orgType === NETWORK_TYPE &&
          row.roleKey === 'practice_pcc' &&
          row.featureKey === 'vcp.planner'
            ? { ...row, enabled: false }
            : row,
        )
        const putDefaults = await request(app)
          .put('/api/internal/feature-access/defaults')
          .send({ featureDefaults: editedDefaults })
        expect(putDefaults.status).toBe(204)

        const customPgRes = await request(app)
          .post('/api/orgs')
          .send({
            name: `AC6 Custom Template PG ${generateSlug()}`,
            type: NETWORK_TYPE,
            isPracticeGroup: true,
          })
        expect(customPgRes.status).toBe(201)
        const customGrants = await assertOnlyPracticeRoleColumns(customPgRes.body.id as number)
        expect(
          customGrants.find((g) => g.roleKey === 'practice_pcc' && g.featureKey === 'vcp.planner')
            ?.enabled,
        ).toBe(false)
        expect(
          customGrants.find(
            (g) => g.roleKey === 'practice_provider' && g.featureKey === 'vcp.planner',
          )?.enabled,
        ).toBe(true)

        // 8. Migration 1745645100139.up(qr) leaves zero org_admin/org_user rows on a legacy PG.
        const legacyPg = new Org()
        legacyPg.name = `AC6 Legacy PG ${generateSlug()}`
        legacyPg.type = NETWORK_TYPE
        legacyPg.isHipaaCe = true
        legacyPg.isPracticeGroup = true
        legacyPg.deactivatedAt = null
        const savedLegacy = await AppDataSource.getRepository(Org).save(legacyPg)
        const gRepo = AppDataSource.getRepository(OrgFeatureGrant)
        await gRepo.save(
          FEATURES.flatMap((def) => [
            gRepo.create({
              orgId: savedLegacy.id,
              roleKey: 'org_admin',
              featureKey: def.key,
              enabled: true,
            }),
            gRepo.create({
              orgId: savedLegacy.id,
              roleKey: 'org_user',
              featureKey: def.key,
              enabled: def.key === 'vcp.planner' || def.key === 'operational.facilities.manage',
            }),
          ]),
        )

        const qr = AppDataSource.createQueryRunner()
        await qr.connect()
        await qr.startTransaction()
        try {
          await new PracticeGroupRoles1745645100139().up(qr)
          await qr.commitTransaction()
        } catch (err) {
          await qr.rollbackTransaction()
          throw err
        } finally {
          await qr.release()
        }
        await assertOnlyPracticeRoleColumns(savedLegacy.id)
      } finally {
        await fdRepo.clear()
        if (originalDefaults.length > 0) {
          await fdRepo.save(
            originalDefaults.map((r) =>
              fdRepo.create({
                orgType: r.orgType,
                roleKey: r.roleKey,
                featureKey: r.featureKey,
                enabled: r.enabled,
              }),
            ),
          )
        }
      }
    })
  },
)
