import express, { type Express } from 'express'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  generateSlug,
  type FeatureKey,
} from '@quiver/types'

import type * as NetworkAssignedCatalogModule from '../../services/featureAccess/networkAssignedCatalog'

vi.mock('../../services/featureAccess/networkAssignedCatalog', async () => {
  const actual = await vi.importActual<typeof NetworkAssignedCatalogModule>(
    '../../services/featureAccess/networkAssignedCatalog',
  )
  return {
    ...actual,
    personAssignmentDecision: (key: FeatureKey, orgType: number, isPracticeGroup: boolean) => {
      if (key === 'marketing.support_lists') {
        const required = orgType === 1 && isPracticeGroup !== true
        return {
          applies: true,
          required,
          scope: required ? 'practice-list' : 'whole-organization',
        } as const
      }
      return actual.personAssignmentDecision(key, orgType, isPracticeGroup)
    },
  }
})

import { AppDataSource } from '../../db/data-source'
import { Location } from '../../entities/Location'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createImpersonationMiddleware } from '../../middleware/impersonation'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createPrincipalMiddleware } from '../../middleware/principal'
import { createFeatureAssignmentsRouter } from '../../routes/featureAssignments'
import { createFinancialDashboardRouter } from '../../routes/financialDashboard'
import { createLocationsRouter } from '../../routes/locations'
import { createMarketingRouter } from '../../routes/marketing'
import { createMeRouter } from '../../routes/me'
import { createUsersRouter } from '../../routes/users'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import {
  attachTestAuthDomain,
  createOrgWithMaterializedGrants,
  saveTestMembership,
  saveTestUser,
  type SessionState,
} from '../helpers/practiceGroupTestFixtures'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
const AUD_PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const PORTFOLIO_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code

const stubEncryptedFields = {
  encrypt: async (p: string) => `enc:${p}`,
  decrypt: async (c: string) => c.replace(/^enc:/, ''),
} as unknown as EncryptedFieldService

function makeTestApp(
  getSession: () => SessionState | undefined,
  getForceNoPhi: () => boolean,
): Express {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const s = getSession()
    const r = req as unknown as Record<string, unknown>
    if (s != null) {
      r.isAuthenticated = () => true
      r.user = { id: s.userId }
      r.session = s.session ?? {}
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
    (req, _res, next) => {
      if (getForceNoPhi() && req.principal != null) {
        req.principal.canAccessPhi = false
      }
      next()
    },
  )
  app.use('/api/me', createMeRouter(AppDataSource))
  app.use('/api/users', createUsersRouter(AppDataSource))
  app.use('/api/feature-assignments', createFeatureAssignmentsRouter(AppDataSource))
  app.use('/api/locations', createLocationsRouter(AppDataSource))
  app.use('/api/marketing', createMarketingRouter(AppDataSource, stubEncryptedFields))
  app.use(
    '/api/financial-dashboard',
    createFinancialDashboardRouter(AppDataSource, new PlatformSettingsService(AppDataSource)),
  )
  return app
}

