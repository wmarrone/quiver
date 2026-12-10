import express from 'express'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  CONTRACT_STATUS_BY_KEY,
  CONTRACT_TYPE_BY_KEY,
  OPS_SCOPE_BY_KEY,
  roleKeysForUser,
  type ExternalCredentialResponse,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import type { Location } from '../../entities/Location'
import type { Org } from '../../entities/Org'
import type { User } from '../../entities/User'
import type { Vendor } from '../../entities/Vendor'
import { VendorContract } from '../../entities/VendorContract'
import { VendorContractLocation } from '../../entities/VendorContractLocation'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createImpersonationMiddleware } from '../../middleware/impersonation'
import { createInvestorOriginWriteMiddleware } from '../../middleware/investorOriginWrite'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createExternalCredentialsRouter } from '../../routes/externalCredentials'
import { createVendorContractsRouter } from '../../routes/vendorContracts'
import { LocationMergeService } from '../../services/locations/LocationMergeService'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import {
  NETWORK_TYPE,
  PORTFOLIO_CTX,
  PRACTICE_TYPE,
  auditRowsForCredential,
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

const PRACTICE_SCOPE_CODE = OPS_SCOPE_BY_KEY.get('practice')!.code
const LOCATION_SCOPE_CODE = OPS_SCOPE_BY_KEY.get('location')!.code
const NETWORK_SCOPE_CODE = OPS_SCOPE_BY_KEY.get('network')!.code
const UTILITIES_TYPE_CODE = CONTRACT_TYPE_BY_KEY.get('utilities')!.code
const ACTIVE_STATUS_CODE = CONTRACT_STATUS_BY_KEY.get('active')!.code

function buildApp(
  user: User,
  org: Org,
  crypto: RevealSpyCrypto,
  opts?: { nonclinicalScope?: Principal['nonclinicalScope'] },
): express.Express {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use((req, _res, next) => {
    const r = req as unknown as {
      principal?: Principal
      session: { save: (cb?: (err?: unknown) => void) => void }
    }
    r.session = { save: (cb) => cb?.() }
    r.principal = testPrincipal({
      userId: user.id,
      orgId: org.id,
      orgSlug: org.slug,
      isAdmin: user.isAdmin,
      orgType: org.type,
      orgIsPracticeGroup: org.isPracticeGroup,
      roleKeys: roleKeysForUser(org.type, org.isPracticeGroup, user.isAdmin, false),
      nonclinicalScope: opts?.nonclinicalScope ?? { kind: 'unrestricted' },
    })
    next()
  })
  app.use(createImpersonationMiddleware(AppDataSource))
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use(createInvestorOriginWriteMiddleware())
  app.use(
    '/api/external-credentials',
    createExternalCredentialsRouter({
      dataSource: AppDataSource,
      encryptedFields: crypto.service,
    }),
  )
  app.use('/api/vendor-contracts', createVendorContractsRouter(AppDataSource))
  return app
}

async function seedContract(args: {
  org: Org
  vendor: Vendor
  scope: 'practice' | 'location' | 'network'
  location?: Location | null
  appliesToLocations?: Location[]
  description: string
  deactivated?: boolean
}): Promise<VendorContract> {
  const scopeCode =
    args.scope === 'practice'
      ? PRACTICE_SCOPE_CODE
      : args.scope === 'location'
        ? LOCATION_SCOPE_CODE
        : NETWORK_SCOPE_CODE
  const repo = AppDataSource.getRepository(VendorContract)
  const saved = await repo.save(
    repo.create({
      orgId: args.org.id,
      vendorId: args.vendor.id,
      scope: scopeCode,
      locationId: args.location?.id ?? null,
      contractType: UTILITIES_TYPE_CODE,
      insuranceType: null,
      description: args.description,
      amountCents: null,
      billingFrequency: null,
      startDate: null,
      endDate: '2027-12-31',
      renewalDate: null,
      autoRenew: false,
      cancellationNoticeDays: null,
      accountNumber: null,
      contactId: null,
      portalUrl: null,
      status: ACTIVE_STATUS_CODE,
      notes: null,
      deactivatedAt: args.deactivated ? new Date() : null,
    }),
  )
  if (args.appliesToLocations != null && args.appliesToLocations.length > 0) {
    const joinRepo = AppDataSource.getRepository(VendorContractLocation)
    await joinRepo.save(
      args.appliesToLocations.map((loc) =>
        joinRepo.create({ vendorContractId: saved.id, locationId: loc.id }),
      ),
    )
  }
  return saved
}

async function waitForMergeSuccess(runSlug: string): Promise<void> {
  const repo = AppDataSource.getRepository(CdrIngestionRun)
  for (let i = 0; i < 100; i++) {
    const run = await repo.findOne({ where: { slug: runSlug } })
    if (run?.status === 'succeeded') return
    if (run?.status === 'failed') {
      throw new Error(`Location merge failed: ${JSON.stringify(run.errorsSummary)}`)
    }
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error(`Location merge timed out for run ${runSlug}`)
}

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

describeOrSkip('QVR-201 external credential type & linked contract HTTP integration', () => {
  const crypto = createRevealSpyCrypto()
  let openedConnection = false
  let network: Org
  let practiceA: Org
  let practiceB: Org
  let strangerPractice: Org
  let networkReader: User
  let practiceAdmin: User
  let strangerAdmin: User
  let vendorA: Vendor
  let vendorB: Vendor
  let vendorNet: Vendor
  let loc1: Location
  let loc2: Location
  let locB: Location
  let contractPracticeAll: VendorContract
  let contractPracticeL1L2: VendorContract
  let contractPracticeL2Only: VendorContract
  let contractLoc1: VendorContract
  let contractLoc2: VendorContract
  let contractDeactivated: VendorContract
  let contractOtherPractice: VendorContract
  let contractNetwork: VendorContract

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
      await AppDataSource.runMigrations()
      openedConnection = true
    }
    network = await createTestOrg('QVR-201 Network', NETWORK_TYPE)
    practiceA = await createTestOrg('QVR-201 Practice A', PRACTICE_TYPE)
    practiceB = await createTestOrg('QVR-201 Practice B', PRACTICE_TYPE)
    strangerPractice = await createTestOrg('QVR-201 Stranger', PRACTICE_TYPE)
    await linkOrgs(network, practiceA, PORTFOLIO_CTX)
    await linkOrgs(network, practiceB, PORTFOLIO_CTX)

    networkReader = await createTestUser(network, false)
    practiceAdmin = await createTestUser(practiceA, true)
    strangerAdmin = await createTestUser(strangerPractice, true)

    vendorA = await createTestVendor(practiceA, 'City Power A')
    vendorB = await createTestVendor(practiceB, 'City Power B')
    vendorNet = await createTestVendor(network, 'Network Telecom')

    loc1 = await createTestLocation(practiceA, 'North Clinic')
    loc2 = await createTestLocation(practiceA, 'South Clinic')
    locB = await createTestLocation(practiceB, 'Other Practice Clinic')

    contractPracticeAll = await seedContract({
      org: practiceA,
      vendor: vendorA,
      scope: 'practice',
      description: 'Practice-wide Power',
    })
    contractPracticeL1L2 = await seedContract({
      org: practiceA,
      vendor: vendorA,
      scope: 'practice',
      appliesToLocations: [loc1, loc2],
      description: 'L1+L2 Utility Plan',
    })
    contractPracticeL2Only = await seedContract({
      org: practiceA,
      vendor: vendorA,
      scope: 'practice',
      appliesToLocations: [loc2],
      description: 'L2-only Utility Plan',
    })
    contractLoc1 = await seedContract({
      org: practiceA,
      vendor: vendorA,
      scope: 'location',
      location: loc1,
      description: 'North Clinic Lease',
    })
    contractLoc2 = await seedContract({
      org: practiceA,
      vendor: vendorA,
      scope: 'location',
      location: loc2,
      description: 'South Clinic Lease',
    })
    contractDeactivated = await seedContract({
      org: practiceA,
      vendor: vendorA,
      scope: 'practice',
      description: 'Retired Power Plan',
      deactivated: true,
    })
    contractOtherPractice = await seedContract({
      org: practiceB,
      vendor: vendorB,
      scope: 'practice',
      description: 'Practice B Plan',
    })
    contractNetwork = await seedContract({
      org: network,
      vendor: vendorNet,
      scope: 'network',
      description: 'Network Wide Telecom',
    })
  })

  beforeEach(() => {
    crypto.reset()
  })

  afterAll(async () => {
    if (openedConnection && AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('QVR-201-AC10: enforces full 8-case contract coverage matrix and rejects deactivated/network/cross-org targets with fixed 403', async () => {
    const app = buildApp(practiceAdmin, practiceA, crypto)

    const cases: Array<{
      name: string
      hostType: 'org' | 'location'
      hostSlug: string
      contractSlug: string
      expected: 201 | 403 | 404
    }> = [
      {
        name: '1: practice cred + practice contract (all locations)',
        hostType: 'org',
        hostSlug: practiceA.slug,
        contractSlug: contractPracticeAll.slug,
        expected: 201,
      },
      {
        name: '2: practice cred + practice contract (subset)',
        hostType: 'org',
        hostSlug: practiceA.slug,
        contractSlug: contractPracticeL1L2.slug,
        expected: 403,
      },
      {
        name: '3: practice cred + location contract',
        hostType: 'org',
        hostSlug: practiceA.slug,
        contractSlug: contractLoc1.slug,
        expected: 403,
      },
      {
        name: '4: L1 cred + L1 location contract',
        hostType: 'location',
        hostSlug: loc1.slug,
        contractSlug: contractLoc1.slug,
        expected: 201,
      },
      {
        name: '5: L1 cred + L2 location contract',
        hostType: 'location',
        hostSlug: loc1.slug,
        contractSlug: contractLoc2.slug,
        expected: 403,
      },
      {
        name: '6: L1 cred + practice contract (all locations)',
        hostType: 'location',
        hostSlug: loc1.slug,
        contractSlug: contractPracticeAll.slug,
        expected: 201,
      },
      {
        name: '7: L1 cred + practice contract (L1+L2 subset)',
        hostType: 'location',
        hostSlug: loc1.slug,
        contractSlug: contractPracticeL1L2.slug,
        expected: 201,
      },
      {
        name: '8: L1 cred + practice contract (L2 only)',
        hostType: 'location',
        hostSlug: loc1.slug,
        contractSlug: contractPracticeL2Only.slug,
        expected: 403,
      },
      {
        name: 'deactivated same-org contract -> fixed 403',
        hostType: 'org',
        hostSlug: practiceA.slug,
        contractSlug: contractDeactivated.slug,
        expected: 403,
      },
      {
        name: 'unreadable cross-org contract -> generic 404',
        hostType: 'org',
        hostSlug: practiceA.slug,
        contractSlug: contractOtherPractice.slug,
        expected: 404,
      },
    ]

    for (const tc of cases) {
      crypto.reset()
      const res = await request(app).post('/api/external-credentials').send({
        hostType: tc.hostType,
        hostSlug: tc.hostSlug,
        credentialType: 'utility_account',
        linkedContractSlug: tc.contractSlug,
        label: tc.name,
        password: 'matrix-password-123',
      })
      expect(res.status, tc.name).toBe(tc.expected)
      if (tc.expected === 403) {
        expect(res.body.title, tc.name).toBe('Contract cannot be linked to this credential')
        expect(res.body.detail, tc.name).toBeUndefined()
        expect(crypto.encrypt, tc.name).not.toHaveBeenCalled()
      }
      if (tc.expected === 404) {
        expect(crypto.encrypt, tc.name).not.toHaveBeenCalled()
      }
    }

    // AC6(b): network contract + readable cross-org contract via network admin -> exact 403 fixed title
    const netAdmin = await createTestUser(network, true)
    const netApp = buildApp(netAdmin, network, crypto)
    for (const [label, contractSlug] of [
      ['network-contract', contractNetwork.slug],
      ['cross-org-practice-b', contractOtherPractice.slug],
    ] as const) {
      crypto.reset()
      const res = await request(netApp)
        .post('/api/external-credentials')
        .set('X-Org-Context', practiceA.slug)
        .send({
          hostType: 'org',
          hostSlug: practiceA.slug,
          credentialType: 'utility_account',
          linkedContractSlug: contractSlug,
          label,
          password: 'matrix-password-123',
        })
        .expect(403)
      expect(res.body.title, label).toBe('Contract cannot be linked to this credential')
      expect(res.body.detail, label).toBeUndefined()
      expect(crypto.encrypt, label).not.toHaveBeenCalled()
    }
  })

  it('QVR-201-AC1/AC5/AC6(a)/AC7/Bob4/Bob6: required credentialType, non-practice/location 400, unknown query key, contract responses clean, and preview redacted in create + rotate audit', async () => {
    const app = buildApp(practiceAdmin, practiceA, crypto)

    // Missing credentialType -> 400 on every host type
    await request(app)
      .post('/api/external-credentials')
      .send({
        hostType: 'vendor',
        hostSlug: vendorA.slug,
        label: 'Missing Type',
        password: 'password1234',
      })
      .expect(400)

    // AC6(a): linking on vendor host rejected 400 before KMS encrypt
    await request(app)
      .post('/api/external-credentials')
      .send({
        hostType: 'vendor',
        hostSlug: vendorA.slug,
        credentialType: 'vendor_portal',
        linkedContractSlug: contractPracticeAll.slug,
        label: 'Bad Host Link',
        password: 'password1234',
      })
      .expect(400)
    expect(crypto.encrypt).not.toHaveBeenCalled()

    // AC5 + Bob 6: create + update + rotate audit rows never store raw password or preview substring
    const since = await latestAuditId()
    const createdRes = await request(app)
      .post('/api/external-credentials')
      .send({
        hostType: 'location',
        hostSlug: loc1.slug,
        credentialType: 'utility_account',
        linkedContractSlug: contractLoc1.slug,
        label: 'Audit Checked Electric',
        password: 'AuditSecretValue99!',
      })
      .expect(201)
    const created = createdRes.body as ExternalCredentialResponse
    expect(created.credentialType).toBe('utility_account')
    expect(created.linkedContract).toEqual({
      visible: true,
      slug: contractLoc1.slug,
      active: true,
      needsRelink: false,
    })

    // Update type & unlink
    await request(app)
      .patch(`/api/external-credentials/${created.slug}`)
      .send({ credentialType: 'vendor_portal', linkedContractSlug: null })
      .expect(200)

    // Rotate secret
    await request(app)
      .put(`/api/external-credentials/${created.slug}/secret`)
      .send({ password: 'RotatedSecretValue77!' })
      .expect(200)

    const audits = await auditRowsForCredential(created.id, since)
    expect(audits.map((a) => a.action)).toEqual([
      'EXTERNAL_CREDENTIAL_CREATED',
      'EXTERNAL_CREDENTIAL_UPDATED',
      'EXTERNAL_CREDENTIAL_ROTATED',
    ])
    const serialized = JSON.stringify(audits.map((a) => a.details))
    expect(serialized).not.toContain('AuditSecretValue99!')
    expect(serialized).not.toContain('RotatedSecretValue77!')
    expect(serialized).not.toContain('Au…9!')
    expect(serialized).not.toContain('Ro…7!')
    expect(audits[0]!.details).not.toHaveProperty('preview')
    expect(audits[0]!.details).toMatchObject({
      credentialType: 'utility_account',
      linkedContractSlug: contractLoc1.slug,
    })
    expect(audits[1]!.details).toMatchObject({
      credentialTypeChange: { from: 'utility_account', to: 'vendor_portal' },
      linkedContractChange: { from: contractLoc1.slug, to: null },
    })
    expect((audits[2]!.details as Record<string, unknown>).preview).toBe('[REDACTED]')

    // Bob 4: unknown query key on GET is ignored (200)
    const filtered = await request(app)
      .get('/api/external-credentials')
      .query({ credentialType: 'vendor_portal', legacyUnusedKey: 'ok' })
      .expect(200)
    expect(
      (filtered.body as ExternalCredentialResponse[]).some((r) => r.slug === created.slug),
    ).toBe(true)

    // AC7: vendor contract list and get contain zero credential rows/fields
    const listContracts = await request(app).get('/api/vendor-contracts').expect(200)
    const getContract = await request(app)
      .get(`/api/vendor-contracts/${contractLoc1.slug}`)
      .expect(200)
    for (const payload of [listContracts.body, getContract.body]) {
      const json = JSON.stringify(payload)
      expect(json).not.toContain('linkedCredentials')
      expect(json).not.toContain('externalCredentials')
      expect(json).not.toContain('passwordPreview')
      expect(json).not.toContain('credentialType')
    }
  })

  it('BH201P-1(a)-(c) + BH201P-2: write check precedes contract lookup, deactivated patch 404, cross-org host 404, and linked-branch matches host-branch canReveal/canWrite/masking', async () => {
    const adminApp = buildApp(practiceAdmin, practiceA, crypto)
    const credRes = await request(adminApp)
      .post('/api/external-credentials')
      .send({
        hostType: 'location',
        hostSlug: loc1.slug,
        credentialType: 'utility_account',
        linkedContractSlug: contractLoc1.slug,
        label: 'BH201P Parity Cred',
        password: 'ParitySecret1234',
      })
      .expect(201)
    const cred = credRes.body as ExternalCredentialResponse

    // BH201P-1(a): read-level switched user gets identical 403 for real vs fake contract slug
    const readerApp = buildApp(networkReader, network, crypto)
    const realCreate = await request(readerApp)
      .post('/api/external-credentials')
      .set('X-Org-Context', practiceA.slug)
      .send({
        hostType: 'location',
        hostSlug: loc1.slug,
        credentialType: 'utility_account',
        linkedContractSlug: contractLoc1.slug,
        label: 'Denied Real',
        password: 'password1234',
      })
      .expect(403)
    const fakeCreate = await request(readerApp)
      .post('/api/external-credentials')
      .set('X-Org-Context', practiceA.slug)
      .send({
        hostType: 'location',
        hostSlug: loc1.slug,
        credentialType: 'utility_account',
        linkedContractSlug: 'nonexistentcontractslug1',
        label: 'Denied Fake',
        password: 'password1234',
      })
      .expect(403)
    expect(realCreate.body).toEqual(fakeCreate.body)
    expect(crypto.encrypt).not.toHaveBeenCalled()

    const realPatch = await request(readerApp)
      .patch(`/api/external-credentials/${cred.slug}`)
      .set('X-Org-Context', practiceA.slug)
      .send({ linkedContractSlug: contractPracticeAll.slug })
      .expect(403)
    const fakePatch = await request(readerApp)
      .patch(`/api/external-credentials/${cred.slug}`)
      .set('X-Org-Context', practiceA.slug)
      .send({ linkedContractSlug: 'nonexistentcontractslug1' })
      .expect(403)
    expect(realPatch.body).toEqual(fakePatch.body)

    // BH201P-2: linked-contract list carries identical canReveal, canWrite, and preview masking as host list
    for (const [label, reqApp, extraHeaders] of [
      ['owning-admin', adminApp, {}],
      ['switched-reader', readerApp, { 'X-Org-Context': practiceA.slug }],
    ] as const) {
      const hostList = await request(reqApp)
        .get('/api/external-credentials')
        .set(extraHeaders)
        .query({ hostType: 'location', hostSlug: loc1.slug })
        .expect(200)
      const linkedList = await request(reqApp)
        .get('/api/external-credentials')
        .set(extraHeaders)
        .query({ linkedContractSlug: contractLoc1.slug })
        .expect(200)
      const hostRow = (hostList.body as ExternalCredentialResponse[]).find(
        (r) => r.slug === cred.slug,
      )!
      const linkedRow = (linkedList.body as ExternalCredentialResponse[]).find(
        (r) => r.slug === cred.slug,
      )!
      expect(linkedRow, label).toBeDefined()
      expect(linkedRow.canReveal, label).toBe(hostRow.canReveal)
      expect(linkedRow.canWrite, label).toBe(hostRow.canWrite)
      expect(linkedRow.passwordPreview, label).toBe(hostRow.passwordPreview)
    }

    // BH201P-1(b): deactivated credential patched with a link returns 404
    const deactivatedCred = await seedCredentialWithRotation({
      org: practiceA,
      hostType: 'location',
      hostId: loc1.id,
      label: 'Retired Login',
      username: 'old',
      plaintextPassword: 'OldPassword123',
      rotatedByUserId: practiceAdmin.id,
      deactivated: true,
    })
    await request(adminApp)
      .patch(`/api/external-credentials/${deactivatedCred.slug}`)
      .send({ linkedContractSlug: contractLoc1.slug })
      .expect(404)

    // BH201P-1(c): create naming another org's practice or location with a link returns host-not-found 404
    const strangerApp = buildApp(strangerAdmin, strangerPractice, crypto)
    const crossHostRes = await request(strangerApp)
      .post('/api/external-credentials')
      .send({
        hostType: 'location',
        hostSlug: locB.slug,
        credentialType: 'utility_account',
        linkedContractSlug: contractOtherPractice.slug,
        label: 'Cross Host Attempt',
        password: 'password1234',
      })
      .expect(404)
    expect(crossHostRes.body.title).toBe('Host not found')
    expect(crypto.encrypt).not.toHaveBeenCalled()
  })

  it('BH201P-4: unit-scoped L1 caller sees redacted { visible: false } across all paths when linked contract is narrowed outside Unit A', async () => {
    const unitA = await createTestUnit(practiceA, 'QVR-201 Unit A')
    const unitB = await createTestUnit(practiceA, 'QVR-201 Unit B')
    const locUnitA = await createTestLocation(practiceA, 'Unit A Site', unitA.id)
    const locUnitB = await createTestLocation(practiceA, 'Unit B Site', unitB.id)

    const narrowedContract = await seedContract({
      org: practiceA,
      vendor: vendorA,
      scope: 'practice',
      appliesToLocations: [locUnitA, locUnitB],
      description: 'Unit Shared Contract',
    })

    const adminApp = buildApp(practiceAdmin, practiceA, crypto)
    const createdRes = await request(adminApp)
      .post('/api/external-credentials')
      .send({
        hostType: 'location',
        hostSlug: locUnitA.slug,
        credentialType: 'utility_account',
        linkedContractSlug: narrowedContract.slug,
        label: 'Unit A Power',
        password: 'UnitAPassword123',
      })
      .expect(201)
    const cred = createdRes.body as ExternalCredentialResponse

    // Narrow the contract to locUnitB ONLY (so Unit A caller can no longer read the contract,
    // while still owning/reading the credential hosted on locUnitA).
    await AppDataSource.getRepository(VendorContractLocation).delete({
      vendorContractId: narrowedContract.id,
      locationId: locUnitA.id,
    })

    // Unrestricted admin still sees full state with needsRelink: true
    const adminRead = await request(adminApp)
      .get('/api/external-credentials')
      .query({ hostType: 'location', hostSlug: locUnitA.slug })
      .expect(200)
    const adminRow = (adminRead.body as ExternalCredentialResponse[]).find(
      (r) => r.slug === cred.slug,
    )!
    expect(adminRow.linkedContract).toEqual({
      visible: true,
      slug: narrowedContract.slug,
      active: true,
      needsRelink: true,
    })

    const unitAApp = buildApp(practiceAdmin, practiceA, crypto, {
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [unitA.id],
        operatingUnitSlugs: [unitA.slug],
        locationIds: [locUnitA.id],
      },
    })

    // 1. Host list
    const hostList = await request(unitAApp)
      .get('/api/external-credentials')
      .query({ hostType: 'location', hostSlug: locUnitA.slug })
      .expect(200)
    const hostRow = (hostList.body as ExternalCredentialResponse[]).find(
      (r) => r.slug === cred.slug,
    )!
    expect(hostRow.linkedContract).toEqual({ visible: false })
    expect(Object.keys(hostRow.linkedContract!)).toEqual(['visible'])

    // 2. Org-wide list
    const orgList = await request(unitAApp).get('/api/external-credentials').expect(200)
    const orgRow = (orgList.body as ExternalCredentialResponse[]).find((r) => r.slug === cred.slug)!
    expect(orgRow.linkedContract).toEqual({ visible: false })

    // 3. PATCH response
    const patched = await request(unitAApp)
      .patch(`/api/external-credentials/${cred.slug}`)
      .send({ label: 'Unit A Power Renamed' })
      .expect(200)
    expect((patched.body as ExternalCredentialResponse).linkedContract).toEqual({ visible: false })

    // 4. Rotate secret response
    const rotated = await request(unitAApp)
      .put(`/api/external-credentials/${cred.slug}/secret`)
      .send({ password: 'NewUnitAPassword456' })
      .expect(200)
    expect((rotated.body as ExternalCredentialResponse).linkedContract).toEqual({ visible: false })

    // 5. Linked-contract query for invisible contract -> 404
    await request(unitAApp)
      .get('/api/external-credentials')
      .query({ linkedContractSlug: narrowedContract.slug })
      .expect(404)
  })

  it('Bob 5: LocationMergeService preserves linked credentials and contract coverage on survivor location', async () => {
    const mergePractice = await createTestOrg('QVR-201 Merge Practice', PRACTICE_TYPE)
    const mergeAdmin = await createTestUser(mergePractice, true)
    const mergeVendor = await createTestVendor(mergePractice, 'Merge Electric')
    const locSource = await createTestLocation(mergePractice, 'Merge Source Clinic')
    const locSurvivor = await createTestLocation(mergePractice, 'Merge Survivor Clinic')
    const mergeContract = await seedContract({
      org: mergePractice,
      vendor: mergeVendor,
      scope: 'location',
      location: locSource,
      description: 'Source Clinic Utility Contract',
    })

    const app = buildApp(mergeAdmin, mergePractice, crypto)
    const createdRes = await request(app)
      .post('/api/external-credentials')
      .send({
        hostType: 'location',
        hostSlug: locSource.slug,
        credentialType: 'utility_account',
        linkedContractSlug: mergeContract.slug,
        label: 'Source Utility Login',
        password: 'MergePassword123',
      })
      .expect(201)
    const created = createdRes.body as ExternalCredentialResponse

    const { runSlug } = await new LocationMergeService(AppDataSource).launchMerge({
      org: mergePractice,
      source: locSource,
      survivor: locSurvivor,
      actorUserId: mergeAdmin.id,
    })
    await waitForMergeSuccess(runSlug)

    const survivorList = await request(app)
      .get('/api/external-credentials')
      .query({ hostType: 'location', hostSlug: locSurvivor.slug })
      .expect(200)
    const repointed = (survivorList.body as ExternalCredentialResponse[]).find(
      (r) => r.slug === created.slug,
    )
    expect(repointed).toBeDefined()
    expect(repointed?.hostSlug).toBe(locSurvivor.slug)
    expect(repointed?.linkedContract).toEqual({
      visible: true,
      slug: mergeContract.slug,
      active: true,
      needsRelink: false,
    })

    const contractList = await request(app)
      .get('/api/external-credentials')
      .query({ linkedContractSlug: mergeContract.slug })
      .expect(200)
    expect((contractList.body as ExternalCredentialResponse[]).map((r) => r.slug)).toContain(
      created.slug,
    )

    // Legacy null credentialType stays null until explicitly set via PATCH
    const legacySeed = await seedCredentialWithRotation({
      org: mergePractice,
      hostType: 'org',
      hostId: mergePractice.id,
      label: 'Legacy Null Type Login',
      username: 'legacy',
      plaintextPassword: 'LegacyPassword123',
      rotatedByUserId: mergeAdmin.id,
    })
    const legacyList = await request(app)
      .get('/api/external-credentials')
      .query({ hostType: 'org', hostSlug: mergePractice.slug })
      .expect(200)
    const legacyRow = (legacyList.body as ExternalCredentialResponse[]).find(
      (r) => r.slug === legacySeed.slug,
    )
    expect(legacyRow?.credentialType).toBeNull()
    expect(legacyRow?.credentialTypeUnknown).toBeNull()

    // Deactivating a linked contract after link creation -> active: false on read and 404 on ?linkedContractSlug=
    await AppDataSource.getRepository(VendorContract).update(mergeContract.id, {
      deactivatedAt: new Date(),
    })
    const afterDeactivate = await request(app)
      .get('/api/external-credentials')
      .query({ hostType: 'location', hostSlug: locSurvivor.slug })
      .expect(200)
    const deactivatedLinkRow = (afterDeactivate.body as ExternalCredentialResponse[]).find(
      (r) => r.slug === created.slug,
    )
    expect(deactivatedLinkRow?.linkedContract).toEqual({
      visible: true,
      slug: mergeContract.slug,
      active: false,
      needsRelink: false,
    })
    await request(app)
      .get('/api/external-credentials')
      .query({ linkedContractSlug: mergeContract.slug })
      .expect(404)
  })
})
