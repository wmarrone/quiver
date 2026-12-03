import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { IsNull } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import {
  createOrgWithMaterializedGrants,
  saveTestMembership,
  saveTestUser,
  type SessionState,
} from '../helpers/practiceGroupTestFixtures'
import {
  linkPortfolio,
  makeTestApp,
  NETWORK_TYPE,
  seedNetworkFixture,
} from './networkFeatureAssignmentsTestHarness'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

/**
 * QVR-176 integration coverage (part 1 of 3):
 * - AC1: peer isolation & VCP bind-target decoupling
 * - AC2: static (400) and dynamic (403) role ceiling
 * - AC3: assignment lifecycle (201 grant, 200 idempotent repeat POST, soft-revoke retention, re-grant)
 * - AC4: self-assignment 403 + AUTHZ_FORBIDDEN audit, missing org-admin.users.manage, non-regular-Network rejection
 * - AC6: per-practice IWMS filtering, 404 uncovered, cross-org practice-not-assigned (practice & practice group),
 *        PATCH narrowing, and system-actor transactional pruning
 */
describeOrSkip('QVR-176 feature assignments lifecycle & per-practice scope (AC1–AC4, AC6)', () => {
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

  it('AC1 & AC3: peer isolation, VCP bind-target decoupling, grant -> repeat POST 200 -> revoke -> 403 + soft-revoke retention', async () => {
    const f = await seedNetworkFixture()
    let current: SessionState | undefined = { userId: f.admin2.id }
    const app = makeTestApp(() => current)

    // AC1: admin2 (vcp.planner ON, facilities role-ceiling ON, NO assignment) denied on /api/locations
    const deniedLoc = await request(app).get('/api/locations')
    expect(deniedLoc.status).toBe(403)
    expect(deniedLoc.body.reason).toBe('not-assigned')

    const faBefore = await request(app).get('/api/me/feature-access')
    expect(faBefore.status).toBe(200)
    expect(faBefore.body.decisions['operational.facilities.manage']).toMatchObject({
      granted: false,
      visible: false,
      reason: 'not-assigned',
    })
    expect(faBefore.body.decisions['vcp.planner']).toMatchObject({
      granted: false,
      reason: 'not-assigned',
    })

    // QVR-281: planner is per person. It still does not require a facilities assignment.
    current = { userId: f.admin1.id }
    const assignPlanner = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'vcp.planner',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(assignPlanner.status).toBe(201)
    current = { userId: f.admin2.id }
    const bindTargets = await request(app).get('/api/vcp/planner/bind-targets')
    expect(bindTargets.status).toBe(200)
    expect(bindTargets.body.locations.map((l: { slug: string }) => l.slug)).toEqual(
      expect.arrayContaining([f.locA.slug, f.locB.slug, f.locC.slug]),
    )

    // AC3: admin1 assigns facilities (all practices) to admin2 -> 201 + FEATURE_ASSIGNMENT_GRANTED
    current = { userId: f.admin1.id }
    const created = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
        note: 'Private free-text rationale that must stay off audit details',
      })
    expect(created.status).toBe(201)
    expect(created.body.featureKey).toBe('operational.facilities.manage')
    expect(created.body.allPractices).toBe(true)
    const assignmentSlug = created.body.slug as string

    // Must-Fix #4: repeat POST for active slot returns 200 with existing assignment (idempotent, no 409)
    const repeat = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(repeat.status).toBe(200)
    expect(repeat.body.slug).toBe(assignmentSlug)

    // Must-Fix #5 & AC9: canonical FEATURE_ASSIGNMENT_GRANTED + networkSlug + practices + no note
    const dbRow = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail({
      slug: assignmentSlug,
    })
    expect(dbRow.note).toBe('Private free-text rationale that must stay off audit details')
    const grantedAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'FEATURE_ASSIGNMENT_GRANTED', resourceId: f.admin2.id },
      order: { id: 'DESC' },
    })
    expect(grantedAudit).not.toBeNull()
    expect(grantedAudit!.details).toMatchObject({
      assignmentSlug,
      networkSlug: f.net.slug,
      featureKey: 'operational.facilities.manage',
      practices: 'all',
    })
    expect(JSON.stringify(grantedAudit!.details)).not.toContain('Private free-text rationale')

    // AC1 peer isolation: admin2 gets 200 on /api/locations, peer admin1 STILL gets 403
    current = { userId: f.admin2.id }
    const allowedLoc = await request(app).get('/api/locations')
    expect(allowedLoc.status).toBe(200)
    expect((allowedLoc.body as Array<{ slug: string }>).map((l) => l.slug)).toEqual(
      expect.arrayContaining([f.locA.slug, f.locB.slug, f.locC.slug]),
    )

    current = { userId: f.admin1.id }
    const peerStillDenied = await request(app).get('/api/locations')
    expect(peerStillDenied.status).toBe(403)
    expect(peerStillDenied.body.reason).toBe('not-assigned')

    // AC3: Revoke -> 403 + FEATURE_ASSIGNMENT_REVOKED + soft-revoked row retained
    const revoked = await request(app)
      .post(`/api/feature-assignments/${assignmentSlug}/revoke`)
      .send({ reasonCode: 'role_change' })
    expect(revoked.status).toBe(200)
    expect(revoked.body.revokedAt).not.toBeNull()

    const retainedRow = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail({
      slug: assignmentSlug,
    })
    expect(retainedRow.revokedAt).not.toBeNull()
    expect(retainedRow.revokedByUserId).toBe(f.admin1.id)

    const revokeAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'FEATURE_ASSIGNMENT_REVOKED', resourceId: f.admin2.id },
      order: { id: 'DESC' },
    })
    expect(revokeAudit?.details).toMatchObject({
      networkSlug: f.net.slug,
      practices: 'all',
    })

    current = { userId: f.admin2.id }
    const afterRevoke = await request(app).get('/api/locations')
    expect(afterRevoke.status).toBe(403)
    expect(afterRevoke.body.reason).toBe('not-assigned')

    // Re-assigning same (user, org, feature) succeeds cleanly via active_slot generated column
    current = { userId: f.admin1.id }
    const recreated = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(recreated.status).toBe(201)
    expect(recreated.body.slug).not.toBe(assignmentSlug)
  })

  it('AC2 & AC4: enforces role ceiling (400 static + 403 dynamic), audits self-assignment 403, and rejects non-eligible orgs/keys', async () => {
    const f = await seedNetworkFixture()
    let current: SessionState | undefined = { userId: f.admin1.id }
    const app = makeTestApp(() => current)

    // AC4 & Must-Fix #6: self-assignment blocked on POST AND audited as AUTHZ_FORBIDDEN
    const selfCreate = await request(app)
      .post(`/api/users/${f.admin1.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(selfCreate.status).toBe(403)

    const selfCreateAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'AUTHZ_FORBIDDEN', actorUserId: f.admin1.id, resourceId: f.admin1.id },
      order: { id: 'DESC' },
    })
    expect(selfCreateAudit).not.toBeNull()
    expect(selfCreateAudit!.details).toMatchObject({
      reason: 'self_assignment_forbidden',
      userSlug: f.admin1.slug,
      networkSlug: f.net.slug,
    })

    // AC4: non-network-assigned key rejected (400)
    const nonNetKey = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'marketing.support_lists',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(nonNetKey.status).toBe(400)

    // AC4: Practice and Practice Group memberships rejected (400)
    const pg = await createOrgWithMaterializedGrants(`QVR176 PG ${f.tag}`, NETWORK_TYPE, true)
    const pgUser = await saveTestUser(pg, { isAdmin: true, isProvider: false, prefix: 'pgu' })
    await saveTestMembership(pgUser.id, pg.id, { isAdmin: true, isProvider: false })
    const practiceUser = await saveTestUser(f.practiceA, {
      isAdmin: true,
      isProvider: false,
      prefix: 'pru',
    })
    await saveTestMembership(practiceUser.id, f.practiceA.id, { isAdmin: true, isProvider: false })

    current = { userId: f.operator.id }
    const onPg = await request(app)
      .post(`/api/users/${pgUser.slug}/memberships/${pg.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(onPg.status).toBe(400)

    const onPractice = await request(app)
      .post(`/api/users/${practiceUser.slug}/memberships/${f.practiceA.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(onPractice.status).toBe(400)

    // AC4: caller without org-admin.users.manage gets 403
    current = { userId: f.staff.id }
    const noUsersManage = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(noUsersManage.status).toBe(403)

    // AC2 & Should-Fix #13: role ceiling off -> POST rejected with 400
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: f.net.id, roleKey: 'org_user', featureKey: 'operational.facilities.manage' },
      { enabled: false },
    )
    current = { userId: f.admin1.id }
    const ceilingOff = await request(app)
      .post(`/api/users/${f.staff.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(ceilingOff.status).toBe(400)

    // Assign to admin2, verify self-PATCH blocked (403 + audited), then lower ceiling dynamically -> 403
    const assigned = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: [f.practiceA.slug],
        reasonCode: 'role_responsibility',
      })
    expect(assigned.status).toBe(201)

    current = { userId: f.admin2.id }
    const selfPatch = await request(app)
      .patch(`/api/feature-assignments/${assigned.body.slug}`)
      .send({ practices: 'all' })
    expect(selfPatch.status).toBe(403)
    const selfPatchAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'AUTHZ_FORBIDDEN', actorUserId: f.admin2.id, resourceId: f.admin2.id },
      order: { id: 'DESC' },
    })
    expect(selfPatchAudit?.details).toMatchObject({ reason: 'self_assignment_forbidden' })

    // AC2 dynamic denial when role ceiling is lowered after assignment exists
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: f.net.id, roleKey: 'org_admin', featureKey: 'operational.facilities.manage' },
      { enabled: false },
    )
    const dynamicDenied = await request(app).get('/api/locations')
    expect(dynamicDenied.status).toBe(403)
    expect(dynamicDenied.body.reason).toBe('not-granted')
  })

  it('AC6: per-practice IWMS filtering, 404 uncovered, cross-org practice/practice-group 403, PATCH narrowing, and system-actor pruning', async () => {
    const f = await seedNetworkFixture()
    const subGroup = await createOrgWithMaterializedGrants(
      `QVR176 SubPG ${f.tag}`,
      NETWORK_TYPE,
      true,
    )
    await linkPortfolio(f.net, subGroup)

    let current: SessionState | undefined = { userId: f.admin1.id }
    const app = makeTestApp(() => current)

    // Assign facilities for [practiceA, practiceB] only
    const assigned = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: [f.practiceA.slug, f.practiceB.slug],
        reasonCode: 'role_responsibility',
      })
    expect(assigned.status).toBe(201)
    const assignmentSlug = assigned.body.slug as string

    current = { userId: f.admin2.id }
    const locs = await request(app).get('/api/locations')
    expect(locs.status).toBe(200)
    const locSlugs = (locs.body as Array<{ slug: string }>).map((l) => l.slug)
    expect(locSlugs).toContain(f.locA.slug)
    expect(locSlugs).toContain(f.locB.slug)
    expect(locSlugs).not.toContain(f.locC.slug)

    const contracts = await request(app).get('/api/vendor-contracts')
    expect(contracts.status).toBe(200)
    const contractSlugs = (contracts.body as Array<{ slug: string }>).map((c) => c.slug)
    expect(contractSlugs).toContain(f.contractA.slug)
    expect(contractSlugs).not.toContain(f.contractC.slug)

    const licenses = await request(app).get('/api/ops-licenses')
    expect(licenses.status).toBe(200)
    const licenseSlugs = (licenses.body as Array<{ slug: string }>).map((l) => l.slug)
    expect(licenseSlugs).toContain(f.licenseA.slug)
    expect(licenseSlugs).not.toContain(f.licenseC.slug)

    // Direct lookup & create at uncovered practice C return 404
    expect((await request(app).get(`/api/locations/${f.locC.slug}`)).status).toBe(404)
    expect(
      (
        await request(app).post('/api/locations').send({
          ownerPracticeSlug: f.practiceC.slug,
          name: 'Blocked Location at C',
          type: 'physical',
        })
      ).status,
    ).toBe(404)

    // X-Org-Context into uncovered practice C -> 403 practice-not-assigned
    const switchedC = await request(app)
      .get('/api/locations')
      .set('X-Org-Context', f.practiceC.slug)
    expect(switchedC.status).toBe(403)
    expect(switchedC.body.reason).toBe('practice-not-assigned')

    // Must-Fix #2: X-Org-Context into a practice group / sub-network under selected-practices -> 403 practice-not-assigned
    const switchedSubGroup = await request(app)
      .get('/api/locations')
      .set('X-Org-Context', subGroup.slug)
    expect(switchedSubGroup.status).toBe(403)
    expect(switchedSubGroup.body.reason).toBe('practice-not-assigned')

    // X-Org-Context into covered practice A -> 200
    const switchedA = await request(app)
      .get('/api/locations')
      .set('X-Org-Context', f.practiceA.slug)
    expect(switchedA.status).toBe(200)
    expect((switchedA.body as Array<{ slug: string }>).map((l) => l.slug)).toEqual([f.locA.slug])

    // PATCH narrowing [A, B] -> [A] audits beforePractices / afterPractices + networkSlug
    current = { userId: f.admin1.id }
    const patched = await request(app)
      .patch(`/api/feature-assignments/${assignmentSlug}`)
      .send({ practices: [f.practiceA.slug] })
    expect(patched.status).toBe(200)
    expect(patched.body.practices.map((p: { slug: string }) => p.slug)).toEqual([f.practiceA.slug])

    const patchAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'FEATURE_ASSIGNMENT_UPDATED', resourceId: f.admin2.id },
      order: { id: 'DESC' },
    })
    expect(patchAudit?.details).toMatchObject({
      networkSlug: f.net.slug,
      beforePractices: [f.practiceA.slug, f.practiceB.slug].sort(),
      afterPractices: [f.practiceA.slug],
    })

    current = { userId: f.admin2.id }
    const afterNarrow = await request(app).get('/api/locations')
    expect(afterNarrow.status).toBe(200)
    expect((afterNarrow.body as Array<{ slug: string }>).map((l) => l.slug)).toEqual([f.locA.slug])

    // Widen back to [A, B], then remove relA -> prunes A with system-actor audit row (Must-Fix #7)
    current = { userId: f.admin1.id }
    await request(app)
      .patch(`/api/feature-assignments/${assignmentSlug}`)
      .send({ practices: [f.practiceA.slug, f.practiceB.slug] })

    current = { userId: f.operator.id }
    expect((await request(app).delete(`/api/org-relationships/${f.relA.slug}`)).status).toBe(204)

    const platformOrg = await AppDataSource.getRepository(Org).findOneOrFail({
      where: { type: PLATFORM_ORG_TYPE_CODE, deactivatedAt: IsNull() },
      order: { id: 'ASC' },
    })

    const pruneUpdateAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'FEATURE_ASSIGNMENT_UPDATED', resourceId: f.admin2.id },
      order: { id: 'DESC' },
    })
    expect(pruneUpdateAudit?.actorUserId).toBeNull()
    expect(pruneUpdateAudit?.actorOrgId).toBe(platformOrg.id)
    expect(pruneUpdateAudit?.effectiveOrgId).toBe(f.net.id)
    expect(pruneUpdateAudit?.details).toMatchObject({
      systemActor: 'feature-assignment-pruner',
      networkSlug: f.net.slug,
      afterPractices: [f.practiceB.slug],
      trigger: 'relationship_removed',
    })

    // Removing relB removes the last covered practice -> auto-revokes with system-actor audit row
    expect((await request(app).delete(`/api/org-relationships/${f.relB.slug}`)).status).toBe(204)

    const prunedRow = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail({
      slug: assignmentSlug,
    })
    expect(prunedRow.revokedAt).not.toBeNull()
    expect(prunedRow.revokedByUserId).toBeNull()
    expect(prunedRow.revokedVia).toBe('system')

    const pruneRevokeAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'FEATURE_ASSIGNMENT_REVOKED', resourceId: f.admin2.id },
      order: { id: 'DESC' },
    })
    expect(pruneRevokeAudit?.actorUserId).toBeNull()
    expect(pruneRevokeAudit?.actorOrgId).toBe(platformOrg.id)
    expect(pruneRevokeAudit?.effectiveOrgId).toBe(f.net.id)
    expect(pruneRevokeAudit?.details).toMatchObject({
      systemActor: 'feature-assignment-pruner',
      networkSlug: f.net.slug,
      revokedVia: 'system',
      trigger: 'relationship_removed',
    })
  })
})
