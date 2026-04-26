import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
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

describeDb('integration: admin auth-domains via ApiClient', () => {
  it('lists, creates (cognito_native), gets by slug, and deletes', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))
    const audPractice = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    const org = await client.orgs.create({
      name: `AD org ${generateSlug()}`,
      type: audPractice,
      slug: generateSlug(),
    })

    const domain = `${generateSlug()}.ad-int.test`
    const slug = generateSlug()
    const created = await client.authDomains.createForOrg(org.slug, {
      domain,
      providerType: 'cognito_native',
      providerConfig: {},
      slug,
    })
    expect(created.domain).toBe(domain)
    expect(created.syncStatus).toBe('unverified')

    const listed = await client.authDomains.listByOrg(org.slug)
    expect(listed.some((r) => r.slug === slug)).toBe(true)

    const got = await client.authDomains.get(slug)
    expect(got.id).toBe(created.id)

    await client.authDomains.delete(slug)
  })
})
