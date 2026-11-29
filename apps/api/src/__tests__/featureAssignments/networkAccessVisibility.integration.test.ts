import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NONCLINICAL_SCOPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../entities/AuthDomainOrgMembership'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { UserOperatingUnitGrant } from '../../entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import type { BearerAuditEvent } from '../../middleware/assistantBearer'
import { getUserAccessReport } from '../../services/featureAccess/accessVisibilityService'
import { buildPrincipalForMembership } from '../../services/featureAccess/accessVisibilityScope'
import {
  createOrgWithMaterializedGrants,
  saveTestMembership,
  saveTestUser,
  type SessionState,
} from '../helpers/practiceGroupTestFixtures'
import {
  AUD_PRACTICE_TYPE,
  makeComposedBearerApp,
  makeTestApp,
  NETWORK_TYPE,
  seedLocation,
  seedNetworkFixture,
} from './networkFeatureAssignmentsTestHarness'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

/**
 * QVR-176 integration coverage (part 3 of 3):
 * - AC9: lossless MEMBERSHIP_UPDATED / USER_UPDATED diffs
 * - AC10: R9a evaluates via resolveEffectiveFeatures (including PHI restricted), supports ?orgSlug=
 * - AC11: R9a/R9b/R9c boundaries — multi-org customer admin sees every org where they hold org-admin.users.manage
 * - AC12: R9b holders & practice filter + ORG_FEATURE_HOLDERS_READ audit
 * - AC13: R9c pagination, action filter (FEATURE_ASSIGNMENT_GRANTED), 403 unmanaged org, USER_ACCESS_HISTORY_READ audit
 * - AC14: composed assistant bearer parity across all 7 routes + self-assignment 403 audited + never-agent invariant
 */
