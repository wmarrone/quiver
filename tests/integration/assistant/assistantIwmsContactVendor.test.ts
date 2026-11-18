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
import { Contact } from '../../../apps/api/src/entities/Contact'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { Vendor } from '../../../apps/api/src/entities/Vendor'
import { CrossOrgAccessResolver } from '../../../apps/api/src/services/authz/CrossOrgAccessResolver'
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

const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code

function toolCall(id: number, name: string, args: unknown) {
  return { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }
}

describeDb('integration: assistant contact and vendor writes (D15)', () => {
  let app: Express
  let signingKey: Parameters<typeof connectAssistant>[1]
  let settings: AssistantSettingsHold | undefined
  let id = 0

  const mcp = (who: ConnectedAssistant, name: string, args: unknown) =>
    request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${who.access}`)
      .send(toolCall(++id, name, args))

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

  it('lands a read-edge portfolio create in the home org and 404s a member slug', async () => {
    const network = await seedOrg(AppDataSource, { name: 'Contact network', type: networkType })
    const member = await seedOrg(AppDataSource, { name: 'Contact member', type: practiceType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: member.id,
      context: portfolio,
    })
    const reader = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      network.id,
      `reader@${generateSlug()}.contact.test`,
      { write: true, admin: false },
    )
    const practiceScope = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: reader.userId, orgId: network.id },
      { nonclinicalScope: practiceScope },
    )
    const [edge] = await new CrossOrgAccessResolver(AppDataSource).resolveAccess(
      network.id,
      member.id,
      { isAdmin: false, isPlatformAdmin: false },
    )
    expect(edge?.accessLevel).toBe('read')

    const contacts = AppDataSource.getRepository(Contact)
    const vendors = AppDataSource.getRepository(Vendor)
    const memberContact = await contacts.save(
      contacts.create({
        orgId: member.id,
        slug: generateSlug(),
        prefix: null,
        firstName: 'Member',
        lastName: 'Contact',
        suffix: null,
        email: null,
        phone: null,
        phoneExt: null,
        title: 'Original',
        notes: null,
        deactivatedAt: null,
      }),
    )
    const memberVendor = await vendors.save(
      vendors.create({
        orgId: member.id,
        slug: generateSlug(),
        name: 'Member HVAC',
        website: null,
        phone: null,
        phoneExt: null,
        addressLine1: null,
        addressLine2: null,
        city: null,
        state: null,
        postalCode: null,
        country: 'US',
        notes: 'Original',
        defaultContactId: null,
        deactivatedAt: null,
      }),
    )

    const memberRows = async () => ({
      contacts: (await contacts.find({ where: { orgId: member.id }, order: { id: 'ASC' } })).map(
        (row) => ({ slug: row.slug, title: row.title, firstName: row.firstName }),
      ),
      vendors: (await vendors.find({ where: { orgId: member.id }, order: { id: 'ASC' } })).map(
        (row) => ({ slug: row.slug, name: row.name, notes: row.notes }),
      ),
    })
    const before = await memberRows()

    const createdContact = await mcp(reader, 'create_iwms_record', {
      resource: 'contact',
      idempotencyKey: 'contact01',
      data: { firstName: 'Home', lastName: 'Only' },
    })
    expect(createdContact.body.result.isError).toBe(false)
    expect(createdContact.body.result.structuredContent.body).toMatchObject({
      firstName: 'Home',
      lastName: 'Only',
    })
    expect(createdContact.body.result.structuredContent.body).not.toHaveProperty('orgId')
    const createdVendor = await mcp(reader, 'create_iwms_record', {
      resource: 'vendor',
      idempotencyKey: 'vendor01',
      data: { name: 'Home HVAC' },
    })
    expect(createdVendor.body.result.isError).toBe(false)
    expect(createdVendor.body.result.structuredContent.body).toMatchObject({
      name: 'Home HVAC',
    })
    expect(createdVendor.body.result.structuredContent.body).not.toHaveProperty('orgId')
    expect(await contacts.count({ where: { orgId: network.id } })).toBe(1)
    expect(await vendors.count({ where: { orgId: network.id } })).toBe(1)
    expect(await memberRows()).toEqual(before)

    const contactUpdate = await mcp(reader, 'update_iwms_record', {
      resource: 'contact',
      slug: memberContact.slug,
      data: { title: 'Changed' },
    })
    expect(contactUpdate.body.result.isError).toBe(true)
    expect(contactUpdate.body.result.structuredContent).toMatchObject({
      status: 404,
      problem: { type: '/problems/not-found', status: 404 },
    })
    const vendorUpdate = await mcp(reader, 'update_iwms_record', {
      resource: 'vendor',
      slug: memberVendor.slug,
      data: { notes: 'Changed' },
    })
    expect(vendorUpdate.body.result.isError).toBe(true)
    expect(vendorUpdate.body.result.structuredContent).toMatchObject({
      status: 404,
      problem: { type: '/problems/not-found', status: 404 },
    })
    expect(await memberRows()).toEqual(before)
  })
})
