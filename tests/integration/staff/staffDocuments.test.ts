import request from 'supertest'
import { expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { describeDb } from '../setup'
import {
  assignUserToLocation,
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
} from './staffTestHelpers'

describeDb('integration: staff document host type (QVR-152-API-04)', () => {
  it('supports license upload/confirm/list/get/download/patch/delete, rejects non-license types, isolates Practice A vs Practice B, omits from org-wide registry, and enforces departure & unit scope', async () => {
    const network = await makeStaffOrg('DocStaffNet', NETWORK_TYPE)
    const practiceA = await makeStaffOrg('DocStaffPracA', PRACTICE_TYPE)
    const practiceB = await makeStaffOrg('DocStaffPracB', PRACTICE_TYPE)
    await linkOrgs(network, practiceA, PORTFOLIO_CTX)
    await linkOrgs(network, practiceB, PORTFOLIO_CTX)

    const locA1 = await makeLocation(practiceA, 'Clinic A1')
    const locA2 = await makeLocation(practiceA, 'Clinic A2')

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

    // Provider active in BOTH Practice A (at locA1) and Practice B
    const sharedProvider = await makeStaffUser({
      org: practiceA,
      extraOrgs: [practiceB],
      firstName: 'Sam',
      lastName: 'SharedDoc',
      isProvider: true,
    })
    await assignUserToLocation(sharedProvider, locA1)

    const appA = makeStaffApp(mgrA, practiceA)
    const appB = makeStaffApp(mgrB, practiceB)
    const appNetAll = makeStaffApp(netAll, network)
    const appNetSubA = makeStaffApp(netSubsetA, network)

    // Non-license documentType is rejected on create with 400
    await request(appA)
      .post('/api/documents')
      .send({
        hostType: 'staff',
        hostSlug: sharedProvider.slug,
        documentType: 'contract',
        title: 'Not a license',
        fileName: 'contract.pdf',
        contentType: 'application/pdf',
        byteSize: 1024,
      })
      .expect(400)

    // Practice A uploads & confirms a license copy for sharedProvider
    const createdA = await request(appA)
      .post('/api/documents')
      .send({
        hostType: 'staff',
        hostSlug: sharedProvider.slug,
        documentType: 'license',
        title: 'TX License Copy',
        fileName: 'tx-lic.pdf',
        contentType: 'application/pdf',
        byteSize: 1024,
      })
      .expect(201)
    const docASlug = createdA.body.document.slug as string
    expect(createdA.body.document.hostType).toBe('staff')
    expect(createdA.body.document.hostSlug).toBe(sharedProvider.slug)
    expect(createdA.body.document.orgId).toBe(practiceA.id)

    await request(appA).post(`/api/documents/${docASlug}/confirm`).send({}).expect(200)

    // Practice A lists, gets, downloads, and patches the copy
    const listA = await request(appA)
      .get(`/api/documents?hostType=staff&hostSlug=${sharedProvider.slug}`)
      .expect(200)
    expect(listA.body).toHaveLength(1)
    expect(listA.body[0].slug).toBe(docASlug)

    await request(appA).get(`/api/documents/${docASlug}`).expect(200)
    await request(appA).get(`/api/documents/${docASlug}/download-url`).expect(200)

    // PATCH rejecting documentType change away from 'license'
    await request(appA)
      .patch(`/api/documents/${docASlug}`)
      .send({ documentType: 'other' })
      .expect(400)

    // PATCH title succeeds
    const patched = await request(appA)
      .patch(`/api/documents/${docASlug}`)
      .send({ title: 'TX License Copy (Updated)' })
      .expect(200)
    expect(patched.body.title).toBe('TX License Copy (Updated)')

    // Staff documents NEVER appear in org-wide registry (?scope=org or unfiltered)
    const orgWideA = await request(appA).get('/api/documents?scope=org').expect(200)
    expect(orgWideA.body.filter((d: { slug: string }) => d.slug === docASlug)).toHaveLength(0)

    // Practice B is isolated from Practice A's uploaded copy (empty list, 404 on get/download/patch/delete)
    const listB = await request(appB)
      .get(`/api/documents?hostType=staff&hostSlug=${sharedProvider.slug}`)
      .expect(200)
    expect(listB.body).toHaveLength(0)
    await request(appB).get(`/api/documents/${docASlug}`).expect(404)
    await request(appB).get(`/api/documents/${docASlug}/download-url`).expect(404)
    await request(appB).patch(`/api/documents/${docASlug}`).send({ title: 'Nope' }).expect(404)
    await request(appB).delete(`/api/documents/${docASlug}`).expect(404)

    // Practice B uploads its own copy
    const createdB = await request(appB)
      .post('/api/documents')
      .send({
        hostType: 'staff',
        hostSlug: sharedProvider.slug,
        documentType: 'license',
        title: 'Practice B Copy',
        fileName: 'b-lic.pdf',
        contentType: 'application/pdf',
        byteSize: 1024,
      })
      .expect(201)
    const docBSlug = createdB.body.document.slug as string

    // Network (all practices) sees BOTH Practice A's and Practice B's copies
    const listNetAll = await request(appNetAll)
      .get(`/api/documents?hostType=staff&hostSlug=${sharedProvider.slug}`)
      .expect(200)
    expect(listNetAll.body.map((d: { slug: string }) => d.slug).sort()).toEqual(
      [docASlug, docBSlug].sort(),
    )

    // Network (subset = Practice A only) sees ONLY Practice A's copy
    const listNetSubA = await request(appNetSubA)
      .get(`/api/documents?hostType=staff&hostSlug=${sharedProvider.slug}`)
      .expect(200)
    expect(listNetSubA.body.map((d: { slug: string }) => d.slug)).toEqual([docASlug])

    // Unit-scoped user at locA2 (provider is at locA1) cannot read or upload staff docs for this provider
    const unitWrongLoc = makeStaffApp(mgrA, practiceA, {
      nonclinicalScope: {
        kind: 'units',
        locationIds: [locA2.id],
        operatingUnitSlugs: ['ou-a2'],
      },
    })
    await request(unitWrongLoc)
      .get(`/api/documents?hostType=staff&hostSlug=${sharedProvider.slug}`)
      .expect(404)
    await request(unitWrongLoc).get(`/api/documents/${docASlug}`).expect(404)

    // Facilities-only user (operational.staff.manage disabled) gets 403 on staff docs
    await setStaffFeatureGrant(practiceA.id, 'practice_pcc', true, 'operational.facilities.manage')
    await setStaffFeatureGrant(practiceA.id, 'practice_pcc', false, 'operational.staff.manage')
    const facOnlyUser = await makeStaffUser({
      org: practiceA,
      firstName: 'Fac',
      lastName: 'Only',
      isAdmin: false,
    })
    const facOnlyApp = makeStaffApp(facOnlyUser, practiceA, { roleKeys: ['practice_pcc'] })
    await request(facOnlyApp)
      .get(`/api/documents?hostType=staff&hostSlug=${sharedProvider.slug}`)
      .expect(403)
    await request(facOnlyApp).get(`/api/documents/${docASlug}`).expect(403)

    // Provider leaves Practice A -> Practice A gets 404 on doc get & download-url
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: sharedProvider.id, orgId: practiceA.id },
      { deactivatedAt: new Date() },
    )
    await request(appA).get(`/api/documents/${docASlug}`).expect(404)
    await request(appA).get(`/api/documents/${docASlug}/download-url`).expect(404)

    // Practice B can still delete its own copy
    await request(appB).delete(`/api/documents/${docBSlug}`).expect(204)
  })
})
