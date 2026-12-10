import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { ExternalCredential } from '../../entities/ExternalCredential'
import type { Location } from '../../entities/Location'
import type { Org } from '../../entities/Org'
import type { User } from '../../entities/User'
import type { Vendor } from '../../entities/Vendor'
import { setAuditContextModeForTests } from '../../middleware/auditContext'
import {
  NETWORK_TYPE,
  PLATFORM_TYPE,
  PORTFOLIO_CTX,
  PRACTICE_TYPE,
  STAKEHOLDER_CTX,
  SUPPORT_SERVICE_CTX,
  SUPPORT_TYPE,
  auditRowsForCredential,
  buildRevealTestApp,
  createRevealSpyCrypto,
  createTestLocation,
  createTestOrg,
  createTestUnit,
  createTestUser,
  createTestVendor,
  latestAuditId,
  linkOrgs,
  seedCredentialWithRotation,
  type RevealSpyCrypto,
} from './externalCredentialRevealFixtures'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const PARENT_SECRET = 'SynParentPass99!'
const MEMBER_SECRET = 'SynMemberPass88!'
const NET_SECRET = 'SynNetwrkPass77!'
const LOC_SECRET = 'SynLocatnPass66!'
const REVEAL_FORBIDDEN_DETAIL =
  'Only the owning organization or an organization above it can reveal this credential.'

function assertCleanAuditDetails(row: AuditLog, forbiddenSubstrings: string[]): void {
  const serialized = JSON.stringify(row.details)
  for (const forbidden of forbiddenSubstrings) {
    expect(serialized).not.toContain(forbidden)
  }
  expect(row.details).not.toHaveProperty('label')
  expect(row.details).not.toHaveProperty('effectiveOrgId')
  expect(row.details).not.toHaveProperty('actingOrgId')
  expect(row.details).not.toHaveProperty('homeOrgId')
}

