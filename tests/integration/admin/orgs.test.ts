import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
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

async function countAudit(action: string): Promise<number> {
  return AppDataSource.getRepository(AuditLog).count({ where: { action: action as never } })
}

describeDb('integration: admin orgs via ApiClient + audit', () => {
  it('creates, reads, patches, deactivates an org with ORG_* audit rows', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))

    const slug = generateSlug()
    const audPractice = ORG_TYPE_BY_KEY.get('aud_practice')!.code

    const nCreate0 = await countAudit('ORG_CREATED')
    const created = await client.orgs.create({
      name: `Integration Org ${slug}`,
      type: audPractice,
      slug,
    })
    expect(created.slug).toBe(slug)
    expect((await countAudit('ORG_CREATED')) - nCreate0).toBe(1)

    const got = await client.orgs.get(slug)
    expect(got.name).toBe(created.name)

    const nUp0 = await countAudit('ORG_UPDATED')
    const patched = await client.orgs.update(slug, { name: 'Renamed Integration Org' })
    expect(patched.name).toBe('Renamed Integration Org')
    expect((await countAudit('ORG_UPDATED')) - nUp0).toBe(1)

    const nDe0 = await countAudit('ORG_DEACTIVATED')
    await client.orgs.deactivate(slug)
    expect((await countAudit('ORG_DEACTIVATED')) - nDe0).toBe(1)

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
