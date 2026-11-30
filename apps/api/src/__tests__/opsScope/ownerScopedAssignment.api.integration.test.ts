import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { Contact } from '../../entities/Contact'
import { OpsLicense } from '../../entities/OpsLicense'
import { OpsLicenseLocation } from '../../entities/OpsLicenseLocation'
import { VendorContract } from '../../entities/VendorContract'
import { VendorContractLocation } from '../../entities/VendorContractLocation'
import type { Org } from '../../entities/Org'
import { Vendor } from '../../entities/Vendor'
import type { Principal } from '../../types/principal'
import {
  adminPrincipal,
  closeIntegrationDb,
  investorType,
  linkEdge,
  linkPortfolio,
  makeContact,
  makeContract,
  makeLicense,
  makeLocation,
  makeOrg,
  makeTestApp,
  makeUser,
  makeVendor,
  networkType,
  openIntegrationDb,
  orgPrincipal,
  practiceType,
  stakeholder,
  supportService,
  supportType,
} from './opsScopeFixtures'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const PICKER = '/api/ops-scope/assignable-master-data'
const PROFILE_PICKER = '/api/org-profile/assignable-contacts'

/** One row for this resource; a global action count races other files sharing the database. */
async function oneAudit(action: string, resourceType: string, resourceId: number) {
  const rows = await AppDataSource.getRepository(AuditLog).find({
    where: { action: action as never, resourceType, resourceId },
  })
  expect(rows, `${action} for ${resourceType} ${resourceId}`).toHaveLength(1)
  return rows[0]!
}

async function networkWithChild(label: string) {
  const network = await makeOrg(`${label} Network`, networkType)
  const practice = await makeOrg(`${label} Practice`, practiceType)
  await linkPortfolio(network, practice)
  const user = await makeUser(network)
  return { network, practice, user, principal: adminPrincipal(user.id, network) }
}

function slugs(rows: { slug: string }[]): string[] {
  return rows.map((r) => r.slug)
}

