import type { Request, Response } from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  generateSlug,
} from '@quiver/types'
import { createExternalCredentialController } from '../../controllers/externalCredentialController'
import { AppDataSource } from '../../db/data-source'
import { ExternalCredential } from '../../entities/ExternalCredential'
import { Location } from '../../entities/Location'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { Vendor } from '../../entities/Vendor'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import { seedNetworkIwmsAssignments } from '../helpers/seedNetworkFeatureAssignment'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const locationHost = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('location')!.code
const vendorHost = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('vendor')!.code

/**
 * Deny path must not touch KMS. A 502 from this stub means the write check
 * let the request through.
 */
const encryptedFields = {
  encrypt: async () => {
    throw new Error('encrypt should not run')
  },
  decrypt: async () => {
    throw new Error('decrypt should not run')
  },
} as unknown as EncryptedFieldService

function mockRes() {
  const res = {
    statusCode: 200,
    body: null as { type?: string } | null,
    headers: {} as Record<string, string>,
    status(code: number) {
      this.statusCode = code
      return this
    },
    json(payload: { type?: string }) {
      this.body = payload
      return this
    },
    type() {
      return this
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value
      return this
    },
  }
  return res as unknown as Response & { statusCode: number; body: { type?: string } | null }
}

async function makeOrg(type: number): Promise<Org> {
  const org = new Org()
  org.name = `cred-${type}-${Date.now()}`
  org.type = type
  org.isHipaaCe = type === practiceType
  org.isPracticeGroup = false
  org.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(org)
}

