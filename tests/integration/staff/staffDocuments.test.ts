import request from 'supertest'
import { expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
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
  setStaffFeatureGrant,
} from './staffTestHelpers'

describeDb('integration: staff document host type (QVR-152-API-04)', () => {
  it('supports license upload/confirm/list/get/download/patch/delete, rejects non-license types, isolates Practice A vs Practice B, omits from org-wide registry, and enforces departure, deactivation & unit scope', async () => {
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

    // Create a state license with a sentinel number so we can assert hostLabel & DOCUMENT_* audits never carry it
    const sentinelLicNum = 'SENTINEL-DOC-LIC-884422'
    await request(appA)
      .post(`/api/staff/${sharedProvider.slug}/licenses`)
      .send({
        state: 'TX',
        licenseType: 'audiologist',
        licenseNumber: sentinelLicNum,
        expiresOn: isoDateOffset(120),
        status: 'active',
      })
      .expect(201)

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

    // Practice A lists, gets, downloads, streams content, and patches the copy
    const listA = await request(appA)
      .get(`/api/documents?hostType=staff&hostSlug=${sharedProvider.slug}`)
      .expect(200)
    expect(listA.body).toHaveLength(1)
    expect(listA.body[0].slug).toBe(docASlug)
    expect(listA.body[0].hostLabel).toBe('Sam SharedDoc')
    expect(listA.body[0].hostLabel).not.toContain(sentinelLicNum)

    const getA = await request(appA).get(`/api/documents/${docASlug}`).expect(200)
    expect(getA.body.hostLabel).toBe('Sam SharedDoc')
    expect(getA.body.hostLabel).not.toContain(sentinelLicNum)
    await request(appA).get(`/api/documents/${docASlug}/download-url`).expect(200)
    await request(appA).get(`/api/documents/${docASlug}/content`).expect(200)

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

    // All DOCUMENT_* audit rows for mgrA contain no raw license number
    const docAudits = await AppDataSource.getRepository(AuditLog)
      .createQueryBuilder('a')
      .where('a.resourceType = :rt', { rt: 'document' })
      .andWhere('a.actorUserId = :uid', { uid: mgrA.id })
      .getMany()
    expect(docAudits.length).toBeGreaterThanOrEqual(3)
    for (const row of docAudits) {
      expect(JSON.stringify(row.details)).not.toContain(sentinelLicNum)
    }

    // Staff documents NEVER appear in org-wide registry (?scope=org or unfiltered)
    const orgWideA = await request(appA).get('/api/documents?scope=org').expect(200)
    expect(orgWideA.body.filter((d: { slug: string }) => d.slug === docASlug)).toHaveLength(0)

    // Practice B is isolated from Practice A's uploaded copy (empty list, 404 on get/download/content/patch/delete)
    const listB = await request(appB)
      .get(`/api/documents?hostType=staff&hostSlug=${sharedProvider.slug}`)
      .expect(200)
    expect(listB.body).toHaveLength(0)
    await request(appB).get(`/api/documents/${docASlug}`).expect(404)
    await request(appB).get(`/api/documents/${docASlug}/download-url`).expect(404)
    await request(appB).get(`/api/documents/${docASlug}/content`).expect(404)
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

    // View-only portfolio grant (Network org_user, non-admin, operational.staff.manage granted):
    // can list/get/download, but gets 403 cross-org-denied on upload, confirm, PATCH, and DELETE
    await setStaffFeatureGrant(network.id, 'org_user', true, 'operational.staff.manage')
    const netViewOnly = await makeStaffUser({
      org: network,
      firstName: 'Net',
      lastName: 'ViewOnly',
      isAdmin: false,
    })
    await seedNetworkStaffAssignment(netViewOnly.id, network.id, { allPractices: true })
    const appNetViewOnly = makeStaffApp(netViewOnly, network, {
      isAdmin: false,
      roleKeys: ['org_user'],
    })
    await request(appNetViewOnly)
      .get(`/api/documents?hostType=staff&hostSlug=${sharedProvider.slug}`)
      .expect(200)
    await request(appNetViewOnly).get(`/api/documents/${docASlug}`).expect(200)
    await request(appNetViewOnly).get(`/api/documents/${docASlug}/download-url`).expect(200)

    const voUpload = await request(appNetViewOnly)
      .post('/api/documents')
      .send({
        hostType: 'staff',
        hostSlug: sharedProvider.slug,
        documentType: 'license',
        title: 'ViewOnly Blocked',
        fileName: 'blocked.pdf',
        contentType: 'application/pdf',
        byteSize: 1024,
      })
      .expect(403)
    expect(voUpload.body.type).toContain('cross-org-denied')

    const voConfirm = await request(appNetViewOnly)
      .post(`/api/documents/${docBSlug}/confirm`)
      .send({})
      .expect(403)
    expect(voConfirm.body.type).toContain('cross-org-denied')

    const voPatch = await request(appNetViewOnly)
      .patch(`/api/documents/${docASlug}`)
      .send({ title: 'ViewOnly Edit' })
      .expect(403)
    expect(voPatch.body.type).toContain('cross-org-denied')

    const voDelete = await request(appNetViewOnly).delete(`/api/documents/${docASlug}`).expect(403)
    expect(voDelete.body.type).toContain('cross-org-denied')

    // Unit-scoped user at locA2 (provider is at locA1) cannot read or upload staff docs for this provider
    const unitWrongLoc = makeStaffApp(mgrA, practiceA, {
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [1],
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

    // Create a pending doc in Practice A before departure so confirm on a departed provider is also checked
    const pendingDocA = await request(appA)
      .post('/api/documents')
      .send({
        hostType: 'staff',
        hostSlug: sharedProvider.slug,
        documentType: 'license',
        title: 'Pending Before Departure',
        fileName: 'pending.pdf',
        contentType: 'application/pdf',
        byteSize: 1024,
      })
      .expect(201)
    const pendingDocASlug = pendingDocA.body.document.slug as string

    // Provider leaves Practice A -> Practice A gets 404 on get, download-url, content, confirm, PATCH, and DELETE
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: sharedProvider.id, orgId: practiceA.id },
      { deactivatedAt: new Date() },
    )
    await request(appA).get(`/api/documents/${docASlug}`).expect(404)
    await request(appA).get(`/api/documents/${docASlug}/download-url`).expect(404)
    await request(appA).get(`/api/documents/${docASlug}/content`).expect(404)
    await request(appA).post(`/api/documents/${pendingDocASlug}/confirm`).send({}).expect(404)
    await request(appA)
      .patch(`/api/documents/${docASlug}`)
      .send({ title: 'After Departure' })
      .expect(404)
    await request(appA).delete(`/api/documents/${docASlug}`).expect(404)

    // Practice B confirms its copy, then provider user is deactivated -> Practice B gets 404 on every doc route
    await request(appB).post(`/api/documents/${docBSlug}/confirm`).send({}).expect(200)
    await AppDataSource.getRepository(User).update(
      { id: sharedProvider.id },
      { deactivatedAt: new Date() },
    )
    await request(appB)
      .get(`/api/documents?hostType=staff&hostSlug=${sharedProvider.slug}`)
      .expect(404)
    await request(appB).get(`/api/documents/${docBSlug}`).expect(404)
    await request(appB).get(`/api/documents/${docBSlug}/download-url`).expect(404)
    await request(appB).get(`/api/documents/${docBSlug}/content`).expect(404)
    await request(appB)
      .patch(`/api/documents/${docBSlug}`)
      .send({ title: 'After Deactivate' })
      .expect(404)
    await request(appB).delete(`/api/documents/${docBSlug}`).expect(404)
  })

  it('allows a caller with ONLY operational.staff.manage (no facilities or equipment grants) to complete the full staff-document round trip', async () => {
    const practice = await makeStaffOrg('StaffOnlyDocPrac', PRACTICE_TYPE)
    await setStaffFeatureGrant(practice.id, 'practice_provider', true, 'operational.staff.manage')
    await setStaffFeatureGrant(
      practice.id,
      'practice_provider',
      false,
      'operational.facilities.manage',
    )
    await setStaffFeatureGrant(
      practice.id,
      'practice_provider',
      false,
      'operational.equipment.manage',
    )

    const staffOnlyCaller = await makeStaffUser({
      org: practice,
      firstName: 'StaffOnly',
      lastName: 'Caller',
      isAdmin: false,
      isProvider: true,
    })
    const targetProvider = await makeStaffUser({
      org: practice,
      firstName: 'Target',
      lastName: 'Clinician',
      isProvider: true,
    })

    const staffOnlyApp = makeStaffApp(staffOnlyCaller, practice, {
      isAdmin: false,
      roleKeys: ['practice_provider'],
    })

    const created = await request(staffOnlyApp)
      .post('/api/documents')
      .send({
        hostType: 'staff',
        hostSlug: targetProvider.slug,
        documentType: 'license',
        title: 'Staff-Only License Copy',
        fileName: 'staff-only.pdf',
        contentType: 'application/pdf',
        byteSize: 1024,
      })
      .expect(201)
    const docSlug = created.body.document.slug as string

    await request(staffOnlyApp).post(`/api/documents/${docSlug}/confirm`).send({}).expect(200)

    const listed = await request(staffOnlyApp)
      .get(`/api/documents?hostType=staff&hostSlug=${targetProvider.slug}`)
      .expect(200)
    expect(listed.body.map((d: { slug: string }) => d.slug)).toEqual([docSlug])

    await request(staffOnlyApp).get(`/api/documents/${docSlug}`).expect(200)
    await request(staffOnlyApp).get(`/api/documents/${docSlug}/download-url`).expect(200)
    await request(staffOnlyApp).get(`/api/documents/${docSlug}/content`).expect(200)

    const patched = await request(staffOnlyApp)
      .patch(`/api/documents/${docSlug}`)
      .send({ title: 'Staff-Only License Copy v2' })
      .expect(200)
    expect(patched.body.title).toBe('Staff-Only License Copy v2')

    await request(staffOnlyApp).delete(`/api/documents/${docSlug}`).expect(204)
  })
})
