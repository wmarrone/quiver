import request from 'supertest'
import { expect, it } from 'vitest'
import { describeDb } from '../setup'
import {
  assignUserToLocation,
  INVESTOR_TYPE,
  isoDateOffset,
  linkOrgs,
  makeLocation,
  makeStaffApp,
  makeStaffOrg,
  makeStaffUser,
  NETWORK_TYPE,
  PORTFOLIO_CTX,
  PRACTICE_TYPE,
  seedNetworkStaffAssignment,
  setStaffFeatureGrant,
  STAKEHOLDER_CTX,
  SUPPORT_SERVICE_TYPE,
} from './staffTestHelpers'

describeDb(
  'integration: staff authz denials, scope boundaries, and assistant bearer blocks (QVR-152-API-03, API-07)',
  () => {
    it('QVR-152-API-03: denies missing feature, investor/stakeholder writes, nonclinical scope none/units, network subsets, and cross-org providers', async () => {
      const network = await makeStaffOrg('AuthzNet', NETWORK_TYPE)
      const practiceA = await makeStaffOrg('AuthzPracA', PRACTICE_TYPE)
      const practiceB = await makeStaffOrg('AuthzPracB', PRACTICE_TYPE)
      const unrelatedPractice = await makeStaffOrg('AuthzUnrelated', PRACTICE_TYPE)
      const investor = await makeStaffOrg('AuthzInvestor', INVESTOR_TYPE)
      const supportService = await makeStaffOrg('AuthzSupport', SUPPORT_SERVICE_TYPE)

      await linkOrgs(network, practiceA, PORTFOLIO_CTX)
      await linkOrgs(network, practiceB, PORTFOLIO_CTX)
      await linkOrgs(investor, practiceA, STAKEHOLDER_CTX)

      // Enable operational.staff.manage on Investor and Support Service for this test
      await setStaffFeatureGrant(investor.id, 'org_admin', true)
      await setStaffFeatureGrant(supportService.id, 'org_admin', true)

      const locActive = await makeLocation(practiceA, 'Active Clinic')
      const locOther = await makeLocation(practiceA, 'Other Clinic')
      const locDeactivated = await makeLocation(practiceA, 'Closed Clinic', {
        deactivatedAt: new Date(),
      })

      const provA1 = await makeStaffUser({
        org: practiceA,
        firstName: 'InScope',
        lastName: 'Provider',
        isProvider: true,
      })
      await assignUserToLocation(provA1, locActive)

      const provA2 = await makeStaffUser({
        org: practiceA,
        firstName: 'OutScope',
        lastName: 'Provider',
        isProvider: true,
      })
      await assignUserToLocation(provA2, locOther)

      const provAClosed = await makeStaffUser({
        org: practiceA,
        firstName: 'ClosedLoc',
        lastName: 'Provider',
        isProvider: true,
      })
      await assignUserToLocation(provAClosed, locDeactivated)

      const provB = await makeStaffUser({
        org: practiceB,
        firstName: 'PracB',
        lastName: 'Provider',
        isProvider: true,
      })
      const provNetOnly = await makeStaffUser({
        org: network,
        firstName: 'NetOnly',
        lastName: 'Provider',
        isProvider: true,
      })
      const provUnrelated = await makeStaffUser({
        org: unrelatedPractice,
        firstName: 'Foreign',
        lastName: 'Provider',
        isProvider: true,
      })
      const provSupport = await makeStaffUser({
        org: supportService,
        firstName: 'Support',
        lastName: 'Provider',
        isProvider: true,
      })

      // 1. Missing operational.staff.manage (practice_pcc has default OFF) -> 403
      const pccUser = await makeStaffUser({
        org: practiceA,
        firstName: 'Pcc',
        lastName: 'NoGrant',
        isAdmin: false,
      })
      const pccApp = makeStaffApp(pccUser, practiceA, { roleKeys: ['practice_pcc'] })
      await request(pccApp).get('/api/staff').expect(403)
      await request(pccApp).get('/api/staff/licenses').expect(403)
      await request(pccApp).get(`/api/staff/${provA1.slug}`).expect(403)
      await request(pccApp)
        .post(`/api/staff/${provA1.slug}/licenses`)
        .send({ state: 'TX', licenseType: 'audiologist', licenseNumber: 'X', status: 'active' })
        .expect(403)

      // 2. Nonclinical scope 'none' -> 403
      const mgrA = await makeStaffUser({
        org: practiceA,
        firstName: 'MgrA',
        lastName: 'Admin',
        isAdmin: true,
      })
      const scopeNoneApp = makeStaffApp(mgrA, practiceA, { nonclinicalScope: { kind: 'none' } })
      await request(scopeNoneApp).get('/api/staff').expect(403)
      await request(scopeNoneApp).get(`/api/staff/${provA1.slug}`).expect(403)
      await request(scopeNoneApp)
        .post(`/api/staff/${provA1.slug}/licenses`)
        .send({ state: 'TX', licenseType: 'audiologist', licenseNumber: 'X', status: 'active' })
        .expect(403)

      // 3. Unit-scoped nonclinical access: sees only active-location in-scope providers (not other or deactivated location)
      const unitApp = makeStaffApp(mgrA, practiceA, {
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [1],
          locationIds: [locActive.id, locDeactivated.id],
          operatingUnitSlugs: ['ou1'],
        },
      })
      const unitList = await request(unitApp).get('/api/staff').expect(200)
      expect(unitList.body.items.map((i: { userSlug: string }) => i.userSlug)).toEqual([
        provA1.slug,
      ])
      await request(unitApp).get(`/api/staff/${provA1.slug}`).expect(200)
      await request(unitApp).get(`/api/staff/${provA2.slug}`).expect(404)
      await request(unitApp).get(`/api/staff/${provAClosed.slug}`).expect(404)
      await request(unitApp)
        .post(`/api/staff/${provA2.slug}/licenses`)
        .send({ state: 'TX', licenseType: 'audiologist', licenseNumber: 'X', status: 'active' })
        .expect(404)

      // 4. Cross-org unrelated provider -> 404
      const mgrAApp = makeStaffApp(mgrA, practiceA)
      await request(mgrAApp).get(`/api/staff/${provUnrelated.slug}`).expect(404)
      await request(mgrAApp)
        .post(`/api/staff/${provUnrelated.slug}/licenses`)
        .send({ state: 'TX', licenseType: 'audiologist', licenseNumber: 'X', status: 'active' })
        .expect(404)

      // 5. Investor origin (even with operational.staff.manage granted) -> 403 on write
      const invAdmin = await makeStaffUser({
        org: investor,
        firstName: 'Inv',
        lastName: 'Admin',
        isAdmin: true,
      })
      const invApp = makeStaffApp(invAdmin, investor)
      await request(invApp)
        .post(`/api/staff/${provA1.slug}/licenses`)
        .set('X-Org-Context', practiceA.slug)
        .send({ state: 'TX', licenseType: 'audiologist', licenseNumber: 'INV', status: 'active' })
        .expect(403)

      // 6. Regular Network user with NO assignment -> 403; with selected-practices [practiceA] -> sees A, 404 on B & Network-only
      const netUnassigned = await makeStaffUser({
        org: network,
        firstName: 'Net',
        lastName: 'Unassigned',
        isAdmin: true,
      })
      const netUnassignedApp = makeStaffApp(netUnassigned, network)
      await request(netUnassignedApp).get('/api/staff').expect(403)

      const netSubset = await makeStaffUser({
        org: network,
        firstName: 'Net',
        lastName: 'Subset',
        isAdmin: true,
      })
      await seedNetworkStaffAssignment(netSubset.id, network.id, {
        allPractices: false,
        practiceOrgIds: [practiceA.id],
      })
      const netSubsetApp = makeStaffApp(netSubset, network)
      await request(netSubsetApp).get(`/api/staff/${provA1.slug}`).expect(200)
      await request(netSubsetApp).get(`/api/staff/${provB.slug}`).expect(404)
      await request(netSubsetApp).get(`/api/staff/${provNetOnly.slug}`).expect(404)

      // 6b. View-only portfolio grant (Network org_user, non-admin, operational.staff.manage granted):
      // GET endpoints succeed (200); license POST/PATCH/DELETE and NPI PATCH return 403 cross-org-denied
      const existingLic = await request(mgrAApp)
        .post(`/api/staff/${provA1.slug}/licenses`)
        .send({
          state: 'OR',
          licenseType: 'audiologist',
          licenseNumber: 'OR-VO-100',
          expiresOn: isoDateOffset(90),
          status: 'active',
        })
        .expect(201)
      const existingLicSlug = existingLic.body.slug as string

      await setStaffFeatureGrant(network.id, 'org_user', true, 'operational.staff.manage')
      const netViewOnly = await makeStaffUser({
        org: network,
        firstName: 'Net',
        lastName: 'ViewOnly',
        isAdmin: false,
      })
      await seedNetworkStaffAssignment(netViewOnly.id, network.id, { allPractices: true })
      const netViewOnlyApp = makeStaffApp(netViewOnly, network, {
        isAdmin: false,
        roleKeys: ['org_user'],
      })
      await request(netViewOnlyApp).get('/api/staff').expect(200)
      await request(netViewOnlyApp).get(`/api/staff/${provA1.slug}`).expect(200)
      await request(netViewOnlyApp).get('/api/staff/licenses').expect(200)
      await request(netViewOnlyApp).get(`/api/staff/${provA1.slug}/licenses`).expect(200)

      const voCreate = await request(netViewOnlyApp)
        .post(`/api/staff/${provA1.slug}/licenses`)
        .send({ state: 'WA', licenseType: 'audiologist', licenseNumber: 'WA-VO', status: 'active' })
        .expect(403)
      expect(voCreate.body.type).toContain('cross-org-denied')

      const voPatch = await request(netViewOnlyApp)
        .patch(`/api/staff/${provA1.slug}/licenses/${existingLicSlug}`)
        .send({ notes: 'Blocked' })
        .expect(403)
      expect(voPatch.body.type).toContain('cross-org-denied')

      const voDelete = await request(netViewOnlyApp)
        .delete(`/api/staff/${provA1.slug}/licenses/${existingLicSlug}`)
        .expect(403)
      expect(voDelete.body.type).toContain('cross-org-denied')

      const voNpi = await request(netViewOnlyApp)
        .patch(`/api/staff/${provA1.slug}/profile`)
        .send({ npiNumber: '1234567893' })
        .expect(403)
      expect(voNpi.body.type).toContain('cross-org-denied')

      // 7. Support Service org with 0 member practices can read & write its own providers when granted
      const supAdmin = await makeStaffUser({
        org: supportService,
        firstName: 'Sup',
        lastName: 'Admin',
        isAdmin: true,
      })
      const supApp = makeStaffApp(supAdmin, supportService)
      const supList = await request(supApp).get('/api/staff').expect(200)
      expect(supList.body.items.map((i: { userSlug: string }) => i.userSlug)).toEqual([
        provSupport.slug,
      ])
      await request(supApp)
        .post(`/api/staff/${provSupport.slug}/licenses`)
        .send({
          state: 'CA',
          licenseType: 'audiologist',
          licenseNumber: 'CA-SUP-1',
          expiresOn: isoDateOffset(120),
          status: 'active',
        })
        .expect(201)
    })

    it('QVR-152-API-07: assistant bearer token is denied on every staff document route (list, get, download-url, content, create, confirm, patch, delete)', async () => {
      const practice = await makeStaffOrg('AssistantDenyPrac', PRACTICE_TYPE)
      const mgr = await makeStaffUser({
        org: practice,
        firstName: 'Mgr',
        lastName: 'Human',
        isAdmin: true,
      })
      const provider = await makeStaffUser({
        org: practice,
        firstName: 'Prov',
        lastName: 'Target',
        isProvider: true,
      })

      const humanApp = makeStaffApp(mgr, practice)
      // Upload a confirmed staff license doc and a pending doc as human first
      const docCreate = await request(humanApp)
        .post('/api/documents')
        .send({
          hostType: 'staff',
          hostSlug: provider.slug,
          documentType: 'license',
          title: 'TX License PDF',
          fileName: 'tx-license.pdf',
          contentType: 'application/pdf',
          byteSize: 1024,
        })
        .expect(201)
      const docSlug = docCreate.body.document.slug as string
      await request(humanApp).post(`/api/documents/${docSlug}/confirm`).send({}).expect(200)

      const pendingCreate = await request(humanApp)
        .post('/api/documents')
        .send({
          hostType: 'staff',
          hostSlug: provider.slug,
          documentType: 'license',
          title: 'Pending License PDF',
          fileName: 'pending-license.pdf',
          contentType: 'application/pdf',
          byteSize: 1024,
        })
        .expect(201)
      const pendingSlug = pendingCreate.body.document.slug as string

      // Now call as assistant_bearer principal — every staff document endpoint returns 403!
      const assistantApp = makeStaffApp(mgr, practice, { authnMethod: 'assistant_bearer' })
      await request(assistantApp)
        .get(`/api/documents?hostType=staff&hostSlug=${provider.slug}`)
        .expect(403)
      await request(assistantApp).get(`/api/documents/${docSlug}`).expect(403)
      await request(assistantApp).get(`/api/documents/${docSlug}/download-url`).expect(403)
      await request(assistantApp).get(`/api/documents/${docSlug}/content`).expect(403)
      await request(assistantApp)
        .post('/api/documents')
        .send({
          hostType: 'staff',
          hostSlug: provider.slug,
          documentType: 'license',
          title: 'Blocked',
          fileName: 'blocked.pdf',
          contentType: 'application/pdf',
          byteSize: 1024,
        })
        .expect(403)
      await request(assistantApp).post(`/api/documents/${pendingSlug}/confirm`).send({}).expect(403)
      await request(assistantApp)
        .patch(`/api/documents/${docSlug}`)
        .send({ title: 'Blocked Edit' })
        .expect(403)
      await request(assistantApp).delete(`/api/documents/${docSlug}`).expect(403)
    })
  },
)
