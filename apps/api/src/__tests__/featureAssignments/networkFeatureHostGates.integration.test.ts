import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
  EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { Document } from '../../entities/Document'
import { Equipment } from '../../entities/Equipment'
import { ExternalCredential } from '../../entities/ExternalCredential'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import {
  IWMS_NETWORK_ASSIGNED_FLIP_ACTOR,
  IwmsNetworkAssignedFlip1745645100141,
} from '../../migrations/1745645100141-IwmsNetworkAssignedFlip'
import {
  createOrgWithMaterializedGrants,
  saveTestMembership,
  saveTestUser,
  type SessionState,
} from '../helpers/practiceGroupTestFixtures'
import {
  AUD_PRACTICE_TYPE,
  linkPortfolio,
  makeTestApp,
  NETWORK_TYPE,
  seedLocation,
  seedNetworkFixture,
} from './networkFeatureAssignmentsTestHarness'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

/**
 * QVR-176 integration coverage (part 2 of 3):
 * - AC7: practices & practice groups unaffected by networkAssigned
 * - AC8: host gates for documents & external credentials, R7 flip migration zero backfill + counts-only audit
 * - Must-Fix #1: per-host-type per-practice check (mixed facilities [A,B] + equipment [all] cannot read
 *                location-hosted doc/credential at practice C, and selected-practices gets 403 on Network-org host)
 */
