import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { Equipment } from '../../../apps/api/src/entities/Equipment'
import { Location } from '../../../apps/api/src/entities/Location'
import { OpsLicense } from '../../../apps/api/src/entities/OpsLicense'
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
import { seedOrg, seedRelationship, seedUser } from '../seed'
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

const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code

type ToolResult = {
  isError?: boolean
  structuredContent?: {
    status?: number
    body?: { orgId?: number; scope?: string; assignedToUserSlug?: string | null }
    problem?: { type?: string; status?: number }
  }
}

describeDb('integration: assistant contract, license, and equipment writes', () => {
  let app: Express
  let signingKey: Parameters<typeof connectAssistant>[1]
  let settings: AssistantSettingsHold | undefined
  let id = 0

  const mcp = async (who: ConnectedAssistant, name: string, args: unknown) => {
    const res = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${who.access}`)
      .send({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } })
    return res.body.result as ToolResult
  }

  const connect = (orgId: number, local: string, admin = true) =>
    connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      orgId,
      `${local}@${generateSlug()}.scope.test`,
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

  async function seedVendor(orgId: number, name: string) {
    const vendors = AppDataSource.getRepository(Vendor)
    return vendors.save(
      vendors.create({
        orgId,
        slug: generateSlug(),
        name,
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
  }

  function seedLocation(orgId: number, name: string) {
    return AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId,
        name,
        type: 'physical',
        country: 'US',
        operatingUnitId: null,
        deactivatedAt: null,
      }),
    )
  }

  it('creates practice, location, and network scopes, and keeps a read edge off the member', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Scope practice', type: practiceType })
    const practiceVendor = await seedVendor(practice.id, 'Practice HVAC')
    const practiceLocation = await seedLocation(practice.id, 'Scope clinic')
    const practiceAdmin = await connect(practice.id, 'padmin')

    const practiceContract = await mcp(practiceAdmin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: { scope: 'practice', vendorSlug: practiceVendor.slug, contractType: 'hvac' },
    })
    expect(practiceContract.isError).toBe(false)
    expect(practiceContract.structuredContent?.body).toMatchObject({
      scope: 'practice',
    })
    expect(practiceContract.structuredContent?.body).not.toHaveProperty('orgId')

    const locationContract = await mcp(practiceAdmin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: {
        scope: 'location',
        vendorSlug: practiceVendor.slug,
        contractType: 'hvac',
        locationSlug: practiceLocation.slug,
      },
    })
    expect(locationContract.isError).toBe(false)
    expect(locationContract.structuredContent?.body).toMatchObject({
      scope: 'location',
    })
    expect(locationContract.structuredContent?.body).not.toHaveProperty('orgId')

    const practiceLicense = await mcp(practiceAdmin, 'create_iwms_record', {
      resource: 'ops_license',
      data: { scope: 'practice', licenseType: 'occupancy', licenseNumber: 'OCC-P' },
    })
    expect(practiceLicense.isError).toBe(false)
    expect(practiceLicense.structuredContent?.body).toMatchObject({
      scope: 'practice',
    })
    expect(practiceLicense.structuredContent?.body).not.toHaveProperty('orgId')

    const locationLicense = await mcp(practiceAdmin, 'create_iwms_record', {
      resource: 'ops_license',
      data: {
        scope: 'location',
        licenseType: 'occupancy',
        licenseNumber: 'OCC-L',
        locationSlug: practiceLocation.slug,
      },
    })
    expect(locationLicense.isError).toBe(false)
    expect(locationLicense.structuredContent?.body).toMatchObject({
      scope: 'location',
    })
    expect(locationLicense.structuredContent?.body).not.toHaveProperty('orgId')

    const licenses = AppDataSource.getRepository(OpsLicense)
    const contracts = AppDataSource.getRepository(VendorContract)
    const beforeNetworkAttempt = await licenses.count({ where: { orgId: practice.id } })
    const networkFromPractice = await mcp(practiceAdmin, 'create_iwms_record', {
      resource: 'ops_license',
      data: { scope: 'network', licenseType: 'occupancy', licenseNumber: 'OCC-N' },
    })
    expect(networkFromPractice.isError).toBe(true)
    expect(networkFromPractice.structuredContent).toMatchObject({
      status: 400,
      problem: { type: '/problems/bad-request', status: 400 },
    })
    expect(await licenses.count({ where: { orgId: practice.id } })).toBe(beforeNetworkAttempt)

    const network = await seedOrg(AppDataSource, { name: 'Scope network', type: networkType })
    const member = await seedOrg(AppDataSource, { name: 'Scope member', type: practiceType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: member.id,
      context: portfolio,
    })
    const networkVendor = await seedVendor(network.id, 'Network HVAC')
    const memberLocation = await seedLocation(member.id, 'Member clinic')
    const reader = await connect(network.id, 'nread', false)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: reader.userId, orgId: network.id },
      { nonclinicalScope: NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code },
    )
    const admin = await connect(network.id, 'nadmin')

    const homeLicense = await mcp(reader, 'create_iwms_record', {
      resource: 'ops_license',
      data: { scope: 'network', licenseType: 'occupancy', licenseNumber: 'OCC-HOME' },
    })
    expect(homeLicense.isError).toBe(false)
    expect(homeLicense.structuredContent?.body).toMatchObject({
      scope: 'network',
    })
    expect(homeLicense.structuredContent?.body).not.toHaveProperty('orgId')

    const denied = await mcp(reader, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: {
        scope: 'practice',
        ownerPracticeSlug: member.slug,
        vendorSlug: networkVendor.slug,
        contractType: 'hvac',
      },
    })
    expect(denied.isError).toBe(true)
    expect(denied.structuredContent).toEqual({
      type: '/problems/org-not-member-read-only',
      status: 403,
      detail:
        "This record is readable through your network, but it is not writable. You are not a member of its organization, so you can't change it. Use list_my_orgs to see the organizations you can act as.",
      slug: member.slug,
      readable: true,
    })
    expect(await contracts.count({ where: { orgId: member.id } })).toBe(0)

    const missingOwner = await mcp(admin, 'create_iwms_record', {
      resource: 'ops_license',
      data: { scope: 'practice', licenseType: 'occupancy', licenseNumber: 'OCC-BARE' },
    })
    expect(missingOwner.isError).toBe(true)
    expect(missingOwner.structuredContent).toMatchObject({
      status: 400,
      problem: { type: '/problems/bad-request', status: 400 },
    })

    const memberLicense = await mcp(admin, 'create_iwms_record', {
      resource: 'ops_license',
      data: {
        scope: 'location',
        ownerPracticeSlug: member.slug,
        locationSlug: memberLocation.slug,
        licenseType: 'occupancy',
        licenseNumber: 'OCC-MEM',
      },
    })
    expect(memberLicense.isError).toBe(false)
    expect(memberLicense.structuredContent?.body).toMatchObject({
      scope: 'location',
    })
    expect(memberLicense.structuredContent?.body).not.toHaveProperty('orgId')

    const networkContract = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: { scope: 'network', vendorSlug: networkVendor.slug, contractType: 'hvac' },
    })
    expect(networkContract.isError).toBe(false)
    expect(networkContract.structuredContent?.body).toMatchObject({
      scope: 'network',
    })
    expect(networkContract.structuredContent?.body).not.toHaveProperty('orgId')
  })

  it('rejects an other-org or deactivated assignee and accepts an active owner-org user', async () => {
    const practice = await seedOrg(AppDataSource, {
      name: 'Equipment practice',
      type: practiceType,
    })
    const other = await seedOrg(AppDataSource, { name: 'Equipment other', type: practiceType })
    const admin = await connect(practice.id, 'eqadmin')
    const outsider = await seedUser(AppDataSource, {
      orgId: other.id,
      email: `out@${generateSlug()}.scope.test`,
    })
    const deactivated = await seedUser(AppDataSource, {
      orgId: practice.id,
      email: `old@${generateSlug()}.scope.test`,
      deactivatedAt: new Date(),
    })
    const active = await seedUser(AppDataSource, {
      orgId: practice.id,
      email: `own@${generateSlug()}.scope.test`,
    })
    const equipment = AppDataSource.getRepository(Equipment)
    const count = () => equipment.count({ where: { orgId: practice.id } })

    const otherOrg = await mcp(admin, 'create_iwms_record', {
      resource: 'equipment',
      data: {
        category: 'business',
        equipmentType: 'laptop',
        assignedToUserSlug: outsider.slug,
      },
    })
    expect(otherOrg.isError).toBe(true)
    expect(otherOrg.structuredContent).toMatchObject({
      status: 404,
      problem: { type: '/problems/not-found', status: 404 },
    })
    expect(await count()).toBe(0)

    const inactive = await mcp(admin, 'create_iwms_record', {
      resource: 'equipment',
      data: {
        category: 'business',
        equipmentType: 'laptop',
        assignedToUserSlug: deactivated.slug,
      },
    })
    expect(inactive.isError).toBe(true)
    expect(inactive.structuredContent).toMatchObject({
      status: 404,
      problem: { type: '/problems/not-found', status: 404 },
    })
    expect(await count()).toBe(0)

    const owned = await mcp(admin, 'create_iwms_record', {
      resource: 'equipment',
      data: {
        category: 'business',
        equipmentType: 'laptop',
        assignedToUserSlug: active.slug,
      },
    })
    expect(owned.isError).toBe(false)
    expect(owned.structuredContent?.body).toMatchObject({
      assignedToUserSlug: active.slug,
    })
    expect(owned.structuredContent?.body).not.toHaveProperty('orgId')
    expect(await count()).toBe(1)
  })
})
