import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import request from 'supertest'
import type { Express, Request, RequestHandler } from 'express'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { Location } from '../../../apps/api/src/entities/Location'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { ScheduledWorkItem } from '../../../apps/api/src/entities/ScheduledWorkItem'
import { User } from '../../../apps/api/src/entities/User'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { createAuditContextMiddleware } from '../../../apps/api/src/middleware/auditContext'
import { createOrgContextMiddleware } from '../../../apps/api/src/middleware/orgContext'
import { createLocationsRouter } from '../../../apps/api/src/routes/locations'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'
import type { Principal } from '../../../apps/api/src/types/principal'
import { recheckVcpPrecomputeRequester } from '../../../apps/api/src/services/workQueue/vcpPrecomputeAccess'
import {
  enqueueLocationTimeZoneChange,
  enqueueScheduledWork,
  type VcpPrecomputeOrigin,
} from '../../../apps/api/src/services/workQueue/scheduledWorkQueue'
import { describeDb } from '../setup'

const requireFromApi = createRequire(
  join(dirname(fileURLToPath(import.meta.url)), '../../../apps/api/package.json'),
)
type ExpressFactory = {
  (): Express
  json: () => RequestHandler
}
const express = requireFromApi('express') as ExpressFactory

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const practiceScope = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code
const unitsScope = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code

type Seed = {
  practice: Org
  otherPractice: Org
  platform: Org
  operator: User
  nonAdminPlatform: User
  fullMember: User
  unitsMember: User
  foreignMember: User
  unit: OperatingUnit
}

let seed: Seed

function membership(
  userId: number,
  orgId: number,
  nonclinicalScope: number,
  isAdmin: boolean,
): UserOrgMembership {
  return AppDataSource.getRepository(UserOrgMembership).create({
    userId,
    orgId,
    isAdmin,
    isProvider: false,
    nonclinicalScope,
    cdrEhrUserId: null,
    deactivatedAt: null,
  })
}

async function makeOrg(name: string, type: number, isHipaaCe: boolean): Promise<Org> {
  const org = new Org()
  org.name = name
  org.type = type
  org.isHipaaCe = isHipaaCe
  org.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(org)
}

async function makeUser(org: Org, isAdmin: boolean): Promise<User> {
  const user = new User()
  user.slug = generateSlug()
  user.email = `recheck-${generateSlug()}@example.com`
  user.firstName = 'Recheck'
  user.lastName = 'Fixture'
  user.orgId = org.id
  user.isAdmin = isAdmin
  user.isProvider = false
  user.cognitoSub = null
  user.deactivatedAt = null
  user.lastLoginAt = null
  return AppDataSource.getRepository(User).save(user)
}

function check(
  origin: VcpPrecomputeOrigin,
  userId: number,
  orgId: number,
  actingAsUserId: number | null,
) {
  return recheckVcpPrecomputeRequester(AppDataSource, {
    origin,
    userId,
    orgId,
    actingAsUserId,
  })
}

async function deleteWork(current: Seed): Promise<void> {
  const orgIds = [current.practice.id, current.otherPractice.id, current.platform.id]
  await AppDataSource.query(
    `DELETE FROM scheduled_work_item WHERE org_id IN (${orgIds.map(() => '?').join(',')})`,
    orgIds,
  )
}

async function setDeactivated(kind: 'user' | 'org', id: number, deactivatedAt: Date | null) {
  if (kind === 'user') {
    await AppDataSource.getRepository(User).update({ id }, { deactivatedAt })
    return
  }
  await AppDataSource.getRepository(Org).update({ id }, { deactivatedAt })
}

