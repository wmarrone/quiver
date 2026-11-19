import request from 'supertest'
import type { Express } from 'express'
import type { EntitySubscriberInterface, InsertEvent } from 'typeorm'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { Contact } from '../../../apps/api/src/entities/Contact'
import { Equipment } from '../../../apps/api/src/entities/Equipment'
import { Location } from '../../../apps/api/src/entities/Location'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { OperatingUnitMemberLocation } from '../../../apps/api/src/entities/OperatingUnitMemberLocation'
import { OperatingUnitMemberUnit } from '../../../apps/api/src/entities/OperatingUnitMemberUnit'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { OrgOperationalProfile } from '../../../apps/api/src/entities/OrgOperationalProfile'
import { OpsLicense } from '../../../apps/api/src/entities/OpsLicense'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { Vendor } from '../../../apps/api/src/entities/Vendor'
import { VendorContract } from '../../../apps/api/src/entities/VendorContract'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import {
  ASSISTANT_REDIRECT_ALLOW,
  connectAssistant,
  setAssistantFlag,
  type ConnectedAssistant,
} from '../helpers/assistantConnect'
import {
  ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS,
  holdAssistantSettings,
  setAssistantSetting,
  type AssistantSettingsHold,
} from '../helpers/assistantSettings'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import { seedOrg, seedRelationship } from '../seed'
import { describeDb } from '../setup'

const { exchangeAuthorizationCode, refreshWithRefreshToken } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
  refreshWithRefreshToken: vi.fn(),
}))

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return { ...actual, exchangeAuthorizationCode, refreshWithRefreshToken }
})

const PROFILE_INSERT_OVERLAP_MS = 30_000

/**
 * The profile write looks the row up, then inserts. The org unique key
 * answers 409 only when that second insert is still in flight. Promise.all
 * does not promise the overlap: if the first insert commits first, the
 * second request finds the row and updates it. Hold the first insert until
 * the second insert of the same org has started, which is after both lookups
 * have already seen no row.
 */
function holdOverlappingProfileInserts(orgId: number): () => void {
  let arrived = 0
  let releaseWait = (): void => undefined
  const bothArrived = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('overlapping profile inserts did not meet'))
    }, PROFILE_INSERT_OVERLAP_MS)
    releaseWait = () => {
      clearTimeout(timer)
      resolve()
    }
  })
  const subscriber: EntitySubscriberInterface<OrgOperationalProfile> = {
    listenTo: () => OrgOperationalProfile,
    async beforeInsert(event: InsertEvent<OrgOperationalProfile>) {
      if (event.entity.orgId !== orgId) return
      arrived += 1
      if (arrived === 1) {
        await bothArrived
        return
      }
      releaseWait()
    },
  }
  AppDataSource.subscribers.push(subscriber)
  return () => {
    const index = AppDataSource.subscribers.indexOf(subscriber)
    if (index >= 0) AppDataSource.subscribers.splice(index, 1)
    releaseWait()
  }
}

const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const supportService = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const practiceScope = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code
const unitsScope = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code

type ToolResult = {
  isError?: boolean
  structuredContent?: {
    status?: number
    created?: boolean
    body?: Record<string, unknown>
    problem?: { type?: string; status?: number }
  }
}