describeOrSkip('QVR-176 host gates, mixed-scope practice isolation & R7 flip (AC7–AC8)', () => {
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

  it('AC7 & AC8: practices/practice groups unaffected, host gates enforced, and R7 flip migration records counts only', async () => {
    const f = await seedNetworkFixture()

    // AC7: Practice and Practice Group users keep facilities access with zero assignment rows
    const pg = await createOrgWithMaterializedGrants(`QVR176 AC7 PG ${f.tag}`, NETWORK_TYPE, true)
    const pgAdmin = await saveTestUser(pg, { isAdmin: true, isProvider: false, prefix: 'ac7pg' })
    await saveTestMembership(pgAdmin.id, pg.id, { isAdmin: true, isProvider: false })
    const pgPractice = await createOrgWithMaterializedGrants(
      `QVR176 AC7 PG Pr ${f.tag}`,
      AUD_PRACTICE_TYPE,
      false,
    )
    await linkPortfolio(pg, pgPractice)
    const pgLoc = await seedLocation(pgPractice, `PG Loc ${f.tag}`)

    const prAdmin = await saveTestUser(f.practiceA, {
      isAdmin: true,
      isProvider: false,
      prefix: 'ac7pr',
    })
    await saveTestMembership(prAdmin.id, f.practiceA.id, { isAdmin: true, isProvider: false })

    let current: SessionState | undefined = { userId: pgAdmin.id }
    const app = makeTestApp(() => current)
    const pgLocsRes = await request(app).get('/api/locations')
    expect(pgLocsRes.status).toBe(200)
    expect((pgLocsRes.body as Array<{ slug: string }>).map((l) => l.slug)).toContain(pgLoc.slug)

    current = { userId: prAdmin.id }
    expect((await request(app).get('/api/locations')).status).toBe(200)
    // Should-Fix #10: practice admin with org-admin.locations.manage can also read /api/location-tags
    expect((await request(app).get('/api/location-tags')).status).toBe(200)

    // Seed equipment, location-hosted doc/cred, and equipment-hosted doc at practice A
    const eq = await AppDataSource.getRepository(Equipment).save(
      AppDataSource.getRepository(Equipment).create({
        orgId: f.practiceA.id,
        category: 1,
        equipmentType: 1,
        deactivatedAt: null,
      }),
    )
    const locDoc = await AppDataSource.getRepository(Document).save(
      AppDataSource.getRepository(Document).create({
        orgId: f.practiceA.id,
        hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code,
        hostId: f.locA.id,
        documentType: DOCUMENT_TYPE_BY_KEY.get('contract')!.code,
        title: `Lease ${f.tag}`,
        fileName: 'lease.pdf',
        contentType: 'application/pdf',
        byteSize: '12',
        status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
        storageKey: `test/${f.tag}/lease.pdf`,
        deactivatedAt: null,
      }),
    )
    const eqDoc = await AppDataSource.getRepository(Document).save(
      AppDataSource.getRepository(Document).create({
        orgId: f.practiceA.id,
        hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('equipment')!.code,
        hostId: eq.id,
        documentType: DOCUMENT_TYPE_BY_KEY.get('manual')!.code,
        title: `Manual ${f.tag}`,
        fileName: 'manual.pdf',
        contentType: 'application/pdf',
        byteSize: '12',
        status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
        storageKey: `test/${f.tag}/manual.pdf`,
        deactivatedAt: null,
      }),
    )
    const locCred = await AppDataSource.getRepository(ExternalCredential).save(
      AppDataSource.getRepository(ExternalCredential).create({
        orgId: f.practiceA.id,
        hostType: EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('location')!.code,
        hostId: f.locA.id,
        label: `Alarm ${f.tag}`,
        passwordCiphertext: 'enc:secret',
        passwordPreview: '••••',
        deactivatedAt: null,
      }),
    )

    // Assign ONLY equipment to admin2 (NOT facilities)
    current = { userId: f.admin1.id }
    const assignEq = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.equipment.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(assignEq.status).toBe(201)

    current = { userId: f.admin2.id }
    expect((await request(app).get(`/api/documents/${locDoc.slug}`)).status).toBe(403)
    const listEqDocs = await request(app)
      .get(`/api/documents?hostType=equipment&hostSlug=${eq.slug}`)
      .set('X-Org-Context', f.practiceA.slug)
    expect(listEqDocs.status).toBe(200)
    expect((listEqDocs.body as Array<{ slug: string }>).map((d) => d.slug)).toContain(eqDoc.slug)

    const revealLocCred = await request(app).post(
      `/api/external-credentials/${locCred.slug}/reveal`,
    )
    expect(revealLocCred.status).toBe(403)
    expect(revealLocCred.body.reason).toBe('not-assigned')

    // Assign ONLY facilities (not equipment) to admin1 -> org-wide list omits eqDoc
    current = { userId: f.operator.id }
    const assignFacToAdmin1 = await request(app)
      .post(`/api/users/${f.admin1.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(assignFacToAdmin1.status).toBe(201)
    current = { userId: f.admin1.id }
    const listOrgDocs = await request(app)
      .get('/api/documents')
      .set('X-Org-Context', f.practiceA.slug)
    expect(listOrgDocs.status).toBe(200)
    const orgDocSlugs = (listOrgDocs.body as Array<{ slug: string }>).map((d) => d.slug)
    expect(orgDocSlugs).toContain(locDoc.slug)
    expect(orgDocSlugs).not.toContain(eqDoc.slug)

    // AC8: Execute flip migration directly in a QueryRunner -> zero assignments created, counts-only summary
    const beforeCount = await AppDataSource.getRepository(UserFeatureAssignment).count()
    const qr = AppDataSource.createQueryRunner()
    try {
      await new IwmsNetworkAssignedFlip1745645100141().up(qr)
    } finally {
      await qr.release()
    }
    expect(await AppDataSource.getRepository(UserFeatureAssignment).count()).toBe(beforeCount)

    const summaryRow = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'IWMS_NETWORK_ASSIGNED_FLIP' },
      order: { id: 'DESC' },
    })
    expect(summaryRow).not.toBeNull()
    expect(summaryRow!.actorUserId).toBeNull()
    expect(summaryRow!.details).toMatchObject({
      systemActor: IWMS_NETWORK_ASSIGNED_FLIP_ACTOR,
      flippedKeys: ['operational.facilities.manage', 'operational.equipment.manage'],
    })
    expect(Number(summaryRow!.details?.distinctMembershipsLost)).toBeGreaterThanOrEqual(1)
    expect(JSON.stringify(summaryRow!.details)).not.toContain(f.admin1.slug)
    expect(JSON.stringify(summaryRow!.details)).not.toContain(f.admin1.email)
  })

  it('Must-Fix #1 (security): mixed facilities [A,B] + equipment [all] cannot access location-hosted doc/credential at C, and selected-practices gets 403 on Network-org host', async () => {
    const f = await seedNetworkFixture()
    let current: SessionState | undefined = { userId: f.admin1.id }
    const app = makeTestApp(() => current)

    // Jane (admin2): facilities for [A, B], equipment for ALL practices
    expect(
      (
        await request(app)
          .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
          .send({
            featureKey: 'operational.facilities.manage',
            practices: [f.practiceA.slug, f.practiceB.slug],
            reasonCode: 'role_responsibility',
          })
      ).status,
    ).toBe(201)
    expect(
      (
        await request(app)
          .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
          .send({
            featureKey: 'operational.equipment.manage',
            practices: 'all',
            reasonCode: 'role_responsibility',
          })
      ).status,
    ).toBe(201)

    const eqC = await AppDataSource.getRepository(Equipment).save(
      AppDataSource.getRepository(Equipment).create({
        orgId: f.practiceC.id,
        category: 1,
        equipmentType: 1,
        deactivatedAt: null,
      }),
    )
    const locDocA = await AppDataSource.getRepository(Document).save(
      AppDataSource.getRepository(Document).create({
        orgId: f.practiceA.id,
        hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code,
        hostId: f.locA.id,
        documentType: DOCUMENT_TYPE_BY_KEY.get('contract')!.code,
        title: `Lease A ${f.tag}`,
        fileName: 'lease-a.pdf',
        contentType: 'application/pdf',
        byteSize: '12',
        status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
        storageKey: `test/${f.tag}/lease-a.pdf`,
        deactivatedAt: null,
      }),
    )
    const locDocC = await AppDataSource.getRepository(Document).save(
      AppDataSource.getRepository(Document).create({
        orgId: f.practiceC.id,
        hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code,
        hostId: f.locC.id,
        documentType: DOCUMENT_TYPE_BY_KEY.get('contract')!.code,
        title: `Lease C ${f.tag}`,
        fileName: 'lease-c.pdf',
        contentType: 'application/pdf',
        byteSize: '12',
        status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
        storageKey: `test/${f.tag}/lease-c.pdf`,
        deactivatedAt: null,
      }),
    )
    const eqDocC = await AppDataSource.getRepository(Document).save(
      AppDataSource.getRepository(Document).create({
        orgId: f.practiceC.id,
        hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('equipment')!.code,
        hostId: eqC.id,
        documentType: DOCUMENT_TYPE_BY_KEY.get('manual')!.code,
        title: `Manual C ${f.tag}`,
        fileName: 'manual-c.pdf',
        contentType: 'application/pdf',
        byteSize: '12',
        status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
        storageKey: `test/${f.tag}/manual-c.pdf`,
        deactivatedAt: null,
      }),
    )
    const netOrgDoc = await AppDataSource.getRepository(Document).save(
      AppDataSource.getRepository(Document).create({
        orgId: f.net.id,
        hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('org')!.code,
        hostId: f.net.id,
        documentType: DOCUMENT_TYPE_BY_KEY.get('other')!.code,
        title: `Network Policy ${f.tag}`,
        fileName: 'policy.pdf',
        contentType: 'application/pdf',
        byteSize: '12',
        status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
        storageKey: `test/${f.tag}/policy.pdf`,
        deactivatedAt: null,
      }),
    )

    const locCredC = await AppDataSource.getRepository(ExternalCredential).save(
      AppDataSource.getRepository(ExternalCredential).create({
        orgId: f.practiceC.id,
        hostType: EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('location')!.code,
        hostId: f.locC.id,
        label: `Alarm C ${f.tag}`,
        passwordCiphertext: 'enc:secret-c',
        passwordPreview: '••••',
        deactivatedAt: null,
      }),
    )
    const eqCredC = await AppDataSource.getRepository(ExternalCredential).save(
      AppDataSource.getRepository(ExternalCredential).create({
        orgId: f.practiceC.id,
        hostType: EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('equipment')!.code,
        hostId: eqC.id,
        label: `Calibrator C ${f.tag}`,
        passwordCiphertext: 'enc:secret-eq-c',
        passwordPreview: '••••',
        deactivatedAt: null,
      }),
    )
    const netOrgCred = await AppDataSource.getRepository(ExternalCredential).save(
      AppDataSource.getRepository(ExternalCredential).create({
        orgId: f.net.id,
        hostType: EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('org')!.code,
        hostId: f.net.id,
        label: `Network Portal ${f.tag}`,
        passwordCiphertext: 'enc:secret-net',
        passwordPreview: '••••',
        deactivatedAt: null,
      }),
    )

    current = { userId: f.admin2.id }

    // Location-hosted doc at practice A is allowed; at practice C returns 404 (NOT leaking via equipment=all!)
    expect((await request(app).get(`/api/documents/${locDocA.slug}`)).status).toBe(200)
    expect((await request(app).get(`/api/documents/${locDocC.slug}`)).status).toBe(404)
    // Equipment-hosted doc at practice C IS allowed because equipment is all-practices
    expect((await request(app).get(`/api/documents/${eqDocC.slug}`)).status).toBe(200)
    // Network-org-hosted doc under selected-practices facilities assignment returns 403
    expect((await request(app).get(`/api/documents/${netOrgDoc.slug}`)).status).toBe(403)

    // Network-level list omits netOrgDoc (requires allPractices); scope=org on Network returns 403
    const netDocs = await request(app).get('/api/documents')
    expect(netDocs.status).toBe(200)
    expect((netDocs.body as Array<{ slug: string }>).map((d) => d.slug)).not.toContain(
      netOrgDoc.slug,
    )
    expect((await request(app).get('/api/documents?scope=org')).status).toBe(403)

    // Host-scoped document lists enforce each host type's own assignment (not union):
    // location at A -> 200 [locDocA], location at C -> 404 (network ctx) / 403 (X-Org-Context C),
    // equipment at C -> 200 [eqDocC]
    const locADocs = await request(app)
      .get(`/api/documents?hostType=location&hostSlug=${f.locA.slug}`)
      .set('X-Org-Context', f.practiceA.slug)
    expect(locADocs.status).toBe(200)
    expect((locADocs.body as Array<{ slug: string }>).map((d) => d.slug)).toContain(locDocA.slug)

    const locCDocs = await request(app).get(
      `/api/documents?hostType=location&hostSlug=${f.locC.slug}`,
    )
    expect(locCDocs.status).toBe(404)

    const locCDocsSwitched = await request(app)
      .get(`/api/documents?hostType=location&hostSlug=${f.locC.slug}`)
      .set('X-Org-Context', f.practiceC.slug)
    expect(locCDocsSwitched.status).toBe(403)

    const eqCDocs = await request(app)
      .get(`/api/documents?hostType=equipment&hostSlug=${eqC.slug}`)
      .set('X-Org-Context', f.practiceC.slug)
    expect(eqCDocs.status).toBe(200)
    expect((eqCDocs.body as Array<{ slug: string }>).map((d) => d.slug)).toContain(eqDocC.slug)

    // External credentials: location-hosted at C -> 404, equipment-hosted at C -> 200, Network-org -> 403
    expect(
      (await request(app).post(`/api/external-credentials/${locCredC.slug}/reveal`)).status,
    ).toBe(404)
    expect(
      (await request(app).post(`/api/external-credentials/${eqCredC.slug}/reveal`)).status,
    ).toBe(200)
    const revealNetCred = await request(app).post(
      `/api/external-credentials/${netOrgCred.slug}/reveal`,
    )
    expect(revealNetCred.status).toBe(403)
    expect(revealNetCred.body.reason).toBe('practice-not-assigned')

    // External credentials list includes eqCredC, omits locCredC and netOrgCred
    const allCreds = await request(app).get('/api/external-credentials')
    expect(allCreds.status).toBe(200)
    const credSlugs = (allCreds.body as Array<{ slug: string }>).map((c) => c.slug)
    expect(credSlugs).toContain(eqCredC.slug)
    expect(credSlugs).not.toContain(locCredC.slug)
    expect(credSlugs).not.toContain(netOrgCred.slug)
  })

  it('AC12 / R7 flip parity: post-flip R9a not-assigned role-eligible counts match IWMS_NETWORK_ASSIGNED_FLIP summary delta exactly', async () => {
    const runFlipAndReadSummary = async () => {
      const qr = AppDataSource.createQueryRunner()
      try {
        await new IwmsNetworkAssignedFlip1745645100141().up(qr)
      } finally {
        await qr.release()
      }
      const row = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'IWMS_NETWORK_ASSIGNED_FLIP' },
        order: { id: 'DESC' },
      })
      expect(row).not.toBeNull()
      const lostByKey = (row!.details?.membershipsLostByKey ?? {}) as Record<string, number>
      return {
        facilities: Number(lostByKey['operational.facilities.manage'] ?? 0),
        equipment: Number(lostByKey['operational.equipment.manage'] ?? 0),
        distinct: Number(row!.details?.distinctMembershipsLost ?? 0),
      }
    }

    // Baseline before adding a fresh regular Network
    const before = await runFlipAndReadSummary()

    // Seed a fresh regular Network with 2 role-eligible org_admins (admin1, admin2) and 1 org_user (staff, ineligible by default)
    const f = await seedNetworkFixture()
    const current: SessionState = { userId: f.admin1.id }
    const app = makeTestApp(() => current)

    // Assign facilities (not equipment) to admin2 -> in this Network:
    //   facilities not-assigned = 1 (admin1 only)
    //   equipment  not-assigned = 2 (admin1, admin2)
    //   distinct   not-assigned = 2 (admin1, admin2)
    expect(
      (
        await request(app)
          .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
          .send({
            featureKey: 'operational.facilities.manage',
            practices: 'all',
            reasonCode: 'role_responsibility',
          })
      ).status,
    ).toBe(201)

    // Pull post-flip R9a access for every member of this Network (per Combined Release Runbook step 2)
    const members = [f.admin1, f.admin2, f.staff]
    let r9aNotAssignedFacilities = 0
    let r9aNotAssignedEquipment = 0
    const r9aDistinctUsers = new Set<string>()

    for (const u of members) {
      const accessRes = await request(app).get(`/api/users/${u.slug}/access?orgSlug=${f.net.slug}`)
      expect(accessRes.status).toBe(200)
      const hat = (
        accessRes.body.hats as Array<{
          features: Array<{ featureKey: string; granted: boolean; reason?: string }>
        }>
      )[0]!
      const fac = hat.features.find((feat) => feat.featureKey === 'operational.facilities.manage')
      const eq = hat.features.find((feat) => feat.featureKey === 'operational.equipment.manage')
      if (fac != null && !fac.granted && fac.reason === 'not-assigned') {
        r9aNotAssignedFacilities += 1
        r9aDistinctUsers.add(u.slug)
      }
      if (eq != null && !eq.granted && eq.reason === 'not-assigned') {
        r9aNotAssignedEquipment += 1
        r9aDistinctUsers.add(u.slug)
      }
    }

    expect(r9aNotAssignedFacilities).toBeGreaterThanOrEqual(1)
    expect(r9aNotAssignedEquipment).toBeGreaterThanOrEqual(2)
    expect(r9aDistinctUsers.size).toBeGreaterThanOrEqual(2)

    const after = await runFlipAndReadSummary()
    expect(after.facilities - before.facilities).toBe(r9aNotAssignedFacilities)
    expect(after.equipment - before.equipment).toBe(r9aNotAssignedEquipment)
    expect(after.distinct - before.distinct).toBe(r9aDistinctUsers.size)
  })
})
