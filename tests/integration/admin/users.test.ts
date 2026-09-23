import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { expectOneAudit } from '../helpers/expectOneAudit'
import { createLoggedInPlatformAdminClient } from '../helpers/platformAdminClient'
import { seedAuthDomain } from '../seed'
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

describeDb('integration: admin users via ApiClient + audit (X-Org-Context)', () => {
  it('USER_CREATED / USER_UPDATED / USER_DEACTIVATED', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))
    const audPractice = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    const practice = await client.orgs.create({
      name: `Users practice ${generateSlug()}`,
      type: audPractice,
      slug: generateSlug(),
    })
    const domain = `${generateSlug()}.users-int.test`
    await seedAuthDomain(AppDataSource, {
      orgId: practice.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    const loc = await client.locations.create(
      { name: 'HQ', type: 'physical', country: 'US' },
      practice.slug,
    )

    const email = `member-${generateSlug()}@${domain}`
    const user = await client.users.create(
      { email, isAdmin: false, locationIds: [loc.id] },
      practice.slug,
    )
    expect(user.email).toBe(email)
    await expectOneAudit('USER_CREATED', 'user', user.id)

    const updated = await client.users.update(
      user.slug,
      { isAdmin: true, locationIds: [loc.id] },
      practice.slug,
    )
    expect(updated.isAdmin).toBe(true)
    await expectOneAudit('USER_UPDATED', 'user', user.id)

    await client.users.remove(user.slug, practice.slug)
    await expectOneAudit('USER_DEACTIVATED', 'user', user.id)
  })
})