describeDb('integration: IWMS write parity, denials, profile, and unit audit', () => {
  let app: Express
  let signingKey: Parameters<typeof connectAssistant>[1]
  let settings: AssistantSettingsHold | undefined
  let id = 0

  const mcp = async (who: ConnectedAssistant, name: string, args: unknown) => {
    const res = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${who.access}`)
      .send({
        jsonrpc: '2.0',
        id: ++id,
        method: 'tools/call',
        params: { name, arguments: args },
      })
    return res.body.result as ToolResult
  }

  const connect = (orgId: number, local: string, admin = true) =>
    connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      orgId,
      `${local}@${generateSlug()}.parity.test`,
      { write: true, admin },
    )

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    await setAssistantSetting('platform.assistant_mcp_write', true)
    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    signingKey = started.idTokenSigningKey
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  async function latest(action: string, userId: number) {
    return AppDataSource.getRepository(AuditLog).findOne({
      where: { action, actorUserId: userId },
      order: { id: 'DESC' },
    })
  }

  function expectProblem(result: ToolResult, status: number, type: string) {
    expect(result.isError).toBe(true)
    if (type === '/problems/cross-org-denied') {
      expect(result.structuredContent).toEqual({ type, status })
      return
    }
    expect(result.structuredContent).toMatchObject({
      status,
      problem: { type, status },
    })
  }

  it('creates and reactivates an org profile through MCP and matches the session row', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Profile practice', type: practiceType })
    const admin = await connect(practice.id, 'profile')
    const session = await admin.agent.patch('/api/org-profile').send({ notes: 'from the session' })
    expect(session.status).toBe(201)
    expect(session.body.reactivated).toBeUndefined()

    const other = await seedOrg(AppDataSource, { name: 'Profile mcp', type: practiceType })
    const writer = await connect(other.id, 'profilemcp')
    const created = await mcp(writer, 'update_iwms_record', {
      resource: 'org_profile',
      data: { notes: 'from the session' },
    })
    expect(created.isError).toBe(false)
    expect(created.structuredContent?.created).toBe(true)
    expect(created.structuredContent?.body).toMatchObject({
      notes: 'from the session',
    })
    expect(created.structuredContent?.body).not.toHaveProperty('orgId')
    expect(created.structuredContent?.body).not.toHaveProperty('id')
    const attempt = await latest('assistant.mcp', writer.userId)
    expect(attempt?.details).toMatchObject({ phase: 'result', outcome: 'ok' })
    const createdAttempt = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'assistant.mcp', actorUserId: writer.userId },
      order: { id: 'ASC' },
    })
    expect(createdAttempt?.details).toMatchObject({ phase: 'attempt', iwmsResource: 'org_profile' })
    expect(createdAttempt?.details).not.toHaveProperty('targetPracticeSlug')
    expect(createdAttempt?.details).not.toHaveProperty('targetSlug')
    const entity = await latest('ORG_OPERATIONAL_PROFILE_CREATED', writer.userId)
    expect(entity?.details).toMatchObject({
      targetPracticeSlug: null,
      changed: ['notes'],
      assistant: {
        via: 'mcp',
        mcpCallId: (createdAttempt?.details as { mcpCallId: string }).mcpCallId,
      },
    })

    const storedSession = await AppDataSource.getRepository(OrgOperationalProfile).findOneByOrFail({
      orgId: practice.id,
    })
    const storedMcp = await AppDataSource.getRepository(OrgOperationalProfile).findOneByOrFail({
      orgId: other.id,
    })
    expect(storedMcp.notes).toBe(storedSession.notes)

    const owner = await AppDataSource.getRepository(Contact).save(
      AppDataSource.getRepository(Contact).create({
        orgId: other.id,
        slug: generateSlug(),
        prefix: null,
        firstName: 'Pat',
        lastName: 'Owner',
        suffix: null,
        email: null,
        phone: null,
        phoneExt: null,
        title: null,
        notes: null,
        deactivatedAt: new Date(),
      }),
    )
    const profiles = AppDataSource.getRepository(OrgOperationalProfile)
    storedMcp.taxId = '12-3456789'
    storedMcp.ownerContactId = owner.id
    storedMcp.deactivatedAt = new Date()
    await profiles.save(storedMcp)

    const reactivated = await mcp(writer, 'update_iwms_record', {
      resource: 'org_profile',
      data: { notes: 'restored' },
    })
    expect(reactivated.isError).toBe(false)
    expect(reactivated.structuredContent?.created).toBeUndefined()
    expect(reactivated.structuredContent?.body).toMatchObject({
      reactivated: true,
      taxId: '12-3456789',
      ownerContactSlug: owner.slug,
      notes: 'restored',
    })
    expect((await latest('ORG_OPERATIONAL_PROFILE_UPDATED', writer.userId))?.details).toMatchObject(
      {
        reactivated: true,
        changed: ['notes'],
      },
    )

    const beforeRepeat = await AppDataSource.getRepository(AuditLog).count({
      where: { actorUserId: writer.userId, action: 'ORG_OPERATIONAL_PROFILE_UPDATED' },
    })
    const repeat = await mcp(writer, 'update_iwms_record', {
      resource: 'org_profile',
      data: { notes: 'restored' },
    })
    expect(repeat.structuredContent?.body?.reactivated).toBeUndefined()
    expect(
      await AppDataSource.getRepository(AuditLog).count({
        where: { actorUserId: writer.userId, action: 'ORG_OPERATIONAL_PROFILE_UPDATED' },
      }),
    ).toBe(beforeRepeat)
  })

  it('records unit moves on the route and on import, including a deactivated previous unit', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Move practice', type: practiceType })
    const admin = await connect(practice.id, 'move')
    const first = await admin.agent.post('/api/operating-units').send({ name: 'Old clinic' })
    const second = await admin.agent.post('/api/operating-units').send({ name: 'New clinic' })
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)

    const created = await mcp(admin, 'create_iwms_record', {
      resource: 'location',
      data: { name: 'Front desk', type: 'physical', operatingUnitSlug: first.body.slug },
    })
    expect(created.isError).toBe(false)
    const locationSlug = created.structuredContent?.body?.slug as string
    expect((await latest('LOCATION_CREATED', admin.userId))?.details).toMatchObject({
      operatingUnit: { from: null, to: first.body.slug },
      removedGroupUnitSlugs: [],
      assistant: { via: 'mcp' },
    })

    await AppDataSource.getRepository(OperatingUnit).update(
      { id: first.body.id as number },
      { deactivatedAt: new Date() },
    )
    const moved = await mcp(admin, 'update_iwms_record', {
      resource: 'location',
      slug: locationSlug,
      data: { operatingUnitSlug: second.body.slug },
    })
    expect(moved.isError).toBe(false)
    expect((await latest('LOCATION_UPDATED', admin.userId))?.details).toMatchObject({
      operatingUnit: { from: first.body.slug, to: second.body.slug },
      removedGroupUnitSlugs: [],
      assistant: { via: 'mcp' },
    })

    const imported = await admin.agent.post('/api/locations/import').send({
      dryRun: false,
      rows: [{ name: 'Imported', type: 'physical', operatingUnit: second.body.slug }],
      actions: [{ rowIndex: 0, action: 'create' }],
    })
    expect(imported.status).toBe(200)
    expect((await latest('LOCATION_CREATED', admin.userId))?.details).toMatchObject({
      source: 'import',
      operatingUnit: { from: null, to: second.body.slug },
      removedGroupUnitSlugs: [],
    })
    expect((await latest('LOCATION_CREATED', admin.userId))?.details).not.toHaveProperty(
      'assistant',
    )

    const zoned = await mcp(admin, 'update_iwms_record', {
      resource: 'location',
      slug: locationSlug,
      data: { timeZone: 'America/Chicago' },
    })
    expect(zoned.isError).toBe(false)
    expect((await latest('scheduled_work.enqueue', admin.userId))?.details).toMatchObject({
      kind: 'vcp.recompute_visit_dates',
      assistant: { via: 'mcp' },
    })
  })

  it('records the previous member set and a group membership dropped by a unit move', async () => {
    const group = await seedOrg(AppDataSource, { name: 'Member group', type: networkType })
    await AppDataSource.getRepository(Org).update({ id: group.id }, { isPracticeGroup: true })
    const member = await seedOrg(AppDataSource, { name: 'Member clinic', type: practiceType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: group.id,
      targetOrgId: member.id,
      context: portfolio,
    })
    const admin = await connect(group.id, 'group')
    const leaf = await admin.agent
      .post('/api/operating-units')
      .send({ name: 'Leaf', ownerPracticeSlug: member.slug })
    const groupUnit = await admin.agent.post('/api/operating-units').send({ name: 'Group' })
    expect(leaf.status).toBe(201)
    expect(groupUnit.status).toBe(201)
    const location = await AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId: member.id,
        name: 'Direct site',
        type: 'physical',
        country: 'US',
        operatingUnitId: null,
        deactivatedAt: null,
      }),
    )
    const replaced = await mcp(admin, 'update_iwms_record', {
      resource: 'operating_unit_members',
      slug: groupUnit.body.slug,
      data: { leafUnitSlugs: [leaf.body.slug], locationSlugs: [location.slug] },
    })
    expect(replaced.isError).toBe(false)
    expect(replaced.structuredContent?.body?.memberLeafUnits).toEqual([
      expect.objectContaining({ slug: leaf.body.slug }),
    ])
    expect((await latest('OPERATING_UNIT_UPDATED', admin.userId))?.details).toMatchObject({
      changed: ['members'],
      previousLeafUnitSlugs: [],
      previousLocationSlugs: [],
      assistant: { via: 'mcp' },
    })

    const moved = await mcp(admin, 'update_iwms_record', {
      resource: 'location',
      slug: location.slug,
      data: { operatingUnitSlug: leaf.body.slug },
    })
    expect(moved.isError).toBe(false)
    expect((await latest('LOCATION_UPDATED', admin.userId))?.details).toMatchObject({
      operatingUnit: { from: null, to: leaf.body.slug },
      removedGroupUnitSlugs: [groupUnit.body.slug],
    })
    expect(
      await AppDataSource.getRepository(OperatingUnitMemberLocation).count({
        where: { locationId: location.id },
      }),
    ).toBe(0)
  })

  it('stores the same row from the session and from MCP', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Parity practice', type: practiceType })
    const admin = await connect(practice.id, 'parity')
    const vendor = await AppDataSource.getRepository(Vendor).save(
      AppDataSource.getRepository(Vendor).create({
        orgId: practice.id,
        slug: generateSlug(),
        name: 'Parity HVAC',
        website: null,
        phone: null,
        phoneExt: null,
        addressLine1: null,
        addressLine2: null,
        city: null,
        state: null,
        postalCode: null,
        country: 'US',
        notes: null,
        defaultContactId: null,
        deactivatedAt: null,
      }),
    )

    const sessionLocation = await admin.agent
      .post('/api/locations')
      .send({ name: 'Parity', type: 'physical' })
    const mcpLocation = await mcp(admin, 'create_iwms_record', {
      resource: 'location',
      data: { name: 'Parity', type: 'physical' },
    })
    expect(sessionLocation.status).toBe(201)
    expect(mcpLocation.isError).toBe(false)
    const locations = await AppDataSource.getRepository(Location).find({
      where: { orgId: practice.id },
      order: { id: 'ASC' },
    })
    expect(locations.map((row) => ({ name: row.name, type: row.type }))).toEqual([
      { name: 'Parity', type: 'physical' },
      { name: 'Parity', type: 'physical' },
    ])
    const sessionRename = await admin.agent
      .patch(`/api/locations/${sessionLocation.body.slug}`)
      .send({ name: 'Parity renamed' })
    const mcpRename = await mcp(admin, 'update_iwms_record', {
      resource: 'location',
      slug: mcpLocation.structuredContent?.body?.slug,
      data: { name: 'Parity renamed' },
    })
    expect(sessionRename.status).toBe(200)
    expect(mcpRename.isError).toBe(false)
    const renamed = await AppDataSource.getRepository(Location).find({
      where: { orgId: practice.id },
      order: { id: 'ASC' },
    })
    expect(renamed.map((row) => row.name)).toEqual(['Parity renamed', 'Parity renamed'])

    const sessionUnit = await admin.agent.post('/api/operating-units').send({ name: 'Parity unit' })
    const mcpUnit = await mcp(admin, 'create_iwms_record', {
      resource: 'operating_unit',
      data: { name: 'Parity unit' },
    })
    expect(sessionUnit.status).toBe(201)
    expect(mcpUnit.isError).toBe(false)
    expect(
      (
        await AppDataSource.getRepository(OperatingUnit).find({
          where: { orgId: practice.id, name: 'Parity unit' },
        })
      ).length,
    ).toBe(2)

    const sessionContact = await admin.agent
      .post('/api/contacts')
      .send({ firstName: 'Ada', lastName: 'Parity' })
    const mcpContact = await mcp(admin, 'create_iwms_record', {
      resource: 'contact',
      data: { firstName: 'Ada', lastName: 'Parity' },
    })
    expect(sessionContact.status).toBe(201)
    expect(mcpContact.structuredContent?.body).toMatchObject({
      firstName: 'Ada',
      lastName: 'Parity',
    })
    expect(mcpContact.structuredContent?.body).not.toHaveProperty('orgId')

    const sessionVendor = await admin.agent.post('/api/vendors').send({ name: 'Parity vendor' })
    const mcpVendor = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor',
      data: { name: 'Parity vendor' },
    })
    expect(sessionVendor.status).toBe(201)
    expect(mcpVendor.isError).toBe(false)
    const sessionVendorNotes = await admin.agent
      .patch(`/api/vendors/${sessionVendor.body.slug}`)
      .send({ notes: 'same note' })
    const mcpVendorNotes = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor',
      slug: mcpVendor.structuredContent?.body?.slug,
      data: { notes: 'same note' },
    })
    expect(sessionVendorNotes.status).toBe(200)
    expect(mcpVendorNotes.isError).toBe(false)
    const notedVendors = await AppDataSource.getRepository(Vendor).find({
      where: { orgId: practice.id, name: 'Parity vendor' },
      order: { id: 'ASC' },
    })
    expect(notedVendors.map((row) => row.notes)).toEqual(['same note', 'same note'])

    const sessionEquipment = await admin.agent
      .post('/api/equipment')
      .send({ category: 'business', equipmentType: 'laptop' })
    const mcpEquipment = await mcp(admin, 'create_iwms_record', {
      resource: 'equipment',
      data: { category: 'business', equipmentType: 'laptop' },
    })
    expect(sessionEquipment.status).toBe(201)
    expect(mcpEquipment.isError).toBe(false)
    expect(
      await AppDataSource.getRepository(Equipment).count({ where: { orgId: practice.id } }),
    ).toBe(2)

    const contractBody = {
      scope: 'practice',
      vendorSlug: vendor.slug,
      contractType: 'hvac',
    }
    const sessionContract = await admin.agent.post('/api/vendor-contracts').send(contractBody)
    const mcpContract = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: contractBody,
    })
    expect(sessionContract.status).toBe(201)
    expect(mcpContract.structuredContent?.body).toMatchObject({
      scope: 'practice',
    })
    expect(mcpContract.structuredContent?.body).not.toHaveProperty('orgId')
    expect(
      await AppDataSource.getRepository(VendorContract).count({ where: { orgId: practice.id } }),
    ).toBe(2)

    const licenseBody = { scope: 'practice', licenseType: 'occupancy', licenseNumber: 'PAR-1' }
    const sessionLicense = await admin.agent.post('/api/ops-licenses').send(licenseBody)
    const mcpLicense = await mcp(admin, 'create_iwms_record', {
      resource: 'ops_license',
      data: licenseBody,
    })
    expect(sessionLicense.status).toBe(201)
    expect(mcpLicense.structuredContent?.body).toMatchObject({
      scope: 'practice',
    })
    expect(mcpLicense.structuredContent?.body).not.toHaveProperty('orgId')
    expect(
      await AppDataSource.getRepository(OpsLicense).count({ where: { orgId: practice.id } }),
    ).toBe(2)
  })

  it('refuses a missing feature, a read edge, and a unit-scoped contact, and allows a full edge and support service', async () => {
    const blocked = await seedOrg(AppDataSource, { name: 'No facilities', type: practiceType })
    const blockedAdmin = await connect(blocked.id, 'nofac')
    const grants = AppDataSource.getRepository(OrgFeatureGrant)
    await grants.update(
      { orgId: blocked.id, featureKey: 'operational.facilities.manage' },
      { enabled: false },
    )
    await grants.update(
      { orgId: blocked.id, featureKey: 'org-admin.locations.manage' },
      { enabled: false },
    )
    expect(
      await grants.count({
        where: { orgId: blocked.id, featureKey: 'operational.facilities.manage', enabled: true },
      }),
    ).toBe(0)

    const facilitiesDenied: { tool: string; args: unknown }[] = [
      {
        tool: 'create_iwms_record',
        args: { resource: 'location', data: { name: 'Blocked', type: 'physical' } },
      },
      {
        tool: 'create_iwms_record',
        args: { resource: 'operating_unit', data: { name: 'Blocked' } },
      },
      {
        tool: 'update_iwms_record',
        args: { resource: 'org_profile', data: { notes: 'blocked' } },
      },
      {
        tool: 'create_iwms_record',
        args: {
          resource: 'vendor_contract',
          data: { scope: 'practice', vendorSlug: generateSlug(), contractType: 'hvac' },
        },
      },
      {
        tool: 'create_iwms_record',
        args: {
          resource: 'ops_license',
          data: { scope: 'practice', licenseType: 'occupancy', licenseNumber: 'BLOCK' },
        },
      },
      {
        tool: 'update_iwms_record',
        args: {
          resource: 'operating_unit_members',
          slug: generateSlug(),
          data: { leafUnitSlugs: [], locationSlugs: [] },
        },
      },
    ]
    for (const call of facilitiesDenied) {
      expectProblem(await mcp(blockedAdmin, call.tool, call.args), 403, '/problems/forbidden')
    }
    const sessionLocation = await blockedAdmin.agent
      .post('/api/locations')
      .send({ name: 'Blocked', type: 'physical' })
    expect(sessionLocation.status).toBe(403)
    expect(sessionLocation.body.type).toBe('/problems/forbidden')
    expect(
      await AppDataSource.getRepository(Location).count({ where: { orgId: blocked.id } }),
    ).toBe(0)
    expect(
      await AppDataSource.getRepository(OperatingUnit).count({ where: { orgId: blocked.id } }),
    ).toBe(0)
    expect(
      await AppDataSource.getRepository(OrgOperationalProfile).count({
        where: { orgId: blocked.id },
      }),
    ).toBe(0)
    expect(
      await AppDataSource.getRepository(VendorContract).count({ where: { orgId: blocked.id } }),
    ).toBe(0)
    expect(
      await AppDataSource.getRepository(OpsLicense).count({ where: { orgId: blocked.id } }),
    ).toBe(0)

    await grants.update(
      { orgId: blocked.id, featureKey: 'operational.equipment.manage' },
      { enabled: false },
    )
    const deniedEquipment = await mcp(blockedAdmin, 'create_iwms_record', {
      resource: 'equipment',
      data: { category: 'business', equipmentType: 'laptop' },
    })
    expectProblem(deniedEquipment, 403, '/problems/forbidden')
    expect(
      await AppDataSource.getRepository(Equipment).count({ where: { orgId: blocked.id } }),
    ).toBe(0)

    const network = await seedOrg(AppDataSource, { name: 'Deny network', type: networkType })
    const member = await seedOrg(AppDataSource, { name: 'Deny member', type: practiceType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: member.id,
      context: portfolio,
    })
    await AppDataSource.getRepository(Org).update({ id: member.id }, { isPracticeGroup: true })
    const reader = await connect(network.id, 'reader', false)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: reader.userId, orgId: network.id },
      { nonclinicalScope: practiceScope },
    )
    const full = await connect(network.id, 'full')
    const groupUnit = await mcp(full, 'create_iwms_record', {
      resource: 'operating_unit',
      data: { name: 'Member group unit', ownerPracticeSlug: member.slug },
    })
    expect(groupUnit.isError).toBe(false)
    const edgeCalls: { tool: string; args: unknown }[] = [
      {
        tool: 'create_iwms_record',
        args: {
          resource: 'location',
          data: { name: 'Edge', type: 'physical', ownerPracticeSlug: member.slug },
        },
      },
      {
        tool: 'create_iwms_record',
        args: {
          resource: 'operating_unit',
          data: { name: 'Edge unit', ownerPracticeSlug: member.slug },
        },
      },
      {
        tool: 'update_iwms_record',
        args: { resource: 'org_profile', data: { notes: 'edge', ownerPracticeSlug: member.slug } },
      },
      {
        tool: 'create_iwms_record',
        args: {
          resource: 'equipment',
          data: {
            category: 'business',
            equipmentType: 'laptop',
            ownerPracticeSlug: member.slug,
          },
        },
      },
      {
        tool: 'create_iwms_record',
        args: {
          resource: 'vendor_contract',
          data: {
            scope: 'practice',
            vendorSlug: generateSlug(),
            contractType: 'hvac',
            ownerPracticeSlug: member.slug,
          },
        },
      },
      {
        tool: 'create_iwms_record',
        args: {
          resource: 'ops_license',
          data: {
            scope: 'practice',
            licenseType: 'occupancy',
            licenseNumber: 'EDGE',
            ownerPracticeSlug: member.slug,
          },
        },
      },
      {
        tool: 'update_iwms_record',
        args: {
          resource: 'operating_unit_members',
          slug: groupUnit.structuredContent?.body?.slug,
          data: { leafUnitSlugs: [], locationSlugs: [] },
        },
      },
    ]
    for (const call of edgeCalls) {
      const result = await mcp(reader, call.tool, call.args)
      expect(result.isError).toBe(true)
      expect(result.structuredContent).toEqual({
        type: '/problems/org-not-member-read-only',
        status: 403,
        detail:
          "This record is readable through your network, but it is not writable. You are not a member of its organization, so you can't change it. Use list_my_orgs to see the organizations you can act as.",
        slug: member.slug,
        readable: true,
      })
    }
    expect(await AppDataSource.getRepository(Location).count({ where: { orgId: member.id } })).toBe(
      0,
    )
    expect(
      await AppDataSource.getRepository(OrgOperationalProfile).count({
        where: { orgId: member.id },
      }),
    ).toBe(0)
    expect(
      await AppDataSource.getRepository(Equipment).count({ where: { orgId: member.id } }),
    ).toBe(0)
    expect(
      await AppDataSource.getRepository(VendorContract).count({ where: { orgId: member.id } }),
    ).toBe(0)
    expect(
      await AppDataSource.getRepository(OpsLicense).count({ where: { orgId: member.id } }),
    ).toBe(0)
    expect(
      await AppDataSource.getRepository(OperatingUnit).count({ where: { orgId: member.id } }),
    ).toBe(1)

    const allowed = await mcp(full, 'create_iwms_record', {
      resource: 'location',
      data: { name: 'Full edge', type: 'physical', ownerPracticeSlug: member.slug },
    })
    expect(allowed.isError).toBe(false)
    expect(allowed.structuredContent?.body).toMatchObject({ name: 'Full edge' })
    expect(allowed.structuredContent?.body).not.toHaveProperty('orgId')

    const support = await seedOrg(AppDataSource, { name: 'Support desk', type: supportType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: support.id,
      targetOrgId: member.id,
      context: supportService,
    })
    const supporter = await connect(support.id, 'support', false)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: supporter.userId, orgId: support.id },
      { nonclinicalScope: practiceScope },
    )
    const supported = await mcp(supporter, 'create_iwms_record', {
      resource: 'operating_unit',
      data: { name: 'Supported', ownerPracticeSlug: member.slug },
    })
    expect(supported.isError).toBe(false)
    expect(supported.structuredContent?.body).toMatchObject({ name: 'Supported' })

    const scoped = await connect(member.id, 'scoped')
    const unit = await AppDataSource.getRepository(OperatingUnit).findOneByOrFail({
      orgId: member.id,
      name: 'Supported',
    })
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: scoped.userId, orgId: member.id },
      { nonclinicalScope: unitsScope },
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save({
      userId: scoped.userId,
      orgId: member.id,
      operatingUnitId: unit.id,
    })
    const beforeContacts = await AppDataSource.getRepository(Contact).count({
      where: { orgId: member.id },
    })
    const unitContact = await mcp(scoped, 'create_iwms_record', {
      resource: 'contact',
      data: { firstName: 'Unit', lastName: 'Scoped' },
    })
    expectProblem(unitContact, 403, '/problems/forbidden')
    expect(await AppDataSource.getRepository(Contact).count({ where: { orgId: member.id } })).toBe(
      beforeContacts,
    )
    const vendorDenied = await mcp(scoped, 'create_iwms_record', {
      resource: 'vendor',
      data: { name: 'Unit vendor' },
    })
    expectProblem(vendorDenied, 403, '/problems/forbidden')
  })

  it('replaces the whole member set and refuses a leaf, a foreign unit, and a unit-scoped move', async () => {
    const group = await seedOrg(AppDataSource, { name: 'Replace group', type: networkType })
    await AppDataSource.getRepository(Org).update({ id: group.id }, { isPracticeGroup: true })
    const clinicA = await seedOrg(AppDataSource, { name: 'Replace clinic A', type: practiceType })
    const clinicB = await seedOrg(AppDataSource, { name: 'Replace clinic B', type: practiceType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: group.id,
      targetOrgId: clinicA.id,
      context: portfolio,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: group.id,
      targetOrgId: clinicB.id,
      context: portfolio,
    })
    const admin = await connect(group.id, 'replace')
    const leafA = await admin.agent
      .post('/api/operating-units')
      .send({ name: 'Leaf A', ownerPracticeSlug: clinicA.slug })
    const leafB = await admin.agent
      .post('/api/operating-units')
      .send({ name: 'Leaf B', ownerPracticeSlug: clinicB.slug })
    const south = await admin.agent
      .post('/api/operating-units')
      .send({ name: 'South', ownerPracticeSlug: clinicA.slug })
    const groupUnit = await admin.agent
      .post('/api/operating-units')
      .send({ name: 'Replace group unit' })
    expect(leafA.status).toBe(201)
    expect(leafB.status).toBe(201)
    expect(south.status).toBe(201)
    expect(groupUnit.status).toBe(201)
    const location = await AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId: clinicA.id,
        name: 'Direct member',
        type: 'physical',
        country: 'US',
        operatingUnitId: null,
        deactivatedAt: null,
      }),
    )
    const replace = (leafUnitSlugs: string[], locationSlugs: string[]) =>
      mcp(admin, 'update_iwms_record', {
        resource: 'operating_unit_members',
        slug: groupUnit.body.slug,
        data: { leafUnitSlugs, locationSlugs },
      })

    expect((await replace([leafA.body.slug], [location.slug])).isError).toBe(false)
    const added = await replace([leafA.body.slug, leafB.body.slug], [location.slug])
    expect(added.isError).toBe(false)
    expect(added.structuredContent?.body?.memberLeafUnits).toEqual([
      expect.objectContaining({ slug: leafA.body.slug }),
      expect.objectContaining({ slug: leafB.body.slug }),
    ])
    expect((await latest('OPERATING_UNIT_UPDATED', admin.userId))?.details).toMatchObject({
      previousLeafUnitSlugs: [leafA.body.slug],
      previousLocationSlugs: [location.slug],
    })

    const onlyB = await replace([leafB.body.slug], [])
    expect(onlyB.isError).toBe(false)
    expect((await latest('OPERATING_UNIT_UPDATED', admin.userId))?.details).toMatchObject({
      previousLeafUnitSlugs: [leafA.body.slug, leafB.body.slug].sort(),
      previousLocationSlugs: [location.slug],
    })
    const groupId = groupUnit.body.id as number
    expect(
      await AppDataSource.getRepository(OperatingUnitMemberUnit).count({
        where: { groupUnitId: groupId },
      }),
    ).toBe(1)

    const emptied = await replace([], [])
    expect(emptied.isError).toBe(false)
    expect((await latest('OPERATING_UNIT_UPDATED', admin.userId))?.details).toMatchObject({
      previousLeafUnitSlugs: [leafB.body.slug],
      previousLocationSlugs: [],
    })
    expect(
      await AppDataSource.getRepository(OperatingUnitMemberUnit).count({
        where: { groupUnitId: groupId },
      }),
    ).toBe(0)

    const secondWins = await replace([leafA.body.slug], [])
    const overwritten = await replace([leafB.body.slug], [])
    expect(secondWins.isError).toBe(false)
    expect(overwritten.isError).toBe(false)
    const storedLeaves = await AppDataSource.getRepository(OperatingUnitMemberUnit).find({
      where: { groupUnitId: groupId },
    })
    expect(storedLeaves.map((row) => row.leafUnitId)).toEqual([leafB.body.id])
    expect(overwritten.structuredContent?.body?.memberLeafUnits).toEqual([
      expect.objectContaining({ slug: leafB.body.slug }),
    ])
    expect(overwritten.structuredContent?.body?.memberLocations).toEqual([])

    const leafMembers = await mcp(admin, 'update_iwms_record', {
      resource: 'operating_unit_members',
      slug: leafA.body.slug,
      data: { leafUnitSlugs: [], locationSlugs: [] },
    })
    expectProblem(leafMembers, 400, '/problems/bad-request')

    const other = await seedOrg(AppDataSource, { name: 'Foreign practice', type: practiceType })
    const otherAdmin = await connect(other.id, 'foreign')
    const foreignUnit = await otherAdmin.agent
      .post('/api/operating-units')
      .send({ name: 'Foreign' })
    expect(foreignUnit.status).toBe(201)
    const foreignMove = await mcp(admin, 'update_iwms_record', {
      resource: 'location',
      slug: location.slug,
      data: { operatingUnitSlug: foreignUnit.body.slug },
    })
    expectProblem(foreignMove, 400, '/problems/bad-request')

    const assigned = await mcp(admin, 'update_iwms_record', {
      resource: 'location',
      slug: location.slug,
      data: { operatingUnitSlug: leafA.body.slug },
    })
    expect(assigned.isError).toBe(false)
    const scoped = await connect(clinicA.id, 'unitscope')
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: scoped.userId, orgId: clinicA.id },
      { nonclinicalScope: unitsScope },
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save({
      userId: scoped.userId,
      orgId: clinicA.id,
      operatingUnitId: leafA.body.id as number,
    })
    const outside = await mcp(scoped, 'update_iwms_record', {
      resource: 'location',
      slug: location.slug,
      data: { operatingUnitSlug: south.body.slug },
    })
    const outsideSession = await scoped.agent
      .patch(`/api/locations/${location.slug}`)
      .send({ operatingUnitSlug: south.body.slug })
    expectProblem(outside, outsideSession.status, outsideSession.body.type)
    const cleared = await mcp(scoped, 'update_iwms_record', {
      resource: 'location',
      slug: location.slug,
      data: { operatingUnitSlug: null },
    })
    const clearedSession = await scoped.agent
      .patch(`/api/locations/${location.slug}`)
      .send({ operatingUnitSlug: null })
    expectProblem(cleared, clearedSession.status, clearedSession.body.type)
    const scopedMembers = await mcp(scoped, 'update_iwms_record', {
      resource: 'operating_unit_members',
      slug: groupUnit.body.slug,
      data: { leafUnitSlugs: [], locationSlugs: [] },
    })
    expectProblem(scopedMembers, 403, '/problems/forbidden')
  })

  it('logs import moves off a group membership and off a deactivated unit', async () => {
    const group = await seedOrg(AppDataSource, { name: 'Import group', type: networkType })
    await AppDataSource.getRepository(Org).update({ id: group.id }, { isPracticeGroup: true })
    const clinic = await seedOrg(AppDataSource, { name: 'Import clinic', type: practiceType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: group.id,
      targetOrgId: clinic.id,
      context: portfolio,
    })
    const admin = await connect(group.id, 'import')
    const leaf = await admin.agent
      .post('/api/operating-units')
      .send({ name: 'Import leaf', ownerPracticeSlug: clinic.slug })
    const groupUnit = await admin.agent
      .post('/api/operating-units')
      .send({ name: 'Import group unit' })
    expect(leaf.status).toBe(201)
    expect(groupUnit.status).toBe(201)
    const location = await AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId: clinic.id,
        name: 'Grouped site',
        type: 'physical',
        country: 'US',
        operatingUnitId: null,
        deactivatedAt: null,
      }),
    )
    const joined = await mcp(admin, 'update_iwms_record', {
      resource: 'operating_unit_members',
      slug: groupUnit.body.slug,
      data: { leafUnitSlugs: [], locationSlugs: [location.slug] },
    })
    expect(joined.isError).toBe(false)
    const imported = await admin.agent.post('/api/locations/import').send({
      dryRun: false,
      ownerPracticeSlug: clinic.slug,
      rows: [{ name: 'Grouped site', type: 'physical', operatingUnit: leaf.body.slug }],
      actions: [{ rowIndex: 0, action: 'update', targetSlug: location.slug }],
    })
    expect(imported.status, JSON.stringify(imported.body)).toBe(200)
    expect((await latest('LOCATION_UPDATED', admin.userId))?.details).toMatchObject({
      source: 'import',
      operatingUnit: { from: null, to: leaf.body.slug },
      removedGroupUnitSlugs: [groupUnit.body.slug],
    })

    const practice = await seedOrg(AppDataSource, { name: 'Import practice', type: practiceType })
    const practiceAdmin = await connect(practice.id, 'importdeact')
    const oldUnit = await practiceAdmin.agent.post('/api/operating-units').send({ name: 'Retired' })
    const nextUnit = await practiceAdmin.agent
      .post('/api/operating-units')
      .send({ name: 'Current' })
    expect(oldUnit.status).toBe(201)
    expect(nextUnit.status).toBe(201)
    const parked = await AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId: practice.id,
        name: 'Parked',
        type: 'physical',
        country: 'US',
        operatingUnitId: oldUnit.body.id as number,
        deactivatedAt: null,
      }),
    )
    await AppDataSource.getRepository(OperatingUnit).update(
      { id: oldUnit.body.id as number },
      { deactivatedAt: new Date() },
    )
    const moved = await practiceAdmin.agent.post('/api/locations/import').send({
      dryRun: false,
      rows: [{ name: 'Parked', type: 'physical', operatingUnit: nextUnit.body.slug }],
      actions: [{ rowIndex: 0, action: 'update', targetSlug: parked.slug }],
    })
    expect(moved.status, JSON.stringify(moved.body)).toBe(200)
    expect((await latest('LOCATION_UPDATED', practiceAdmin.userId))?.details).toMatchObject({
      source: 'import',
      operatingUnit: { from: oldUnit.body.slug, to: nextUnit.body.slug },
      removedGroupUnitSlugs: [],
    })
  })

  it('names the target practice, reactivates through the session, and keeps one profile under concurrent creates', async () => {
    const network = await seedOrg(AppDataSource, { name: 'Profile network', type: networkType })
    const member = await seedOrg(AppDataSource, { name: 'Profile member', type: practiceType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: member.id,
      context: portfolio,
    })
    const admin = await connect(network.id, 'named')
    const created = await mcp(admin, 'update_iwms_record', {
      resource: 'org_profile',
      data: { notes: 'named practice', ownerPracticeSlug: member.slug },
    })
    expect(created.structuredContent?.created).toBe(true)
    const attempt = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'assistant.mcp', actorUserId: admin.userId },
      order: { id: 'ASC' },
    })
    expect(attempt?.details).toMatchObject({
      phase: 'attempt',
      targetPracticeSlug: member.slug,
      effectiveOrgSlug: network.slug,
    })
    expect((await latest('ORG_OPERATIONAL_PROFILE_CREATED', admin.userId))?.details).toMatchObject({
      targetPracticeSlug: member.slug,
      assistant: { via: 'mcp', mcpCallId: (attempt?.details as { mcpCallId: string }).mcpCallId },
    })

    const owner = await AppDataSource.getRepository(Contact).save(
      AppDataSource.getRepository(Contact).create({
        orgId: member.id,
        slug: generateSlug(),
        prefix: null,
        firstName: 'Sam',
        lastName: 'Owner',
        suffix: null,
        email: null,
        phone: null,
        phoneExt: null,
        title: null,
        notes: null,
        deactivatedAt: new Date(),
      }),
    )
    const profiles = AppDataSource.getRepository(OrgOperationalProfile)
    const stored = await profiles.findOneByOrFail({ orgId: member.id })
    stored.taxId = '98-7654321'
    stored.ownerContactId = owner.id
    stored.deactivatedAt = new Date()
    await profiles.save(stored)
    const session = await admin.agent.patch('/api/org-profile').send({
      notes: 'session restored',
      ownerPracticeSlug: member.slug,
    })
    expect(session.status).toBe(200)
    expect(session.body).toMatchObject({
      reactivated: true,
      taxId: '98-7654321',
      ownerContactSlug: owner.slug,
      notes: 'session restored',
    })
    const sessionAudit = await latest('ORG_OPERATIONAL_PROFILE_UPDATED', admin.userId)
    expect(sessionAudit?.details).toMatchObject({ reactivated: true, changed: ['notes'] })
    expect(sessionAudit?.details).not.toHaveProperty('assistant')

    const fresh = await seedOrg(AppDataSource, { name: 'Race practice', type: practiceType })
    const racer = await connect(fresh.id, 'race')
    const releaseOverlap = holdOverlappingProfileInserts(fresh.id)
    let results: ToolResult[]
    try {
      results = await Promise.all(
        [0, 1].map((n) =>
          mcp(racer, 'update_iwms_record', {
            resource: 'org_profile',
            data: { notes: `race ${n}` },
          }),
        ),
      )
    } finally {
      releaseOverlap()
    }
    const createdRows = results.filter((result) => result.structuredContent?.created === true)
    const conflicts = results.filter((result) => result.structuredContent?.status === 409)
    const seen = JSON.stringify(results.map((result) => result.structuredContent))
    expect(createdRows, seen).toHaveLength(1)
    expect(conflicts, seen).toHaveLength(1)
    expect(
      await AppDataSource.getRepository(OrgOperationalProfile).count({
        where: { orgId: fresh.id },
      }),
    ).toBe(1)
    expect(
      await AppDataSource.getRepository(AuditLog).count({
        where: { actorUserId: racer.userId, action: 'ORG_OPERATIONAL_PROFILE_CREATED' },
      }),
    ).toBe(1)
  })
})