describeOrSkip('external credential write admission (set QUIVER_INTEGRATION_DB=1)', () => {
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

  it('denies org-host writes on a read-level portfolio practice', async () => {
    const home = await makeOrg(networkType)
    const practice = await makeOrg(practiceType)
    const rel = new OrgRelationship()
    rel.sourceOrgId = home.id
    rel.targetOrgId = practice.id
    rel.context = portfolio
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    rel.metadata = null
    await AppDataSource.getRepository(OrgRelationship).save(rel)

    const grant = new OrgFeatureGrant()
    grant.orgId = home.id
    grant.roleKey = 'org_user'
    grant.featureKey = 'operational.facilities.manage'
    grant.enabled = true
    await AppDataSource.getRepository(OrgFeatureGrant).save(grant)

    const location = new Location()
    location.orgId = practice.id
    location.name = 'Read clinic'
    location.type = 'clinic'
    location.deactivatedAt = null
    const savedLocation = await AppDataSource.getRepository(Location).save(location)

    const credential = new ExternalCredential()
    credential.orgId = practice.id
    credential.hostType = locationHost
    credential.hostId = savedLocation.id
    credential.label = 'Portal'
    credential.username = null
    credential.passwordCiphertext = 'v1:not-a-real-ciphertext'
    credential.passwordPreview = 'xx…xx'
    credential.notes = null
    credential.deactivatedAt = null
    const saved = await AppDataSource.getRepository(ExternalCredential).save(credential)

    const user = await AppDataSource.getRepository(User).save(
      AppDataSource.getRepository(User).create({
        slug: generateSlug(),
        email: `ecwa-${generateSlug()}@example.com`,
        firstName: 'Test',
        lastName: 'User',
        orgId: home.id,
        isAdmin: false,
        isProvider: false,
        cognitoSub: null,
        deactivatedAt: null,
        lastLoginAt: null,
      }),
    )
    await seedNetworkIwmsAssignments(AppDataSource, user.id, home.id)

    const principal = testPrincipal({
      userId: user.id,
      orgId: home.id,
      orgSlug: home.slug,
      orgType: home.type,
      isAdmin: false,
      effectiveOrgId: home.id,
      effectiveOrgSlug: home.slug,
      effectiveOrgType: home.type,
      homeOrgType: home.type,
      homeIsAdmin: false,
    })
    const controller = createExternalCredentialController({
      dataSource: AppDataSource,
      encryptedFields,
    })

    const denied = async (run: (res: ReturnType<typeof mockRes>) => unknown): Promise<void> => {
      const res = mockRes()
      await run(res)
      expect(res.statusCode).toBe(403)
      expect(res.body?.type).toBe('/problems/cross-org-denied')
    }
    const slug = saved.slug
    await denied((res) =>
      controller.reveal(
        { principal, params: { slug }, audit: undefined } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.create(
        {
          principal,
          body: {
            hostType: 'location',
            hostSlug: savedLocation.slug,
            credentialType: 'utility_account',
            label: 'Another portal',
            password: 'password12',
          },
        } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.update(
        {
          principal,
          params: { slug },
          body: { label: 'Renamed' },
        } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.rotateSecret(
        {
          principal,
          params: { slug },
          body: { password: 'password12' },
        } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.remove(
        { principal, params: { slug } } as unknown as Request,
        res,
        () => undefined,
      ),
    )
  })

  it('denies a read-level caller who switched into the owning practice', async () => {
    const home = await makeOrg(networkType)
    const practice = await makeOrg(practiceType)
    const rel = new OrgRelationship()
    rel.sourceOrgId = home.id
    rel.targetOrgId = practice.id
    rel.context = portfolio
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    rel.metadata = null
    await AppDataSource.getRepository(OrgRelationship).save(rel)

    const grant = new OrgFeatureGrant()
    grant.orgId = home.id
    grant.roleKey = 'org_user'
    grant.featureKey = 'operational.facilities.manage'
    grant.enabled = true
    await AppDataSource.getRepository(OrgFeatureGrant).save(grant)

    const location = new Location()
    location.orgId = practice.id
    location.name = 'Switched clinic'
    location.type = 'clinic'
    location.deactivatedAt = null
    const savedLocation = await AppDataSource.getRepository(Location).save(location)

    const credential = new ExternalCredential()
    credential.orgId = practice.id
    credential.hostType = locationHost
    credential.hostId = savedLocation.id
    credential.label = 'Switched portal'
    credential.username = null
    credential.passwordCiphertext = 'v1:not-a-real-ciphertext'
    credential.passwordPreview = 'xx…xx'
    credential.notes = null
    credential.deactivatedAt = null
    const saved = await AppDataSource.getRepository(ExternalCredential).save(credential)

    const user = await AppDataSource.getRepository(User).save(
      AppDataSource.getRepository(User).create({
        slug: generateSlug(),
        email: `ecwa-${generateSlug()}@example.com`,
        firstName: 'Test',
        lastName: 'User',
        orgId: home.id,
        isAdmin: false,
        isProvider: false,
        cognitoSub: null,
        deactivatedAt: null,
        lastLoginAt: null,
      }),
    )
    await seedNetworkIwmsAssignments(AppDataSource, user.id, home.id)

    const principal = testPrincipal({
      userId: user.id,
      orgId: home.id,
      orgSlug: home.slug,
      orgType: home.type,
      isAdmin: false,
      effectiveOrgId: practice.id,
      effectiveOrgSlug: practice.slug,
      effectiveOrgType: practice.type,
      homeOrgType: home.type,
      homeIsAdmin: false,
      isCrossOrg: true,
    })
    const controller = createExternalCredentialController({
      dataSource: AppDataSource,
      encryptedFields,
    })
    const denied = async (run: (res: ReturnType<typeof mockRes>) => unknown): Promise<void> => {
      const res = mockRes()
      await run(res)
      expect(res.statusCode).toBe(403)
      expect(res.body?.type).toBe('/problems/cross-org-denied')
    }
    const slug = saved.slug
    await denied((res) =>
      controller.reveal(
        { principal, params: { slug }, audit: undefined } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.create(
        {
          principal,
          body: {
            hostType: 'location',
            hostSlug: savedLocation.slug,
            credentialType: 'utility_account',
            label: 'Another portal',
            password: 'password12',
          },
        } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.update(
        {
          principal,
          params: { slug },
          body: { label: 'Renamed' },
        } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.rotateSecret(
        {
          principal,
          params: { slug },
          body: { password: 'password12' },
        } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.remove(
        { principal, params: { slug } } as unknown as Request,
        res,
        () => undefined,
      ),
    )
  })

  it('denies a read-level caller switched into the vendor owning org', async () => {
    const home = await makeOrg(networkType)
    const practice = await makeOrg(practiceType)
    const rel = new OrgRelationship()
    rel.sourceOrgId = home.id
    rel.targetOrgId = practice.id
    rel.context = portfolio
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    rel.metadata = null
    await AppDataSource.getRepository(OrgRelationship).save(rel)

    const grant = new OrgFeatureGrant()
    grant.orgId = home.id
    grant.roleKey = 'org_user'
    grant.featureKey = 'operational.facilities.manage'
    grant.enabled = true
    await AppDataSource.getRepository(OrgFeatureGrant).save(grant)

    const vendor = new Vendor()
    vendor.orgId = practice.id
    vendor.name = 'Switched vendor'
    vendor.deactivatedAt = null
    const savedVendor = await AppDataSource.getRepository(Vendor).save(vendor)

    const credential = new ExternalCredential()
    credential.orgId = practice.id
    credential.hostType = vendorHost
    credential.hostId = savedVendor.id
    credential.label = 'Vendor portal'
    credential.username = null
    credential.passwordCiphertext = 'v1:not-a-real-ciphertext'
    credential.passwordPreview = 'xx…xx'
    credential.notes = null
    credential.deactivatedAt = null
    const saved = await AppDataSource.getRepository(ExternalCredential).save(credential)

    const user = await AppDataSource.getRepository(User).save(
      AppDataSource.getRepository(User).create({
        slug: generateSlug(),
        email: `ecwa-${generateSlug()}@example.com`,
        firstName: 'Test',
        lastName: 'User',
        orgId: home.id,
        isAdmin: false,
        isProvider: false,
        cognitoSub: null,
        deactivatedAt: null,
        lastLoginAt: null,
      }),
    )
    await seedNetworkIwmsAssignments(AppDataSource, user.id, home.id)

    const principal = testPrincipal({
      userId: user.id,
      orgId: home.id,
      orgSlug: home.slug,
      orgType: home.type,
      isAdmin: false,
      effectiveOrgId: practice.id,
      effectiveOrgSlug: practice.slug,
      effectiveOrgType: practice.type,
      homeOrgType: home.type,
      homeIsAdmin: false,
      isCrossOrg: true,
    })
    const controller = createExternalCredentialController({
      dataSource: AppDataSource,
      encryptedFields,
    })
    const denied = async (run: (res: ReturnType<typeof mockRes>) => unknown): Promise<void> => {
      const res = mockRes()
      await run(res)
      expect(res.statusCode).toBe(403)
      expect(res.body?.type).toBe('/problems/cross-org-denied')
    }
    const slug = saved.slug
    await denied((res) =>
      controller.reveal(
        { principal, params: { slug }, audit: undefined } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.create(
        {
          principal,
          body: {
            hostType: 'vendor',
            hostSlug: savedVendor.slug,
            credentialType: 'vendor_portal',
            label: 'Another portal',
            password: 'password12',
          },
        } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.update(
        {
          principal,
          params: { slug },
          body: { label: 'Renamed' },
        } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.rotateSecret(
        {
          principal,
          params: { slug },
          body: { password: 'password12' },
        } as unknown as Request,
        res,
        () => undefined,
      ),
    )
    await denied((res) =>
      controller.remove(
        { principal, params: { slug } } as unknown as Request,
        res,
        () => undefined,
      ),
    )
  })

  it('returns 404 for a credential outside the readable scope and omits it from the list', async () => {
    const home = await makeOrg(networkType)
    const stranger = await makeOrg(practiceType)
    const grant = new OrgFeatureGrant()
    grant.orgId = home.id
    grant.roleKey = 'org_user'
    grant.featureKey = 'operational.facilities.manage'
    grant.enabled = true
    await AppDataSource.getRepository(OrgFeatureGrant).save(grant)

    const location = new Location()
    location.orgId = stranger.id
    location.name = 'Stranger clinic'
    location.type = 'clinic'
    location.deactivatedAt = null
    const savedLocation = await AppDataSource.getRepository(Location).save(location)

    const credential = new ExternalCredential()
    credential.orgId = stranger.id
    credential.hostType = locationHost
    credential.hostId = savedLocation.id
    credential.label = 'Stranger portal'
    credential.username = null
    credential.passwordCiphertext = 'v1:not-a-real-ciphertext'
    credential.passwordPreview = 'xx…xx'
    credential.notes = null
    credential.deactivatedAt = null
    const saved = await AppDataSource.getRepository(ExternalCredential).save(credential)

    const principal = testPrincipal({
      userId: 3,
      orgId: home.id,
      orgSlug: home.slug,
      orgType: home.type,
      isAdmin: false,
      effectiveOrgId: home.id,
      effectiveOrgSlug: home.slug,
      effectiveOrgType: home.type,
      homeOrgType: home.type,
      homeIsAdmin: false,
    })
    const controller = createExternalCredentialController({
      dataSource: AppDataSource,
      encryptedFields,
    })

    const revealRes = mockRes()
    await controller.reveal(
      {
        principal,
        params: { slug: saved.slug },
        audit: undefined,
      } as unknown as Request,
      revealRes,
      () => undefined,
    )
    expect(revealRes.statusCode).toBe(404)

    const listRes = mockRes()
    await controller.list({ principal, query: {} } as unknown as Request, listRes, () => undefined)
    const listed = (listRes.body ?? []) as Array<{ slug?: string }>
    expect(listed.map((row) => row.slug)).not.toContain(saved.slug)
  })
})
