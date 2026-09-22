import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { expectOneAudit } from '../helpers/expectOneAudit'
import { createLoggedInPlatformAdminClient } from '../helpers/platformAdminClient'
import { describeDb } from '../setup'

const { exchangeAuthorizationCode } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
}))

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return {
    ...actual,
    exchangeAuthorizationCode,
  }
})

describeDb('integration: admin orgs via ApiClient + audit', () => {
  it('creates, reads, patches, deactivates an org with ORG_* audit rows', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))

    const slug = generateSlug()
    const audPractice = ORG_TYPE_BY_KEY.get('aud_practice')!.code

    const created = await client.orgs.create({
      name: `Integration Org ${slug}`,
      type: audPractice,
      slug,
    })
    expect(created.slug).toBe(slug)
    await expectOneAudit('ORG_CREATED', 'org', created.id)

    const got = await client.orgs.get(slug)
    expect(got.name).toBe(created.name)

    const patched = await client.orgs.update(slug, { name: 'Renamed Integration Org' })
    expect(patched.name).toBe('Renamed Integration Org')
    await expectOneAudit('ORG_UPDATED', 'org', created.id)

    await client.orgs.deactivate(slug)
    await expectOneAudit('ORG_DEACTIVATED', 'org', created.id)

    const inactive = await client.orgs.get(slug, { includeDeactivated: true })
    expect(inactive.deactivatedAt).not.toBeNull()
  })

  it('rejects deactivating the platform organization', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))
    const platformCode = ORG_TYPE_BY_KEY.get('platform')!.code
    const platformOrgs = await client.orgs.list({ type: platformCode })
    expect(platformOrgs.length).toBeGreaterThan(0)
    const platformSlug = platformOrgs[0]!.slug
    await expect(client.orgs.deactivate(platformSlug)).rejects.toMatchObject({ status: 403 })
  })

  it('rejects changing the platform organization type', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))
    const platformCode = ORG_TYPE_BY_KEY.get('platform')!.code
    const audPractice = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    const platformOrgs = await client.orgs.list({ type: platformCode })
    const platformSlug = platformOrgs[0]!.slug
    await expect(client.orgs.update(platformSlug, { type: audPractice })).rejects.toMatchObject({
      status: 403,
    })
  })
})