describeOrSkip('QVR-203 external credential reveal (set QUIVER_INTEGRATION_DB=1)', () => {
  let openedConnection = false
  let crypto: RevealSpyCrypto

  let platform: Org
  let parentPg: Org
  let member: Org
  let supportService: Org
  let coverageNet: Org
  let coveragePractice: Org
  let regNet: Org
  let regMember: Org
  let stranger: Org

  let operatorUser: User
  let parentAdmin: User
  let parentReader: User
  let memberAdmin: User
  let regMemberAdmin: User
  let ssAdmin: User
  let ssReader: User
  let regNetReader: User
  let strangerAdmin: User

  let parentVendor: Vendor
  let memberVendor: Vendor
  let regMemberVendor: Vendor
  let coverageNetVendor: Vendor
  let coveragePracticeVendor: Vendor
  let memberLocation: Location
  let parentLocation: Location

  let parentCred: ExternalCredential
  let memberCred: ExternalCredential
  let regMemberCred: ExternalCredential
  let coverageNetCred: ExternalCredential
  let coveragePracticeCred: ExternalCredential
  let memberLocCred: ExternalCredential
  let parentLocCred: ExternalCredential

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
      await AppDataSource.runMigrations()
      openedConnection = true
    }
    crypto = createRevealSpyCrypto()

    platform = await createTestOrg('QVR203 Platform', PLATFORM_TYPE)
    parentPg = await createTestOrg('QVR203 Parent PG', NETWORK_TYPE, { isPracticeGroup: true })
    member = await createTestOrg('QVR203 Member Practice', PRACTICE_TYPE)
    supportService = await createTestOrg('QVR203 Support Service', SUPPORT_TYPE)
    coverageNet = await createTestOrg('QVR203 Coverage Net', NETWORK_TYPE)
    coveragePractice = await createTestOrg('QVR203 Coverage Practice', PRACTICE_TYPE)
    regNet = await createTestOrg('QVR203 Regular Net', NETWORK_TYPE)
    regMember = await createTestOrg('QVR203 Regular Member Practice', PRACTICE_TYPE)
    stranger = await createTestOrg('QVR203 Stranger Practice', PRACTICE_TYPE)

    await linkOrgs(parentPg, member, PORTFOLIO_CTX)
    await linkOrgs(supportService, coverageNet, SUPPORT_SERVICE_CTX)
    await linkOrgs(coverageNet, coveragePractice, PORTFOLIO_CTX)
    await linkOrgs(regNet, regMember, PORTFOLIO_CTX)

    operatorUser = await createTestUser(platform, true)
    parentAdmin = await createTestUser(parentPg, true)
    parentReader = await createTestUser(parentPg, false)
    memberAdmin = await createTestUser(member, true)
    regMemberAdmin = await createTestUser(regMember, true)
    ssAdmin = await createTestUser(supportService, true)
    ssReader = await createTestUser(supportService, false)
    regNetReader = await createTestUser(regNet, false)
    strangerAdmin = await createTestUser(stranger, true)

    parentVendor = await createTestVendor(parentPg, 'Parent Shared Vendor')
    memberVendor = await createTestVendor(member, 'Member Own Vendor')
    regMemberVendor = await createTestVendor(regMember, 'Regular Member Vendor')
    coverageNetVendor = await createTestVendor(coverageNet, 'Coverage Net Vendor')
    coveragePracticeVendor = await createTestVendor(coveragePractice, 'Coverage Practice Vendor')
    memberLocation = await createTestLocation(member, 'Member Main Clinic')
    parentLocation = await createTestLocation(parentPg, 'Parent HQ Office')

    parentCred = await seedCredentialWithRotation({
      org: parentPg,
      hostType: 'vendor',
      hostId: parentVendor.id,
      label: 'Parent Secret Label',
      username: 'parent-portal-user',
      plaintextPassword: PARENT_SECRET,
      rotatedByUserId: parentAdmin.id,
      notes: 'Parent private note',
    })
    memberCred = await seedCredentialWithRotation({
      org: member,
      hostType: 'vendor',
      hostId: memberVendor.id,
      label: 'Member Secret Label',
      username: 'member-portal-user',
      plaintextPassword: MEMBER_SECRET,
      rotatedByUserId: memberAdmin.id,
      notes: 'Member private note',
    })
    regMemberCred = await seedCredentialWithRotation({
      org: regMember,
      hostType: 'vendor',
      hostId: regMemberVendor.id,
      label: 'Regular Member Secret Label',
      username: 'reg-member-user',
      plaintextPassword: MEMBER_SECRET,
      rotatedByUserId: regMemberAdmin.id,
    })
    coverageNetCred = await seedCredentialWithRotation({
      org: coverageNet,
      hostType: 'vendor',
      hostId: coverageNetVendor.id,
      label: 'Coverage Net Label',
      username: 'cov-net-user',
      plaintextPassword: NET_SECRET,
      rotatedByUserId: ssAdmin.id,
    })
    coveragePracticeCred = await seedCredentialWithRotation({
      org: coveragePractice,
      hostType: 'vendor',
      hostId: coveragePracticeVendor.id,
      label: 'Coverage Practice Label',
      username: 'cov-prac-user',
      plaintextPassword: MEMBER_SECRET,
      rotatedByUserId: ssAdmin.id,
    })
    memberLocCred = await seedCredentialWithRotation({
      org: member,
      hostType: 'location',
      hostId: memberLocation.id,
      label: 'Member Clinic Portal',
      username: 'clinic-user',
      plaintextPassword: LOC_SECRET,
      rotatedByUserId: memberAdmin.id,
    })
    parentLocCred = await seedCredentialWithRotation({
      org: parentPg,
      hostType: 'location',
      hostId: parentLocation.id,
      label: 'Parent HQ Portal',
      username: 'hq-user',
      plaintextPassword: LOC_SECRET,
      rotatedByUserId: parentAdmin.id,
    })
  })

  afterEach(() => {
    setAuditContextModeForTests('present')
    crypto.reset()
  })

  afterAll(async () => {
    setAuditContextModeForTests('present')
    if (openedConnection && AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('QVR-203-AC1 + QVR-203-X2: downward reveal succeeds for parent admin and support-service admin with clean audit', async () => {
    const since = await latestAuditId()

    const parentRes = await request(buildRevealTestApp(parentAdmin, parentPg, crypto))
      .post(`/api/external-credentials/${memberCred.slug}/reveal`)
      .expect(200)
    expect(parentRes.headers['cache-control']).toBe('no-store')
    expect(parentRes.body).toEqual({ username: 'member-portal-user', password: MEMBER_SECRET })

    const ssNetRes = await request(buildRevealTestApp(ssAdmin, supportService, crypto))
      .post(`/api/external-credentials/${coverageNetCred.slug}/reveal`)
      .expect(200)
    expect(ssNetRes.headers['cache-control']).toBe('no-store')
    expect(ssNetRes.body).toEqual({ username: 'cov-net-user', password: NET_SECRET })

    const ssPracRes = await request(buildRevealTestApp(ssAdmin, supportService, crypto))
      .post(`/api/external-credentials/${coveragePracticeCred.slug}/reveal`)
      .expect(200)
    expect(ssPracRes.body).toEqual({ username: 'cov-prac-user', password: MEMBER_SECRET })

    const memberAudit = await auditRowsForCredential(memberCred.id, since)
    expect(memberAudit).toHaveLength(1)
    expect(memberAudit[0]).toMatchObject({
      action: 'EXTERNAL_CREDENTIAL_REVEALED',
      actorUserId: parentAdmin.id,
      actorOrgId: parentPg.id,
      effectiveOrgId: parentPg.id,
      actingAsUserId: null,
      details: {
        slug: memberCred.slug,
        hostType: 'vendor',
        hostId: memberVendor.id,
        hostSlug: memberVendor.slug,
        owningOrgId: member.id,
        direction: 'down',
      },
    })
    assertCleanAuditDetails(memberAudit[0]!, [
      MEMBER_SECRET,
      memberCred.passwordPreview,
      'member-portal-user',
      'Member Secret Label',
      'Member private note',
    ])
  })

  it('QVR-203-AC2 + QVR-203-X2: upward reveal by member practice is refused 403 before decrypt with denied audit row', async () => {
    const since = await latestAuditId()
    const res = await request(buildRevealTestApp(memberAdmin, member, crypto))
      .post(`/api/external-credentials/${parentCred.slug}/reveal`)
      .expect(403)

    expect(res.body).toMatchObject({
      type: '/problems/forbidden',
      status: 403,
      detail: REVEAL_FORBIDDEN_DETAIL,
    })
    expect(JSON.stringify(res.body)).not.toContain(PARENT_SECRET)
    expect(crypto.decrypt).not.toHaveBeenCalled()

    const rows = await auditRowsForCredential(parentCred.id, since)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      action: 'EXTERNAL_CREDENTIAL_REVEAL_DENIED',
      actorUserId: memberAdmin.id,
      actorOrgId: member.id,
      effectiveOrgId: member.id,
      actingAsUserId: null,
      details: {
        slug: parentCred.slug,
        hostType: 'vendor',
        hostId: parentVendor.id,
        owningOrgId: parentPg.id,
        reason: 'owning_org',
      },
    })
    assertCleanAuditDetails(rows[0]!, [
      PARENT_SECRET,
      parentCred.passwordPreview,
      'parent-portal-user',
      'Parent Secret Label',
      'Parent private note',
    ])
  })

  it('QVR-203-AC3: own-org vendor reveal returns 200 with no-store and direction self', async () => {
    const since = await latestAuditId()
    const res = await request(buildRevealTestApp(parentAdmin, parentPg, crypto))
      .post(`/api/external-credentials/${parentCred.slug}/reveal`)
      .expect(200)

    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body).toEqual({ username: 'parent-portal-user', password: PARENT_SECRET })
    const rows = await auditRowsForCredential(parentCred.id, since)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      action: 'EXTERNAL_CREDENTIAL_REVEALED',
      actorOrgId: parentPg.id,
      effectiveOrgId: parentPg.id,
      details: { owningOrgId: parentPg.id, direction: 'self' },
    })
  })

  it('QVR-203-AC4: member X-Org-Context switch bypass to parent slug or unknown slug is refused 403', async () => {
    const since = await latestAuditId()
    const app = buildRevealTestApp(memberAdmin, member, crypto)

    const parentSwitch = await request(app)
      .post(`/api/external-credentials/${parentCred.slug}/reveal`)
      .set('X-Org-Context', parentPg.slug)
      .expect(403)
    expect(parentSwitch.body).toMatchObject({ type: '/problems/cross-org-denied', status: 403 })

    const unknownSwitch = await request(app)
      .post(`/api/external-credentials/${parentCred.slug}/reveal`)
      .set('X-Org-Context', 'nonexistent-org-slug-999')
      .expect(403)
    expect(unknownSwitch.body).toMatchObject({ type: '/problems/cross-org-denied', status: 403 })

    expect(crypto.decrypt).not.toHaveBeenCalled()
    expect(await auditRowsForCredential(parentCred.id, since)).toHaveLength(0)

    const allAudit = (
      await AppDataSource.getRepository(AuditLog).find({ order: { id: 'ASC' } })
    ).filter((r) => Number(r.id) > since)
    expect(
      allAudit.some((r) => r.action === 'CROSS_ORG_DENIED' && r.resourceId === parentPg.id),
    ).toBe(true)
    expect(
      allAudit.some(
        (r) =>
          r.action === 'ACCESS_DENIED' &&
          (r.details as { reason?: string }).reason === 'org_context_target',
      ),
    ).toBe(true)
  })

  it('QVR-203-AC5: operator impersonating member cannot reveal parent vendor and denied audit names real actor', async () => {
    const since = await latestAuditId()
    const app = buildRevealTestApp(operatorUser, platform, crypto, {
      actingAsUserId: memberAdmin.id,
    })

    const res = await request(app)
      .post(`/api/external-credentials/${parentCred.slug}/reveal`)
      .expect(403)
    expect(res.body).toMatchObject({
      type: '/problems/forbidden',
      status: 403,
      detail: REVEAL_FORBIDDEN_DETAIL,
    })
    expect(crypto.decrypt).not.toHaveBeenCalled()

    const rows = await auditRowsForCredential(parentCred.id, since)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      action: 'EXTERNAL_CREDENTIAL_REVEAL_DENIED',
      actorUserId: operatorUser.id,
      actingAsUserId: memberAdmin.id,
      actorOrgId: platform.id,
      effectiveOrgId: member.id,
      details: {
        slug: parentCred.slug,
        hostType: 'vendor',
        hostId: parentVendor.id,
        owningOrgId: parentPg.id,
        reason: 'owning_org',
      },
    })
  })

  it('QVR-203-AC6: read-level caller switched into owning practice is refused before reveal gate and gets canReveal/canWrite false', async () => {
    const since = await latestAuditId()
    const app = buildRevealTestApp(regNetReader, regNet, crypto)

    const revRes = await request(app)
      .post(`/api/external-credentials/${regMemberCred.slug}/reveal`)
      .set('X-Org-Context', regMember.slug)
      .expect(403)
    expect(revRes.body).toMatchObject({ type: '/problems/cross-org-denied', status: 403 })
    expect(crypto.decrypt).not.toHaveBeenCalled()
    expect(await auditRowsForCredential(regMemberCred.id, since)).toHaveLength(0)

    const listRes = await request(app)
      .get('/api/external-credentials')
      .query({ hostType: 'vendor', hostSlug: regMemberVendor.slug })
      .set('X-Org-Context', regMember.slug)
      .expect(200)
    expect(listRes.body).toMatchObject([
      {
        slug: regMemberCred.slug,
        passwordPreview: regMemberCred.passwordPreview,
        canReveal: false,
        canWrite: false,
      },
    ])

    const rotRes = await request(app)
      .get(`/api/external-credentials/${regMemberCred.slug}/rotations`)
      .set('X-Org-Context', regMember.slug)
      .expect(200)
    expect(rotRes.body).toMatchObject([
      { passwordPreview: regMemberCred.passwordPreview, canReveal: false },
    ])
    expect(rotRes.body[0]).not.toHaveProperty('canWrite')
  })

  it('QVR-203-AC7: stakeholder-only paths are refused upward (403 + denied audit) and downward (404 at home, 403 switched)', async () => {
    // Fixture (a): member -stakeholder-> parentPg2 with parentPg2 -portfolio-> member2
    const pg2 = await createTestOrg('QVR203 Stakeholder PG', NETWORK_TYPE, {
      isPracticeGroup: true,
    })
    const m2 = await createTestOrg('QVR203 Stakeholder Member', PRACTICE_TYPE)
    await linkOrgs(pg2, m2, PORTFOLIO_CTX)
    await linkOrgs(m2, pg2, STAKEHOLDER_CTX)
    const m2Admin = await createTestUser(m2, true)
    const pg2Vendor = await createTestVendor(pg2, 'PG2 Vendor')
    const pg2Cred = await seedCredentialWithRotation({
      org: pg2,
      hostType: 'vendor',
      hostId: pg2Vendor.id,
      label: 'PG2 Portal',
      username: 'pg2-user',
      plaintextPassword: PARENT_SECRET,
      rotatedByUserId: m2Admin.id,
    })

    const sinceA = await latestAuditId()
    const m2App = buildRevealTestApp(m2Admin, m2, crypto)
    const upRes = await request(m2App)
      .post(`/api/external-credentials/${pg2Cred.slug}/reveal`)
      .expect(403)
    expect(upRes.body).toMatchObject({
      type: '/problems/forbidden',
      detail: REVEAL_FORBIDDEN_DETAIL,
    })
    expect(crypto.decrypt).not.toHaveBeenCalled()
    const rowsA = await auditRowsForCredential(pg2Cred.id, sinceA)
    expect(rowsA).toHaveLength(1)
    expect(rowsA[0]).toMatchObject({
      action: 'EXTERNAL_CREDENTIAL_REVEAL_DENIED',
      actorOrgId: m2.id,
      effectiveOrgId: m2.id,
      details: { owningOrgId: pg2.id, reason: 'owning_org' },
    })

    // Fixture (b): downward stakeholder-only AND combined portfolio + stakeholder (stakeholder sticks)
    const shNet = await createTestOrg('QVR203 Stakeholder Only Net', NETWORK_TYPE)
    const bothNet = await createTestOrg('QVR203 Portfolio+Stakeholder Net', NETWORK_TYPE)
    const shPrac = await createTestOrg('QVR203 Sh Target Practice', PRACTICE_TYPE)
    await linkOrgs(shNet, shPrac, STAKEHOLDER_CTX)
    await linkOrgs(bothNet, shPrac, PORTFOLIO_CTX)
    await linkOrgs(bothNet, shPrac, STAKEHOLDER_CTX)
    const shNetAdmin = await createTestUser(shNet, true)
    const bothNetAdmin = await createTestUser(bothNet, true)
    const shVendor = await createTestVendor(shPrac, 'Sh Target Vendor')
    const shCred = await seedCredentialWithRotation({
      org: shPrac,
      hostType: 'vendor',
      hostId: shVendor.id,
      label: 'Sh Target Portal',
      username: 'sh-user',
      plaintextPassword: MEMBER_SECRET,
      rotatedByUserId: shNetAdmin.id,
    })

    const sinceB = await latestAuditId()
    await request(buildRevealTestApp(shNetAdmin, shNet, crypto))
      .post(`/api/external-credentials/${shCred.slug}/reveal`)
      .expect(404)
    await request(buildRevealTestApp(bothNetAdmin, bothNet, crypto))
      .post(`/api/external-credentials/${shCred.slug}/reveal`)
      .expect(404)

    const switchedSh = await request(buildRevealTestApp(shNetAdmin, shNet, crypto))
      .post(`/api/external-credentials/${shCred.slug}/reveal`)
      .set('X-Org-Context', shPrac.slug)
      .expect(403)
    expect(switchedSh.body).toMatchObject({ type: '/problems/cross-org-denied', status: 403 })
    expect(crypto.decrypt).not.toHaveBeenCalled()
    expect(await auditRowsForCredential(shCred.id, sinceB)).toHaveLength(0)
  })

  it('QVR-203-AC7a: read-level parent non-admin and read-level support-service non-admin reveal downward 200', async () => {
    const since = await latestAuditId()

    const parentReadRes = await request(buildRevealTestApp(parentReader, parentPg, crypto))
      .post(`/api/external-credentials/${memberCred.slug}/reveal`)
      .expect(200)
    expect(parentReadRes.headers['cache-control']).toBe('no-store')
    expect(parentReadRes.body).toEqual({ username: 'member-portal-user', password: MEMBER_SECRET })

    const ssReadNet = await request(buildRevealTestApp(ssReader, supportService, crypto))
      .post(`/api/external-credentials/${coverageNetCred.slug}/reveal`)
      .expect(200)
    expect(ssReadNet.body).toEqual({ username: 'cov-net-user', password: NET_SECRET })

    const ssReadPrac = await request(buildRevealTestApp(ssReader, supportService, crypto))
      .post(`/api/external-credentials/${coveragePracticeCred.slug}/reveal`)
      .expect(200)
    expect(ssReadPrac.body).toEqual({ username: 'cov-prac-user', password: MEMBER_SECRET })

    const rows = await auditRowsForCredential(memberCred.id, since)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      action: 'EXTERNAL_CREDENTIAL_REVEALED',
      actorOrgId: parentPg.id,
      effectiveOrgId: parentPg.id,
      details: { owningOrgId: member.id, direction: 'down' },
    })

    // Non-vendor cross-org write remains denied for read-level parent (operationalAdmissionDeniesWrite stays write-only).
    const locDeny = await request(buildRevealTestApp(parentReader, parentPg, crypto))
      .post(`/api/external-credentials/${memberLocCred.slug}/reveal`)
      .expect(403)
    expect(locDeny.body).toMatchObject({ type: '/problems/cross-org-denied', status: 403 })
  })

  it('QVR-203-AC8: operator switched via X-Org-Context reveals switched org or below and is refused upward', async () => {
    const since = await latestAuditId()
    const opApp = buildRevealTestApp(operatorUser, platform, crypto)

    // Switched into member: upward parentCred refused 403 + denied audit; list masks parentCred only.
    const upRes = await request(opApp)
      .post(`/api/external-credentials/${parentCred.slug}/reveal`)
      .set('X-Org-Context', member.slug)
      .expect(403)
    expect(upRes.body).toMatchObject({
      type: '/problems/forbidden',
      detail: REVEAL_FORBIDDEN_DETAIL,
    })
    expect(crypto.decrypt).not.toHaveBeenCalled()

    const listInMember = await request(opApp)
      .get('/api/external-credentials')
      .query({ hostType: 'vendor' })
      .set('X-Org-Context', member.slug)
      .expect(200)
    const rowsInMember = listInMember.body as Array<Record<string, unknown>>
    expect(rowsInMember.find((r) => r.slug === parentCred.slug)).toMatchObject({
      passwordPreview: '••••',
      canReveal: false,
      canWrite: false,
    })
    expect(rowsInMember.find((r) => r.slug === memberCred.slug)).toMatchObject({
      passwordPreview: memberCred.passwordPreview,
      canReveal: true,
      canWrite: true,
    })

    // Switched into parent: self parentCred 200 and downward memberCred 200.
    const selfRes = await request(opApp)
      .post(`/api/external-credentials/${parentCred.slug}/reveal`)
      .set('X-Org-Context', parentPg.slug)
      .expect(200)
    expect(selfRes.body).toEqual({ username: 'parent-portal-user', password: PARENT_SECRET })

    const downRes = await request(opApp)
      .post(`/api/external-credentials/${memberCred.slug}/reveal`)
      .set('X-Org-Context', parentPg.slug)
      .expect(200)
    expect(downRes.body).toEqual({ username: 'member-portal-user', password: MEMBER_SECRET })

    const parentAudits = await auditRowsForCredential(parentCred.id, since)
    expect(parentAudits.map((r) => r.action)).toEqual([
      'EXTERNAL_CREDENTIAL_REVEAL_DENIED',
      'EXTERNAL_CREDENTIAL_REVEALED',
    ])
    expect(parentAudits[0]).toMatchObject({
      actorOrgId: platform.id,
      effectiveOrgId: member.id,
      details: { owningOrgId: parentPg.id, reason: 'owning_org' },
    })
    expect(parentAudits[1]).toMatchObject({
      actorOrgId: platform.id,
      effectiveOrgId: parentPg.id,
      details: { owningOrgId: parentPg.id, direction: 'self' },
    })
    const memberAudits = await auditRowsForCredential(memberCred.id, since)
    expect(memberAudits[0]).toMatchObject({
      action: 'EXTERNAL_CREDENTIAL_REVEALED',
      actorOrgId: platform.id,
      effectiveOrgId: parentPg.id,
      details: { owningOrgId: member.id, direction: 'down' },
    })
  })

  it('QVR-203-AC9: vendor owner write gate enforces all four write verbs independently of downward reveal', async () => {
    const memberApp = buildRevealTestApp(memberAdmin, member, crypto)
    const parentApp = buildRevealTestApp(parentAdmin, parentPg, crypto)

    // Member cannot create, update, rotate, or deactivate on parent's shared vendor.
    const createDenied = await request(memberApp)
      .post('/api/external-credentials')
      .send({
        hostType: 'vendor',
        hostSlug: parentVendor.slug,
        label: 'Unauthorized',
        password: 'password1234',
      })
      .expect(403)
    expect(createDenied.body.detail).toBe(
      'Only the owning organization can create credentials on a shared vendor.',
    )

    const updateDenied = await request(memberApp)
      .patch(`/api/external-credentials/${parentCred.slug}`)
      .send({ label: 'Hacked' })
      .expect(403)
    expect(updateDenied.body.detail).toBe(
      'Only the owning organization can update credentials on a shared vendor.',
    )

    const rotateDenied = await request(memberApp)
      .put(`/api/external-credentials/${parentCred.slug}/secret`)
      .send({ password: 'newpassword12' })
      .expect(403)
    expect(rotateDenied.body.detail).toBe(
      'Only the owning organization can rotate credentials on a shared vendor.',
    )

    const removeDenied = await request(memberApp)
      .delete(`/api/external-credentials/${parentCred.slug}`)
      .expect(403)
    expect(removeDenied.body.detail).toBe(
      'Only the owning organization can deactivate credentials on a shared vendor.',
    )

    // Parent cannot write downward to member's vendor credential (even though parent CAN reveal it).
    for (const [reqFn, detail] of [
      [
        () =>
          request(parentApp)
            .patch(`/api/external-credentials/${memberCred.slug}`)
            .send({ label: 'Parent Edit' }),
        'Only the owning organization can update credentials on a shared vendor.',
      ],
      [
        () =>
          request(parentApp)
            .put(`/api/external-credentials/${memberCred.slug}/secret`)
            .send({ password: 'newpassword12' }),
        'Only the owning organization can rotate credentials on a shared vendor.',
      ],
      [
        () => request(parentApp).delete(`/api/external-credentials/${memberCred.slug}`),
        'Only the owning organization can deactivate credentials on a shared vendor.',
      ],
    ] as const) {
      const r = await reqFn().expect(403)
      expect(r.body.detail).toBe(detail)
    }
    expect(crypto.encrypt).not.toHaveBeenCalled()
    expect(crypto.decrypt).not.toHaveBeenCalled()
  })

  it('QVR-203-AC10: non-vendor location host keeps today checks, unmasked previews, and honest canReveal/canWrite', async () => {
    const parentAdminApp = buildRevealTestApp(parentAdmin, parentPg, crypto)
    const parentReadApp = buildRevealTestApp(parentReader, parentPg, crypto)
    const memberApp = buildRevealTestApp(memberAdmin, member, crypto)

    const adminList = await request(parentAdminApp)
      .get('/api/external-credentials')
      .query({ hostType: 'location', hostSlug: memberLocation.slug })
      .expect(200)
    expect(adminList.body).toMatchObject([
      {
        slug: memberLocCred.slug,
        passwordPreview: memberLocCred.passwordPreview,
        canReveal: true,
        canWrite: true,
      },
    ])

    const adminReveal = await request(parentAdminApp)
      .post(`/api/external-credentials/${memberLocCred.slug}/reveal`)
      .expect(200)
    expect(adminReveal.body).toEqual({ username: 'clinic-user', password: LOC_SECRET })

    // Read-level parent: preview NOT masked, canReveal/canWrite false, reveal returns cross-org-denied without REVEAL_DENIED row.
    const since = await latestAuditId()
    const readList = await request(parentReadApp)
      .get('/api/external-credentials')
      .query({ hostType: 'location', hostSlug: memberLocation.slug })
      .expect(200)
    expect(readList.body).toMatchObject([
      {
        slug: memberLocCred.slug,
        passwordPreview: memberLocCred.passwordPreview,
        canReveal: false,
        canWrite: false,
      },
    ])
    const readRot = await request(parentReadApp)
      .get(`/api/external-credentials/${memberLocCred.slug}/rotations`)
      .expect(200)
    expect(readRot.body).toMatchObject([
      { passwordPreview: memberLocCred.passwordPreview, canReveal: false },
    ])

    const readReveal = await request(parentReadApp)
      .post(`/api/external-credentials/${memberLocCred.slug}/reveal`)
      .expect(403)
    expect(readReveal.body).toMatchObject({ type: '/problems/cross-org-denied', status: 403 })
    expect(await auditRowsForCredential(memberLocCred.id, since)).toHaveLength(0)

    // Backward hop to parent-owned location is out of ops scope -> left out of Directory and 404 across all actions (BH203C-1, BH203C-2).
    crypto.reset()
    const mOrgWide = await request(memberApp).get('/api/external-credentials').expect(200)
    expect(
      (mOrgWide.body as Array<{ slug: string }>).find((r) => r.slug === parentLocCred.slug),
    ).toBeUndefined()
    await request(memberApp)
      .get(`/api/external-credentials/${parentLocCred.slug}/rotations`)
      .expect(404)
    await request(memberApp)
      .post(`/api/external-credentials/${parentLocCred.slug}/reveal`)
      .expect(404)
    await request(memberApp)
      .patch(`/api/external-credentials/${parentLocCred.slug}`)
      .send({ label: 'Tampered Parent Location' })
      .expect(404)
    await request(memberApp)
      .put(`/api/external-credentials/${parentLocCred.slug}/secret`)
      .send({ password: 'TamperedPassword99!' })
      .expect(404)
    await request(memberApp).delete(`/api/external-credentials/${parentLocCred.slug}`).expect(404)
    expect(crypto.encrypt).not.toHaveBeenCalled()
    expect(crypto.decrypt).not.toHaveBeenCalled()
    const unchanged = await AppDataSource.getRepository(ExternalCredential).findOneByOrFail({
      id: parentLocCred.id,
    })
    expect(unchanged.label).toBe('Parent HQ Portal')
    expect(unchanged.deactivatedAt).toBeNull()
  })

  it('QVR-203-AC11: host list, org-wide list, and rotations mask upward vendor previews only and match reveal gate', async () => {
    const memberApp = buildRevealTestApp(memberAdmin, member, crypto)
    const parentApp = buildRevealTestApp(parentAdmin, parentPg, crypto)

    // Member host-scoped list of parent's vendor -> masked preview, canReveal false, canWrite false.
    const mHost = await request(memberApp)
      .get('/api/external-credentials')
      .query({ hostType: 'vendor', hostSlug: parentVendor.slug })
      .expect(200)
    expect(mHost.body).toMatchObject([
      { slug: parentCred.slug, passwordPreview: '••••', canReveal: false, canWrite: false },
    ])

    // Member org-wide list -> parent masked, own unmasked.
    const mOrg = await request(memberApp).get('/api/external-credentials').expect(200)
    const mRows = mOrg.body as Array<Record<string, unknown>>
    expect(mRows.find((r) => r.slug === parentCred.slug)).toMatchObject({
      passwordPreview: '••••',
      canReveal: false,
      canWrite: false,
    })
    expect(mRows.find((r) => r.slug === memberCred.slug)).toMatchObject({
      passwordPreview: memberCred.passwordPreview,
      canReveal: true,
      canWrite: true,
    })

    // Member rotations for parentCred -> bare array, masked preview, canReveal false, no canWrite.
    const mRot = await request(memberApp)
      .get(`/api/external-credentials/${parentCred.slug}/rotations`)
      .expect(200)
    expect(Array.isArray(mRot.body)).toBe(true)
    expect(mRot.body).toMatchObject([{ passwordPreview: '••••', canReveal: false }])
    expect(mRot.body[0]).not.toHaveProperty('canWrite')

    // Parent org-wide list -> both unmasked; own canWrite true, downward canWrite false.
    const pOrg = await request(parentApp)
      .get('/api/external-credentials')
      .query({ hostType: 'vendor' })
      .expect(200)
    const pRows = pOrg.body as Array<Record<string, unknown>>
    expect(pRows.find((r) => r.slug === parentCred.slug)).toMatchObject({
      passwordPreview: parentCred.passwordPreview,
      canReveal: true,
      canWrite: true,
    })
    expect(pRows.find((r) => r.slug === memberCred.slug)).toMatchObject({
      passwordPreview: memberCred.passwordPreview,
      canReveal: true,
      canWrite: false,
    })

    const pRot = await request(parentApp)
      .get(`/api/external-credentials/${memberCred.slug}/rotations`)
      .expect(200)
    expect(pRot.body).toMatchObject([
      { passwordPreview: memberCred.passwordPreview, canReveal: true },
    ])
  })

  it('QVR-203-AC12: reveal fails closed with 500 when audit writer is missing or throws on allowed and denied paths', async () => {
    const parentApp = buildRevealTestApp(parentAdmin, parentPg, crypto)
    const memberApp = buildRevealTestApp(memberAdmin, member, crypto)

    // Allowed reveal + missing audit writer -> 500, no decrypt, no password.
    setAuditContextModeForTests('missing')
    const missingAllowed = await request(parentApp)
      .post(`/api/external-credentials/${parentCred.slug}/reveal`)
      .expect(500)
    expect(missingAllowed.body).toMatchObject({ type: '/problems/internal-error', status: 500 })
    expect(JSON.stringify(missingAllowed.body)).not.toContain(PARENT_SECRET)
    expect(crypto.decrypt).not.toHaveBeenCalled()

    // Allowed reveal + throwing audit writer -> 500, no password.
    setAuditContextModeForTests('throwing')
    const throwingAllowed = await request(parentApp)
      .post(`/api/external-credentials/${parentCred.slug}/reveal`)
      .expect(500)
    expect(throwingAllowed.body).toMatchObject({ type: '/problems/internal-error', status: 500 })
    expect(JSON.stringify(throwingAllowed.body)).not.toContain(PARENT_SECRET)

    // Refused upward reveal + missing / throwing audit writer -> 500, no decrypt.
    crypto.reset()
    setAuditContextModeForTests('missing')
    await request(memberApp).post(`/api/external-credentials/${parentCred.slug}/reveal`).expect(500)
    expect(crypto.decrypt).not.toHaveBeenCalled()

    setAuditContextModeForTests('throwing')
    await request(memberApp).post(`/api/external-credentials/${parentCred.slug}/reveal`).expect(500)
    expect(crypto.decrypt).not.toHaveBeenCalled()
  })

  it('QVR-203-X1: unrelated org gets 404 with zero decrypt and zero audit rows', async () => {
    const since = await latestAuditId()
    const strangerApp = buildRevealTestApp(strangerAdmin, stranger, crypto)

    await request(strangerApp)
      .post(`/api/external-credentials/${parentCred.slug}/reveal`)
      .expect(404)
    await request(strangerApp)
      .post(`/api/external-credentials/${memberCred.slug}/reveal`)
      .expect(404)

    expect(crypto.decrypt).not.toHaveBeenCalled()
    expect(await auditRowsForCredential(parentCred.id, since)).toHaveLength(0)
    expect(await auditRowsForCredential(memberCred.id, since)).toHaveLength(0)
  })

  it('QVR-203-X3: deactivated vendor credential returns 404 on reveal, canReveal/canWrite false in list, upward preview masked', async () => {
    const deactivatedParent = await seedCredentialWithRotation({
      org: parentPg,
      hostType: 'vendor',
      hostId: parentVendor.id,
      label: 'Retired Parent Cred',
      username: 'old-parent',
      plaintextPassword: PARENT_SECRET,
      rotatedByUserId: parentAdmin.id,
      deactivated: true,
    })
    const since = await latestAuditId()
    const parentApp = buildRevealTestApp(parentAdmin, parentPg, crypto)
    const memberApp = buildRevealTestApp(memberAdmin, member, crypto)

    await request(parentApp)
      .post(`/api/external-credentials/${deactivatedParent.slug}/reveal`)
      .expect(404)
    await request(memberApp)
      .post(`/api/external-credentials/${deactivatedParent.slug}/reveal`)
      .expect(404)

    expect(crypto.decrypt).not.toHaveBeenCalled()
    expect(await auditRowsForCredential(deactivatedParent.id, since)).toHaveLength(0)

    const ownerList = await request(parentApp)
      .get('/api/external-credentials')
      .query({ hostType: 'vendor', hostSlug: parentVendor.slug, includeDeactivated: 'true' })
      .expect(200)
    const ownerRow = (ownerList.body as Array<Record<string, unknown>>).find(
      (r) => r.slug === deactivatedParent.slug,
    )
    expect(ownerRow).toMatchObject({
      passwordPreview: deactivatedParent.passwordPreview,
      canReveal: false,
      canWrite: false,
    })

    const memberRot = await request(memberApp)
      .get(`/api/external-credentials/${deactivatedParent.slug}/rotations`)
      .expect(200)
    expect(memberRot.body).toMatchObject([{ passwordPreview: '••••', canReveal: false }])
  })

  it('QVR-203-X4: unit-scoped caller outside the unit gets 404 with zero decrypt and zero audit rows', async () => {
    const unitA = await createTestUnit(member, 'Unit A')
    const unitB = await createTestUnit(member, 'Unit B')
    const locA = await createTestLocation(member, 'Unit A Clinic', unitA.id)
    const locB = await createTestLocation(member, 'Unit B Clinic', unitB.id)
    const locBCred = await seedCredentialWithRotation({
      org: member,
      hostType: 'location',
      hostId: locB.id,
      label: 'Unit B Portal',
      username: 'unitb-user',
      plaintextPassword: LOC_SECRET,
      rotatedByUserId: memberAdmin.id,
    })

    const since = await latestAuditId()
    const unitAApp = buildRevealTestApp(memberAdmin, member, crypto, {
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [unitA.id],
        operatingUnitSlugs: [unitA.slug],
        locationIds: [locA.id],
      },
    })

    await request(unitAApp).post(`/api/external-credentials/${locBCred.slug}/reveal`).expect(404)

    expect(crypto.decrypt).not.toHaveBeenCalled()
    expect(await auditRowsForCredential(locBCred.id, since)).toHaveLength(0)
  })
})
