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

describeDb('integration: admin locations via ApiClient + audit', () => {
  it('LOCATION_CREATED / LOCATION_UPDATED / LOCATION_DEACTIVATED', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))
    const audPractice = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    const practice = await client.orgs.create({
      name: `Loc practice ${generateSlug()}`,
      type: audPractice,
      slug: generateSlug(),
    })

    const loc = await client.locations.create(
      { name: 'Clinic', type: 'physical', country: 'US' },
      practice.slug,
    )
    expect(loc.orgId).toBe(practice.id)
    await expectOneAudit('LOCATION_CREATED', 'location', loc.id)

    const patched = await client.locations.update(
      loc.slug,
      { name: 'Clinic Renamed' },
      practice.slug,
    )
    expect(patched.name).toBe('Clinic Renamed')
    await expectOneAudit('LOCATION_UPDATED', 'location', loc.id)

    await client.locations.remove(loc.slug, practice.slug)
    await expectOneAudit('LOCATION_DEACTIVATED', 'location', loc.id)
  })
})