describeOrSkip('QVR-176 access visibility, audit diffs & assistant parity (AC9–AC14)', () => {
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

  it('AC9–AC13: lossless diffs, R9a (?orgSlug=, PHI restricted, multi-org admin), R9b, R9c, and canonical *_READ audits', async () => {
    const f = await seedNetworkFixture()
    const otherNet = await createOrgWithMaterializedGrants(
      `QVR176 OtherNet Q ${f.tag}`,
      NETWORK_TYPE,
      false,
    )
    const managedNetR = await createOrgWithMaterializedGrants(
      `QVR176 ManagedNet R ${f.tag}`,
      NETWORK_TYPE,
      false,
    )
    await saveTestMembership(f.admin2.id, otherNet.id, { isAdmin: true, isProvider: false })
    await saveTestMembership(f.admin2.id, managedNetR.id, { isAdmin: false, isProvider: false })
    // admin1 also administers managedNetR (Should-Fix #9: customer admin sees every org where they hold org-admin.users.manage)
    await saveTestMembership(f.admin1.id, managedNetR.id, { isAdmin: true, isProvider: false })

    let current: SessionState | undefined = { userId: f.admin1.id }
    const app = makeTestApp(() => current)

    // Assign facilities [A], then patch to [A, B] so admin2 has >=2 history rows
    const assigned = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: [f.practiceA.slug],
        reasonCode: 'role_responsibility',
      })
    expect(assigned.status).toBe(201)
    const patchedForHistory = await request(app)
      .patch(`/api/feature-assignments/${assigned.body.slug}`)
      .send({ practices: [f.practiceA.slug, f.practiceB.slug] })
    expect(patchedForHistory.status).toBe(200)

    // AC9: lossless before/after on USER_UPDATED and MEMBERSHIP_UPDATED
    expect(
      (await request(app).patch(`/api/users/${f.staff.slug}`).send({ isAdmin: true })).status,
    ).toBe(200)
    const userAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'USER_UPDATED', resourceId: f.staff.id },
      order: { id: 'DESC' },
    })
    expect(userAudit?.details).toMatchObject({
      before: expect.objectContaining({ isAdmin: false }),
      after: expect.objectContaining({ isAdmin: true }),
    })

    expect(
      (
        await request(app)
          .patch(`/api/users/${f.staff.slug}/memberships/${f.net.slug}`)
          .send({ isAdmin: false })
      ).status,
    ).toBe(200)
    const memAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'MEMBERSHIP_UPDATED', resourceId: f.staff.id },
      order: { id: 'DESC' },
    })
    expect(memAudit?.details).toMatchObject({
      before: expect.objectContaining({ isAdmin: true }),
      after: expect.objectContaining({ isAdmin: false }),
    })

    // AC10 & AC11 & Should-Fix #9: admin1 sees BOTH P and R hats (administers both), NEVER Q!
    const multiOrgView = await request(app).get(`/api/users/${f.admin2.slug}/access`)
    expect(multiOrgView.status).toBe(200)
    const visibleHatSlugs = multiOrgView.body.hats.map((h: { org: { slug: string } }) => h.org.slug)
    expect(visibleHatSlugs).toEqual(expect.arrayContaining([f.net.slug, managedNetR.slug]))
    expect(visibleHatSlugs).not.toContain(otherNet.slug)

    // Should-Fix #8: R9a ?orgSlug= filters to one hat, and returns 403 for unadministered org Q
    const oneHatView = await request(app).get(
      `/api/users/${f.admin2.slug}/access?orgSlug=${f.net.slug}`,
    )
    expect(oneHatView.status).toBe(200)
    expect(oneHatView.body.hats.map((h: { org: { slug: string } }) => h.org.slug)).toEqual([
      f.net.slug,
    ])
    expect(
      (await request(app).get(`/api/users/${f.admin2.slug}/access?orgSlug=${otherNet.slug}`))
        .status,
    ).toBe(403)

    const pHat = oneHatView.body.hats[0]
    expect(
      pHat.features.find(
        (x: { featureKey: string }) => x.featureKey === 'operational.facilities.manage',
      ),
    ).toMatchObject({
      granted: true,
      plainReason: 'granted by assignment',
    })
    expect(
      pHat.features.find(
        (x: { featureKey: string }) => x.featureKey === 'operational.equipment.manage',
      ),
    ).toMatchObject({
      granted: false,
      reason: 'not-assigned',
      plainReason: 'not assigned',
    })

    // Must-Fix #3: R9a evaluates through resolveEffectiveFeatures, so canAccessPhi=false yields 'PHI restricted'
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: f.net.id, roleKey: 'org_admin', featureKey: 'marketing.support_lists' },
      { enabled: true },
    )
    const admin1Principal = buildPrincipalForMembership(f.admin1, f.net, {
      isAdmin: true,
      isProvider: false,
    })
    const phiRestrictedReport = await getUserAccessReport(
      AppDataSource,
      admin1Principal,
      f.admin2.slug,
      { orgSlug: f.net.slug, canAccessPhi: false },
    )
    expect(phiRestrictedReport.ok).toBe(true)
    if (phiRestrictedReport.ok) {
      const mkt = phiRestrictedReport.data.hats[0]?.features.find(
        (x) => x.featureKey === 'marketing.support_lists',
      )
      expect(mkt).toMatchObject({
        granted: false,
        reason: 'phi-restricted',
        plainReason: 'PHI restricted',
      })
    }

    // Role ceiling disabled distinguishes 'not granted to the role'
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: f.net.id, roleKey: 'org_admin', featureKey: 'vcp.calculator' },
      { enabled: false },
    )
    const pView2 = await request(app).get(
      `/api/users/${f.admin2.slug}/access?orgSlug=${f.net.slug}`,
    )
    expect(
      pView2.body.hats[0].features.find(
        (x: { featureKey: string }) => x.featureKey === 'vcp.calculator',
      ),
    ).toMatchObject({
      granted: false,
      plainReason: 'not granted to the role',
    })

    // Must-Fix #5: Canonical USER_ACCESS_READ audit (no per-person feature payload)
    const r9aAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'USER_ACCESS_READ', resourceId: f.admin2.id },
      order: { id: 'DESC' },
    })
    expect(r9aAudit?.details).toMatchObject({
      userSlug: f.admin2.slug,
      orgSlug: f.net.slug,
      hatCount: 1,
      channel: 'web',
    })
    expect(r9aAudit?.details?.hats).toBeUndefined()

    // AC11: Platform Operator sees P, R, AND Q hats
    current = { userId: f.operator.id }
    const opView = await request(app).get(`/api/users/${f.admin2.slug}/access`)
    expect(opView.status).toBe(200)
    expect(opView.body.hats.map((h: { org: { slug: string } }) => h.org.slug)).toEqual(
      expect.arrayContaining([f.net.slug, managedNetR.slug, otherNet.slug]),
    )

    // AC12: R9b GET /api/orgs/:slug/feature-holders + ORG_FEATURE_HOLDERS_READ audit
    current = { userId: f.admin1.id }
    const holdersA = await request(app).get(
      `/api/orgs/${f.net.slug}/feature-holders?featureKey=operational.facilities.manage&practiceSlug=${f.practiceA.slug}`,
    )
    expect(holdersA.status).toBe(200)
    expect(holdersA.body.holders.map((h: { userSlug: string }) => h.userSlug)).toEqual([
      f.admin2.slug,
    ])
    expect(holdersA.body.networkPractices.map((p: { slug: string }) => p.slug)).toEqual(
      expect.arrayContaining([f.practiceA.slug, f.practiceB.slug, f.practiceC.slug]),
    )

    const holdersC = await request(app).get(
      `/api/orgs/${f.net.slug}/feature-holders?featureKey=operational.facilities.manage&practiceSlug=${f.practiceC.slug}`,
    )
    expect(holdersC.status).toBe(200)
    expect(holdersC.body.holders).toEqual([])

    const r9bAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'ORG_FEATURE_HOLDERS_READ', resourceId: f.net.id },
      order: { id: 'DESC' },
    })
    expect(r9bAudit?.details).toMatchObject({
      orgSlug: f.net.slug,
      featureKey: 'operational.facilities.manage',
      practiceSlug: f.practiceC.slug,
      holderCount: 0,
    })
    expect(r9bAudit?.details?.holders).toBeUndefined()

    // AC13: R9c pagination, action filter (FEATURE_ASSIGNMENT_GRANTED), 403 unmanaged org, USER_ACCESS_HISTORY_READ audit
    const historyPage1 = await request(app).get(
      `/api/users/${f.admin2.slug}/access-history?limit=1`,
    )
    expect(historyPage1.status).toBe(200)
    expect(historyPage1.body.items).toHaveLength(1)
    expect(historyPage1.body.nextCursor).toBeTruthy()

    const historyPage2 = await request(app).get(
      `/api/users/${f.admin2.slug}/access-history?limit=10&cursor=${encodeURIComponent(historyPage1.body.nextCursor)}`,
    )
    expect(historyPage2.status).toBe(200)
    expect(historyPage2.body.items.length).toBeGreaterThanOrEqual(1)

    const historyFiltered = await request(app).get(
      `/api/users/${f.admin2.slug}/access-history?action=FEATURE_ASSIGNMENT_GRANTED`,
    )
    expect(historyFiltered.status).toBe(200)
    expect(
      historyFiltered.body.items.every(
        (i: { action: string }) => i.action === 'FEATURE_ASSIGNMENT_GRANTED',
      ),
    ).toBe(true)

    const r9cAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'USER_ACCESS_HISTORY_READ', resourceId: f.admin2.id },
      order: { id: 'DESC' },
    })
    expect(r9cAudit?.details).toMatchObject({ userSlug: f.admin2.slug, channel: 'web' })

    expect(
      (
        await request(app).get(
          `/api/users/${f.admin2.slug}/access-history?orgSlug=${otherNet.slug}`,
        )
      ).status,
    ).toBe(403)

    // AC11: Caller without org-admin.users.manage gets 403 on all R9 endpoints
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: f.net.id, roleKey: 'org_admin', featureKey: 'org-admin.users.manage' },
      { enabled: false },
    )
    expect((await request(app).get(`/api/users/${f.admin2.slug}/access`)).status).toBe(403)
    expect((await request(app).get(`/api/orgs/${f.net.slug}/feature-holders`)).status).toBe(403)
    expect((await request(app).get(`/api/users/${f.admin2.slug}/access-history`)).status).toBe(403)
  })

  it('AC14: composed assistant bearer parity across all 7 routes, self-assignment 403 audited, write gate, and never-agent invariant', async () => {
    const f = await seedNetworkFixture()
    const sub = `sub-qvr176-${f.tag}`
    await AppDataSource.getRepository(User).update({ id: f.admin1.id }, { cognitoSub: sub })

    let writeFlagOn = true
    const auditEvents: BearerAuditEvent[] = []
    const client = makeComposedBearerApp({
      userSub: sub,
      userId: f.admin1.id,
      writeEnabled: async () => writeFlagOn,
      auditEvents,
    })

    // 1. POST assignment via assistant bearer -> 201, grantedVia='assistant', FEATURE_ASSIGNMENT_GRANTED
    const createRes = await client.call(
      'POST',
      `/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`,
      {
        featureKey: 'operational.facilities.manage',
        practices: [f.practiceA.slug],
        reasonCode: 'role_responsibility',
      },
    )
    expect(createRes.status).toBe(201)
    expect(createRes.body.grantedVia).toBe('assistant')
    const slug = createRes.body.slug as string

    const grantedAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'FEATURE_ASSIGNMENT_GRANTED', resourceId: f.admin2.id },
      order: { id: 'DESC' },
    })
    expect(grantedAudit?.details?.channel).toBe('assistant')
    expect(grantedAudit?.details?.assistant).toBeDefined()

    // Must-Fix #6: self-assignment denied via assistant bearer AND audited as AUTHZ_FORBIDDEN with assistant attribution
    const selfRes = await client.call(
      'POST',
      `/api/users/${f.admin1.slug}/memberships/${f.net.slug}/feature-assignments`,
      {
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      },
    )
    expect(selfRes.status).toBe(403)
    const selfAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'AUTHZ_FORBIDDEN', actorUserId: f.admin1.id, resourceId: f.admin1.id },
      order: { id: 'DESC' },
    })
    expect(selfAudit?.details).toMatchObject({ reason: 'self_assignment_forbidden' })
    expect(selfAudit?.details?.assistant).toBeDefined()

    // 2. GET membership feature assignments
    const listRes = await client.call(
      'GET',
      `/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`,
    )
    expect(listRes.status).toBe(200)
    expect(listRes.body.assignments).toHaveLength(1)

    // 3. PATCH assignment
    const patchRes = await client.call('PATCH', `/api/feature-assignments/${slug}`, {
      practices: 'all',
    })
    expect(patchRes.status).toBe(200)
    expect(patchRes.body.allPractices).toBe(true)

    // 4. GET user access (R9a) with ?orgSlug=
    const accessRes = await client.call(
      'GET',
      `/api/users/${f.admin2.slug}/access?orgSlug=${f.net.slug}`,
    )
    expect(accessRes.status).toBe(200)
    expect(accessRes.body.hats).toHaveLength(1)

    // 5. GET org feature holders (R9b)
    const holdersRes = await client.call(
      'GET',
      `/api/orgs/${f.net.slug}/feature-holders?featureKey=operational.facilities.manage`,
    )
    expect(holdersRes.status).toBe(200)
    expect(
      (holdersRes.body.holders as Array<{ userSlug: string }>).map((h) => h.userSlug),
    ).toContain(f.admin2.slug)

    // 6. GET user access history (R9c)
    const histRes = await client.call('GET', `/api/users/${f.admin2.slug}/access-history`)
    expect(histRes.status).toBe(200)
    expect((histRes.body.items as unknown[]).length).toBeGreaterThanOrEqual(2)

    // 7. POST revoke
    const revokeRes = await client.call('POST', `/api/feature-assignments/${slug}/revoke`, {
      reasonCode: 'role_change',
    })
    expect(revokeRes.status).toBe(200)

    // Write flag off blocks both assignment writes and composed user PATCH
    writeFlagOn = false
    const blockedWrite = await client.call(
      'POST',
      `/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`,
      {
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      },
    )
    expect(blockedWrite.status).toBe(403)
    const blockedUserPatchFlagOff = await client.call('PATCH', `/api/users/${f.admin2.slug}`, {
      firstName: 'Blocked',
    })
    expect(blockedUserPatchFlagOff.status).toBe(403)

    // With writeFlagOn = true:
    // - Non-composed (direct) assistant bearer PATCH /api/users/:slug is still rejected (401; writes require MCP composition)
    // - Composed PATCH /api/users/:slug is allowed for customer users after QVR-171 R12
    // - Composed confirm-tier DELETE /api/users/:slug without confirmation stays 403
    // - Never-agent routes (POST /api/me/impersonate) stay 403
    writeFlagOn = true
    const directUserPatch = await client.directCall('PATCH', `/api/users/${f.admin2.slug}`, {
      firstName: 'DirectBlocked',
    })
    expect(directUserPatch.status).toBe(401)

    const allowedComposedUserPatch = await client.call('PATCH', `/api/users/${f.admin2.slug}`, {
      firstName: 'ComposedAllowed',
    })
    expect(allowedComposedUserPatch.status).toBe(200)

    const unconfirmedUserDelete = await client.call('DELETE', `/api/users/${f.admin2.slug}`)
    expect(unconfirmedUserDelete.status).toBe(403)

    const blockedNeverAgent = await client.call('POST', '/api/me/impersonate', {
      userSlug: f.admin2.slug,
    })
    expect(blockedNeverAgent.status).toBe(403)
  })

  it('R1 review fixes: R9c cross-org slug isolation, org-level overrides, assistant channel, role-only USER_UPDATED, /api/users/location-options, and R9b unit-scope', async () => {
    const f = await seedNetworkFixture()
    const otherNet = await createOrgWithMaterializedGrants(
      `QVR176 OtherNetR1 ${f.tag}`,
      NETWORK_TYPE,
      false,
    )
    const netHqLoc = await seedLocation(f.net, `Net HQ ${f.tag}`)
    const netDomain = await AppDataSource.getRepository(AuthDomain).findOneByOrFail({
      domain: `qvr176-${f.tag}.example.com`,
    })
    await AppDataSource.getRepository(AuthDomainOrgMembership).save(
      AppDataSource.getRepository(AuthDomainOrgMembership).create({
        authDomainId: netDomain.id,
        orgId: otherNet.id,
        isOwner: false,
        jitEnabled: false,
        isPrimaryForJit: false,
      }),
    )
    let current: SessionState | undefined = { userId: f.operator.id }
    const app = makeTestApp(() => current)

    // 1. BH176C-3: Operator edits admin2's membership in unrelated otherNet while X-Org-Context is f.net
    const addOtherMem = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships`)
      .set('X-Org-Context', f.net.slug)
      .send({ orgSlug: otherNet.slug, isAdmin: false, isProvider: false })
    expect(addOtherMem.status).toBe(201)

    // Also seed a synthetic historical audit row whose effectiveOrgId = f.net.id but details.orgSlug = otherNet.slug
    await AppDataSource.getRepository(AuditLog).save(
      AppDataSource.getRepository(AuditLog).create({
        actorUserId: f.operator.id,
        actorOrgId: f.operator.orgId,
        effectiveOrgId: f.net.id,
        action: 'MEMBERSHIP_UPDATED',
        resourceType: 'user',
        resourceId: f.admin2.id,
        ipAddress: '127.0.0.1',
        details: { orgSlug: otherNet.slug, changes: { isAdmin: { before: false, after: true } } },
      }),
    )

    // 2. RD176C1-2a / BH176C-5: Operator updates org-level feature overrides on f.net (from Platform org) AND on otherNet
    const netOverridesRes = await request(app).get(
      `/api/orgs/${f.net.slug}/feature-access/overrides`,
    )
    expect(netOverridesRes.status).toBe(200)
    expect(
      (
        await request(app)
          .put(`/api/orgs/${f.net.slug}/feature-access/overrides`)
          .send({ featureOverrides: netOverridesRes.body.featureOverrides })
      ).status,
    ).toBe(204)

    const otherOverridesRes = await request(app).get(
      `/api/orgs/${otherNet.slug}/feature-access/overrides`,
    )
    expect(otherOverridesRes.status).toBe(200)
    expect(
      (
        await request(app)
          .put(`/api/orgs/${otherNet.slug}/feature-access/overrides`)
          .send({ featureOverrides: otherOverridesRes.body.featureOverrides })
      ).status,
    ).toBe(204)

    // 3. RD176C1-2b: Seed an assistant-attributed USER_UPDATED role edit without details.channel
    //    (only details.assistant present) -> R9c must report channel === 'assistant', not 'web'
    await AppDataSource.getRepository(AuditLog).save(
      AppDataSource.getRepository(AuditLog).create({
        actorUserId: f.admin1.id,
        actorOrgId: f.net.id,
        effectiveOrgId: f.net.id,
        action: 'USER_UPDATED',
        resourceType: 'user',
        resourceId: f.admin2.id,
        ipAddress: '127.0.0.1',
        details: {
          assistant: { oauthClientId: 'qvr176-test-client' },
          changed: ['isAdmin'],
          before: { isAdmin: false },
          after: { isAdmin: true },
        },
      }),
    )

    // 4. RD176C1-2c: Profile-only PATCH (firstName/lastName) vs role-flag PATCH (isAdmin)
    current = { userId: f.admin1.id }
    expect(
      (
        await request(app)
          .patch(`/api/users/${f.admin2.slug}`)
          .send({ firstName: 'RenamedOnly', lastName: 'ProfileEdit' })
      ).status,
    ).toBe(200)
    expect(
      (await request(app).patch(`/api/users/${f.admin2.slug}`).send({ isAdmin: false })).status,
    ).toBe(200)

    // Now inspect R9c as Network admin1 (who administers f.net ONLY, never otherNet)
    const histRes = await request(app).get(`/api/users/${f.admin2.slug}/access-history?limit=50`)
    expect(histRes.status).toBe(200)
    const items = histRes.body.items as Array<{
      action: string
      orgSlug: string | null
      channel: string
      details: Record<string, unknown> | null
    }>

    // BH176C-3: Zero mentions of otherNet.slug anywhere in items or details
    expect(JSON.stringify(items)).not.toContain(otherNet.slug)

    // RD176C1-2a / BH176C-5: Org-level FEATURE_OVERRIDE_UPDATED for f.net IS included (and NOT otherNet)
    const overrideItems = items.filter((i) => i.action === 'FEATURE_OVERRIDE_UPDATED')
    expect(overrideItems.length).toBeGreaterThanOrEqual(1)
    expect(overrideItems.every((i) => i.orgSlug === f.net.slug)).toBe(true)

    // RD176C1-2b: Assistant-attributed row has channel === 'assistant'
    const assistantUserUpdate = items.find(
      (i) => i.action === 'USER_UPDATED' && i.details?.assistant != null,
    )
    expect(assistantUserUpdate).toBeDefined()
    expect(assistantUserUpdate!.channel).toBe('assistant')

    // RD176C1-2c: Name-only edit is excluded; role edit (isAdmin) is included
    expect(JSON.stringify(items)).not.toContain('RenamedOnly')
    expect(
      items.some(
        (i) =>
          i.action === 'USER_UPDATED' &&
          Array.isArray(i.details?.changed) &&
          (i.details.changed as string[]).includes('isAdmin') &&
          i.channel === 'web',
      ),
    ).toBe(true)

    // 5. RD176C1-3: Network admin1 (no facilities assignment) gets 403 on /api/locations
    //    AND 200 on /api/users/location-options returning Net HQ; caller without org-admin.users.manage gets 403
    expect((await request(app).get('/api/locations')).status).toBe(403)
    const locOptsRes = await request(app).get('/api/users/location-options')
    expect(locOptsRes.status).toBe(200)
    expect(
      (locOptsRes.body as Array<{ id: number; slug: string; name: string }>).some(
        (o) => o.id === netHqLoc.id && o.slug === netHqLoc.slug && o.name === netHqLoc.name,
      ),
    ).toBe(true)

    current = { userId: f.staff.id }
    expect((await request(app).get('/api/users/location-options')).status).toBe(403)

    // 6. BH176C-4: Unit-scoped practice manager calling R9b sees only members within their operating-unit scope
    const prac = await createOrgWithMaterializedGrants(
      `QVR176 UnitScopePrac ${f.tag}`,
      AUD_PRACTICE_TYPE,
      false,
    )
    const unitA = await AppDataSource.getRepository(OperatingUnit).save(
      AppDataSource.getRepository(OperatingUnit).create({
        orgId: prac.id,
        name: `Unit A ${f.tag}`,
        deactivatedAt: null,
      }),
    )
    const unitB = await AppDataSource.getRepository(OperatingUnit).save(
      AppDataSource.getRepository(OperatingUnit).create({
        orgId: prac.id,
        name: `Unit B ${f.tag}`,
        deactivatedAt: null,
      }),
    )
    const pracDomain = `prac-unit-${f.tag}.example.com`
    const unitAdmin = await saveTestUser(prac, {
      isAdmin: true,
      isProvider: false,
      domain: pracDomain,
      prefix: 'uadm',
    })
    const unitsScopeCode = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code
    await saveTestMembership(unitAdmin.id, prac.id, { isAdmin: true, isProvider: false })
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: unitAdmin.id, orgId: prac.id },
      { nonclinicalScope: unitsScopeCode },
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save(
      AppDataSource.getRepository(UserOperatingUnitGrant).create({
        userId: unitAdmin.id,
        orgId: prac.id,
        operatingUnitId: unitA.id,
      }),
    )

    const memberInUnitA = await saveTestUser(prac, {
      isAdmin: false,
      isProvider: false,
      domain: pracDomain,
      prefix: 'mema',
    })
    await saveTestMembership(memberInUnitA.id, prac.id, { isAdmin: false, isProvider: false })
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: memberInUnitA.id, orgId: prac.id },
      { nonclinicalScope: unitsScopeCode },
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save(
      AppDataSource.getRepository(UserOperatingUnitGrant).create({
        userId: memberInUnitA.id,
        orgId: prac.id,
        operatingUnitId: unitA.id,
      }),
    )

    const memberInUnitB = await saveTestUser(prac, {
      isAdmin: false,
      isProvider: false,
      domain: pracDomain,
      prefix: 'memb',
    })
    await saveTestMembership(memberInUnitB.id, prac.id, { isAdmin: false, isProvider: false })
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: memberInUnitB.id, orgId: prac.id },
      { nonclinicalScope: unitsScopeCode },
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save(
      AppDataSource.getRepository(UserOperatingUnitGrant).create({
        userId: memberInUnitB.id,
        orgId: prac.id,
        operatingUnitId: unitB.id,
      }),
    )

    current = { userId: unitAdmin.id }
    const r9bUnitRes = await request(app).get(`/api/orgs/${prac.slug}/feature-holders`)
    expect(r9bUnitRes.status).toBe(200)
    const visibleMemberSlugs = (r9bUnitRes.body.members as Array<{ userSlug: string }>).map(
      (m) => m.userSlug,
    )
    expect(visibleMemberSlugs).toContain(unitAdmin.slug)
    expect(visibleMemberSlugs).toContain(memberInUnitA.slug)
    expect(visibleMemberSlugs).not.toContain(memberInUnitB.slug)
  })
})