describeOrSkip('owner-scoped vendor and contact assignment (set QUIVER_INTEGRATION_DB=1)', () => {
  let principal: Principal | undefined
  let openedConnection = false
  // One IPv4 listener for the file: a fresh ephemeral server per request can collide locally.
  let app: Server

  beforeAll(async () => {
    openedConnection = await openIntegrationDb()
    app = makeTestApp(() => principal).listen(0, '127.0.0.1')
  })

  afterAll(async () => {
    await new Promise((resolve) => app.close(resolve))
    await closeIntegrationDb(openedConnection)
  })

  describe('names on rolled-up records', () => {
    it('QVR-178-API-01 names a covered child vendor and contact for a support service', async () => {
      const ss = await makeOrg('Names SS', supportType)
      const network = await makeOrg('Names SS Network', networkType)
      const practice = await makeOrg('Names SS Practice', practiceType)
      await linkEdge(ss, network, supportService)
      await linkPortfolio(network, practice)
      const vendor = await makeVendor(practice, 'Covered Lease Co')
      const contact = await makeContact(practice, 'Sam', 'Covered', { title: 'Office manager' })
      const contract = await makeContract(practice, vendor, contact)
      const license = await makeLicense(practice, contact)
      principal = adminPrincipal((await makeUser(ss)).id, ss)

      const contracts = await request(app).get('/api/vendor-contracts')
      expect(contracts.status).toBe(200)
      expect(
        (contracts.body as Record<string, unknown>[]).find((r) => r.slug === contract.slug),
      ).toMatchObject({
        vendorName: 'Covered Lease Co',
        contactName: 'Sam Covered',
        contactTitle: 'Office manager',
      })
      const licenses = await request(app).get('/api/ops-licenses')
      expect(licenses.status).toBe(200)
      expect(
        (licenses.body as Record<string, unknown>[]).find((r) => r.slug === license.slug),
      ).toMatchObject({ contactName: 'Sam Covered', contactTitle: 'Office manager' })
    })

    it('QVR-178-API-02 names a child vendor and contact without widening the directories', async () => {
      const { network, practice, principal: networkAdmin } = await networkWithChild('Names')
      const childVendor = await makeVendor(practice, 'Child Lease Co')
      const childContact = await makeContact(practice, 'Pat', 'Child', {
        title: 'Office manager',
        email: 'pat.child@example.com',
      })
      const contract = await makeContract(practice, childVendor, childContact)
      const license = await makeLicense(practice, childContact)
      principal = networkAdmin

      const list = await request(app).get('/api/vendor-contracts')
      expect(list.status).toBe(200)
      const listed = (list.body as Record<string, unknown>[]).find((r) => r.slug === contract.slug)
      expect(listed).toMatchObject({
        vendorSlug: childVendor.slug,
        vendorName: 'Child Lease Co',
        contactSlug: childContact.slug,
        contactName: 'Pat Child',
        contactTitle: 'Office manager',
      })
      expect(JSON.stringify(listed)).not.toContain('pat.child@example.com')

      const got = await request(app).get(`/api/vendor-contracts/${contract.slug}`)
      expect(got.status).toBe(200)
      expect(got.body).toMatchObject({ vendorName: 'Child Lease Co', contactName: 'Pat Child' })

      const licenses = await request(app).get('/api/ops-licenses')
      expect(licenses.status).toBe(200)
      expect(
        (licenses.body as Record<string, unknown>[]).find((r) => r.slug === license.slug),
      ).toMatchObject({ contactName: 'Pat Child', contactTitle: 'Office manager' })

      const vendors = await request(app).get('/api/vendors')
      expect(vendors.status).toBe(200)
      expect(slugs(vendors.body)).not.toContain(childVendor.slug)
      const contacts = await request(app).get('/api/contacts')
      expect(contacts.status).toBe(200)
      expect(slugs(contacts.body)).not.toContain(childContact.slug)
      expect((await request(app).get(`/api/vendors/${childVendor.slug}`)).status).toBe(404)
      expect((await request(app).get(`/api/contacts/${childContact.slug}`)).status).toBe(404)

      const outsider = await makeOrg('Names Outsider', networkType)
      principal = adminPrincipal((await makeUser(outsider)).id, outsider)
      const outsiderList = await request(app).get('/api/vendor-contracts')
      expect(outsiderList.status).toBe(200)
      expect(JSON.stringify(outsiderList.body)).not.toContain('Child Lease Co')
      expect((await request(app).get(`/api/vendor-contracts/${contract.slug}`)).status).toBe(404)
      expect(network.id).not.toBe(outsider.id)
    })

    it('QVR-178-API-03 names child-owned profile contacts for a network', async () => {
      const { practice, principal: networkAdmin } = await networkWithChild('Profile Names')
      const owner = await makeContact(practice, 'Olive', 'Owner', { title: 'Owner' })
      const primary = await makeContact(practice, 'Pris', 'Primary', { title: 'Manager' })
      principal = networkAdmin

      const patched = await request(app).patch('/api/org-profile').send({
        ownerPracticeSlug: practice.slug,
        ownerContactSlug: owner.slug,
        primaryContactSlug: primary.slug,
      })
      expect(patched.status).toBe(201)
      const got = await request(app).get(`/api/org-profile?ownerPracticeSlug=${practice.slug}`)
      expect(got.status).toBe(200)
      expect(got.body).toMatchObject({
        ownerContactName: 'Olive Owner',
        ownerContactTitle: 'Owner',
        primaryContactName: 'Pris Primary',
        primaryContactTitle: 'Manager',
      })
    })
  })

  describe('re-saving and changing a child record', () => {
    it('QVR-178-API-04 re-saves a child contract with its own vendor and contact, even deactivated', async () => {
      const { practice, principal: networkAdmin } = await networkWithChild('Resave')
      const vendor = await makeVendor(practice, 'Resave Vendor')
      const contact = await makeContact(practice, 'Rae', 'Resave')
      const contract = await makeContract(practice, vendor, contact)
      principal = networkAdmin
      const body = { notes: 'first', vendorSlug: vendor.slug, contactSlug: contact.slug }

      const first = await request(app).patch(`/api/vendor-contracts/${contract.slug}`).send(body)
      expect(first.status).toBe(200)

      await AppDataSource.getRepository(Vendor).update(vendor.id, { deactivatedAt: new Date() })
      await AppDataSource.getRepository(Contact).update(contact.id, { deactivatedAt: new Date() })
      const second = await request(app)
        .patch(`/api/vendor-contracts/${contract.slug}`)
        .send({ ...body, notes: 'second' })
      expect(second.status).toBe(200)
      expect(second.body).toMatchObject({
        vendorSlug: vendor.slug,
        contactSlug: contact.slug,
        vendorDeactivated: true,
        contactDeactivated: true,
      })
    })

    it('QVR-178-API-05 re-saves a child license with its own contact, even deactivated', async () => {
      const { practice, principal: networkAdmin } = await networkWithChild('Resave License')
      const contact = await makeContact(practice, 'Lee', 'Resave')
      const license = await makeLicense(practice, contact)
      principal = networkAdmin
      const body = { notes: 'first', contactSlug: contact.slug }

      expect(
        (await request(app).patch(`/api/ops-licenses/${license.slug}`).send(body)).status,
      ).toBe(200)
      await AppDataSource.getRepository(Contact).update(contact.id, { deactivatedAt: new Date() })
      const second = await request(app)
        .patch(`/api/ops-licenses/${license.slug}`)
        .send({ ...body, notes: 'second' })
      expect(second.status).toBe(200)
      expect(second.body).toMatchObject({ contactSlug: contact.slug, contactDeactivated: true })
    })

    it('QVR-178-API-06 refuses to move a record to a practice outside its vendor or contact scope', async () => {
      const { network, practice: a, principal: networkAdmin } = await networkWithChild('Move')
      const b = await makeOrg('Move Practice B', practiceType)
      await linkPortfolio(network, b)
      const aVendor = await makeVendor(a, 'Move A Vendor')
      const aContact = await makeContact(a, 'Max', 'Move')
      const contract = await makeContract(a, aVendor)
      const license = await makeLicense(a, aContact)
      principal = networkAdmin
      const move = { scope: 'practice', ownerPracticeSlug: b.slug }

      const sent = await request(app)
        .patch(`/api/vendor-contracts/${contract.slug}`)
        .send({ ...move, vendorSlug: aVendor.slug })
      expect([sent.status, sent.body.title]).toEqual([404, 'Vendor not found'])
      const omitted = await request(app).patch(`/api/vendor-contracts/${contract.slug}`).send(move)
      expect(omitted.text).toBe(sent.text)

      const licenseMove = await request(app).patch(`/api/ops-licenses/${license.slug}`).send(move)
      expect([licenseMove.status, licenseMove.body.title]).toEqual([404, 'Contact not found'])

      const stored = await AppDataSource.getRepository(VendorContract).findOneByOrFail({
        id: contract.id,
      })
      expect(stored.orgId).toBe(a.id)
      expect(
        (await AppDataSource.getRepository(OpsLicense).findOneByOrFail({ id: license.id })).orgId,
      ).toBe(a.id)
    })

    it('QVR-178-API-07 changes a child contract to another child vendor and contact', async () => {
      const { practice, principal: networkAdmin } = await networkWithChild('Change')
      const contract = await makeContract(practice, await makeVendor(practice, 'Old Vendor'))
      const next = await makeVendor(practice, 'New Vendor')
      const contact = await makeContact(practice, 'Nia', 'New')
      principal = networkAdmin

      const res = await request(app)
        .patch(`/api/vendor-contracts/${contract.slug}`)
        .send({ vendorSlug: next.slug, contactSlug: contact.slug })
      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({
        vendorSlug: next.slug,
        vendorName: 'New Vendor',
        contactSlug: contact.slug,
        contactName: 'Nia New',
      })
    })

    it('QVR-178-API-08 refuses a non-group network its own vendor and accepts a group parent vendor', async () => {
      const { network, practice, principal: networkAdmin } = await networkWithChild('Own Vendor')
      const contract = await makeContract(practice, await makeVendor(practice, 'Child Vendor'))
      const own = await makeVendor(network, 'Network Vendor')
      principal = networkAdmin
      const refused = await request(app)
        .patch(`/api/vendor-contracts/${contract.slug}`)
        .send({ vendorSlug: own.slug })
      expect([refused.status, refused.body.title]).toEqual([404, 'Vendor not found'])

      const group = await makeOrg('Own Vendor Group', networkType, { isPracticeGroup: true })
      const member = await makeOrg('Own Vendor Member', practiceType)
      await linkPortfolio(group, member)
      const memberContract = await makeContract(member, await makeVendor(member, 'Member Vendor'))
      const groupVendor = await makeVendor(group, 'Group Vendor')
      principal = adminPrincipal((await makeUser(group)).id, group)
      const accepted = await request(app)
        .patch(`/api/vendor-contracts/${memberContract.slug}`)
        .send({ vendorSlug: groupVendor.slug })
      expect(accepted.status).toBe(200)
      expect(accepted.body.vendorSlug).toBe(groupVendor.slug)
    })

    it('QVR-178-API-09 creates child records with child master data and refuses network master data', async () => {
      const { network, practice, principal: networkAdmin } = await networkWithChild('Create')
      const childVendor = await makeVendor(practice, 'Create Child Vendor')
      const ownVendor = await makeVendor(network, 'Create Network Vendor')
      const childContact = await makeContact(practice, 'Cy', 'Child')
      const ownContact = await makeContact(network, 'Nell', 'Network')
      principal = networkAdmin
      const contract = { scope: 'practice', ownerPracticeSlug: practice.slug, contractType: 'rent' }

      const ok = await request(app)
        .post('/api/vendor-contracts')
        .send({ ...contract, vendorSlug: childVendor.slug })
      expect(ok.status).toBe(201)
      const refused = await request(app)
        .post('/api/vendor-contracts')
        .send({ ...contract, vendorSlug: ownVendor.slug })
      expect([refused.status, refused.body.title]).toEqual([404, 'Vendor not found'])

      const license = {
        scope: 'practice',
        ownerPracticeSlug: practice.slug,
        licenseType: 'business_operating',
        licenseNumber: 'LIC-CREATE-1',
      }
      const licenseOk = await request(app)
        .post('/api/ops-licenses')
        .send({ ...license, contactSlug: childContact.slug })
      expect(licenseOk.status).toBe(201)
      const licenseRefused = await request(app)
        .post('/api/ops-licenses')
        .send({ ...license, licenseNumber: 'LIC-CREATE-2', contactSlug: ownContact.slug })
      expect([licenseRefused.status, licenseRefused.body.title]).toEqual([404, 'Contact not found'])
    })

    it('QVR-178-API-10 refuses a support service its own vendor on a covered practice', async () => {
      const ss = await makeOrg('Create SS', supportType)
      const network = await makeOrg('Create SS Network', networkType)
      const practice = await makeOrg('Create SS Practice', practiceType)
      await linkEdge(ss, network, supportService)
      await linkPortfolio(network, practice)
      const ssVendor = await makeVendor(ss, 'SS Own Vendor')
      const practiceVendor = await makeVendor(practice, 'SS Practice Vendor')
      principal = adminPrincipal((await makeUser(ss)).id, ss)
      const body = { scope: 'practice', ownerPracticeSlug: practice.slug, contractType: 'rent' }

      const refused = await request(app)
        .post('/api/vendor-contracts')
        .send({ ...body, vendorSlug: ssVendor.slug })
      expect([refused.status, refused.body.title]).toEqual([404, 'Vendor not found'])
      const ok = await request(app)
        .post('/api/vendor-contracts')
        .send({ ...body, vendorSlug: practiceVendor.slug })
      expect(ok.status).toBe(201)
    })

    it('QVR-178-API-11 answers a missing, foreign, and deactivated slug with the same body', async () => {
      const { network, practice, principal: networkAdmin } = await networkWithChild('Generic')
      const other = await makeOrg('Generic Other Practice', practiceType)
      await linkPortfolio(network, other)
      const contract = await makeContract(practice, await makeVendor(practice, 'Generic Current'))
      const foreignVendor = await makeVendor(other, 'Generic Foreign')
      const deadVendor = await makeVendor(practice, 'Generic Dead', true)
      const foreignContact = await makeContact(other, 'For', 'Eign')
      const deadContact = await makeContact(practice, 'De', 'Ad', { deactivated: true })
      principal = networkAdmin
      const patch = (body: object) =>
        request(app).patch(`/api/vendor-contracts/${contract.slug}`).send(body)

      const bodies = async (key: 'vendorSlug' | 'contactSlug', values: string[]) => {
        const texts: string[] = []
        for (const value of values) {
          const res = await patch({ [key]: value })
          expect(res.status).toBe(404)
          texts.push(res.text)
        }
        return texts
      }

      const vendorBodies = await bodies('vendorSlug', [
        generateSlug(),
        foreignVendor.slug,
        deadVendor.slug,
      ])
      expect(new Set(vendorBodies).size).toBe(1)
      expect(JSON.parse(vendorBodies[0]!)).not.toHaveProperty('detail')

      const contactBodies = await bodies('contactSlug', [
        generateSlug(),
        foreignContact.slug,
        deadContact.slug,
      ])
      expect(new Set(contactBodies).size).toBe(1)
      expect(JSON.parse(contactBodies[0]!)).not.toHaveProperty('detail')
    })
  })

  describe('audit', () => {
    it('QVR-178-API-12 records vendor and contact changes as slugs only', async () => {
      const { network, practice, user, principal: networkAdmin } = await networkWithChild('Audit')
      const oldVendor = await makeVendor(practice, 'Audit Old Vendor')
      const oldContact = await makeContact(practice, 'Odd', 'Old')
      const contract = await makeContract(practice, oldVendor, oldContact)
      const newVendor = await makeVendor(practice, 'Audit New Vendor')
      const newContact = await makeContact(practice, 'Ned', 'New')
      principal = networkAdmin

      const res = await request(app)
        .patch(`/api/vendor-contracts/${contract.slug}`)
        .send({ vendorSlug: newVendor.slug, contactSlug: newContact.slug })
      expect(res.status).toBe(200)
      const row = await oneAudit('VENDOR_CONTRACT_UPDATED', 'vendor_contract', contract.id)
      expect(row.actorUserId).toBe(user.id)
      expect(row.effectiveOrgId).toBe(network.id)
      expect(row.details).toMatchObject({
        ownerOrgSlug: practice.slug,
        vendorChange: { from: oldVendor.slug, to: newVendor.slug },
        contactChange: { from: oldContact.slug, to: newContact.slug },
      })
      const serialized = JSON.stringify(row.details)
      for (const name of ['Audit Old Vendor', 'Audit New Vendor', 'Odd Old', 'Ned New']) {
        expect(serialized).not.toContain(name)
      }
    })

    it('QVR-178-API-13 records only the changed field when the slugs are re-sent', async () => {
      const { practice, principal: networkAdmin } = await networkWithChild('Audit Notes')
      const vendor = await makeVendor(practice, 'Audit Notes Vendor')
      const contact = await makeContact(practice, 'Nate', 'Notes')
      const contract = await makeContract(practice, vendor, contact)
      principal = networkAdmin

      const res = await request(app)
        .patch(`/api/vendor-contracts/${contract.slug}`)
        .send({ notes: 'renewal call', vendorSlug: vendor.slug, contactSlug: contact.slug })
      expect(res.status).toBe(200)
      const row = await oneAudit('VENDOR_CONTRACT_UPDATED', 'vendor_contract', contract.id)
      const details = row.details as Record<string, unknown>
      expect(details.changed).toEqual(['notes'])
      expect(details).not.toHaveProperty('vendorChange')
      expect(details).not.toHaveProperty('contactChange')
    })

    it('QVR-178-API-14 records a license contact change as slugs only', async () => {
      const { practice, principal: networkAdmin } = await networkWithChild('Audit License')
      const oldContact = await makeContact(practice, 'Lou', 'Old')
      const license = await makeLicense(practice, oldContact)
      const newContact = await makeContact(practice, 'Lia', 'New')
      principal = networkAdmin

      const res = await request(app)
        .patch(`/api/ops-licenses/${license.slug}`)
        .send({ contactSlug: newContact.slug })
      expect(res.status).toBe(200)
      const row = await oneAudit('OPS_LICENSE_UPDATED', 'ops_license', license.id)
      expect(row.details).toMatchObject({
        contactChange: { from: oldContact.slug, to: newContact.slug },
      })
      expect(JSON.stringify(row.details)).not.toMatch(/Lou Old|Lia New/)
    })
  })

  describe('record picker', () => {
    it('QVR-178-API-15 lists the child owner list with display fields only', async () => {
      const { network, practice, principal: networkAdmin } = await networkWithChild('Picker')
      const active = await makeVendor(practice, 'Picker Active')
      const dead = await makeVendor(practice, 'Picker Dead', true)
      const own = await makeVendor(network, 'Picker Network')
      const contact = await makeContact(practice, 'Pia', 'Picker', {
        title: 'Manager',
        email: 'pia@example.com',
      })
      principal = networkAdmin

      const res = await request(app).get(`${PICKER}?ownerPracticeSlug=${practice.slug}`)
      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({
        ownerOrgSlug: practice.slug,
        ownerName: practice.name,
        canCreateInline: false,
      })
      expect(res.body.vendors).toEqual([{ slug: active.slug, name: 'Picker Active' }])
      expect(res.body.contacts).toEqual([
        { slug: contact.slug, displayName: 'Pia Picker', title: 'Manager' },
      ])
      expect(slugs(res.body.vendors)).not.toContain(dead.slug)
      expect(slugs(res.body.vendors)).not.toContain(own.slug)
      expect(res.text).not.toContain('pia@example.com')
    })

    it('QVR-178-API-16 includes group rows and allows inline create for a group parent', async () => {
      const group = await makeOrg('Picker Group', networkType, { isPracticeGroup: true })
      const member = await makeOrg('Picker Member', practiceType)
      await linkPortfolio(group, member)
      const memberVendor = await makeVendor(member, 'Picker Member Vendor')
      const groupVendor = await makeVendor(group, 'Picker Group Vendor')
      principal = adminPrincipal((await makeUser(group)).id, group)

      const res = await request(app).get(`${PICKER}?ownerPracticeSlug=${member.slug}`)
      expect(res.status).toBe(200)
      expect(res.body.canCreateInline).toBe(true)
      expect(slugs(res.body.vendors).sort()).toEqual([memberVendor.slug, groupVendor.slug].sort())
    })

    it('QVR-178-API-17 lists a covered practice and the coverage network for a support service', async () => {
      const ss = await makeOrg('Picker SS', supportType)
      const network = await makeOrg('Picker SS Network', networkType)
      const practice = await makeOrg('Picker SS Practice', practiceType)
      await linkEdge(ss, network, supportService)
      await linkPortfolio(network, practice)
      const practiceVendor = await makeVendor(practice, 'Picker SS Practice Vendor')
      const networkVendor = await makeVendor(network, 'Picker SS Network Vendor')
      await makeVendor(ss, 'Picker SS Own Vendor')
      principal = adminPrincipal((await makeUser(ss)).id, ss)

      const forPractice = await request(app).get(`${PICKER}?ownerPracticeSlug=${practice.slug}`)
      expect(forPractice.status).toBe(200)
      expect(forPractice.body.canCreateInline).toBe(false)
      expect(slugs(forPractice.body.vendors)).toEqual([practiceVendor.slug])

      const networkWide = await request(app).get(`${PICKER}?networkWide=true`)
      expect(networkWide.status).toBe(200)
      expect(networkWide.body.ownerOrgSlug).toBe(network.slug)
      expect(slugs(networkWide.body.vendors)).toEqual([networkVendor.slug])
    })
  })

  describe('QVR-178-API-18 denial matrix', () => {
    /** A child practice with one contract and one license, each with practice-owned master data. */
    async function childRecords(label: string) {
      const network = await makeOrg(`${label} Network`, networkType)
      const practice = await makeOrg(`${label} Practice`, practiceType)
      await linkPortfolio(network, practice)
      const vendor = await makeVendor(practice, `${label} Vendor`)
      const contact = await makeContact(practice, 'Den', 'Ial')
      const contract = await makeContract(practice, vendor, contact)
      const license = await makeLicense(practice, contact)
      return { network, practice, vendor, contact, contract, license }
    }

    async function attempt(world: Awaited<ReturnType<typeof childRecords>>) {
      return {
        picker: await request(app).get(`${PICKER}?ownerPracticeSlug=${world.practice.slug}`),
        create: await request(app).post('/api/vendor-contracts').send({
          scope: 'practice',
          ownerPracticeSlug: world.practice.slug,
          vendorSlug: world.vendor.slug,
          contractType: 'rent',
        }),
        contractPatch: await request(app)
          .patch(`/api/vendor-contracts/${world.contract.slug}`)
          .send({ notes: 'denied', vendorSlug: world.vendor.slug }),
        licensePatch: await request(app)
          .patch(`/api/ops-licenses/${world.license.slug}`)
          .send({ notes: 'denied', contactSlug: world.contact.slug }),
      }
    }

    async function expectUnchanged(world: Awaited<ReturnType<typeof childRecords>>) {
      const contract = await AppDataSource.getRepository(VendorContract).findOneByOrFail({
        id: world.contract.id,
      })
      const license = await AppDataSource.getRepository(OpsLicense).findOneByOrFail({
        id: world.license.id,
      })
      expect([contract.notes ?? null, license.notes ?? null]).toEqual([null, null])
      expect(
        await AppDataSource.getRepository(VendorContract).count({
          where: { orgId: world.practice.id },
        }),
      ).toBe(1)
    }

    function statuses(r: Awaited<ReturnType<typeof attempt>>) {
      return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.status]))
    }

    function refusals(r: Awaited<ReturnType<typeof attempt>>) {
      return Object.fromEntries(
        Object.entries(r).map(([k, v]) => [k, [v.status, v.body.title, v.body.type]]),
      )
    }

    it('an outsider org gets 404 everywhere', async () => {
      const world = await childRecords('Deny Outsider')
      const outsider = await makeOrg('Deny Outsider Org', networkType)
      principal = adminPrincipal((await makeUser(outsider)).id, outsider)
      expect(statuses(await attempt(world))).toEqual({
        picker: 404,
        create: 404,
        contractPatch: 404,
        licensePatch: 404,
      })
      await expectUnchanged(world)
    })

    const crossOrgDenied = [403, 'Cross-organization access denied', '/problems/cross-org-denied']

    it('a read-only cross-org grant gets the cross-org 403 everywhere', async () => {
      // A non-admin network member reaches the child through a read-level portfolio edge,
      // the same fixture as documentCrossOrgWrite. allowOperationalWrite refuses it.
      const world = await childRecords('Deny Reader')
      const reader = await makeUser(world.network, false)
      principal = orgPrincipal(reader.id, world.network, false)
      expect(refusals(await attempt(world))).toEqual({
        picker: crossOrgDenied,
        create: crossOrgDenied,
        contractPatch: crossOrgDenied,
        licensePatch: crossOrgDenied,
      })
      await expectUnchanged(world)
    })

    it('a stakeholder of the practice gets not-found everywhere', async () => {
      // A stakeholder edge never puts the practice in the caller's ops scope, so
      // resolveOpsWriteTarget (picker, create) and the scoped record load (patches) 404.
      const world = await childRecords('Deny Stakeholder')
      const investor = await makeOrg('Deny Investor', investorType)
      await linkEdge(investor, world.practice, stakeholder)
      principal = adminPrincipal((await makeUser(investor)).id, investor)
      const practiceNotFound = [
        404,
        `Practice not found: ${world.practice.slug}`,
        '/problems/not-found',
      ]
      expect(refusals(await attempt(world))).toEqual({
        picker: practiceNotFound,
        create: practiceNotFound,
        contractPatch: [404, 'Vendor contract not found', '/problems/not-found'],
        licensePatch: [404, 'Ops license not found', '/problems/not-found'],
      })
      await expectUnchanged(world)
    })

    it('a caller with no non-clinical grant gets 403 everywhere', async () => {
      const world = await childRecords('Deny Nonclinical')
      principal = orgPrincipal((await makeUser(world.practice)).id, world.practice, true, {
        nonclinicalScope: { kind: 'none' },
      })
      expect(statuses(await attempt(world))).toEqual({
        picker: 403,
        create: 403,
        contractPatch: 403,
        licensePatch: 403,
      })
      await expectUnchanged(world)
    })

    it('a caller without the facilities feature is stopped by the route guard', async () => {
      const practice = await makeOrg('Deny Feature Practice', practiceType, {
        featureKeys: ['operational.equipment.manage'],
      })
      const vendor = await makeVendor(practice, 'Deny Feature Vendor')
      const contact = await makeContact(practice, 'Fea', 'Ture')
      const world = {
        network: practice,
        practice,
        vendor,
        contact,
        contract: await makeContract(practice, vendor, contact),
        license: await makeLicense(practice, contact),
      }
      principal = adminPrincipal((await makeUser(practice)).id, practice)
      expect((await request(app).get('/api/ops-scope/practices')).status).toBe(200)
      expect(statuses(await attempt(world))).toEqual({
        picker: 403,
        create: 403,
        contractPatch: 403,
        licensePatch: 403,
      })
      await expectUnchanged(world)
    })

    it('a unit-restricted caller may pick and create, but not patch a record outside its units', async () => {
      const practice = await makeOrg('Deny Units Practice', practiceType)
      const inside = await makeLocation(practice, 'Deny Units Inside')
      const outside = await makeLocation(practice, 'Deny Units Outside')
      const vendor = await makeVendor(practice, 'Deny Units Vendor')
      const contact = await makeContact(practice, 'Uni', 'Restricted')
      const contract = await makeContract(practice, vendor, contact)
      const license = await makeLicense(practice, contact)
      await AppDataSource.getRepository(VendorContractLocation).save({
        vendorContractId: contract.id,
        locationId: outside.id,
      })
      await AppDataSource.getRepository(OpsLicenseLocation).save({
        opsLicenseId: license.id,
        locationId: outside.id,
      })
      principal = orgPrincipal((await makeUser(practice, false)).id, practice, false, {
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [],
          operatingUnitSlugs: [],
          locationIds: [inside.id],
        },
      })

      expect((await request(app).get(`${PICKER}?ownerPracticeSlug=${practice.slug}`)).status).toBe(
        200,
      )
      const created = await request(app).post('/api/vendor-contracts').send({
        scope: 'location',
        ownerPracticeSlug: practice.slug,
        locationSlug: inside.slug,
        vendorSlug: vendor.slug,
        contractType: 'rent',
      })
      expect(created.status).toBe(201)
      const contractPatch = await request(app)
        .patch(`/api/vendor-contracts/${contract.slug}`)
        .send({ notes: 'denied', vendorSlug: vendor.slug })
      const licensePatch = await request(app)
        .patch(`/api/ops-licenses/${license.slug}`)
        .send({ notes: 'denied', contactSlug: contact.slug })
      expect([contractPatch.status, licensePatch.status]).toEqual([404, 404])
    })
  })

  describe('QVR-178-API-19 profile picker parity', () => {
    async function both(ownerPracticeSlug: string | null, contactSlug: string | null) {
      const query = ownerPracticeSlug == null ? '' : `?ownerPracticeSlug=${ownerPracticeSlug}`
      const picker = await request(app).get(`${PROFILE_PICKER}${query}`)
      const patch = await request(app)
        .patch('/api/org-profile')
        .send({
          ...(ownerPracticeSlug == null ? {} : { ownerPracticeSlug }),
          ...(contactSlug == null ? { notes: 'parity' } : { ownerContactSlug: contactSlug }),
        })
      return { picker, patch }
    }

    it('a network editing a child profile gets the child contacts and can save', async () => {
      const { practice, principal: networkAdmin } = await networkWithChild('Parity Child')
      const contact = await makeContact(practice, 'Par', 'Ity')
      principal = networkAdmin
      const { picker, patch } = await both(practice.slug, contact.slug)
      expect([picker.status, patch.status]).toEqual([200, 201])
      expect(slugs(picker.body.contacts)).toEqual([contact.slug])
    })

    it('a unit-restricted caller is refused the profile picker but not the record picker', async () => {
      const practice = await makeOrg('Parity Units', practiceType)
      const location = await makeLocation(practice, 'Parity Units Clinic')
      principal = orgPrincipal((await makeUser(practice, false)).id, practice, false, {
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [],
          operatingUnitSlugs: [],
          locationIds: [location.id],
        },
      })
      const { picker, patch } = await both(null, null)
      expect([picker.status, patch.status]).toEqual([403, 403])
      expect((await request(app).get(`${PICKER}?ownerPracticeSlug=${practice.slug}`)).status).toBe(
        200,
      )
    })

    it('a non-group network on its own profile gets 400 from both', async () => {
      const network: Org = await makeOrg('Parity Network', networkType)
      principal = adminPrincipal((await makeUser(network)).id, network)
      const { picker, patch } = await both(null, null)
      expect([picker.status, patch.status]).toEqual([400, 400])
    })

    it('a practice on its own profile gets its contacts and can save', async () => {
      const practice = await makeOrg('Parity Practice', practiceType)
      const contact = await makeContact(practice, 'Own', 'Practice')
      principal = adminPrincipal((await makeUser(practice)).id, practice)
      const { picker, patch } = await both(null, contact.slug)
      expect([picker.status, patch.status]).toEqual([200, 201])
      expect(picker.body.canCreateInline).toBe(true)
      expect(slugs(picker.body.contacts)).toEqual([contact.slug])
    })
  })
})
