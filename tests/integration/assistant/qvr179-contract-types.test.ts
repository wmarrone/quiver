import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { generateSlug, OPS_SCOPE_BY_KEY, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { OpsLicense } from '../../../apps/api/src/entities/OpsLicense'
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
const practiceScope = OPS_SCOPE_BY_KEY.get('practice')!.code

const NEW_CONTRACT_TYPES = [
  'payer_agreement',
  'marketing',
  'practice_software',
  'it_services',
  'referral_partnership',
  'equipment_rental',
  'peo',
  'debt_financing',
  'oem_supply',
] as const

type ToolResult = {
  isError?: boolean
  structuredContent?: {
    error?: string
    body?: { contractType?: string | null; slug?: string }
  }
}

describeDb('integration: QVR-179 contract, insurance, and license types', () => {
  let app: Express
  let signingKey: Parameters<typeof connectAssistant>[1]
  let settings: AssistantSettingsHold | undefined
  let practiceId = 0
  let vendorSlug = ''
  let who: ConnectedAssistant
  let rpcId = 0

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'QVR-179 audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    await setAssistantSetting('platform.assistant_mcp_write', true)
    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    signingKey = started.idTokenSigningKey
    const practice = await seedOrg(AppDataSource, { name: 'QVR-179 practice', type: practiceType })
    practiceId = practice.id
    const vendors = AppDataSource.getRepository(Vendor)
    const vendor = await vendors.save(
      vendors.create({
        orgId: practice.id,
        slug: generateSlug(),
        name: 'QVR-179 vendor',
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
    vendorSlug = vendor.slug
    who = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      practice.id,
      `types@${generateSlug()}.qvr179.test`,
      { write: true, admin: true },
    )
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  async function contractCount() {
    return AppDataSource.getRepository(VendorContract).count({ where: { orgId: practiceId } })
  }

  async function licenseCount() {
    return AppDataSource.getRepository(OpsLicense).count({ where: { orgId: practiceId } })
  }

  async function mcp(name: string, args: unknown) {
    const res = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${who.access}`)
      .send({
        jsonrpc: '2.0',
        id: ++rpcId,
        method: 'tools/call',
        params: { name, arguments: args },
      })
    return res.body.result as ToolResult
  }

  it('creates each new type and reads the same key back', async () => {
    for (const contractType of NEW_CONTRACT_TYPES) {
      const created = await who.agent.post('/api/vendor-contracts').send({
        scope: 'practice',
        vendorSlug,
        contractType,
      })
      expect(created.status, contractType).toBe(201)
      expect(created.body.contractType).toBe(contractType)
      const got = await who.agent.get(`/api/vendor-contracts/${created.body.slug}`)
      expect(got.status).toBe(200)
      expect(got.body.contractType).toBe(contractType)
      expect(got.body.contractTypeUnknown).toBeNull()
    }

    const insurance = await who.agent.post('/api/vendor-contracts').send({
      scope: 'practice',
      vendorSlug,
      contractType: 'insurance',
      insuranceType: 'directors_officers',
    })
    expect(insurance.status).toBe(201)
    expect(insurance.body).toMatchObject({
      contractType: 'insurance',
      insuranceType: 'directors_officers',
      insuranceTypeUnknown: null,
    })
    const insuranceGot = await who.agent.get(`/api/vendor-contracts/${insurance.body.slug}`)
    expect(insuranceGot.body.insuranceType).toBe('directors_officers')

    for (const licenseType of ['consumer_credit', 'alarm_permit']) {
      const created = await who.agent.post('/api/ops-licenses').send({
        scope: 'practice',
        licenseType,
        licenseNumber: licenseType,
      })
      expect(created.status, licenseType).toBe(201)
      expect(created.body.licenseType).toBe(licenseType)
      const got = await who.agent.get(`/api/ops-licenses/${created.body.slug}`)
      expect(got.body.licenseType).toBe(licenseType)
      expect(got.body.licenseTypeUnknown).toBeNull()
    }
  })

  it('rejects unknown, cross-vocabulary, and code-like keys and writes nothing', async () => {
    const contractsBefore = await contractCount()
    const licensesBefore = await licenseCount()
    const contractRejections = [
      { contractType: 'not_a_type' },
      { contractType: 'consumer_credit' },
      { contractType: '12' },
      { contractType: '19' },
      { contractType: '20' },
      { contractType: 'insurance', insuranceType: 'debt_financing' },
      { contractType: 'insurance', insuranceType: 'oem_supply' },
      { contractType: 'insurance', insuranceType: '19' },
      { contractType: 'insurance', insuranceType: '20' },
      { contractType: 'payer_agreement', insuranceType: 'directors_officers' },
    ]
    for (const extra of contractRejections) {
      const res = await who.agent.post('/api/vendor-contracts').send({
        scope: 'practice',
        vendorSlug,
        ...extra,
      })
      expect(res.status, JSON.stringify(extra)).toBe(400)
    }
    for (const licenseType of ['not_a_license', 'debt_financing', 'oem_supply', '12', '19', '20']) {
      const res = await who.agent.post('/api/ops-licenses').send({
        scope: 'practice',
        licenseType,
        licenseNumber: 'nope',
      })
      expect(res.status, licenseType).toBe(400)
    }
    expect(await contractCount()).toBe(contractsBefore)
    expect(await licenseCount()).toBe(licensesBefore)
  })

  it('records the old and new type keys when a type changes', async () => {
    const contract = await who.agent.post('/api/vendor-contracts').send({
      scope: 'practice',
      vendorSlug,
      contractType: 'hvac',
    })
    expect(contract.status).toBe(201)
    const patched = await who.agent
      .patch(`/api/vendor-contracts/${contract.body.slug}`)
      .send({ contractType: 'payer_agreement' })
    expect(patched.status).toBe(200)
    expect(patched.body.contractType).toBe('payer_agreement')
    const contractAudit = await AppDataSource.getRepository(AuditLog).findOneOrFail({
      where: {
        action: 'VENDOR_CONTRACT_UPDATED',
        resourceType: 'vendor_contract',
        resourceId: contract.body.id,
      },
    })
    expect(contractAudit.details.contractType).toEqual({ from: 'hvac', to: 'payer_agreement' })

    const policy = await who.agent.post('/api/vendor-contracts').send({
      scope: 'practice',
      vendorSlug,
      contractType: 'insurance',
      insuranceType: 'professional_liability',
    })
    expect(policy.status).toBe(201)
    expect(policy.body.insuranceType).toBe('professional_liability')
    const policyPatch = await who.agent
      .patch(`/api/vendor-contracts/${policy.body.slug}`)
      .send({ insuranceType: 'directors_officers' })
    expect(policyPatch.status).toBe(200)
    const policyAudit = await AppDataSource.getRepository(AuditLog).findOneOrFail({
      where: {
        action: 'VENDOR_CONTRACT_UPDATED',
        resourceType: 'vendor_contract',
        resourceId: policy.body.id,
      },
    })
    expect(policyAudit.details.insuranceType).toEqual({
      from: 'professional_liability',
      to: 'directors_officers',
    })

    const lic = await who.agent.post('/api/ops-licenses').send({
      scope: 'practice',
      licenseType: 'occupancy',
      licenseNumber: 'OCC-AUDIT',
    })
    expect(lic.status).toBe(201)
    const licPatch = await who.agent
      .patch(`/api/ops-licenses/${lic.body.slug}`)
      .send({ licenseType: 'alarm_permit' })
    expect(licPatch.status).toBe(200)
    const licenseAudit = await AppDataSource.getRepository(AuditLog).findOneOrFail({
      where: {
        action: 'OPS_LICENSE_UPDATED',
        resourceType: 'ops_license',
        resourceId: lic.body.id,
      },
    })
    expect(licenseAudit.details.licenseType).toEqual({ from: 'occupancy', to: 'alarm_permit' })
  })

  it('lists and gets a row whose stored type code is not in the catalog', async () => {
    const known = await who.agent.post('/api/vendor-contracts').send({
      scope: 'practice',
      vendorSlug,
      contractType: 'rent',
    })
    expect(known.status).toBe(201)
    const vendors = await AppDataSource.getRepository(Vendor).findOneByOrFail({ slug: vendorSlug })
    const contracts = AppDataSource.getRepository(VendorContract)
    const unknownContract = await contracts.save(
      contracts.create({
        orgId: practiceId,
        slug: generateSlug(),
        scope: practiceScope,
        locationId: null,
        vendorId: vendors.id,
        contractType: 99,
        insuranceType: 21,
        description: null,
        amountCents: null,
        billingFrequency: null,
        startDate: null,
        endDate: null,
        renewalDate: null,
        autoRenew: false,
        cancellationNoticeDays: null,
        accountNumber: null,
        contactId: null,
        portalUrl: null,
        status: null,
        notes: null,
        deactivatedAt: null,
      }),
    )
    const licenses = AppDataSource.getRepository(OpsLicense)
    const knownLicense = await who.agent.post('/api/ops-licenses').send({
      scope: 'practice',
      licenseType: 'facility',
      licenseNumber: 'FAC-KNOWN',
    })
    expect(knownLicense.status).toBe(201)
    const unknownLicense = await licenses.save(
      licenses.create({
        orgId: practiceId,
        slug: generateSlug(),
        scope: practiceScope,
        locationId: null,
        licenseType: 99,
        issuingAuthority: null,
        licenseNumber: 'LIC-UNKNOWN',
        issuedDate: null,
        expirationDate: null,
        renewalDate: null,
        status: null,
        contactId: null,
        portalUrl: null,
        notes: null,
        deactivatedAt: null,
      }),
    )

    const contractList = await who.agent.get('/api/vendor-contracts')
    expect(contractList.status).toBe(200)
    const contractRows = contractList.body as Array<{
      slug: string
      contractType: string | null
      contractTypeUnknown: string | null
    }>
    expect(contractRows.find((row) => row.slug === known.body.slug)).toMatchObject({
      contractType: 'rent',
    })
    expect(contractRows.find((row) => row.slug === unknownContract.slug)).toMatchObject({
      contractType: null,
      contractTypeUnknown: 'Unknown (code 99)',
      insuranceType: null,
      insuranceTypeUnknown: 'Unknown (code 21)',
    })
    const contractGet = await who.agent.get(`/api/vendor-contracts/${unknownContract.slug}`)
    expect(contractGet.status).toBe(200)
    expect(contractGet.body.contractTypeUnknown).toBe('Unknown (code 99)')

    const licenseList = await who.agent.get('/api/ops-licenses')
    expect(licenseList.status).toBe(200)
    const licenseRows = licenseList.body as Array<{
      slug: string
      licenseType: string | null
      licenseTypeUnknown: string | null
      licenseNumber: string
    }>
    expect(licenseRows.find((row) => row.slug === knownLicense.body.slug)?.licenseType).toBe(
      'facility',
    )
    expect(licenseRows.find((row) => row.slug === unknownLicense.slug)).toMatchObject({
      licenseType: null,
      licenseTypeUnknown: 'Unknown (code 99)',
      licenseNumber: 'LIC-UNKNOWN',
    })
    const licenseGet = await who.agent.get(`/api/ops-licenses/${unknownLicense.slug}`)
    expect(licenseGet.status).toBe(200)
    expect(licenseGet.body.licenseTypeUnknown).toBe('Unknown (code 99)')
  })

  it('accepts payer_agreement from create_iwms_record and refuses an unknown key', async () => {
    const contractsBefore = await contractCount()
    const licensesBefore = await licenseCount()
    const created = await mcp('create_iwms_record', {
      resource: 'vendor_contract',
      data: { scope: 'practice', vendorSlug, contractType: 'payer_agreement' },
    })
    expect(created.isError).toBe(false)
    expect(created.structuredContent?.body?.contractType).toBe('payer_agreement')
    expect(await contractCount()).toBe(contractsBefore + 1)

    for (const contractType of ['not_a_type', '12', '19', '20', 'alarm_permit']) {
      const rejected = await mcp('create_iwms_record', {
        resource: 'vendor_contract',
        data: { scope: 'practice', vendorSlug, contractType },
      })
      expect(rejected.isError, contractType).toBe(true)
    }
    const cross = await mcp('create_iwms_record', {
      resource: 'ops_license',
      data: { scope: 'practice', licenseType: 'debt_financing', licenseNumber: 'NO' },
    })
    expect(cross.isError).toBe(true)
    expect(await contractCount()).toBe(contractsBefore + 1)
    expect(await licenseCount()).toBe(licensesBefore)
  })
})
