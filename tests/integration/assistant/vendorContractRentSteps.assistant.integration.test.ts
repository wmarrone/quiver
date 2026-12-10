import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { Vendor } from '../../../apps/api/src/entities/Vendor'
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
import { seedOrg } from '../seed'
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

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const TYPE_SENTENCE = "Remove the rent steps before changing this contract's type"
const FREQUENCY_SENTENCE =
  "Remove the rent steps before changing this contract's billing frequency or amount"

function toolCall(id: number, name: string, args: unknown) {
  return { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }
}

describeDb('integration: assistant rent steps (QVR-200)', () => {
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

  it('QVR-200-AC3 and QVR-200-AC21 accept a clear and refuse a leftover step on the agent path', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Rent practice', type: practiceType })
    const admin = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      practice.id,
      `rent@${generateSlug()}.example.test`,
      { write: true, admin: true },
    )
    const vendors = AppDataSource.getRepository(Vendor)
    const vendor = await vendors.save(
      vendors.create({
        orgId: practice.id,
        slug: generateSlug(),
        name: 'Lease Co',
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
    const vendorSlug = vendor.slug
    const created = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: {
        scope: 'practice',
        vendorSlug,
        contractType: 'rent',
        billingFrequency: 'monthly',
        amountCents: '100000',
        steps: [{ effectiveDate: '2027-01-01', amountCents: '130000' }],
      },
    })
    expect(created.body.result.isError, JSON.stringify(created.body.result.structuredContent)).toBe(
      false,
    )
    const body = created.body.result.structuredContent.body
    const slug = body.slug as string
    const stepSlug = body.steps[0].slug as string

    const omitted = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug,
      data: { contractType: 'utilities' },
    })
    expect(omitted.body.result.isError).toBe(true)
    expect(omitted.body.result.structuredContent.problem.detail).toBe(TYPE_SENTENCE)

    const listed = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug,
      data: {
        contractType: 'utilities',
        steps: [{ slug: stepSlug, effectiveDate: '2027-01-01', amountCents: '130000' }],
      },
    })
    expect(listed.body.result.structuredContent.problem.detail).toBe(TYPE_SENTENCE)

    const cleared = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug,
      data: { contractType: 'utilities', steps: [] },
    })
    expect(cleared.body.result.isError).toBe(false)
    expect(cleared.body.result.structuredContent.body.contractType).toBe('utilities')
    expect(cleared.body.result.structuredContent.body.steps).toEqual([])

    const restored = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: {
        scope: 'practice',
        vendorSlug,
        contractType: 'rent',
        billingFrequency: 'monthly',
        amountCents: '100000',
        steps: [{ effectiveDate: '2027-02-01', amountCents: '140000' }],
      },
    })
    expect(
      restored.body.result.isError,
      JSON.stringify(restored.body.result.structuredContent),
    ).toBe(false)
    const again = restored.body.result.structuredContent.body
    const againSlug = again.slug as string
    const againStep = again.steps[0].slug as string

    const recurring = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug: againSlug,
      data: {
        billingFrequency: 'annual',
        steps: [{ slug: againStep, effectiveDate: '2027-02-01', amountCents: '140000' }],
      },
    })
    expect(recurring.body.result.structuredContent.problem.detail).toBe(FREQUENCY_SENTENCE)

    const accepted = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug: againSlug,
      data: { billingFrequency: 'annual', steps: [] },
    })
    expect(accepted.body.result.isError).toBe(false)
    expect(accepted.body.result.structuredContent.body.billingFrequency).toBe('annual')
    expect(accepted.body.result.structuredContent.body.steps).toEqual([])
  })
})