describeDb('vcp precompute requester re-check', () => {
  beforeAll(async () => {
    const practice = await makeOrg(`Recheck practice ${generateSlug()}`, practiceType, true)
    const otherPractice = await makeOrg(`Recheck other ${generateSlug()}`, practiceType, true)
    const platform = await makeOrg(
      `Recheck platform ${generateSlug()}`,
      PLATFORM_ORG_TYPE_CODE,
      false,
    )
    const unit = new OperatingUnit()
    unit.orgId = practice.id
    unit.slug = generateSlug()
    unit.name = 'North unit'
    unit.code = null
    unit.deactivatedAt = null
    const savedUnit = await AppDataSource.getRepository(OperatingUnit).save(unit)
    const operator = await makeUser(platform, true)
    const nonAdminPlatform = await makeUser(platform, false)
    const fullMember = await makeUser(practice, true)
    const unitsMember = await makeUser(practice, true)
    const foreignMember = await makeUser(otherPractice, true)
    await AppDataSource.getRepository(UserOrgMembership).save([
      membership(operator.id, platform.id, practiceScope, true),
      membership(nonAdminPlatform.id, platform.id, practiceScope, false),
      membership(fullMember.id, practice.id, practiceScope, true),
      membership(unitsMember.id, practice.id, unitsScope, true),
      membership(foreignMember.id, otherPractice.id, practiceScope, true),
    ])
    await AppDataSource.getRepository(UserOperatingUnitGrant).save(
      AppDataSource.getRepository(UserOperatingUnitGrant).create({
        userId: unitsMember.id,
        orgId: practice.id,
        operatingUnitId: savedUnit.id,
      }),
    )
    const grant = new OrgFeatureGrant()
    grant.orgId = practice.id
    grant.roleKey = 'practice_manager'
    grant.featureKey = 'org-admin.locations.manage'
    grant.enabled = true
    await AppDataSource.getRepository(OrgFeatureGrant).save(grant)
    seed = {
      practice,
      otherPractice,
      platform,
      operator,
      nonAdminPlatform,
      fullMember,
      unitsMember,
      foreignMember,
      unit: savedUnit,
    }
  })

  beforeEach(async () => {
    await deleteWork(seed)
  })

  afterAll(async () => {
    if (seed == null) return
    const orgIds = [seed.practice.id, seed.otherPractice.id, seed.platform.id]
    const userIds = [
      seed.operator.id,
      seed.nonAdminPlatform.id,
      seed.fullMember.id,
      seed.unitsMember.id,
      seed.foreignMember.id,
    ]
    await AppDataSource.query(
      `DELETE FROM location_hours WHERE location_id IN (SELECT id FROM location WHERE org_id IN (${orgIds.join(',')}))`,
    )
    for (const orgId of orgIds) {
      await AppDataSource.getRepository(Location).delete({ orgId })
      await AppDataSource.getRepository(ScheduledWorkItem).delete({ orgId })
      await AppDataSource.getRepository(UserOperatingUnitGrant).delete({ orgId })
      await AppDataSource.getRepository(UserOrgMembership).delete({ orgId })
      await AppDataSource.getRepository(OrgFeatureGrant).delete({ orgId })
      await AppDataSource.getRepository(OperatingUnit).delete({ orgId })
    }
    await AppDataSource.query(
      `DELETE FROM audit_log WHERE effective_org_id IN (${orgIds.join(',')}) OR actor_user_id IN (${userIds.join(',')})`,
    )
    for (const id of userIds) {
      await AppDataSource.getRepository(User).delete({ id })
    }
    for (const id of orgIds) {
      await AppDataSource.getRepository(Org).delete({ id })
    }
  })

  it('allows an operator planner rebuild for a practice the operator does not belong to', async () => {
    await expect(check('operator', seed.operator.id, seed.practice.id, null)).resolves.toEqual({
      ok: true,
      actingAsUserId: null,
    })
  })

  it('allows an operator follow-on the same way', async () => {
    await expect(
      check('operator-follow-on', seed.operator.id, seed.practice.id, null),
    ).resolves.toEqual({ ok: true, actingAsUserId: null })
  })

  it('refuses an operator run that was queued while impersonating', async () => {
    await expect(
      check('operator', seed.operator.id, seed.practice.id, seed.fullMember.id),
    ).resolves.toEqual({ ok: false, reason: 'impersonating' })
  })

  it('refuses an operator follow-on from someone who is not a platform administrator', async () => {
    await expect(
      check('operator-follow-on', seed.nonAdminPlatform.id, seed.practice.id, null),
    ).resolves.toEqual({ ok: false, reason: 'not_operator' })
  })

  it('refuses a deactivated operator', async () => {
    await setDeactivated('user', seed.operator.id, new Date())
    try {
      await expect(check('operator', seed.operator.id, seed.practice.id, null)).resolves.toEqual({
        ok: false,
        reason: 'requester_inactive',
      })
    } finally {
      await setDeactivated('user', seed.operator.id, null)
    }
  })

  it('allows a time-zone save by a practice member with full location access', async () => {
    await expect(
      check('timezone-save', seed.fullMember.id, seed.practice.id, null),
    ).resolves.toEqual({ ok: true, actingAsUserId: null })
  })

  it('refuses a time-zone save by a member limited to some units', async () => {
    await expect(
      check('timezone-save', seed.unitsMember.id, seed.practice.id, null),
    ).resolves.toEqual({ ok: false, reason: 'not_unrestricted' })
  })

  it('refuses a time-zone save for a practice the member does not belong to', async () => {
    await expect(
      check('timezone-save', seed.foreignMember.id, seed.practice.id, null),
    ).resolves.toEqual({ ok: false, reason: 'requester_not_member' })
  })

  it('allows a time-zone save by a platform operator working through org context', async () => {
    await expect(check('timezone-save', seed.operator.id, seed.practice.id, null)).resolves.toEqual(
      {
        ok: true,
        actingAsUserId: null,
      },
    )
  })

  it('allows an impersonated time-zone save when the target still has full access', async () => {
    await expect(
      check('timezone-save', seed.operator.id, seed.practice.id, seed.fullMember.id),
    ).resolves.toEqual({ ok: true, actingAsUserId: seed.fullMember.id })
  })

  it('refuses an impersonated time-zone save when the target is limited to some units', async () => {
    await expect(
      check('timezone-save', seed.operator.id, seed.practice.id, seed.unitsMember.id),
    ).resolves.toEqual({ ok: false, reason: 'not_unrestricted' })
  })

  it('refuses an impersonated time-zone save when the target is not a member of the practice', async () => {
    await expect(
      check('timezone-save', seed.operator.id, seed.practice.id, seed.foreignMember.id),
    ).resolves.toEqual({ ok: false, reason: 'acting_as_not_member' })
  })

  it('refuses an impersonated time-zone save when the requester is no longer an administrator', async () => {
    await expect(
      check('timezone-save', seed.nonAdminPlatform.id, seed.practice.id, seed.fullMember.id),
    ).resolves.toEqual({ ok: false, reason: 'not_operator' })
  })

  it('refuses a run for a deactivated practice', async () => {
    await setDeactivated('org', seed.practice.id, new Date())
    try {
      await expect(check('operator', seed.operator.id, seed.practice.id, null)).resolves.toEqual({
        ok: false,
        reason: 'org_inactive',
      })
    } finally {
      await setDeactivated('org', seed.practice.id, null)
    }
  })

  it('records the operator as requester and the impersonated user as acting-as', async () => {
    const principal = testPrincipal({
      userId: seed.fullMember.id,
      actingAsUserId: seed.fullMember.id,
      homeUserId: seed.operator.id,
      homeIsAdmin: true,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      orgId: seed.practice.id,
      orgSlug: seed.practice.slug,
      isAdmin: true,
      orgType: seed.practice.type,
      roleKeys: roleKeysForUser(seed.practice.type, false, true, false),
      effectiveOrgId: seed.practice.id,
      effectiveOrgSlug: seed.practice.slug,
      effectiveOrgType: seed.practice.type,
    })
    const app = express()
    app.use(express.json())
    app.use(createAuditContextMiddleware(AppDataSource))
    app.use((req, _res, next) => {
      ;(req as Request & { principal?: Principal }).principal = principal
      next()
    })
    app.use(createOrgContextMiddleware(AppDataSource))
    app.use('/api/locations', createLocationsRouter(AppDataSource))

    const created = await request(app)
      .post('/api/locations')
      .send({
        name: 'Downtown',
        type: 'physical',
        clinicType: 'primary',
        tenure: 'owned',
        hasMortgage: true,
        operatingSchedule: 'full_time',
        operationalStatus: 'active',
        timeZone: 'America/Chicago',
        treatmentRoomCount: 4,
        squareFootage: 2500,
      })
      .expect(201)

    await request(app)
      .patch(`/api/locations/${created.body.slug as string}`)
      .send({ timeZone: 'America/Denver' })
      .expect(200)

    const rows = (await AppDataSource.query(
      `SELECT requested_by_user_id AS requestedByUserId, acting_as_user_id AS actingAsUserId, origin
         FROM scheduled_work_item
        WHERE org_id = ? AND kind = 'vcp.recompute_visit_dates' AND status = 'pending'`,
      [seed.practice.id],
    )) as Array<{ requestedByUserId: number; actingAsUserId: number; origin: string }>
    expect(rows).toEqual([
      {
        requestedByUserId: seed.operator.id,
        actingAsUserId: seed.fullMember.id,
        origin: 'timezone-save',
      },
    ])
  })

  it('keeps a non-impersonated visit-date enqueue when a time-zone save arrives second', async () => {
    await enqueueScheduledWork(AppDataSource, {
      orgId: seed.practice.id,
      kind: 'vcp.recompute_visit_dates',
      payload: { scope: 'org' },
      requestedByUserId: seed.operator.id,
      precomputeOrigin: 'operator-follow-on',
      recordJobAudit: false,
    })
    await enqueueLocationTimeZoneChange(AppDataSource, {
      orgId: seed.practice.id,
      locationSlug: 'north',
      previousTimeZone: 'America/Chicago',
      nextTimeZone: 'America/Denver',
      requestedByUserId: seed.operator.id,
      actingAsUserId: seed.fullMember.id,
      recordJobAudit: false,
    })
    await expect(pendingIdentity(seed.practice.id)).resolves.toEqual({
      requestedByUserId: seed.operator.id,
      origin: 'operator-follow-on',
      actingAsUserId: null,
    })
  })

  it('keeps an impersonated time-zone save when a visit-date enqueue arrives second', async () => {
    await enqueueLocationTimeZoneChange(AppDataSource, {
      orgId: seed.practice.id,
      locationSlug: 'north',
      previousTimeZone: 'America/Chicago',
      nextTimeZone: 'America/Denver',
      requestedByUserId: seed.operator.id,
      actingAsUserId: seed.fullMember.id,
      recordJobAudit: false,
    })
    await enqueueScheduledWork(AppDataSource, {
      orgId: seed.practice.id,
      kind: 'vcp.recompute_visit_dates',
      payload: { scope: 'org' },
      requestedByUserId: seed.operator.id,
      precomputeOrigin: 'operator-follow-on',
      recordJobAudit: false,
    })
    await expect(pendingIdentity(seed.practice.id)).resolves.toEqual({
      requestedByUserId: seed.operator.id,
      origin: 'timezone-save',
      actingAsUserId: seed.fullMember.id,
    })
  })

  it('takes origin and acting-as from the writer who supplies the first requester', async () => {
    await enqueueScheduledWork(AppDataSource, {
      orgId: seed.practice.id,
      kind: 'vcp.recompute_visit_dates',
      payload: { scope: 'org' },
      requestedByUserId: null,
      precomputeOrigin: 'operator-follow-on',
      recordJobAudit: false,
    })
    await enqueueLocationTimeZoneChange(AppDataSource, {
      orgId: seed.practice.id,
      locationSlug: 'north',
      previousTimeZone: 'America/Chicago',
      nextTimeZone: 'America/Denver',
      requestedByUserId: seed.operator.id,
      actingAsUserId: seed.fullMember.id,
      recordJobAudit: false,
    })
    await expect(pendingIdentity(seed.practice.id)).resolves.toEqual({
      requestedByUserId: seed.operator.id,
      origin: 'timezone-save',
      actingAsUserId: seed.fullMember.id,
    })
  })
})

type PendingIdentity = {
  requestedByUserId: number
  origin: string
  actingAsUserId: number | null
}

async function pendingIdentity(orgId: number): Promise<PendingIdentity> {
  const rows = (await AppDataSource.query(
    `SELECT requested_by_user_id AS requestedByUserId, origin, acting_as_user_id AS actingAsUserId
       FROM scheduled_work_item
      WHERE org_id = ? AND kind = 'vcp.recompute_visit_dates' AND status = 'pending'`,
    [orgId],
  )) as PendingIdentity[]
  const row = rows[0]
  if (row == null) throw new Error('expected a pending visit-date row')
  return {
    requestedByUserId: Number(row.requestedByUserId),
    origin: row.origin,
    actingAsUserId: row.actingAsUserId == null ? null : Number(row.actingAsUserId),
  }
}
