import request from 'supertest'
import { expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { StaffLicense } from '../../../apps/api/src/entities/StaffLicense'
import { User } from '../../../apps/api/src/entities/User'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { describeDb } from '../setup'
import {
  assignUserToLocation,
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
} from './staffTestHelpers'

describeDb(
  'integration: staff licenses CRUD, renewals, and multi-practice visibility (QVR-152-API-01, API-02)',
  () => {
    it('QVR-152-API-01: full CRUD, renewals summary buckets, unique 409, re-create after deactivate, no email/NPI leak on lists', async () => {
      const practice = await makeStaffOrg('LicCrudPractice', PRACTICE_TYPE)
      const manager = await makeStaffUser({
        org: practice,
        firstName: 'Dana',
        lastName: 'Manager',
        isAdmin: true,
      })
      const provider = await makeStaffUser({
        org: practice,
        firstName: 'Alex',
        lastName: 'Audiologist',
        isProvider: true,
      })
      const nonProvider = await makeStaffUser({
        org: practice,
        firstName: 'Pat',
        lastName: 'FrontDesk',
        isProvider: false,
      })

      const app = makeStaffApp(manager, practice)

      // Set NPI so we can assert NPI appears ONLY on detail and NOT on list/renewals
      await request(app)
        .patch(`/api/staff/${provider.slug}/profile`)
        .send({ npiNumber: '1234567893' })
        .expect(200)

      // List staff returns only providers (not front desk / manager), no email, no npiNumber
      const listRes = await request(app).get('/api/staff').expect(200)
      expect(listRes.body.items).toHaveLength(1)
      expect(listRes.body.items[0]).toMatchObject({
        userSlug: provider.slug,
        firstName: 'Alex',
        lastName: 'Audiologist',
        activeLicenseCount: 0,
        worstSeverity: null,
      })
      expect('email' in listRes.body.items[0]).toBe(false)
      expect('npiNumber' in listRes.body.items[0]).toBe(false)

      // Non-provider returns 404 on detail
      await request(app).get(`/api/staff/${nonProvider.slug}`).expect(404)

      // Create 4 licenses spanning all 4 mutually exclusive summary buckets:
      // 1) expired (overdue)
      const expiredRes = await request(app)
        .post(`/api/staff/${provider.slug}/licenses`)
        .send({
          state: 'TX',
          licenseType: 'audiologist',
          licenseNumber: 'TX-AUD-100',
          expiresOn: isoDateOffset(-5),
          status: 'active',
        })
        .expect(201)
      expect(expiredRes.body.severity).toBe('critical')
      expect(expiredRes.body.daysUntil).toBeLessThan(0)

      // 2) dueWithin30 (critical/warning, 0..30)
      const due30Res = await request(app)
        .post(`/api/staff/${provider.slug}/licenses`)
        .send({
          state: 'OK',
          licenseType: 'audiologist',
          licenseNumber: 'OK-AUD-200',
          expiresOn: isoDateOffset(20),
          status: 'active',
        })
        .expect(201)
      expect(due30Res.body.severity).toBe('warning')

      // 3) dueWithin90 (info, 31..90)
      const due90Res = await request(app)
        .post(`/api/staff/${provider.slug}/licenses`)
        .send({
          state: 'CO',
          licenseType: 'hearing_aid_dispenser',
          licenseNumber: 'CO-HAD-300',
          expiresOn: isoDateOffset(60),
          status: 'active',
        })
        .expect(201)
      expect(due90Res.body.severity).toBe('info')

      // 4) current (>90d)
      const currentRes = await request(app)
        .post(`/api/staff/${provider.slug}/licenses`)
        .send({
          state: 'NM',
          licenseType: 'other',
          licenseNumber: 'NM-OTH-400',
          expiresOn: isoDateOffset(180),
          status: 'active',
        })
        .expect(201)
      expect(currentRes.body.severity).toBeNull()

      // Duplicate active (user, state, licenseType) on POST returns 409
      await request(app)
        .post(`/api/staff/${provider.slug}/licenses`)
        .send({
          state: 'TX',
          licenseType: 'audiologist',
          licenseNumber: 'TX-AUD-DUP',
          status: 'active',
        })
        .expect(409)

      // PATCH moving an active license onto another active (state, licenseType) returns 409
      await request(app)
        .patch(`/api/staff/${provider.slug}/licenses/${due30Res.body.slug}`)
        .send({ state: 'TX', licenseType: 'audiologist' })
        .expect(409)

      // Detail includes npiNumber + active licenses, still no email
      const detailRes = await request(app).get(`/api/staff/${provider.slug}`).expect(200)
      expect(detailRes.body.npiNumber).toBe('1234567893')
      expect('email' in detailRes.body).toBe(false)
      expect(detailRes.body.licenses).toHaveLength(4)

      // Static /api/staff/licenses route (NOT swallowed by /:userSlug!) with summary buckets
      const renewalsAll = await request(app).get('/api/staff/licenses').expect(200)
      expect(renewalsAll.body.summary).toEqual({
        expiredOrOverdue: 1,
        dueWithin14Days: 0,
        dueWithin30Days: 1,
        dueWithin90Days: 1,
      })
      expect(renewalsAll.body.items).toHaveLength(4)
      for (const item of renewalsAll.body.items) {
        expect('email' in item).toBe(false)
        expect('npiNumber' in item).toBe(false)
      }

      // Renewals filter: windowDays=30 returns expired + dueWithin30 only
      const renewals30 = await request(app).get('/api/staff/licenses?windowDays=30').expect(200)
      expect(renewals30.body.items.map((i: { state: string }) => i.state)).toEqual(['TX', 'OK'])
      // Summary still reflects full active population (unfiltered by windowDays)
      expect(renewals30.body.summary).toEqual({
        expiredOrOverdue: 1,
        dueWithin14Days: 0,
        dueWithin30Days: 1,
        dueWithin90Days: 1,
      })

      // Renewals filter: state=CO
      const renewalsCo = await request(app).get('/api/staff/licenses?state=CO').expect(200)
      expect(renewalsCo.body.items).toHaveLength(1)
      expect(renewalsCo.body.items[0].slug).toBe(due90Res.body.slug)

      // Unknown query param rejected by strict schema
      await request(app).get('/api/staff/licenses?unknownParam=1').expect(400)

      // PATCH clears expiresOn to null (and updates notes)
      const patchRes = await request(app)
        .patch(`/api/staff/${provider.slug}/licenses/${currentRes.body.slug}`)
        .send({ expiresOn: null, notes: 'Perpetual license' })
        .expect(200)
      expect(patchRes.body.expiresOn).toBeNull()
      expect(patchRes.body.dueDate).toBeNull()
      expect(patchRes.body.notes).toBe('Perpetual license')

      // DELETE soft-deactivates TX license
      await request(app)
        .delete(`/api/staff/${provider.slug}/licenses/${expiredRes.body.slug}`)
        .expect(204)

      // PATCH on deactivated license returns 404
      await request(app)
        .patch(`/api/staff/${provider.slug}/licenses/${expiredRes.body.slug}`)
        .send({ notes: 'Should fail' })
        .expect(404)

      // includeDeactivated=true returns deactivated row too
      const withDeactivated = await request(app)
        .get(`/api/staff/${provider.slug}/licenses?includeDeactivated=true`)
        .expect(200)
      expect(withDeactivated.body).toHaveLength(4)
      const activeOnly = await request(app).get(`/api/staff/${provider.slug}/licenses`).expect(200)
      expect(activeOnly.body).toHaveLength(3)

      // Re-create same (user, TX, audiologist) succeeds after deactivation!
      const recreated = await request(app)
        .post(`/api/staff/${provider.slug}/licenses`)
        .send({
          state: 'TX',
          licenseType: 'audiologist',
          licenseNumber: 'TX-AUD-NEW',
          expiresOn: isoDateOffset(200),
          status: 'active',
        })
        .expect(201)
      expect(recreated.body.licenseNumber).toBe('TX-AUD-NEW')
      expect(recreated.body.slug).not.toBe(expiredRes.body.slug)
      expect(due30Res.body.slug).toBeTruthy()

      // Concurrent PATCH + DELETE under row lock never leaves a deactivated row reactivated
      const [patchRace, deleteRace] = await Promise.all([
        request(app)
          .patch(`/api/staff/${provider.slug}/licenses/${recreated.body.slug}`)
          .send({ notes: 'Concurrent update' }),
        request(app).delete(`/api/staff/${provider.slug}/licenses/${recreated.body.slug}`),
      ])
      expect(deleteRace.status).toBe(204)
      expect([200, 404]).toContain(patchRace.status)
      const persistedAfterRace = await AppDataSource.getRepository(StaffLicense).findOneByOrFail({
        slug: recreated.body.slug,
      })
      expect(persistedAfterRace.deactivatedAt).not.toBeNull()
    })

    it('QVR-152-API-02: multi-practice shared person, Network deduplication, departure & user deactivation hide provider', async () => {
      const network = await makeStaffOrg('LicNet', NETWORK_TYPE)
      const practiceA = await makeStaffOrg('LicPracA', PRACTICE_TYPE)
      const practiceB = await makeStaffOrg('LicPracB', PRACTICE_TYPE)
      await linkOrgs(network, practiceA, PORTFOLIO_CTX)
      await linkOrgs(network, practiceB, PORTFOLIO_CTX)

      const netAdmin = await makeStaffUser({
        org: network,
        firstName: 'Nora',
        lastName: 'NetAdmin',
        isAdmin: true,
      })
      await seedNetworkStaffAssignment(netAdmin.id, network.id, { allPractices: true })

      const mgrA = await makeStaffUser({
        org: practiceA,
        firstName: 'Amy',
        lastName: 'MgrA',
        isAdmin: true,
      })
      const mgrB = await makeStaffUser({
        org: practiceB,
        firstName: 'Ben',
        lastName: 'MgrB',
        isAdmin: true,
      })

      // Provider belongs to BOTH Practice A and Practice B
      const sharedProvider = await makeStaffUser({
        org: practiceA,
        extraOrgs: [practiceB],
        firstName: 'Jordan',
        lastName: 'Shared',
        isProvider: true,
      })

      const appA = makeStaffApp(mgrA, practiceA)
      const appB = makeStaffApp(mgrB, practiceB)
      const appNet = makeStaffApp(netAdmin, network)

      // Practice A creates a license
      const created = await request(appA)
        .post(`/api/staff/${sharedProvider.slug}/licenses`)
        .send({
          state: 'AZ',
          licenseType: 'audiologist',
          licenseNumber: 'AZ-999',
          expiresOn: isoDateOffset(45),
          status: 'active',
        })
        .expect(201)

      // Practice B sees the same license (person-anchored)
      const detailB = await request(appB).get(`/api/staff/${sharedProvider.slug}`).expect(200)
      expect(detailB.body.licenses).toHaveLength(1)
      expect(detailB.body.licenses[0].slug).toBe(created.body.slug)

      // Network list and renewals deduplicate the multi-practice provider (1 row, not 2)
      const netList = await request(appNet).get('/api/staff').expect(200)
      const matchingProviders = netList.body.items.filter(
        (i: { userSlug: string }) => i.userSlug === sharedProvider.slug,
      )
      expect(matchingProviders).toHaveLength(1)
      expect(matchingProviders[0].practices).toHaveLength(2)

      const netRenewals = await request(appNet).get('/api/staff/licenses').expect(200)
      const matchingLicenses = netRenewals.body.items.filter(
        (i: { slug: string }) => i.slug === created.body.slug,
      )
      expect(matchingLicenses).toHaveLength(1)

      // Provider leaves Practice A (soft-delete user_org membership)
      await AppDataSource.getRepository(UserOrgMembership).update(
        { userId: sharedProvider.id, orgId: practiceA.id },
        { deactivatedAt: new Date() },
      )

      // Practice A can no longer see the provider or their licenses (404 / omitted)
      await request(appA).get(`/api/staff/${sharedProvider.slug}`).expect(404)
      await request(appA).get(`/api/staff/${sharedProvider.slug}/licenses`).expect(404)
      const listA = await request(appA).get('/api/staff').expect(200)
      expect(listA.body.items).toHaveLength(0)

      // Practice B still sees the provider & license
      const detailBAfter = await request(appB).get(`/api/staff/${sharedProvider.slug}`).expect(200)
      expect(detailBAfter.body.licenses).toHaveLength(1)

      // Deactivate user globally -> hidden from Practice B and Network too
      await AppDataSource.getRepository(User).update(
        { id: sharedProvider.id },
        { deactivatedAt: new Date() },
      )
      await request(appB).get(`/api/staff/${sharedProvider.slug}`).expect(404)
      await request(appNet).get(`/api/staff/${sharedProvider.slug}`).expect(404)
      const netRenewalsAfter = await request(appNet).get('/api/staff/licenses').expect(200)
      expect(
        netRenewalsAfter.body.items.filter((i: { slug: string }) => i.slug === created.body.slug),
      ).toHaveLength(0)
    })

    it('QVR-152-API-01/03 (AC3 renewals filters & scoping): filters renewals by practiceSlug and locationSlug, and enforces unit scope and regular-Network subset scope', async () => {
      const network = await makeStaffOrg('RenFilterNet', NETWORK_TYPE)
      const practiceA = await makeStaffOrg('RenFilterPracA', PRACTICE_TYPE)
      const practiceB = await makeStaffOrg('RenFilterPracB', PRACTICE_TYPE)
      await linkOrgs(network, practiceA, PORTFOLIO_CTX)
      await linkOrgs(network, practiceB, PORTFOLIO_CTX)

      const locA1 = await makeLocation(practiceA, 'Clinic A1')
      const locA2 = await makeLocation(practiceA, 'Clinic A2')
      const locB1 = await makeLocation(practiceB, 'Clinic B1')

      const mgrA = await makeStaffUser({
        org: practiceA,
        firstName: 'Mgr',
        lastName: 'A',
        isAdmin: true,
      })
      const mgrB = await makeStaffUser({
        org: practiceB,
        firstName: 'Mgr',
        lastName: 'B',
        isAdmin: true,
      })
      const netAll = await makeStaffUser({
        org: network,
        firstName: 'Net',
        lastName: 'All',
        isAdmin: true,
      })
      await seedNetworkStaffAssignment(netAll.id, network.id, { allPractices: true })

      const netSubsetA = await makeStaffUser({
        org: network,
        firstName: 'Net',
        lastName: 'SubA',
        isAdmin: true,
      })
      await seedNetworkStaffAssignment(netSubsetA.id, network.id, {
        allPractices: false,
        practiceOrgIds: [practiceA.id],
      })

      const provA1 = await makeStaffUser({
        org: practiceA,
        firstName: 'Alice',
        lastName: 'LocOne',
        isProvider: true,
      })
      await assignUserToLocation(provA1, locA1)

      const provA2 = await makeStaffUser({
        org: practiceA,
        firstName: 'Bob',
        lastName: 'LocTwo',
        isProvider: true,
      })
      await assignUserToLocation(provA2, locA2)

      const provB1 = await makeStaffUser({
        org: practiceB,
        firstName: 'Cara',
        lastName: 'PracB',
        isProvider: true,
      })
      await assignUserToLocation(provB1, locB1)

      const appA = makeStaffApp(mgrA, practiceA)
      const appB = makeStaffApp(mgrB, practiceB)
      const appNetAll = makeStaffApp(netAll, network)
      const appNetSubA = makeStaffApp(netSubsetA, network)

      const licA1 = await request(appA)
        .post(`/api/staff/${provA1.slug}/licenses`)
        .send({
          state: 'TX',
          licenseType: 'audiologist',
          licenseNumber: 'TX-A1',
          expiresOn: isoDateOffset(10),
          status: 'active',
        })
        .expect(201)

      const licA2 = await request(appA)
        .post(`/api/staff/${provA2.slug}/licenses`)
        .send({
          state: 'OK',
          licenseType: 'audiologist',
          licenseNumber: 'OK-A2',
          expiresOn: isoDateOffset(25),
          status: 'active',
        })
        .expect(201)

      const licB1 = await request(appB)
        .post(`/api/staff/${provB1.slug}/licenses`)
        .send({
          state: 'CO',
          licenseType: 'audiologist',
          licenseNumber: 'CO-B1',
          expiresOn: isoDateOffset(45),
          status: 'active',
        })
        .expect(201)

      // Network (all practices) sees all 3; filtering by practiceSlug=practiceB returns only licB1
      const allNet = await request(appNetAll).get('/api/staff/licenses').expect(200)
      expect(allNet.body.items.map((i: { slug: string }) => i.slug).sort()).toEqual(
        [licA1.body.slug, licA2.body.slug, licB1.body.slug].sort(),
      )

      const byPracticeB = await request(appNetAll)
        .get(`/api/staff/licenses?practiceSlug=${practiceB.slug}`)
        .expect(200)
      expect(byPracticeB.body.items.map((i: { slug: string }) => i.slug)).toEqual([licB1.body.slug])
      expect(byPracticeB.body.summary).toEqual({
        expiredOrOverdue: 0,
        dueWithin14Days: 0,
        dueWithin30Days: 0,
        dueWithin90Days: 1,
      })

      // Filtering by locationSlug=locA1 returns only licA1
      const byLocA1 = await request(appA)
        .get(`/api/staff/licenses?locationSlug=${locA1.slug}`)
        .expect(200)
      expect(byLocA1.body.items.map((i: { slug: string }) => i.slug)).toEqual([licA1.body.slug])

      // Assigned regular-Network subset caller ([practiceA]) sees ONLY Practice A licenses, never Practice B
      const netSubRenewals = await request(appNetSubA).get('/api/staff/licenses').expect(200)
      expect(netSubRenewals.body.items.map((i: { slug: string }) => i.slug).sort()).toEqual(
        [licA1.body.slug, licA2.body.slug].sort(),
      )
      expect(netSubRenewals.body.summary).toEqual({
        expiredOrOverdue: 0,
        dueWithin14Days: 1,
        dueWithin30Days: 1,
        dueWithin90Days: 0,
      })

      // Unit-scoped Practice A caller (locA1 only) sees ONLY licA1 in renewals & summary
      const unitA1App = makeStaffApp(mgrA, practiceA, {
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [1],
          locationIds: [locA1.id],
          operatingUnitSlugs: ['ou-a1'],
        },
      })
      const unitRenewals = await request(unitA1App).get('/api/staff/licenses').expect(200)
      expect(unitRenewals.body.items.map((i: { slug: string }) => i.slug)).toEqual([
        licA1.body.slug,
      ])
      expect(unitRenewals.body.summary).toEqual({
        expiredOrOverdue: 0,
        dueWithin14Days: 1,
        dueWithin30Days: 0,
        dueWithin90Days: 0,
      })
    })

    it('pins exact 14/15, 30/31, and 90/91 day bucket boundaries on /api/staff/licenses summary', async () => {
      const practice = await makeStaffOrg('RenBoundaryPrac', PRACTICE_TYPE)
      const mgr = await makeStaffUser({
        org: practice,
        firstName: 'Bound',
        lastName: 'Mgr',
        isAdmin: true,
      })
      const provider = await makeStaffUser({
        org: practice,
        firstName: 'Bound',
        lastName: 'Prov',
        isProvider: true,
      })
      const app = makeStaffApp(mgr, practice)

      const cases: Array<{ state: string; offsetDays: number }> = [
        { state: 'AL', offsetDays: -1 }, // expiredOrOverdue
        { state: 'AK', offsetDays: 0 }, // dueWithin14Days
        { state: 'AZ', offsetDays: 14 }, // dueWithin14Days
        { state: 'AR', offsetDays: 15 }, // dueWithin30Days
        { state: 'CA', offsetDays: 30 }, // dueWithin30Days
        { state: 'CO', offsetDays: 31 }, // dueWithin90Days
        { state: 'CT', offsetDays: 90 }, // dueWithin90Days
        { state: 'DE', offsetDays: 91 }, // none (>90)
      ]
      for (const c of cases) {
        await request(app)
          .post(`/api/staff/${provider.slug}/licenses`)
          .send({
            state: c.state,
            licenseType: 'audiologist',
            licenseNumber: `${c.state}-BOUND`,
            expiresOn: isoDateOffset(c.offsetDays),
            status: 'active',
          })
          .expect(201)
      }

      const res = await request(app).get('/api/staff/licenses?windowDays=all').expect(200)
      const daysByState = Object.fromEntries(
        res.body.items.map((i: { state: string; daysUntil: number | null }) => [
          i.state,
          i.daysUntil,
        ]),
      )
      expect(daysByState).toEqual({
        AL: -1,
        AK: 0,
        AZ: 14,
        AR: 15,
        CA: 30,
        CO: 31,
        CT: 90,
        DE: 91,
      })
      expect(res.body.summary).toEqual({
        expiredOrOverdue: 1,
        dueWithin14Days: 2,
        dueWithin30Days: 2,
        dueWithin90Days: 2,
      })
    })
  },
)
