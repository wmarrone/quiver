import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  generateSlug,
  ORG_TYPE_BY_KEY,
  RENT_STEP_CREATE_SLUG_REFUSAL,
  RENT_STEP_NOT_ON_CONTRACT_REFUSAL,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { Vendor } from '../../../apps/api/src/entities/Vendor'
import { VendorContract } from '../../../apps/api/src/entities/VendorContract'
import { VendorContractRentStep } from '../../../apps/api/src/entities/VendorContractRentStep'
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

/** A schema refusal is `{ error }`. A route 400 keeps the sentence on `problem.detail`. */
function refusalText(res: request.Response): string {
  const content = res.body.result?.structuredContent as
    | { error?: unknown; problem?: { detail?: unknown } }
    | undefined
  if (typeof content?.problem?.detail === 'string') return content.problem.detail
  if (typeof content?.error === 'string') return content.error
  return ''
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

  it('QVR-200-AC5 returns the same steps on the session and the agent, and a read grant writes nothing', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Both paths', type: practiceType })
    const admin = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      practice.id,
      `both@${generateSlug()}.example.test`,
      { write: true, admin: true },
    )
    const vendors = AppDataSource.getRepository(Vendor)
    const vendor = await vendors.save(
      vendors.create({
        orgId: practice.id,
        slug: generateSlug(),
        name: 'Both Lease',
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
    const data = {
      scope: 'practice',
      vendorSlug: vendor.slug,
      contractType: 'rent',
      billingFrequency: 'monthly',
      amountCents: '100000',
      steps: [{ effectiveDate: '2027-01-01', amountCents: '130000', note: 'January' }],
    }
    const sessionCreated = await admin.agent.post('/api/vendor-contracts').send(data)
    expect(sessionCreated.status).toBe(201)
    const sessionGot = await admin.agent.get(`/api/vendor-contracts/${sessionCreated.body.slug}`)
    expect(sessionGot.status).toBe(200)
    const agentGot = await mcp(admin, 'get_iwms_record', {
      resource: 'vendor_contract',
      slug: sessionCreated.body.slug,
    })
    expect(agentGot.body.result.isError).toBe(false)
    const agentSteps = agentGot.body.result.structuredContent.body.steps
    expect(agentSteps).toEqual(sessionGot.body.steps)
    expect(agentSteps[0]).not.toHaveProperty('orgId')
    expect(sessionGot.body.steps[0]).not.toHaveProperty('orgId')

    const reader = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      practice.id,
      `read@${generateSlug()}.example.test`,
      { write: false, admin: true },
    )
    const before = await AppDataSource.getRepository(VendorContract).count({
      where: { orgId: practice.id },
    })
    const denied = await mcp(reader, 'create_iwms_record', { resource: 'vendor_contract', data })
    expect(denied.body.result.isError).toBe(true)
    expect(denied.body.result.structuredContent).toEqual({
      error: 'This connection cannot make changes.',
    })
    const writer = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      practice.id,
      `nofac@${generateSlug()}.example.test`,
      { write: true, admin: true },
    )
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: practice.id, featureKey: 'operational.facilities.manage' },
      { enabled: false },
    )
    const forbidden = await mcp(writer, 'create_iwms_record', { resource: 'vendor_contract', data })
    expect(forbidden.body.result.isError).toBe(true)
    expect(forbidden.body.result.structuredContent).toMatchObject({
      status: 403,
      problem: { type: '/problems/forbidden', status: 403 },
    })
    expect(
      await AppDataSource.getRepository(VendorContract).count({ where: { orgId: practice.id } }),
    ).toBe(before)
    expect(
      await AppDataSource.getRepository(VendorContractRentStep).count({
        where: { orgId: practice.id },
      }),
    ).toBe(1)
  })

  it('QVR-200-AC8 refuses an unknown step key, a 21st step, a create slug, and a deactivated slug', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Bounds', type: practiceType })
    const admin = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      practice.id,
      `bounds@${generateSlug()}.example.test`,
      { write: true, admin: true },
    )
    const vendors = AppDataSource.getRepository(Vendor)
    const vendor = await vendors.save(
      vendors.create({
        orgId: practice.id,
        slug: generateSlug(),
        name: 'Bounds Lease',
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
    const base = {
      scope: 'practice',
      vendorSlug: vendor.slug,
      contractType: 'rent',
      billingFrequency: 'monthly',
      amountCents: '100000',
    }
    const unknown = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: {
        ...base,
        steps: [{ effectiveDate: '2027-01-01', amountCents: '120000', extra: true }],
      },
    })
    expect(unknown.body.result.isError).toBe(true)
    expect(refusalText(unknown)).toContain('is not a field on this resource')
    const withSlug = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: {
        ...base,
        steps: [{ slug: generateSlug(), effectiveDate: '2027-01-01', amountCents: '120000' }],
      },
    })
    expect(withSlug.body.result.isError).toBe(true)
    expect(refusalText(withSlug)).toContain(RENT_STEP_CREATE_SLUG_REFUSAL)
    const twenty = Array.from({ length: 20 }, (_, index) => ({
      effectiveDate: `2027-01-${String(index + 1).padStart(2, '0')}`,
      amountCents: '120000',
    }))
    const full = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: { ...base, steps: twenty },
    })
    expect(full.body.result.isError, JSON.stringify(full.body.result.structuredContent)).toBe(false)
    expect(full.body.result.structuredContent.body.steps).toHaveLength(20)
    const tooMany = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug: full.body.result.structuredContent.body.slug,
      data: {
        steps: [
          ...full.body.result.structuredContent.body.steps,
          { effectiveDate: '2027-02-01', amountCents: '130000' },
        ],
      },
    })
    expect(tooMany.body.result.isError).toBe(true)
    const pair = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: {
        ...base,
        steps: [
          { effectiveDate: '2027-03-01', amountCents: '120000' },
          { effectiveDate: '2027-04-01', amountCents: '130000' },
        ],
      },
    })
    expect(pair.body.result.isError).toBe(false)
    const [keep, drop] = pair.body.result.structuredContent.body.steps
    const deactivated = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug: pair.body.result.structuredContent.body.slug,
      data: {
        steps: [{ slug: keep.slug, effectiveDate: '2027-03-01', amountCents: '120000' }],
      },
    })
    expect(deactivated.body.result.isError).toBe(false)
    const revived = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug: pair.body.result.structuredContent.body.slug,
      data: {
        steps: [{ slug: drop.slug, effectiveDate: '2027-04-01', amountCents: '130000' }],
      },
    })
    expect(revived.body.result.isError).toBe(true)
    expect(refusalText(revived)).toBe(RENT_STEP_NOT_ON_CONTRACT_REFUSAL)
    const row = await AppDataSource.getRepository(VendorContractRentStep).findOneByOrFail({
      slug: drop.slug,
    })
    expect(row.deactivatedAt).not.toBeNull()
    expect(
      await AppDataSource.getRepository(VendorContract).count({ where: { orgId: practice.id } }),
    ).toBe(2)
  })

  it('QVR-200-AC14 applies the same step replacement on the agent path', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Agent replace', type: practiceType })
    const admin = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      practice.id,
      `replace@${generateSlug()}.example.test`,
      { write: true, admin: true },
    )
    const vendors = AppDataSource.getRepository(Vendor)
    const vendor = await vendors.save(
      vendors.create({
        orgId: practice.id,
        slug: generateSlug(),
        name: 'Replace Lease',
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
    const created = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: {
        scope: 'practice',
        vendorSlug: vendor.slug,
        contractType: 'rent',
        billingFrequency: 'monthly',
        amountCents: '100000',
        steps: [
          { effectiveDate: '2026-01-01', amountCents: '110000' },
          { effectiveDate: '2027-01-01', amountCents: '120000' },
          { effectiveDate: '2028-01-01', amountCents: '130000' },
        ],
      },
    })
    expect(created.body.result.isError).toBe(false)
    const body = created.body.result.structuredContent.body
    const [past, kept, dropped] = body.steps
    const untouched = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug: body.slug,
      data: { description: 'Suite lease' },
    })
    expect(untouched.body.result.structuredContent.body.steps).toHaveLength(3)
    const replaced = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug: body.slug,
      data: {
        steps: [
          { slug: past.slug, effectiveDate: '2026-01-01', amountCents: '115000' },
          { effectiveDate: '2029-01-01', amountCents: '140000' },
        ],
      },
    })
    expect(replaced.body.result.isError).toBe(false)
    const steps = replaced.body.result.structuredContent.body.steps
    expect(steps).toHaveLength(2)
    expect(steps.map((step: { slug: string }) => step.slug)).toContain(past.slug)
    expect(steps.map((step: { slug: string }) => step.slug)).not.toContain(kept.slug)
    expect(steps.map((step: { slug: string }) => step.slug)).not.toContain(dropped.slug)
    const cleared = await mcp(admin, 'update_iwms_record', {
      resource: 'vendor_contract',
      slug: body.slug,
      data: { steps: [] },
    })
    expect(cleared.body.result.structuredContent.body.steps).toEqual([])
  })

  it('QVR-200-AC19 includes steps on the agent read', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Agent read', type: practiceType })
    const admin = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      practice.id,
      `readstep@${generateSlug()}.example.test`,
      { write: true, admin: true },
    )
    const vendors = AppDataSource.getRepository(Vendor)
    const vendor = await vendors.save(
      vendors.create({
        orgId: practice.id,
        slug: generateSlug(),
        name: 'Read Lease',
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
    const created = await mcp(admin, 'create_iwms_record', {
      resource: 'vendor_contract',
      data: {
        scope: 'practice',
        vendorSlug: vendor.slug,
        contractType: 'rent',
        billingFrequency: 'monthly',
        amountCents: '100000',
        steps: [{ effectiveDate: '2026-12-15', amountCents: '120000' }],
      },
    })
    expect(created.body.result.isError).toBe(false)
    const slug = created.body.result.structuredContent.body.slug as string
    const read = await mcp(admin, 'get_iwms_record', { resource: 'vendor_contract', slug })
    expect(read.body.result.isError).toBe(false)
    expect(read.body.result.structuredContent.body.steps).toEqual([
      expect.objectContaining({ effectiveDate: '2026-12-15', amountCents: '120000' }),
    ])
  })
})