describeOrSkip(
  'QVR-176 AC5 (PHI precedence) & AC6 (per-feature practice scope via test catalog mock)',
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

    it('AC5 & AC6: enforces phi-restricted before assignment on PHI key, and isolates per-feature practice scopes across facilities [A,B] vs portfolio financials [all]', async () => {
      const tag = generateSlug()
      const net = await createOrgWithMaterializedGrants(
        `QVR176 MockNet ${tag}`,
        NETWORK_TYPE,
        false,
      )
      const practiceA = await createOrgWithMaterializedGrants(
        `QVR176 MockA ${tag}`,
        AUD_PRACTICE_TYPE,
        false,
      )
      const practiceB = await createOrgWithMaterializedGrants(
        `QVR176 MockB ${tag}`,
        AUD_PRACTICE_TYPE,
        false,
      )
      const practiceC = await createOrgWithMaterializedGrants(
        `QVR176 MockC ${tag}`,
        AUD_PRACTICE_TYPE,
        false,
      )
      for (const pr of [practiceA, practiceB, practiceC]) {
        await AppDataSource.getRepository(OrgRelationship).save(
          AppDataSource.getRepository(OrgRelationship).create({
            sourceOrgId: net.id,
            targetOrgId: pr.id,
            context: PORTFOLIO_CTX,
            isHipaaBa: false, // no HIPAA BA -> canAccessPhi === false on net!
            deactivatedAt: null,
          }),
        )
        await AppDataSource.getRepository(Location).save(
          AppDataSource.getRepository(Location).create({
            orgId: pr.id,
            name: `Loc ${pr.slug}`,
            type: 'clinic',
            deactivatedAt: null,
          }),
        )
      }

      const domain = `qvr176m-${tag}.example.com`
      await attachTestAuthDomain(domain, net, [net, practiceA, practiceB, practiceC])

      const admin1 = await saveTestUser(net, {
        isAdmin: true,
        isProvider: false,
        domain,
        prefix: 'm1',
      })
      await saveTestMembership(admin1.id, net.id, { isAdmin: true, isProvider: false })
      const admin2 = await saveTestUser(net, {
        isAdmin: true,
        isProvider: false,
        domain,
        prefix: 'm2',
      })
      await saveTestMembership(admin2.id, net.id, { isAdmin: true, isProvider: false })

      // Enable role ceilings for all three keys on org_admin
      for (const key of [
        'operational.facilities.manage',
        'financial.dashboard.portfolio',
        'marketing.support_lists',
      ] as const) {
        await AppDataSource.getRepository(OrgFeatureGrant).update(
          { orgId: net.id, roleKey: 'org_admin', featureKey: key },
          { enabled: true },
        )
      }

      let current: SessionState | undefined = { userId: admin1.id }
      let forceNoPhi = false
      const app = makeTestApp(
        () => current,
        () => forceNoPhi,
      )

      // Assign facilities [A, B], portfolio financials [all], and marketing.support_lists [all] to admin2
      const rFac = await request(app)
        .post(`/api/users/${admin2.slug}/memberships/${net.slug}/feature-assignments`)
        .send({
          featureKey: 'operational.facilities.manage',
          practices: [practiceA.slug, practiceB.slug],
          reasonCode: 'role_responsibility',
        })
      expect(rFac.status).toBe(201)

      const rFin = await request(app)
        .post(`/api/users/${admin2.slug}/memberships/${net.slug}/feature-assignments`)
        .send({
          featureKey: 'financial.dashboard.portfolio',
          practices: 'all',
          reasonCode: 'role_responsibility',
        })
      expect(rFin.status).toBe(201)

      const rMkt = await request(app)
        .post(`/api/users/${admin2.slug}/memberships/${net.slug}/feature-assignments`)
        .send({
          featureKey: 'marketing.support_lists',
          practices: 'all',
          reasonCode: 'role_responsibility',
        })
      expect(rMkt.status).toBe(201)

      // AC5: when principal.canAccessPhi === false, marketing.support_lists MUST deny with phi-restricted even though assigned!
      current = { userId: admin2.id }
      forceNoPhi = true
      const fa = await request(app)
        .get('/api/me/feature-access')
        .set('X-Org-Context', practiceA.slug)
      expect(fa.status).toBe(200)
      expect(fa.body.decisions['marketing.support_lists']).toMatchObject({
        granted: false,
        reason: 'phi-restricted',
      })
      const mktRes = await request(app)
        .get('/api/marketing/support-lists')
        .set('X-Org-Context', practiceA.slug)
      expect(mktRes.status).toBe(403)
      expect(mktRes.body.reason).toBe('phi-restricted')
      forceNoPhi = false

      // AC6: Under X-Org-Context: C, facilities returns 403 practice-not-assigned while portfolio financials returns 200!
      const locAtC = await request(app).get('/api/locations').set('X-Org-Context', practiceC.slug)
      expect(locAtC.status).toBe(403)
      expect(locAtC.body.reason).toBe('practice-not-assigned')

      const finAtC = await request(app)
        .get('/api/financial-dashboard/portfolio/month-to-date')
        .set('X-Org-Context', practiceC.slug)
      expect(finAtC.status).toBe(200)

      const faAtC = await request(app)
        .get('/api/me/feature-access')
        .set('X-Org-Context', practiceC.slug)
      expect(faAtC.status).toBe(200)
      expect(faAtC.body.decisions['operational.facilities.manage']).toMatchObject({
        granted: false,
        reason: 'practice-not-assigned',
      })
      expect(faAtC.body.decisions['financial.dashboard.portfolio']).toMatchObject({
        granted: true,
      })
    })
  },
)
